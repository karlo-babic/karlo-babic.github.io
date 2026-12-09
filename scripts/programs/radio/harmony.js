/**
 * Harmony: chord progressions per material, derived from a grammar
 * (grammar.js), laid out as a timeline of regions { at, len, chord } (in
 * steps) covering the whole song.
 *
 * The grammar prolongs a chord over a stretch of time, leading to the chord
 * that comes after the stretch:
 *
 *   home      the chord a material's progression starts from and returns
 *             to: the tonic, or for later material (to set it apart) the
 *             subdominant, the relative, or another chord of the key;
 *   cycle     a material's progression, prolonging its home back to itself
 *             (it loops): as a whole, over a pedal bass, on one chord
 *             throughout, or as a twelve-bar blues;
 *   prolong   a chord over a span: held, or kept for the first part while
 *             the rest moves to a chord that approaches the next one (and
 *             that part is prolonged in turn);
 *   cut       where the span moves: halfway, or late (a long chord and a
 *             short approach);
 *   approach  the chord before another: from a fifth above (V I), a fourth
 *             above (IV I), a step below (IV V) or above (bVII I), a third
 *             above (vi IV) or below, its applied dominant (V/V V), its
 *             tritone substitute, a borrowed chord, the same chord shape
 *             moved (planing), or the chord over the bass note between.
 *
 * No harmonic language is listed: functional cadences, ii V I chains and
 * circles of fifths (approaches of approaches), modal vamps (I IV I, i bVII
 * i), stepwise runs and planing come out of the same rules, as the song's
 * style and dialect weigh them. Each chord carries its scale, so melodies
 * and bass lines follow borrowed and applied chords. Two shaping steps act on
 * the whole: inversions (a bass that moves by step) and pushes (chord
 * changes arriving early).
 */
import { mod, pcDistance, makeChord, transposeChord, transposePcs, consonance, alterScale } from './theory.js';
import { derive } from './grammar.js';

/** Chord built by stacking scale degrees (step 2 = thirds, step 3 = fourths). */
function degreeChord(key, degree, { size = 3, step = 2 } = {}) {
    const rel = key.scale.pcs;
    const n = rel.length;
    const at = d => rel[mod(d, n)] + 12 * Math.floor(d / n);
    const base = at(degree);
    let tones;
    if (size === 2) {
        const fifth = rel.includes(mod(base + 7, 12));
        tones = [0, fifth ? 7 : at(degree + 2 * step) - base];
    } else {
        tones = Array.from({ length: size }, (_, k) => at(degree + k * step) - base);
    }
    return makeChord(mod(key.root + base, 12), tones, key.pcs);
}

/**
 * A move of a seven-note scale, as the move by the same share of the key's
 * scale: itself in seven-note scales, the nearest in others. So root motions
 * written in seven-note degrees (a fifth is 4) work in any scale.
 */
const fromSeven = (key, degree) => Math.round((degree * key.scale.pcs.length) / 7);

/** Scales for an applied dominant, by the quality of the chord it leads to (harmonic minor has a major V). */
const LOCAL = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 11] };

/** The dominant of `target` (V/ii, V/vi, a major V in a minor key...), with the scale of the target's own key. */
function appliedDominant(target, size) {
    const minor = target.pcs.includes(mod(target.root + 3, 12)) && !target.pcs.includes(mod(target.root + 4, 12));
    const tones = size === 2 ? [0, 7] : [0, 4, 7, 10, minor ? 13 : 14].slice(0, Math.max(3, size));
    return { ...makeChord(mod(target.root + 7, 12), tones, transposePcs(LOCAL[minor ? 'minor' : 'major'], target.root)), colour: 'applied' };
}

/**
 * The chord on the same degree of a scale one or two notes away from the key's
 * (iv in major, IV in minor, bVII, bII...), with that scale; null if no
 * altered scale gives a different, stable chord there.
 */
