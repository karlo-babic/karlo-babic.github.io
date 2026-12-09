/**
 * Melodic lines as a grammar (grammar.js). Rhythm and pitch are derived
 * together, by cutting time down:
 *
 *   phrase   a stretch that arrives somewhere: a body that moves towards a
 *            goal note, then the goal itself (the cadence); or, if long, two
 *            phrases, the first arriving somewhere open;
 *   span     a stretch of time that starts on a note (its head) and leads
 *            to the note after it (its next): held as one note, cut into
 *            shorter spans, left silent, or recalled from a span of the same
 *            length heard before: echoed whole, rhymed (its rhythm with new
 *            notes) or answered (its first half, then something new);
 *   divide   how a span is cut: along the meter, in three, long-short,
 *            short-long, 3+3+2, or with the middle anticipated;
 *   tone     the note a new span starts on, from the one before it and
 *            towards where the line is going: the same note, a step, a
 *            neighbour, a skip, a chord tone, a leap, or the goal itself.
 *
 * So the rhythm always sits in the meter (every cut is one of its
 * divisions, or a named displacement of one), strong beats fall on chord
 * tones because the tone rule weighs them so, and the line hangs from a few
 * structural notes as melodies do. Recalling gives it motifs: a span echoed
 * at the same note is a repetition, at another one a sequence, a rhyme keeps
 * the rhythm and an answer the opening; spans of a section that returns,
 * and of other sections, recall it too, because a part keeps one memory for
 * the whole song.
 *
 * Pitches are degrees of the key's scale from the tonic nearest the part's
 * register (a line is portable: material that returns transposed plays the
 * same degrees); they stay inside the register by rule, so a line is never
 * folded and its contour never breaks. Rendering puts each note on the
 * chord sounding at it.
 */
import { mod, scaleStep, snap, clashes, placeAbove, transposePcs } from './theory.js';
import { derive } from './grammar.js';

const sign = x => Math.sign(x) || 1;

/** The degree nearest `deg` that is a chord tone at step `at`, searching outwards. */
function chordToneNear(env, deg, at) {
    for (let k = 0; k < 7; k++) {
        for (const d of [deg - k, deg + k]) if (d >= env.lo && d <= env.hi && env.chordTone(d, at)) return d;
    }
    return deg;
}

/** The first chord tone from `deg` (not counting it) in direction `dir`, within `reach` degrees, or null. */
function chordToneFrom(env, deg, dir, at, reach = 5) {
    for (let k = 1; k <= reach; k++) if (env.chordTone(deg + dir * k, at)) return deg + dir * k;
    return null;
}

/**
 * Divisions of a span: (len, at, env) -> part lengths, or null where the
 * division does not fit. Every part is a whole number of the line's unit.
 */
const DIVISIONS = {
    /** Along the meter: a bar into its pulse groups, longer spans into halves or bars, shorter into two or three. */
    even: (len, at, { bar, unit, meter }) => {
        if (len === bar && at % bar === 0) return meter.groups.slice();
        if (len > bar && len % bar === 0) return (len / bar) % 2 ? new Array(len / bar).fill(bar) : [len / 2, len / 2];
        const k = len / unit;
        if (k % 2 === 0) return [len / 2, len / 2];
        if (k % 3 === 0) return [len / 3, len / 3, len / 3];
        return [Math.ceil(k / 2) * unit, Math.floor(k / 2) * unit];
    },
    /** In three equal parts (a hemiola where the meter has two). */
    triple: (len, at, { unit }) => (len % (3 * unit) === 0 && len % 2 === 0 ? [len / 3, len / 3, len / 3] : null),
    /** Long-short: a dotted note and its tail. */
    dotted: (len, at, { unit }) => (len % (4 * unit) === 0 ? [(3 * len) / 4, len / 4] : null),
    /** Short-long: the snap. */
    snap: (len, at, { unit }) => (len % (4 * unit) === 0 ? [len / 4, (3 * len) / 4] : null),
    /** 3+3+2, the tresillo. */
    tresillo: (len, at, { unit }) => (len % (8 * unit) === 0 ? [(3 * len) / 8, (3 * len) / 8, len / 4] : null),
    /** Two halves, the second arriving early: a syncopation. */
    anticipate: (len, at, { unit }) => (len % (2 * unit) === 0 && len >= 4 * unit ? [len / 2 - unit, len / 2 + unit] : null),
};

/** Base weights of the divisions, before the groove and the song's lean. */
const DIVIDE = { even: 1, triple: 0.25, dotted: 0.3, snap: 0.12, tresillo: 0.3, anticipate: 0.5 };

