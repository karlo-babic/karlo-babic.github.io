/**
 * Motifs (short figures for riffs), rhythms, and fitting motifs to harmony.
 *
 * A motif is { bars, notes: [{ at, len, deg, strong }] }: a rhythm plus a
 * contour in scale degrees relative to an anchor. It holds no absolute
 * pitches, so the same motif can be replayed over any chord: realize() maps
 * degrees through the chord's scale and puts strong-beat notes on chord tones.
 */
import { snap, scaleStep, fold, clashes } from './theory.js';

/** Contour shapes over a motif (x from 0 to 1), in units of its span. */
const SHAPES = {
    arch: x => 4 * x * (1 - x),
    valley: x => -4 * x * (1 - x),
    rise: x => x,
    fall: x => -x,
    wave: x => 6 * x * (1 - x) * (1 - 2 * x),
    late: x => Math.sin(Math.PI * x * x), // climbs, peaks near the end, falls back
    hover: () => 0,                       // circles one note
    zigzag: x => 0.5 * Math.sin(4 * Math.PI * x),
};

/**
 * Onsets over `bars` bars. density: notes per pulse. syncopation: 0 favours
 * strong beats, 1 favours off-beats. grid: smallest spacing in steps. lean:
 * a further weight per step (the groove, ctx.lean), or null.
 */
export function makeRhythm(rng, meter, bars, { density = 1, syncopation = 0.3, grid = 1, legato = 0.9, lean = null } = {}) {
    const total = meter.steps * bars;
    const slots = [];
    for (let at = 0; at < total; at += grid) slots.push(at);
    const weight = at => {
        const a = meter.accent[at % meter.steps];
        return ((1 - syncopation) * a + syncopation * (1.05 - a) * 0.7 + 0.05) * (lean ? lean(at) : 1);
    };
    const mean = slots.reduce((sum, at) => sum + weight(at), 0) / slots.length;
    const perSlot = (density * meter.groups.length * bars) / slots.length;
    let onsets = slots.filter(at => rng.chance(Math.min(0.95, (perSlot * weight(at)) / mean)));
    if (onsets[0] !== 0 && rng.chance(1 - syncopation * 0.6)) onsets.unshift(0);
    if (onsets.length < 2) {
        onsets = [...new Set([0, ...onsets, meter.starts[Math.min(1, meter.starts.length - 1)]])].sort((a, b) => a - b);
    }
    return onsets.map((at, i) => {
        const gap = (i + 1 < onsets.length ? onsets[i + 1] : total) - at;
        return { at, len: Math.max(1, Math.min(gap, Math.round(gap * legato))) };
    });
}

/**
 * A motif: a rhythm (makeRhythm's options) plus a contour. Further options:
 *   range:              reach of the contour's shape (a multiple of a few scale steps)
 *   repeat, skip, leap: how often a move repeats the note, skips a degree or
 *                       leaps, against plain steps (weight 0.5)
 */
export function makeMotif(rng, meter, bars, opts = {}) {
    const rhythm = makeRhythm(rng, meter, bars, opts);
    const notes = contour(rng, rhythm.length ? rhythm : [{ at: 0, len: meter.steps * bars }], opts);
    for (const n of notes) n.strong = meter.accent[n.at % meter.steps] >= 0.65;
    return { bars, notes };
}

/** Degrees for `notes`: mostly towards a random shape, filling in after leaps. */
function contour(rng, notes, { range = 1, repeat = 0.12, skip = 0.25, leap = 0.3 }) {
    const shape = SHAPES[rng.pick(Object.keys(SHAPES))];
    const span = rng.int(2, 5) * range;
    const sizes = [[0, repeat], [1, 0.5], [2, skip], [3, 0.25 * leap], [4, 0.2 * leap], [5, 0.1 * leap], [7, 0.05 * leap]];
    let deg = 0;
    let last = 0;
    return notes.map((note, i) => {
        if (i > 0) {
            let move;
            if (Math.abs(last) >= 3) {
                move = -Math.sign(last) * rng.int(1, 2); // gap fill
            } else {
                const target = span * shape(i / (notes.length - 1));
                const size = rng.weighted(sizes);
                const toward = Math.sign(target - deg) || rng.pick([-1, 1]);
                move = size * (rng.chance(0.75) ? toward : -toward);
            }
            deg += move;
            last = move;
        }
        return { ...note, deg };
    });
}

/**
 * Pitched events for a motif starting at step `at0`. The anchor is the chord
 * tone nearest `center` (or the nearest of `anchorPcs`).
 */
export function realize(motif, at0, ctx, { center, lo, hi, vel = 0.8, anchorPcs = null }) {
    const anchor = snap(Math.round(center), anchorPcs ?? ctx.chordAt(at0).pcs);
    return motif.notes.map(n => {
        const at = at0 + n.at;
        const chord = ctx.chordAt(at);
        let midi = scaleStep(anchor, n.deg, chord.scale);
        if (n.strong || clashes(midi, chord)) midi = snap(midi, chord.pcs);
        return { at, len: n.len, midi: fold(midi, lo, hi), vel: vel * (n.strong ? 1 : 0.82) };
    });
}