function borrowedChord(rng, key, chord, opts) {
    const degree = key.scale.pcs.indexOf(mod(chord.root - key.root, 12));
    if (degree < 0) return null;
    const same = (a, b) => [...a].sort().join() === [...b].sort().join();
    for (let tries = 0; tries < 8; tries++) {
        let pcs = key.scale.pcs;
        for (let k = rng.int(1, 2); k > 0 && pcs; k--) pcs = alterScale(rng, pcs);
        if (!pcs) continue;
        const borrowed = degreeChord({ root: key.root, scale: { pcs }, pcs: transposePcs(pcs, key.root) }, degree, opts);
        if (!same(borrowed.pcs, chord.pcs) && consonance(borrowed) >= 0.7) return { ...borrowed, colour: 'borrowed' };
    }
    return null;
}

/** The scale note between two bass notes a third apart (the short way round), or null. */
function passingNote(key, from, to) {
    const up = mod(to - from, 12);
    const dir = up <= 6 ? 1 : -1;
    const gap = dir > 0 ? up : 12 - up;
    if (gap < 3 || gap > 4) return null;
    for (let d = 1; d < gap; d++) {
        const pc = mod(from + dir * d, 12);
        if (key.pcs.includes(pc)) return pc;
    }
    return null;
}

/** A stable chord of the key over the bass note `pc`, preferring root position, then first inversion. */
function chordOver(key, pc, opts) {
    const candidates = key.scale.pcs.map((_, d) => degreeChord(key, d, opts))
        .filter(c => c.pcs.includes(pc) && consonance(c) >= 0.7)
        .map(c => ({ c, rank: c.tones.findIndex(t => mod(c.root + t, 12) === pc) }))
        .sort((a, b) => a.rank - b.rank);
    return candidates.length ? { ...candidates[0].c, bass: pc, passing: true } : null;
}

/*
 * The grammar works on nodes { chord, degree }: degree is the chord's root
 * as a degree of the key's scale, or null for a chord from outside it (an
 * applied dominant, a planed shape), which only chromatic approaches can
 * lead into.
 */

/** The key's chord on `degree`. */
const on = (env, degree) => ({ chord: degreeChord(env.key, degree, env.opts), degree: mod(degree, env.key.scale.pcs.length) });

/** A chord as a node: its degree if its root is in the key's scale. */
const node = (env, chord) => {
    const degree = env.key.scale.pcs.indexOf(mod(chord.root - env.key.root, 12));
    return { chord, degree: degree < 0 ? null : degree };
};

const samePcs = (a, b) => a.bass === b.bass && a.pcs.length === b.pcs.length && a.pcs.every(p => b.pcs.includes(p));

/** A diatonic approach: the chord `by` seven-note degrees from the next one. */
const diatonic = by => (a, env) => (a.next.degree === null ? null : on(env, a.next.degree + fromSeven(env.key, by)));

/**
 * Approaches: base weights from the style (s); make(a, env, rng) -> a node,
 * or null where it does not apply; chance: whether make draws on rng. a: {
 * from (the node prolonged before it), next (the node it approaches) }.
 * Approaches made without chance are weighed by what they give: unstable
 * chords and the next chord itself are unlikely.
 */
const APPROACHES = {
    fifth:   { weight: () => 1.2, make: diatonic(4) },
    fourth:  { weight: () => 0.8, make: diatonic(3) },
    below:   { weight: () => 0.5, make: diatonic(-1) },
    above:   { weight: () => 0.35, make: diatonic(1) },
    third:   { weight: () => 0.5, make: diatonic(2) },
    under:   { weight: () => 0.3, make: diatonic(-2) },
    applied: { weight: s => 0.5 * s.complexity, make: (a, env) => node(env, appliedDominant(a.next.chord, env.opts.size)) },
    tritone: {
        weight: s => 0.3 * s.complexity * s.exotic,
        make: (a, env) => ({ chord: { ...transposeChord(appliedDominant(a.next.chord, env.opts.size), 6), colour: 'tritone' }, degree: null }),
    },
    borrowed: {
        chance: true,
        weight: s => 0.4 * s.complexity,
        make: (a, env, rng) => {
            const plain = diatonic(rng.pick([4, 3, -1]))(a, env);
            const chord = plain && borrowedChord(rng, env.key, plain.chord, env.opts);
            return chord ? { chord, degree: plain.degree } : null;
        },
    },
    planed: {
        chance: true,
        weight: s => 0.05 + 0.6 * s.exotic * s.exotic,
        make: (a, env, rng) => ({ chord: { ...transposeChord(a.next.chord, rng.pick([-5, -4, -3, -2, 2, 3, 4, 5])), colour: 'planed' }, degree: null }),
    },
    passing: {
        weight: s => 0.6 * (1 - s.repetition),
        make: (a, env) => {
            const pc = a.from && passingNote(env.key, a.from.chord.bass, a.next.chord.bass);
            const chord = pc !== null && pc !== undefined ? chordOver(env.key, pc, env.opts) : null;
            return chord ? node(env, chord) : null;
        },
    },
};