/** Where each part of a division starts, relative to the span. */
const starts = parts => parts.map((_, i) => parts.slice(0, i).reduce((s, p) => s + p, 0));

/** How well a division's inner boundaries sit with the groove (env.lean). */
function grooveFit(parts, at, env) {
    if (!env.lean) return 1;
    return starts(parts).slice(1).reduce((f, s) => f * Math.sqrt(env.lean(at + s)), 1);
}

/**
 * Candidate notes for a new span: (a, env) -> a degree, or null. a: { from,
 * to (where the line is going), at, structural (a phrase's goal or start),
 * avoid (a degree not to land on) }.
 */
const TONES = {
    repeat:   { weight: 0.35, at: a => a.from },
    step:     { weight: 2,    at: a => a.from + sign(a.to - a.from) },
    neighbor: { weight: 0.5,  at: a => a.from - sign(a.to - a.from) },
    skip:     { weight: 0.4,  at: a => a.from + 2 * sign(a.to - a.from) },
    chord:    { weight: 0.5,  at: (a, env) => chordToneFrom(env, a.from, sign(a.to - a.from), a.at) },
    leap:     { weight: 0.25, at: (a, env) => chordToneFrom(env, a.from + 2 * sign(a.to - a.from), sign(a.to - a.from), a.at) },
    arrive:   { weight: 0.4,  at: a => (a.to === a.from ? null : a.to) }, // where it is already, it would be a repeat
};

/**
 * How well a degree fits where it lands: inside the range, a chord tone
 * where the beat (or the phrase) is strong, and near the aim (where a
 * straight path to the goal would be by now), so the line arrives.
 */
function toneFit(deg, a, env) {
    if (deg === null || deg < env.lo || deg > env.hi) return 0;
    const fit = env.chordTone(deg, a.at) ? 1 : a.structural ? 0.02 : env.strong(a.at) ? 0.2 : 0.7;
    const near = a.aim === undefined ? 1 : Math.exp(-Math.abs(deg - a.aim) / 2);
    return fit * near * (deg === a.avoid ? 0.1 : 1);
}

/** Spans of the same length heard before (oldest first) that `fits`; one starting late cannot start a phrase. */
const recalled = (d, a, fits = () => true) => d.recall(`span ${a.len}`).filter(s => (!a.first || s.notes[0].at === 0) && fits(s));

/** Whether recalled notes, played from this span's head, stay in the range. */
const inRange = (d, a, notes) => notes.every(n => a.head + n.deg >= d.env.lo && a.head + n.deg <= d.env.hi);

/** Whether a recalled span can be echoed here: inside the range, and in a cadence ending on its goal. */
const echoes = (d, a, s) => inRange(d, a, s.notes) && (!a.tail || a.head + s.notes[s.notes.length - 1].deg === a.next);

/** The notes starting a cadence's parts (a.tail), the last of them its goal; other spans' as they are. */
const arriving = (a, head) => (a.tail ? [...head.slice(0, -1), a.next] : head);

/** One of the recalled spans, the recent likelier. */
const recent = (d, list) => d.rng.weighted(list.map((s, i) => [s, i + 1]));

/** The weight of cutting a span anew, which the recalling rules are measured against. */
const newWeight = (a, d) => LINE.span.split.weight(a, d);

/** Where a span is halved for an answer (a whole number of units), or 0 if it is too short. */
const halfOf = (a, d) => {
    const h = Math.floor(a.len / 2 / d.env.unit) * d.env.unit;
    return h >= d.env.unit && a.len - h >= d.env.unit ? h : 0;
};

/** The notes of a recalled span that start before `h`, cut off there. */
const opening = (shape, h) => shape.notes.filter(n => n.at < h).map(n => ({ ...n, len: Math.min(n.len, h - n.at) }));

/** Remembers a span's notes (relative to its start and head) for later spans of its length; returns them. */
function keep(d, a, notes) {
    if (notes.length >= 2) d.remember(`span ${a.len}`, { notes: notes.map(n => ({ at: n.at - a.at, len: n.len, deg: n.deg - a.head })) });
    return notes;
}

/** The notes starting at steps `at` (ascending, within the span): its head first, then each towards where it goes. */
function heads(d, a, at) {
    const out = [];
    for (const t of at) {
        const from = out.length ? out[out.length - 1] : a.head;
        out.push(t === a.at ? a.head : d.expand('tone', { from, to: a.next, aim: a.head + ((a.next - a.head) * (t - a.at)) / a.len, at: t }));
    }
    return out;
}

