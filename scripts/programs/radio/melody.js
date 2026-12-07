/**
 * Melodic material: motifs, their development, and fitting them to harmony.
 *
 * A motif is { bars, notes: [{ at, len, deg, strong }] }: a rhythm plus a
 * contour in scale degrees relative to an anchor. It holds no absolute
 * pitches, so the same motif can be replayed over any chord: realize() maps
 * degrees through the chord's scale and puts strong-beat notes on chord tones.
 */
import { snap, scaleStep, fold, clashes } from './theory.js';

const SHAPES = {
    arch: x => 4 * x * (1 - x),
    valley: x => -4 * x * (1 - x),
    rise: x => x,
    fall: x => -x,
    wave: x => 6 * x * (1 - x) * (1 - 2 * x),
};

/**
 * Onsets over `bars` bars. density: notes per pulse. syncopation: 0 favours
 * strong beats, 1 favours off-beats. grid: smallest spacing in steps.
 */
export function makeRhythm(rng, meter, bars, { density = 1, syncopation = 0.3, grid = 1, legato = 0.9 } = {}) {
    const total = meter.steps * bars;
    const slots = [];
    for (let at = 0; at < total; at += grid) slots.push(at);
    const weight = at => {
        const a = meter.accent[at % meter.steps];
        return (1 - syncopation) * a + syncopation * (1.05 - a) * 0.7 + 0.05;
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

/** A motif: rhythm plus a contour that mostly steps, follows a shape, and fills in after leaps. */
export function makeMotif(rng, meter, bars, opts = {}) {
    const notes = makeRhythm(rng, meter, bars, opts);
    const shape = SHAPES[rng.pick(Object.keys(SHAPES))];
    const span = rng.int(2, 5) * (opts.range ?? 1);
    const leap = opts.leap ?? 0.3;
    let deg = 0;
    let last = 0;
    notes.forEach((note, i) => {
        if (i > 0) {
            let move;
            if (Math.abs(last) >= 3) {
                move = -Math.sign(last) * rng.int(1, 2); // gap fill
            } else {
                const target = span * shape(i / (notes.length - 1));
                const size = rng.weighted([[0, 0.12], [1, 0.5], [2, 0.25], [3, 0.25 * leap], [4, 0.2 * leap], [5, 0.1 * leap], [7, 0.05 * leap]]);
                const toward = Math.sign(target - deg) || rng.pick([-1, 1]);
                move = size * (rng.chance(0.75) ? toward : -toward);
            }
            deg += move;
            last = move;
        }
        note.deg = deg;
        note.strong = meter.accent[note.at % meter.steps] >= 0.65;
    });
    return { bars, notes };
}

/** A related motif: transposed, inverted, re-ended, or rhythmically altered. */
export function vary(rng, motif, amount = 0.5) {
    let notes = motif.notes.map(n => ({ ...n }));
    const ops = rng.chance(amount) ? 2 : 1;
    for (let k = 0; k < ops; k++) {
        const op = rng.weighted([['shift', 1], ['invert', 0.4], ['tail', 1], ['split', 0.7], ['merge', 0.6], ['thin', 0.4]]);
        if (op === 'shift') {
            const by = rng.pick([-2, -1, 1, 2]);
            notes.forEach(n => { n.deg += by; });
        } else if (op === 'invert') {
            const pivot = notes[0].deg;
            notes.forEach(n => { n.deg = 2 * pivot - n.deg; });
        } else if (op === 'tail') {
            const from = Math.max(1, Math.floor((notes.length * 2) / 3));
            for (let i = from; i < notes.length; i++) notes[i].deg = notes[i - 1].deg + rng.int(-2, 2);
        } else if (op === 'split') {
            const i = notes.findIndex(n => n.len >= 2 && rng.chance(0.5));
            if (i >= 0) {
                const n = notes[i];
                const half = Math.floor(n.len / 2);
                notes.splice(i + 1, 0, { at: n.at + half, len: n.len - half, deg: n.deg + rng.pick([-1, 1]), strong: false });
                n.len = half;
            }
        } else if (op === 'merge' && notes.length > 2) {
            const i = rng.int(1, notes.length - 1);
            notes[i - 1].len = notes[i].at + notes[i].len - notes[i - 1].at;
            notes.splice(i, 1);
        } else if (op === 'thin' && notes.length > 2) {
            notes = notes.filter((n, i) => i === 0 || n.strong || !rng.chance(0.35));
        }
    }
    return { bars: motif.bars, notes };
}

/**
 * Pitched events for a motif starting at step `at0`. The anchor is the chord
 * tone nearest `center` (or the nearest of `anchorPcs`); cadence 'home' ends
 * on the chord root, 'open' on another chord tone.
 */
export function realize(motif, at0, ctx, { center, lo, hi, vel = 0.8, cadence = null, shift = 0, anchorPcs = null }) {
    const anchor = snap(Math.round(center), anchorPcs ?? ctx.chordAt(at0).pcs);
    const out = motif.notes.map(n => {
        const at = at0 + n.at;
        const chord = ctx.chordAt(at);
        let midi = scaleStep(anchor, n.deg + shift, chord.scale);
        if (n.strong || clashes(midi, chord)) midi = snap(midi, chord.pcs);
        return { at, len: n.len, midi: fold(midi, lo, hi), vel: vel * (n.strong ? 1 : 0.82) };
    });
    if (cadence && out.length) {
        const last = out[out.length - 1];
        const chord = ctx.chordAt(last.at);
        const goal = cadence === 'home' ? [chord.root] : chord.pcs.filter(p => p !== chord.root);
        last.midi = fold(snap(last.midi, goal.length ? goal : chord.pcs), lo, hi);
    }
    return out;
}

const PLANS = {
    1: ['a'],
    2: ['ab', "aa'", 'a-', 'ab'],
    3: ['aab', 'abc', "aba'"],
    4: ["aa'bc", 'abac', 'aaab', "abab'", "a-a'-", "aa'a''b", 'abcb'],
};

/**
 * Which motif goes in each segment of a phrase: [{ motif, variant, rest }].
 * Sentences (a a' b c), periods (a b a c), call-and-response (a - a' -), ...
 */
export function phrasePlan(rng, segments) {
    if (segments > 4) {
        const head = phrasePlan(rng, 4);
        const tail = phrasePlan(rng, segments - 4);
        return [...head, ...tail];
    }
    const out = [];
    for (const ch of rng.pick(PLANS[segments])) {
        if (ch === "'") out[out.length - 1].variant++;
        else out.push({ motif: ch, variant: 0, rest: ch === '-' });
    }
    return out;
}
