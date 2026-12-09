/**
 * Song form: the sequence of sections, their lengths and energies.
 *
 * A form is derived from a grammar (grammar.js, FORM below). Each section
 * has a material (a letter: same letter, same harmony and melodies) and a
 * role (verse, chorus, solo, build...: how it is played). The main
 * sections take a large-scale shape: a chain of moves (repeat the last
 * section, vary its material, contrast it with new material, return to
 * earlier material, close with a coda), or a part framing something else
 * (ABA), a part repeated as strophes, a refrain between episodes (ABACA);
 * and the parts of a shape are shapes again. So verse-chorus, AABA, rondo,
 * arch, strophic, through-composed and variation forms come out of it,
 * nested in each other, among many others. Transitions (builds, breaks)
 * and an intro and outro then go around the main sections, as far as the
 * slot has room.
 *
 * The sections are then stretched to fill the slot: their lengths are whole
 * phrases, and the tempo is later adjusted so the bars fill the slot exactly.
 */
import { clamp } from './theory.js';
import { derive } from './grammar.js';

/**
 * Section roles. energy: the role's level ('arc': rises and falls over the
 * song, as in process music; 'random': each section its own). size: relative
 * length. main: how likely new material takes this role. plays: how the
 * section is played, as traits (defaults in PLAYS) that every section
 * carries. Other modules read the traits, never the role's name, so a new
 * role needs only an entry here.
 */
const ROLES = {
    verse:   { energy: 0.5,  size: 2,   main: 1 },
    chorus:  { energy: 0.8,  size: 2,   main: 1,   plays: { activity: 1.2, distinct: true } },
    theme:   { energy: 0.6,  size: 2,   main: 1 },
    bridge:  { energy: 0.45, size: 1.5, main: 0.7, plays: { activity: 0.8 } },
    episode: { energy: 0.5,  size: 1.5, main: 0.7 },
    drop:    { energy: 1,    size: 2,   main: 0.5, plays: { activity: 1.2, distinct: true } },
    stage:   { energy: 'arc', size: 1,  main: 0.5 },
    solo:    { energy: 0.7,  size: 2,   plays: { activity: 1.6, distinct: true, free: true } },
    var:     { energy: 'random', size: 2 },
    coda:    { energy: 0.35, size: 1 },
    build:   { energy: 0.55, size: 1,   plays: { ramp: true, sweep: 'rise' } },
    break:   { energy: 0.2,  size: 1,   plays: { texture: 'breakdown', sweep: 'dip' } },
    intro:   { energy: 0.25, size: 1,   plays: { texture: 'opening', sweep: 'open' } },
    outro:   { energy: 0.3,  size: 1,   plays: { texture: 'closing' } },
};

/**
 * texture:  the arrangement thins the section: 'opening' | 'closing' | 'breakdown' (arrange.js)
 * sweep:    a filter sweep over it: 'rise' | 'dip' | 'open' (mix.js)
 * ramp:     energy rises across it, into a drum roll
 * activity: how busy melodies are
 * distinct: melodies get lines of their own, even on material heard before
 * free:     melodies recall less of what was heard and leave the groove
 */
const PLAYS = { texture: null, sweep: null, ramp: false, activity: 1, distinct: false, free: false };

const MAIN_ROLES = Object.keys(ROLES).filter(r => ROLES[r].main);
const MATERIALS = ['A', 'B', 'C', 'D', 'E'];
const MAX_MAINS = 8;

/** A role's energy, with the shaped ones counted as middling. */
const level = role => (typeof ROLES[role].energy === 'number' ? ROLES[role].energy : 0.5);

/** A main role for new material, set apart in energy from `from` if given. */
function mainRole(rng, style, from) {
    return rng.weighted(MAIN_ROLES.map(r => [r, ROLES[r].main * style.lean('role', r) * (from === undefined ? 1 : 0.1 + Math.abs(level(r) - from))]));
}

/**
 * Adds a main section to the song so far (d.env.song: { sections, stated
 * (material -> the role it was stated in), heard (material -> count),
 * contrasted (the last section brought new material) }); returns it.
 */
function add(d, section) {
    const { song } = d.env;
    song.sections.push(section);
    song.stated[section.material] ??= section.role;
    song.heard[section.material] = (song.heard[section.material] ?? 0) + 1;
    song.contrasted = false;
    return section;
}

/** What a move from the last section sees: { last, fresh (the next unused material, or null), earlier (materials heard, but not the last) }. */
function state(d) {
    const { sections, stated } = d.env.song;
    const last = sections[sections.length - 1];
    const used = Object.keys(stated);
    return { last, fresh: MATERIALS[used.length] ?? null, earlier: used.filter(m => m !== last?.material) };
}

/** `count` sections, each from `make(i)`. */
const times = (count, make) => Array.from({ length: count }, (_, i) => make(i));