/** Spans of a cut, in bars: (len, unit) -> parts, or null. */
const CUTS = {
    half: (len, unit) => { const k = Math.round(len / unit); return [Math.ceil(k / 2) * unit, Math.floor(k / 2) * unit]; },
    late: (len, unit) => (Math.round(len / unit) % 4 === 0 ? [(3 * len) / 4, len / 4] : null),
};

/** The twelve-bar blues, as root offsets from the tonic per bar (two common forms). */
const BLUES = [[0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7], [0, 5, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7]];

/** How far the voices move from chord `a` to chord `b`: each tone to the nearest of the other's, in semitones, on average. */
function motion(a, b) {
    const near = (pcs, others) => pcs.reduce((sum, p) => sum + Math.min(...others.map(q => pcDistance(p, q))), 0);
    return (near(a.pcs, b.pcs) + near(b.pcs, a.pcs)) / (a.pcs.length + b.pcs.length);
}

/**
 * Higher for progressions that lead well, around the loop: voices that move
 * by step or not at all (each average move past a tone and a half counts
 * against it), and no more chromatic chords than the style's complexity
 * allows. Simpler progressions are not preferred: a held chord costs
 * nothing, but neither does a smooth move.
 */
function critic(prog, env) {
    const chords = prog.map(p => p.chord);
    const rough = chords.reduce((sum, c, i) => sum + Math.max(0, motion(c, chords[(i + 1) % chords.length]) - 1.5), 0);
    const coloured = chords.filter(c => c.colour).length;
    const heard = env.heard.has(signature(prog)) ? 3 : 0;
    return -rough - 1.5 * Math.max(0, coloured - (0.5 + 2 * env.style.complexity)) - heard;
}

/** A progression with consecutive equal chords merged. */
function merged(prog) {
    const out = [];
    for (const p of prog) {
        const last = out[out.length - 1];
        if (last && samePcs(last.chord, p.chord) && last.chord.colour === p.chord.colour) last.bars += p.bars;
        else out.push({ ...p });
    }
    return out;
}

/** A progression as text, to tell whether two are the same. */
const signature = prog => merged(prog).map(p => `${p.chord.bass}:${p.chord.pcs.slice().sort((x, y) => x - y)}/${p.bars}`).join(' ');

/** The home chord prolonged back to itself, moving at least once: the best of a few, by the critic. */
const homeCycle = (a, d) => d.best(5, t => t.expand('prolong', { x: a.home, len: a.len, next: a.home, moves: true }), prog => critic(prog, d.env));

/** Chords of the key other than the tonic a later material may start from, as seven-note degrees, with their weights. */
const DEPARTURES = { subdominant: [3, 0.8], relative: [5, 0.6], supertonic: [1, 0.3], dominant: [4, 0.3], mediant: [2, 0.2] };

