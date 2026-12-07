/**
 * Pitch and harmony primitives shared by every module.
 * Pitches are MIDI numbers; pitch classes (pc) are 0-11.
 *
 * A chord is { root, bass, tones, pcs, scale }:
 *   tones: semitones above the root (ascending, may exceed 12)
 *   pcs:   the chord's pitch classes
 *   scale: the pitch classes melodies may use over it (sorted)
 */

export const mod = (n, m) => ((n % m) + m) % m;
export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const midiToFreq = midi => 440 * Math.pow(2, (midi - 69) / 12);
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Semitones between two pitch classes, the short way round (0-6). */
export const pcDistance = (a, b) => Math.min(mod(a - b, 12), mod(b - a, 12));

export const transposePcs = (pcs, by) => pcs.map(p => mod(p + by, 12)).sort((a, b) => a - b);

/*
 * A scale (pitch classes above its root, sorted, starting at 0) is a mode of
 * a chain of fifths (pentatonic, hexatonic or diatonic) with some notes moved
 * by a semitone. Unaltered, these are the familiar modes; one or two moves
 * give harmonic minor, phrygian dominant, blues, in sen, hirajoshi...; more
 * give scales with no name.
 */

/** No gap wider than a major third, never three semitones in a row. */
function playable(pcs) {
    const n = pcs.length;
    const gaps = pcs.map((p, i) => (pcs[i + 1] ?? 12) - p);
    return gaps.every(g => g >= 1 && g <= 4) && !gaps.some((g, i) => g === 1 && gaps[(i + 1) % n] === 1 && gaps[(i + 2) % n] === 1);
}

/** `pcs` with one note (never the root) moved a semitone, or null if that makes it unplayable. */
export function alterScale(rng, pcs) {
    const note = rng.pick(pcs.slice(1));
    const next = pcs.map(p => (p === note ? p + rng.pick([-1, 1]) : p));
    return playable(next) ? next : null;
}

export function makeScale(rng, alterations) {
    const chain = Array.from({ length: rng.int(5, 7) }, (_, i) => mod(i * 7, 12));
    let pcs = transposePcs(chain, -rng.pick(chain));
    for (let done = 0, tries = 0; done < alterations && tries < 30; tries++) {
        const next = alterScale(rng, pcs);
        if (next) { pcs = next; done++; }
    }
    return pcs;
}

/**
 * How each degree colours a scale: major/raised degrees brighten, minor/lowered
 * ones darken. The tritone is a bright #4 beside a perfect fifth, a dark b5 without one.
 */
const COLOUR = [0, -1, 0.3, -1, 1, 0, null, 0, -0.6, 0.6, -0.3, 0.3];

/** Dark (-1) to bright (+1): lydian ~0.9, major ~0.7, dorian ~-0.1, phrygian ~-1. */
export function brightness(pcs) {
    const sum = pcs.reduce((s, pc) => s + (pc === 6 ? (pcs.includes(7) ? 0.5 : -0.8) : COLOUR[pc]), 0);
    return clamp(sum / 3, -1, 1);
}

/** Display names for scales that have one (only used for describing songs). */
const NAMES = {
    '0,2,4,5,7,9,11': 'major', '0,2,3,5,7,8,10': 'minor', '0,2,3,5,7,9,10': 'dorian',
    '0,2,4,5,7,9,10': 'mixolydian', '0,2,4,6,7,9,11': 'lydian', '0,1,3,5,7,8,10': 'phrygian',
    '0,1,3,5,6,8,10': 'locrian', '0,2,3,5,7,8,11': 'harmonic minor', '0,2,3,5,7,9,11': 'melodic minor',
    '0,1,4,5,7,8,10': 'phrygian dominant', '0,1,4,5,7,8,11': 'double harmonic', '0,2,3,6,7,8,11': 'hungarian minor',
    '0,2,4,6,7,9,10': 'lydian dominant', '0,2,4,7,9': 'major pentatonic', '0,3,5,7,10': 'minor pentatonic',
    '0,2,5,7,10': 'suspended', '0,3,5,6,7,10': 'blues', '0,2,3,7,8': 'hirajoshi', '0,1,5,7,10': 'in sen',
    '0,1,3,7,8': 'pelog', '0,2,4,6,8,10': 'whole tone',
};
const nameOf = pcs => NAMES[pcs.join()] ?? `scale ${pcs.map((p, i) => (pcs[i + 1] ?? 12) - p).join('')}`;

/**
 * The key: a root and a scale. How far the scale strays from the familiar
 * modes follows the style's exotic axis: no altered notes below about 0.4,
 * then one, two, three. Of a few candidates, the one nearest the mood is favoured.
 */