/**
 * The form grammar. body: `count` main sections in some large-scale shape,
 * whose parts are bodies again, so shapes nest (a ternary form whose outer
 * part is a verse and chorus...). a: { count, opens (the first section
 * brings new material), final (the body ends the song) }. Each body returns
 * its sections, which are also added to d.env.song as they come.
 */
const FORM = {
    body: {
        /** One section after another, each a move from the last. */
        chain: {
            weight: 1,
            expand: (a, d) => times(a.count, i => d.expand('move', { opens: a.opens && i === 0, final: a.final && i === a.count - 1 })),
        },
        /** A part, something else, and the part again: ABA. */
        ternary: {
            weight: a => (a.count >= 3 ? 0.7 : 0),
            expand(a, d) {
                const k = d.rng.int(1, Math.floor((a.count - 1) / 2));
                const part = d.expand('body', { count: k, opens: a.opens });
                const other = d.expand('body', { count: a.count - 2 * k, opens: true });
                return [...part, ...other, ...part.map(s => d.expand('again', s))];
            },
        },
        /** A part again and again, as strophes, and what is left over after them. */
        strophic: {
            weight: (a, d) => (a.count >= 4 ? 0.2 + d.env.style.repetition : 0),
            expand(a, d) {
                const size = d.rng.int(2, Math.floor(a.count / 2));
                const part = d.expand('body', { count: size, opens: a.opens });
                const rounds = Math.floor(a.count / size), rest = a.count - rounds * size;
                const out = [...part];
                for (let k = 1; k < rounds; k++) out.push(...part.map(s => d.expand('again', s)));
                return rest ? [...out, ...d.expand('body', { count: rest, final: a.final })] : out;
            },
        },
        /** A refrain returning between episodes of new material: ABACA. */
        rondo: {
            weight: (a, d) => (a.count >= 5 ? 0.3 + 0.3 * d.env.style.complexity : 0),
            expand(a, d) {
                const refrain = d.expand('body', { count: a.count >= 8 ? 2 : 1, opens: a.opens });
                const out = [...refrain];
                while (out.length + refrain.length < a.count) {
                    out.push(...d.expand('body', { count: 1, opens: true }), ...refrain.map(s => d.expand('again', s)));
                }
                return out;
            },
        },
    },

    /** From the last section to the next one. */
    move: {
        /** The same section again. */
        repeat: {
            weight: (a, d) => (state(d).last && !a.opens ? 0.3 + d.env.style.repetition : 0),
            expand: (a, d) => add(d, { ...state(d).last }),
        },
        /** The same material in another guise: a solo over it, or a free variation. */
        vary: {
            weight: (a, d) => (state(d).last && !a.opens ? 0.3 : 0),
            expand: (a, d) => add(d, { material: state(d).last.material, role: d.rng.pick(['solo', 'var']) }),
        },
        /** New material, apart in energy from where the song is. */
        contrast: {
            weight: (a, d) => (state(d).fresh ? (a.opens || !state(d).last ? 100 : 0.3 + d.env.style.complexity) * (a.final ? 0.3 : 1) : 0),
            expand(a, d) {
                const { last, fresh } = state(d);
                const section = add(d, { material: fresh, role: mainRole(d.rng, d.env.style, last && level(last.role)) });
                d.env.song.contrasted = true;
                return section;
            },
        },
        /** Earlier material, likelier the more it was heard; above all after a contrast and at the end. */
        return: {
            weight: (a, d) => (state(d).earlier.length && !a.opens ? (d.env.song.contrasted ? 1.2 : 0.5) * (a.final ? 3 : 1) : 0),
            expand(a, d) {
                const { heard, stated } = d.env.song;
                const material = d.rng.weighted(state(d).earlier.map(m => [m, heard[m]]));
                return add(d, { material, role: stated[material] });
            },
        },
        /** A closing section on new material. */
        close: {
            weight: (a, d) => (a.final && state(d).fresh && !a.opens ? 0.25 : 0),
            expand: (a, d) => add(d, { material: state(d).fresh, role: 'coda' }),
        },
    },

    /** A section returning as part of a larger shape: as it was, or varied. */
    again: {
        same: { weight: (s, d) => 1 + 2 * d.env.style.repetition, expand: (s, d) => add(d, { ...s }) },
        vary: { weight: s => (ROLES[s.role].main ? 0.3 : 0), expand: (s, d) => add(d, { material: s.material, role: d.rng.pick(['solo', 'var']) }) },
    },

    /** Before the first section, as far as the slot has room (d.env.room, in sections). */
    opening: {
        none: { weight: 1, expand: () => [] },
        intro: { weight: (a, d) => (d.env.room > 0 ? 1 : 0), expand: (a, d) => (d.env.room--, [{ material: a.first, role: 'intro' }]) },
    },
    /** After the last section. */
    closing: {
        none: { weight: 1, expand: () => [] },
        outro: { weight: (a, d) => (d.env.room > 0 ? 0.7 : 0), expand: (a, d) => (d.env.room--, [{ material: d.rng.pick([a.first, a.last]), role: 'outro' }]) },
    },
    /** Between two main sections on different material: a build before a clear rise, a break before a return. */
    link: {
        none: { weight: 1, expand: () => [] },
        build: {
            weight: (a, d) => (d.env.room > 0 && level(a.next.role) - level(a.prev.role) > 0.15 ? 1 : 0),
            expand: (a, d) => (d.env.room--, [{ material: a.next.material, role: 'build' }]),
        },
        break: {
            weight: (a, d) => (d.env.room > 0 && a.returning ? 0.4 : 0),
            expand: (a, d) => (d.env.room--, [{ material: a.next.material, role: 'break' }]),
        },
    },
};