const LINE = {
    phrase: {
        /** A body moving to the goal, and the goal held to the end (the cadence). */
        arrive: {
            weight: 1,
            expand(a, d) {
                const { bar, unit, meter } = d.env;
                const half = Math.max(unit, Math.floor(a.len / 2 / unit) * unit);
                const tail = a.len >= 2 * bar ? bar : a.len >= bar ? bar - meter.halfBar : half;
                if (a.len - tail < unit) return d.expand('span', { at: a.at, len: a.len, head: a.head, next: a.goal, first: true, tail: true });
                const body = a.len - tail;
                const goal = chordToneNear(d.env, a.goal, a.at + body);
                return [
                    ...d.expand('span', { at: a.at, len: body, head: a.head, next: goal, first: true }),
                    ...d.expand('span', { at: a.at + body, len: tail, head: goal, next: goal, first: true, tail: true }),
                ];
            },
        },
        /** Two phrases: the first arrives somewhere open, the second where this one goes. */
        pair: {
            weight: (a, d) => (a.len >= 2 * d.env.bar ? (a.len > d.env.phrase ? 20 : 0.3) : 0),
            expand(a, d) {
                const { bar } = d.env;
                const first = Math.ceil(a.len / bar / 2) * bar;
                const open = d.expand('tone', { from: a.head, to: a.goal, at: a.at + first - 1, structural: true, avoid: a.goal });
                const again = d.expand('tone', { from: a.head, to: a.goal, at: a.at + first, structural: true });
                return [
                    ...d.expand('phrase', { at: a.at, len: first, head: a.head, goal: open }),
                    ...d.expand('phrase', { at: a.at + first, len: a.len - first, head: again, goal: a.goal }),
                ];
            },
        },
    },

    span: {
        /** One note for the whole span (articulated as the line's legato; a cadence is held). Not a cadence still short of its goal. */
        hold: {
            weight: (a, d) => (a.tail && a.head !== a.next ? 0 : Math.min(1, (d.env.noteLen / a.len) ** 2)),
            expand: (a, d) => [{ at: a.at, len: a.tail ? a.len : Math.max(1, Math.round(a.len * d.env.legato)), deg: a.head }],
        },
        /** Cut into shorter spans, each starting on a note chosen towards where this span goes. A cadence rather holds. */
        split: {
            weight: (a, d) => (a.len >= 2 * d.env.unit ? (a.len / d.env.noteLen) ** 1.5 * (a.tail ? 0.3 : 1) : 0),
            expand(a, d) {
                const parts = d.expand('divide', a);
                const at = starts(parts).map(s => a.at + s);
                const head = arriving(a, heads(d, a, at));
                return keep(d, a, parts.flatMap((len, i) => d.expand('span', {
                    at: at[i], len, head: head[i], next: head[i + 1] ?? a.next, first: a.first && i === 0, tail: a.tail && i === parts.length - 1,
                })));
            },
        },
        /**
         * The rules that recall: a span of the same length heard before,
         * whole (echo: a repetition from the same note, a sequence from
         * another), only its rhythm with new notes (rhyme), or its first half
         * and then a new continuation (answer). They compete with cutting the
         * span anew; env.echo is how much likelier the old is than the new.
         */
        echo: {
            weight: (a, d) => (recalled(d, a, s => echoes(d, a, s)).length ? d.env.echo * newWeight(a, d) : 0),
            expand(a, d) {
                const shape = recent(d, recalled(d, a, s => echoes(d, a, s)));
                return shape.notes.map(n => ({ at: a.at + n.at, len: n.len, deg: a.head + n.deg }));
            },
        },
        rhyme: {
            weight: (a, d) => (recalled(d, a).length ? 0.6 * d.env.echo * newWeight(a, d) : 0),
            expand(a, d) {
                const shape = recent(d, recalled(d, a));
                const head = arriving(a, heads(d, a, shape.notes.map(n => a.at + n.at)));
                return keep(d, a, shape.notes.map((n, i) => ({ at: a.at + n.at, len: n.len, deg: head[i] })));
            },
        },
        answer: {
            weight: (a, d) => {
                const h = halfOf(a, d);
                return h && recalled(d, a, s => inRange(d, a, opening(s, h))).length ? 0.6 * d.env.echo * newWeight(a, d) : 0;
            },
            expand(a, d) {
                const h = halfOf(a, d);
                const first = opening(recent(d, recalled(d, a, s => inRange(d, a, opening(s, h)))), h)
                    .map(n => ({ at: a.at + n.at, len: n.len, deg: a.head + n.deg }));
                const from = first.length ? first[first.length - 1].deg : a.head;
                const head = d.expand('tone', { from, to: a.next, aim: (from + a.next) / 2, at: a.at + h });
                return keep(d, a, [...first, ...d.expand('span', { at: a.at + h, len: a.len - h, head, next: a.next, tail: a.tail })]);
            },
        },
        /** Silence: a breath. Never where a phrase starts, nor in place of a cadence's last note. */
        rest: {
            weight: a => (a.first || a.tail ? 0 : 0.05),
            expand: () => [],
        },
    },

    divide: Object.fromEntries(Object.entries(DIVISIONS).map(([name, cut]) => [name, {
        weight: (a, d) => {
            const parts = cut(a.len, a.at, d.env);
            return parts ? DIVIDE[name] * grooveFit(parts, a.at, d.env) : 0;
        },
        expand: (a, d) => cut(a.len, a.at, d.env),
    }])),

    tone: Object.fromEntries(Object.entries(TONES).map(([name, tone]) => [name, {
        weight: (a, d) => tone.weight * toneFit(tone.at(a, d.env), a, d.env),
        expand: (a, d) => tone.at(a, d.env),
    }])),
};