export function pickKey(rng, style) {
    const alterations = () => Math.max(0, Math.floor((style.exotic - 0.4 + rng.float(-0.05, 0.05)) / 0.2) + 1);
    const candidates = Array.from({ length: 6 }, () => makeScale(rng, alterations()));
    const pcs = rng.weighted(candidates.map(c => [c, (1 - Math.abs(brightness(c) - style.mood) / 2) ** 4]));
    const root = rng.int(0, 11);
    return { root, scale: { name: nameOf(pcs), pcs }, pcs: transposePcs(pcs, root) };
}

/** The nearest pitch whose class is in `pcs` (ties resolve downwards). */
export function snap(midi, pcs) {
    for (let d = 0; d < 12; d++) {
        if (pcs.includes(mod(midi - d, 12))) return midi - d;
        if (pcs.includes(mod(midi + d, 12))) return midi + d;
    }
    return midi;
}

/** Move `steps` scale degrees from `midi` (snapped into the scale first). */
export function scaleStep(midi, steps, scale) {
    const m = snap(midi, scale);
    const n = scale.length;
    const idx = scale.indexOf(mod(m, 12)) + steps;
    return scale[mod(idx, n)] + 12 * (Math.floor(m / 12) + Math.floor(idx / n));
}

/** Shift by octaves into [lo, hi]. */
export function fold(midi, lo, hi) {
    while (midi < lo) midi += 12;
    while (midi > hi) midi -= 12;
    return midi;
}

/** The lowest pitch of class `pc` at or above `lo`. */
export const placeAbove = (pc, lo) => lo + mod(pc - lo, 12);

/** True when a non-chord pitch rubs a semitone against a chord tone. */
export function clashes(midi, chord) {
    const pc = mod(midi, 12);
    return !chord.pcs.includes(pc) && chord.pcs.some(c => mod(pc - c, 12) === 1 || mod(c - pc, 12) === 1);
}

export function makeChord(root, tones, scale, bass = root) {
    return { root, bass, tones, pcs: [...new Set(tones.map(t => mod(root + t, 12)))], scale };
}

export function transposeChord(chord, by) {
    if (!by) return chord;
    return {
        ...chord,
        root: mod(chord.root + by, 12),
        bass: mod(chord.bass + by, 12),
        pcs: chord.pcs.map(p => mod(p + by, 12)),
        scale: transposePcs(chord.scale, by),
    };
}

/** 1 for chords with a perfect fifth, lower for diminished/augmented or clustered ones. */
export function consonance(chord) {
    const t = chord.tones.slice(0, 3).map(x => mod(x, 12));
    let score = t.includes(7) ? 1 : (t.includes(6) || t.includes(8)) ? 0.3 : 0.7;
    for (let i = 0; i < t.length; i++) {
        for (let j = i + 1; j < t.length; j++) {
            const d = mod(t[i] - t[j], 12);
            if (d === 1 || d === 11) score *= 0.5;
        }
    }
    return score;
}

/**
 * Close-position voicing of `count` chord tones within [lo, hi], choosing the
 * inversion that moves least from `prev` (smooth voice leading).
 * Tones are prioritised root, third, seventh, fifth, ninth.
 */
export function voiceChord(chord, { lo, hi, count = 3, prev = null }) {
    const order = [0, 1, 3, 2, 4, 5].filter(i => i < chord.tones.length);
    const pcs = [...new Set(order.slice(0, count).map(i => mod(chord.root + chord.tones[i], 12)))];
    const mid = (lo + hi) / 2;
    const target = prev ? prev.reduce((a, b) => a + b, 0) / prev.length : mid;
    let best = null;
    let bestScore = Infinity;
    for (let r = 0; r < pcs.length; r++) {
        const rotated = [...pcs.slice(r), ...pcs.slice(0, r)];
        for (let first = placeAbove(rotated[0], lo); first <= hi; first += 12) {
            const notes = [first];
            for (const pc of rotated.slice(1)) {
                const below = notes[notes.length - 1];
                notes.push(below + (mod(pc - below, 12) || 12));
            }
            if (count > pcs.length) notes.push(notes[0] + 12);
            if (notes[notes.length - 1] > hi) continue;
            const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
            const motion = prev && prev.length === notes.length
                ? notes.reduce((sum, n, i) => sum + Math.abs(n - prev[i]), 0)
                : Math.abs(mean - target) * notes.length;
            const score = motion + 0.3 * Math.abs(mean - mid);
            if (score < bestScore) { bestScore = score; best = notes; }
        }
    }
    return best ?? [placeAbove(chord.root, lo)];
}