/** The main sections, then the frame around them: at most `most` sections in all. */
function generate(rng, style, most) {
    const count = rng.int(Math.min(3, most), Math.min(most, MAX_MAINS));
    const d = derive(FORM, { rng, lean: style.lean, env: { style, room: most - count, song: { sections: [], stated: {}, heard: {} } } });
    const mains = d.expand('body', { count, opens: true, final: true });
    const first = mains[0].material, last = mains[mains.length - 1].material;
    const intro = d.expand('opening', { first }), outro = d.expand('closing', { first, last });
    const linked = mains.flatMap((s, i) => {
        const prev = mains[i - 1];
        if (!prev || s.material === prev.material) return [s];
        const returning = mains.slice(0, i - 1).some(m => m.material === s.material);
        return [...d.expand('link', { prev, next: s, returning }), s];
    });
    return [...intro, ...linked, ...outro];
}

/** Phrases per section so the total is as close to the target as possible. error: relative miss. */
function fit(rng, tokens, targetBars, unit) {
    const edge = { intro: rng.pick([0.5, 1]), outro: rng.pick([0.5, 1]) };
    const sizes = tokens.map(t => edge[t.role] ?? ROLES[t.role].size);
    let best = null;
    for (let k = 0.25; k <= 8; k += 0.05) {
        const phrases = sizes.map(s => Math.max(1, Math.round(s * k)));
        const total = phrases.reduce((sum, p) => sum + p * unit, 0);
        if (!best || Math.abs(total - targetBars) < Math.abs(best.total - targetBars)) best = { phrases, total };
    }
    return { ...best, unit, error: best.total / targetBars - 1 };
}

export function planForm(rng, style, { targetBars, units }) {
    const most = Math.max(2, Math.floor((targetBars * 1.1) / Math.min(...units)));
    let best = null;
    for (let attempt = 0; attempt < 12 && !(best && Math.abs(best.fit.error) <= 0.1); attempt++) {
        const tokens = generate(rng, style, most);
        for (const unit of units) {
            const f = fit(rng, tokens, targetBars, unit);
            if (!best || Math.abs(f.error) < Math.abs(best.fit.error)) best = { tokens, fit: f };
        }
    }
    return { phrase: best.fit.unit, sections: buildSections(rng, style, best) };
}

/**
 * Sections with their energies: the role's energy, shifted by the style's,
 * and raised a little on every return of the same material, so the song
 * develops (the arrangement and every part respond to energy).
 */
function buildSections(rng, style, { tokens, fit: { phrases, unit } }) {
    const growth = rng.float(0.03, 0.08); // energy added per return
    const seen = {};
    let bar = 0;
    const sections = tokens.map((t, i) => {
        const role = ROLES[t.role];
        let energy = role.energy;
        if (energy === 'arc') {
            const x = (i + 0.5) / tokens.length;
            energy = 0.2 + 0.75 * 4 * x * (1 - x);
        } else if (energy === 'random') {
            energy = rng.float(0.3, 0.9);
        }
        const occurrence = seen[t.material] = (seen[t.material] ?? -1) + 1;
        energy = clamp(0.6 * energy + 0.5 * style.energy - 0.05 + growth * occurrence + rng.float(-0.07, 0.07), 0.05, 1);
        const bars = phrases[i] * unit;
        const section = { index: i, material: t.material, role: t.role, ...PLAYS, ...role.plays, startBar: bar, bars, energy, occurrence };
        bar += bars;
        return section;
    });
    // The last return of a recurring high point is the climax.
    const peak = sections.reduce((a, b) => (b.energy > a.energy ? b : a));
    const repeats = sections.filter(s => s.material === peak.material && s.role === peak.role);
    if (repeats.length > 1) repeats[repeats.length - 1].energy = clamp(peak.energy + 0.08);
    return sections;
}