const HARMONY = {
    /** Where a material's cycle starts and returns: the tonic or, to set later material apart, another chord of the key. */
    home: {
        tonic: { weight: 1, expand: (a, d) => d.env.tonic },
        ...Object.fromEntries(Object.entries(DEPARTURES).map(([name, [by, weight]]) => [name, {
            weight: (a, d) => (d.env.contrast && !d.env.blues ? weight * (consonance(on(d.env, fromSeven(d.env.key, by)).chord) >= 0.7 ? 1 : 0.1) : 0),
            expand: (a, d) => on(d.env, fromSeven(d.env.key, by)),
        }])),
    },

    cycle: {
        /** The tonic prolonged back to itself, moving at least once (one chord throughout is static). */
        whole: {
            weight: (a, d) => (d.env.blues || a.len < 2 * d.env.unit ? 0 : 3),
            expand: homeCycle,
        },
        /** The same over the tonic in the bass throughout. */
        pedal: {
            weight: (a, d) => (d.env.blues || a.len < 2 * d.env.unit ? 0 : 0.4 + 0.5 * (1 - d.env.style.complexity)),
            expand: (a, d) => homeCycle(a, d).map(p => ({ ...p, chord: { ...p.chord, bass: d.env.key.root } })),
        },
        /** One chord throughout: music over a drone. */
        static: {
            weight: (a, d) => (d.env.blues ? 0 : 0.2 * d.env.style.repetition),
            expand: a => [{ chord: a.home.chord, bars: a.len }],
        },
        /** Twelve bars of dominant sevenths on I, IV and V. */
        blues: {
            weight: (a, d) => (d.env.blues ? 1 : 0),
            expand: (a, d) => {
                const { key } = d.env;
                const tones = [0, key.scale.pcs.includes(4) ? 4 : 3, 7, 10];
                return d.rng.pick(BLUES).map(r => ({ chord: makeChord(mod(key.root + r, 12), tones, key.pcs), bars: 1 }));
            },
        },
    },

    prolong: {
        /** One chord for the whole span (not where it must move). */
        hold: {
            weight: (a, d) => (a.moves ? 0 : Math.min(1, (d.env.rhythm / a.len) ** 2)),
            expand: a => [{ chord: a.x.chord, bars: a.len }],
        },
        /** The chord, then (prolonged in turn) a chord approaching the next. */
        move: {
            weight: (a, d) => (a.len >= 2 * d.env.unit ? (a.len / d.env.rhythm) ** 1.5 : 0),
            expand(a, d) {
                const [first, rest] = d.expand('cut', a);
                const y = d.expand('approach', { from: a.x, next: a.next });
                return [
                    ...d.expand('prolong', { x: a.x, len: first, next: y }),
                    ...d.expand('prolong', { x: y, len: rest, next: a.next }),
                ];
            },
        },
    },

    cut: Object.fromEntries(Object.entries(CUTS).map(([name, cut]) => [name, {
        weight: (a, d) => (cut(a.len, d.env.unit) ? { half: 1, late: 0.4 }[name] : 0),
        expand: (a, d) => cut(a.len, d.env.unit),
    }])),

    approach: Object.fromEntries(Object.entries(APPROACHES).map(([name, approach]) => [name, {
        weight: (a, d) => {
            const base = approach.weight(d.env.style);
            if (approach.chance) return base; // decided by chance: weighed as written
            const y = approach.make(a, d.env);
            if (!y || samePcs(y.chord, a.next.chord)) return 0;
            return base * (consonance(y.chord) >= 0.7 || y.chord.colour ? 1 : 0.1);
        },
        // A chance approach that does not apply falls back to the dominant (applied where the next chord is not the key's).
        expand: (a, d) => approach.make(a, d.env, d.rng) ?? (diatonic(4)(a, d.env) ?? APPROACHES.applied.make(a, d.env)),
    }])),
};

/** Weights of the cycle's harmonic rhythm: [bars per chord, weight]. */
function rhythms(style, cycle) {
    return [[0.5, style.complexity * 0.8], [1, 1], [2, 0.8], [4, 0.3 + (1 - style.complexity)]].filter(([b]) => b <= cycle && cycle / b <= 8);
}

