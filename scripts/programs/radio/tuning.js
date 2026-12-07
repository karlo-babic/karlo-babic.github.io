/**
 * Tuning: how far each note sounds from equal temperament, in cents. The
 * score is written in twelve equal notes; the tuning bends them when they
 * are performed (perform.js), so the harmony and melody code never sees it.
 *
 * Interval tunings are fixed from the song's home note, as on a tuned
 * instrument: chords on other degrees get the tuning's rougher intervals,
 * which is part of its character.
 */
import { mod } from './theory.js';
import { bias } from './types.js';

const cents = ratio => 1200 * Math.log2(ratio);

/** A tuning given as the ratio of each of the twelve intervals above the home note. */
const ratios = list => () => (midi, root) => {
    const interval = mod(midi - root, 12);
    return cents(list[interval]) - 100 * interval;
};

/** A tuning built from a chain of equal fifths `fifth` cents wide, from five fifths below the home note to six above. */
const fifths = fifth => () => {
    const offsets = new Array(12);
    for (let k = -5; k <= 6; k++) {
        const interval = mod(7 * k, 12);
        offsets[interval] = mod(fifth * k, 1200) - 100 * interval;
    }
    return (midi, root) => offsets[mod(midi - root, 12)];
};

/**
 * Tunings: how likely each is for a song (times the song type's factor,
 * types.js 'tuning'), and make(rng) -> (midi, root) -> cents.
 */
const TUNINGS = {
    /** Twelve equal semitones. */
    equal: { weight: 1, make: () => () => 0 },
    /** Pure thirds and fifths (5-limit just intonation): still, glassy chords. */
    just: { weight: 0.6, make: ratios([1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8]) },
    /** Pure sevenths and minor thirds (7-limit): a bluesy, beatless darkness. */
    septimal: { weight: s => 0.1 + 0.3 * s.exotic, make: ratios([1, 15 / 14, 8 / 7, 7 / 6, 5 / 4, 4 / 3, 7 / 5, 3 / 2, 14 / 9, 5 / 3, 7 / 4, 15 / 8]) },
    /** Pure fifths (Pythagorean): bright, wide thirds, as in medieval music. */
    pythagorean: { weight: 0.4, make: fifths(cents(3 / 2)) },
    /** Fifths narrowed so the thirds are pure (quarter-comma meantone), as on early keyboards. */
    meantone: { weight: 0.3, make: fifths(cents(3 / 2) - 5.38) },
    /** Octaves a little wide, more so far from the middle, as on a piano. */
    stretched: { weight: 0.4, make: rng => { const perOctave = rng.float(2, 8); return midi => (perOctave * (midi - 60)) / 12; } },
    /** Every note of the scale pulled its own way, as on an instrument tuned by ear to no system. */
    warped: { weight: s => 0.6 * s.exotic, make: rng => { const offsets = Array.from({ length: 12 }, () => rng.float(-45, 45)); return (midi, root) => offsets[mod(midi - root, 12)]; } },
    /** Slightly out of tune, as on an old instrument. */
    worn: { weight: s => 0.3 * s.grit, make: rng => { const offsets = Array.from({ length: 12 }, () => rng.float(-12, 12)); return (midi, root) => offsets[mod(midi - root, 12)]; } },
};

/** { name, tune(midi) -> the sounding pitch as fractional MIDI }. */
export function pickTuning(rng, song) {
    const name = rng.choose(TUNINGS, song.style, bias(song.style, 'tuning'));
    const offset = TUNINGS[name].make(rng.fork(name));
    return { name, tune: midi => midi + offset(midi, song.key.root) / 100 };
}