/**
 * The degrees of a section: the key's scale (as the section transposes it)
 * counted from the tonic nearest the middle of [lo, hi]. { pitch(deg) ->
 * MIDI, chordTone(deg, at), degreeOf(pc) (the degree nearest the tonic with
 * that pitch class, or null), lo, hi (the degrees inside the register) }.
 */
export function degrees(ctx, section, lo, hi) {
    const scale = transposePcs(ctx.song.key.scale.pcs, ctx.song.key.root + section.transpose);
    const anchor = placeAbove(scale[0], Math.round((lo + hi) / 2) - 6);
    const pitch = deg => scaleStep(anchor, deg, scale);
    let dlo = 0, dhi = 0;
    while (pitch(dlo - 1) >= lo + 1) dlo--;
    while (pitch(dhi + 1) <= hi - 1) dhi++;
    const degreeOf = pc => [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].find(deg => mod(pitch(deg), 12) === pc) ?? null;
    return { pitch, chordTone: (deg, at) => ctx.chordAt(at).pcs.includes(mod(pitch(deg), 12)), degreeOf, lo: dlo, hi: dhi };
}

/**
 * A derivation of lines in `section`, timed from its start (every `at` is
 * steps from there). opts: { lo, hi, density (notes per pulse), legato,
 * echo (how much likelier recalling is than cutting anew), lean (the
 * groove, or null), memory, tally, meter (the line's own bar, if not the
 * song's: a cycle against it) }.
 */
function derivation(rng, ctx, section, { lo, hi, density, legato, echo, lean, memory, tally, meter = ctx.meter }) {
    const space = degrees(ctx, section, lo, hi);
    const env = {
        ...space, meter, legato, echo, lean,
        chordTone: (deg, at) => space.chordTone(deg, section.start + at),
        noteLen: meter.pulse / density,
        unit: ctx.minLen > 1 || density < 0.9 ? 2 : 1,
        bar: meter.steps,
        phrase: ctx.song.phrase * meter.steps,
        strong: meter.isStrong,
    };
    return { d: derive(LINE, { rng, lean: ctx.song.style.lean, env, memory, tally }), env };
}

/** The best of a few derivations of `len` steps, by the critic. */
function bestOf(d, env, len, density, make) {
    return d.best(6, make, notes => critic(notes, env, (len / env.meter.pulse) * density));
}

/**
 * A line through a section: phrases from and back to the tonic. { notes:
 * [{ at (from the section's start), len, deg }] }. opts as derivation's.
 */
export function deriveLine(rng, ctx, section, opts) {
    const { d, env } = derivation(rng, ctx, section, opts);
    const len = section.end - section.start;
    return {
        notes: bestOf(d, env, len, opts.density, t => {
            const head = t.expand('tone', { from: 0, to: 0, at: 0, structural: true });
            return t.expand('phrase', { at: 0, len, head, goal: 0 });
        }),
    };
}

/**
 * A figure to repeat (a riff, an ostinato): one span of `len` steps that
 * leads back to its own first note, so it loops. It is derived over the
 * chord at the section's start. opts as derivation's.
 */
export function deriveFigure(rng, ctx, section, len, opts) {
    const { d, env } = derivation(rng, ctx, section, opts);
    return {
        len,
        notes: bestOf(d, env, len, opts.density, t => {
            const head = t.expand('tone', { from: 0, to: 0, at: 0, structural: true });
            return t.expand('span', { at: 0, len, head, next: head, first: true });
        }),
    };
}

/**
 * A line through given notes, as a bass walks through the chords' roots:
 * from each point to the next a span of the grammar, so it moves towards
 * the next one along the meter. points: [{ at (from the section's start),
 * deg }], the first at 0 and the last at the section's end (where the line
 * goes next; not played). opts as derivation's.
 */