/**
 * Song-wide harmonic plan: whether it is a blues, the cycle length, the
 * typical harmonic rhythm, chord size and stacking, and the phrase lengths
 * (in bars) that fit the cycle.
 */
export function planHarmony(rng, style, meter, key) {
    const bluesy = key.scale.pcs.includes(7) && key.scale.pcs.includes(10) && ['4/4', '12/8'].includes(meter.name);
    const blues = bluesy && rng.chance(0.25);
    const cycle = blues ? 12 : rng.weighted([[1, 0.15], [2, 1], [4, 2], [8, 0.8]]);
    const barsPerChord = blues ? 1 : rng.weighted(rhythms(style, cycle));
    const size = rng.weighted([[2, style.grit * 0.4], [3, 1.2 - style.complexity * 0.6], [4, 0.3 + style.complexity], [5, style.complexity * 0.5]]);
    const step = rng.chance(0.08 + style.exotic * 0.15) ? 3 : 2;
    const units = blues ? [12] : cycle >= 8 ? [cycle, cycle / 2] : [4, 2];
    return { blues, cycle, barsPerChord, size, step, units };
}

/**
 * A material's progression: [{ chord, bars }] filling the cycle, consecutive
 * equal chords merged; and the derivation's tally. contrast: the material
 * follows others, and may start away from the tonic. heard: the signatures
 * of the progressions before it, which it avoids.
 */
function progression(rng, song, { contrast, heard }) {
    const { key, style, plan } = song;
    const opts = { size: plan.size, step: plan.step };
    const env = { key, style, opts, contrast, heard, blues: plan.blues, rhythm: plan.barsPerChord, unit: plan.barsPerChord < 1 ? 0.5 : 1 };
    env.tonic = on(env, 0);
    const tally = new Map();
    const d = derive(HARMONY, { rng, lean: song.style.lean, env, tally });
    const out = merged(d.expand('cycle', { len: plan.cycle, home: d.expand('home') }));
    return { prog: out, tally };
}

/**
 * Inversions for a bass line that moves by step: a chord whose root leaps
 * from the previous bass, but which has another tone a step away, may go
 * over that tone (C G/B Am instead of C G Am). Pedal basses stay.
 */
function invert(rng, prog, amount) {
    const out = prog.map(p => ({ ...p }));
    for (let i = 1; i < out.length; i++) {
        const chord = out[i].chord;
        const prev = out[i - 1].chord.bass;
        if (chord.bass !== chord.root || pcDistance(chord.root, prev) <= 2 || !rng.chance(amount)) continue;
        const near = chord.pcs.filter(p => p !== chord.root && pcDistance(p, prev) > 0 && pcDistance(p, prev) <= 2);
        if (near.length) out[i].chord = { ...chord, bass: rng.pick(near), inverted: true };
    }
    return out;
}

/**
 * The whole song's chord timeline. Also sets section.transpose, and on the
 * plan the cycle kind of the first material (plan.shape) and the
 * approaches most used (plan.motions).
 */
export function buildTimeline(rng, song) {
    const { sections, meter, key, plan, style } = song;
    const materials = [...new Set(sections.map(s => s.material))];
    const progs = {};
    const shift = {};
    const tally = new Map();
    const heard = new Set();
    materials.forEach((m, i) => {
        const r = rng.fork('material', m);
        const { prog, tally: t } = progression(r, song, { contrast: i > 0, heard });
        heard.add(signature(prog));
        const kind = ['whole', 'pedal', 'static', 'blues'].find(k => t.get(`cycle.${k}`));
        if (i === 0) plan.shape = kind;
        for (const [k, n] of t) tally.set(k, (tally.get(k) ?? 0) + n);
        // How composed (rather than looped) the bass line is.
        const flow = kind === 'whole' ? 1 - style.repetition : 0;
        progs[m] = invert(r.fork('invert'), prog, 0.6 * flow);
        shift[m] = i > 0 && r.chance(0.15) ? r.pick([5, 7, -2, 3, -3, 2]) : 0;
    });
    plan.motions = [...tally].filter(([k]) => k.startsWith('approach.')).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k.slice(9));

    // Optional lift: from the last return of the climactic material onwards, up a step.
    const lift = rng.chance(0.2) ? rng.pick([1, 2]) : 0;
    const peak = sections.reduce((a, b) => (b.energy > a.energy ? b : a));
    const returns = sections.filter(s => s.material === peak.material);
    const liftFrom = lift && returns.length > 1 ? returns[returns.length - 1].index : Infinity;
    sections.forEach(s => { s.transpose = shift[s.material] + (s.index >= liftFrom ? lift : 0); });

    // Each section loops its material's progression from its first bar; half bars end at the bar's middle pulse.
    const stepOf = bars => Math.floor(bars) * meter.steps + (bars % 1 ? meter.halfBar : 0);
    const regions = [];
    for (const s of sections) {
        const prog = progs[s.material];
        for (let bar = 0, i = 0; bar < s.bars; i++) {
            const { chord, bars } = prog[i % prog.length];
            const at = s.start + stepOf(bar);
            const len = Math.min(s.start + stepOf(bar + bars), s.end) - at;
            if (len > 0) regions.push({ at, len, chord: transposeChord(chord, s.transpose) });
            bar += bars;
        }
    }

    // Cadence: the last bar is home; sometimes approached from V or IV.
    const last = sections[sections.length - 1];
    const opening = progs[sections[0].material].map(p => p.chord);
    const tonic = opening.find(c => c.root === key.root) ?? degreeChord(key, 0, { size: plan.size, step: plan.step });
    const home = transposeChord({ ...tonic, bass: tonic.root }, last.transpose);
    const lastBar = song.steps - meter.steps;
    const cut = (from) => {
        while (regions.length && regions[regions.length - 1].at >= from) regions.pop();
        const tail = regions[regions.length - 1];
        if (tail && tail.at + tail.len > from) tail.len = from - tail.at;
    };
    if (key.scale.pcs.length === 7 && song.bars >= 4 && rng.chance(0.4)) {
        cut(lastBar - meter.steps);
        const approach = degreeChord(key, rng.pick([4, 3]), { size: plan.size, step: plan.step });
        regions.push({ at: lastBar - meter.steps, len: meter.steps, chord: transposeChord(approach, last.transpose) });
    } else {
        cut(lastBar);
    }
    regions.push({ at: lastBar, len: meter.steps, chord: home });
    anticipate(rng.fork('push'), song, regions);
    return regions;
}

/**
 * Pushes: in materials that have them, chord changes arrive an eighth (or a
 * sixteenth) early, as in pop, funk and latin music. A pushed region starts
 * early and records by how much (region.push), so the harmony parts can move
 * their downbeat notes with it (cuts.js). The final chord keeps its downbeat.
 */
function anticipate(rng, song, regions) {
    const { sections, style } = song;
    const chance = 0.1 + 0.5 * style.complexity * style.energy;
    const pushOf = {};
    for (const s of sections) {
        const r = rng.fork(s.material);
        pushOf[s.material] ??= r.chance(chance) ? (song.fine ? r.pick([1, 2, 2]) : 2) : 0;
    }
    for (let i = 1; i < regions.length - 1; i++) {
        const region = regions[i];
        const push = pushOf[sections.find(s => region.at < s.end).material];
        if (!push || regions[i - 1].len <= push || samePcs(regions[i - 1].chord, region.chord)) continue;
        region.at -= push;
        region.len += push;
        region.push = push;
        regions[i - 1].len -= push;
    }
}

export function chordAt(regions, step) {
    let lo = 0, hi = regions.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (regions[mid].at <= step) lo = mid; else hi = mid - 1;
    }
    return regions[lo].chord;
}

/** Regions overlapping [from, to), clipped to it. */
export function regionsIn(regions, from, to) {
    const out = [];
    for (const r of regions) {
        const a = Math.max(r.at, from), b = Math.min(r.at + r.len, to);
        if (b > a) out.push({ at: a, len: b - a, chord: r.chord });
    }
    return out;
}