export function deriveThrough(rng, ctx, section, points, opts) {
    const { d, env } = derivation(rng, ctx, section, opts);
    return {
        notes: bestOf(d, env, section.end - section.start, opts.density, t => points.slice(0, -1).flatMap((p, i) => {
            const next = points[i + 1];
            return t.expand('span', { at: p.at, len: next.at - p.at, head: p.deg, next: next.deg, first: true });
        })),
    };
}

/** A copy of a part's memory, for another part to recall its figures (so the two imitate each other) without adding to it. */
export const recalling = memory => new Map([...(memory ?? [])].map(([key, list]) => [key, list.slice()]));

/** How many spans a derivation's tally shows recalled, against those cut anew: 0 .. 1. */
export function recalledShare(tally) {
    const count = alt => tally.get(`span.${alt}`) ?? 0;
    const recalls = count('echo') + count('rhyme') + count('answer');
    return recalls / Math.max(1, recalls + count('split'));
}

/**
 * Higher for lines that sing: few wide or unresolved leaps, short runs of
 * one note and of two notes alternating, consonant strong beats, the
 * planned density, and onsets that keep to the groove as asked.
 */
function critic(notes, env, wanted) {
    if (notes.length < 2) return -100;
    let bad = 0, run = 1, swing = 0, dissonant = 0;
    notes.forEach((n, i) => {
        if (env.strong(n.at) && !env.chordTone(n.deg, n.at) && !resolves(n, notes[i + 1], env.chordTone)) dissonant++;
        if (!i) return;
        const move = n.deg - notes[i - 1].deg;
        const before = i > 1 ? notes[i - 1].deg - notes[i - 2].deg : 0;
        if (Math.abs(move) > 7) bad += 3;
        if (Math.abs(before) >= 4 && !(Math.sign(move) === -Math.sign(before) && Math.abs(move) <= 2)) bad += 1;
        run = move ? 1 : run + 1;
        if (run > 4) bad += 1;
        swing = move && i > 1 && n.deg === notes[i - 2].deg ? swing + 1 : 0;
        if (swing > 4) bad += 0.5;
    });
    // With the groove (env.lean): onsets where it wants them, on its hits for a locked line, between them for an answering one.
    const groove = env.lean ? notes.reduce((sum, n) => sum + Math.log(env.lean(n.at)), 0) / notes.length : 0;
    return -10 * bad / notes.length - 2 * dissonant / notes.length - 3 * Math.abs(Math.log(notes.length / wanted)) + groove;
}

/**
 * Whether a note off the chord resolves: the next note is a step away, on a
 * chord tone (an appoggiatura, a suspension). chordTone(deg, at).
 */
const resolves = (n, next, chordTone) => !!next && Math.abs(next.deg - n.deg) === 1 && chordTone(next.deg, next.at);

/**
 * A line as events in `section`, on the chords sounding there. Accented
 * dissonance that does not resolve moves to a chord tone: a note on a strong
 * beat that is not one, or a note held a pulse or longer that rubs a
 * semitone against one. Appoggiaturas, and short passing and neighbour
 * notes, stay, as they are what makes a line move.
 * Dynamics follow the line as players phrase it: strong beats and long
 * notes weigh more, and the line swells as it rises and eases as it falls.
 */
export function renderLine(ctx, section, line, { lo, hi, vel }) {
    const space = degrees(ctx, section, lo, hi);
    const { pitch } = space;
    const middle = (space.lo + space.hi) / 2, reach = Math.max(1, (space.hi - space.lo) / 2);
    const { meter } = ctx;
    const out = [];
    const chordTone = (deg, at) => space.chordTone(deg, section.start + at);
    line.notes.forEach((n, i) => {
        const at = section.start + n.at;
        if (at >= section.end) return;
        const chord = ctx.chordAt(at);
        const strong = meter.isStrong(at);
        let midi = pitch(n.deg);
        if (!chord.scale.includes(mod(midi, 12))) midi = snap(midi, chord.scale);
        const resolved = resolves(n, line.notes[i + 1], chordTone);
        if (!resolved && ((strong && !chord.pcs.includes(mod(midi, 12))) || (n.len >= meter.pulse && clashes(midi, chord)))) midi = snap(midi, chord.pcs);
        const weight = (strong ? 1 : 0.82) * (n.len >= meter.pulse ? 1.05 : 1) * (1 + 0.12 * (n.deg - middle) / reach);
        out.push({ at, len: Math.min(n.len, section.end - at), midi, vel: vel * weight });
    });
    return out;
}
