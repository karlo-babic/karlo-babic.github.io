/**
 * Timing: how the score's steps become seconds. Two warps:
 *
 *   swing:  inside each pair of swing units, the first stretches and the
 *           second shrinks;
 *   tempo:  the tempo over the song, a product of changes (below), or steady.
 *
 * The tempo is integrated step by step and scaled so that the song still
 * fills its duration: a slower ending makes the rest a little faster.
 */
import { mod, clamp } from './theory.js';
import { bias } from './types.js';
import { ENDINGS } from './cuts.js';

/**
 * Tempo changes: how likely each is for a song (times the song type's
 * factor, at most certain), and the relative tempo it gives each step
 * (1 = the nominal tempo).
 */
const CHANGES = {
    /** Slowing over the last bar or two into the final chord. */
    ritardando: {
        likely: song => (ENDINGS[song.ending].fade ? 0 : 0.15 + 0.45 * song.style.feel),
        make: (rng, song) => {
            const low = rng.float(0.6, 0.85);
            const end = song.steps - song.meter.steps;
            const start = end - rng.int(1, 2) * song.meter.steps;
            return step => 1 - (1 - low) * clamp((step - start) / (end - start), 0, 1);
        },
    },
    /** Pressing on into each phrase and easing at its end, as players do without a drummer. */
    rubato: {
        likely: song => (song.parts.some(p => p.role === 'rhythm') ? 0 : 0.2 + 0.6 * song.style.feel),
        make: (rng, song) => {
            const depth = rng.float(0.05, 0.15);
            const phrase = song.phrase * song.meter.steps;
            return step => 1 + depth * Math.sin((2 * Math.PI * mod(step, phrase)) / phrase);
        },
    },
    /** Free time: the tempo wanders widely from bar to bar, so no steady pulse is felt. */
    drift: {
        likely: song => (song.parts.some(p => p.role === 'rhythm') ? 0 : 0.05 * song.style.feel),
        make: (rng, song) => {
            const span = rng.pick([1, 2]) * song.meter.steps;
            const depth = rng.float(0.25, 0.5);
            const knots = Array.from({ length: Math.ceil(song.steps / span) + 2 }, () => Math.pow(2, rng.float(-depth, depth)));
            return step => {
                const x = step / span, i = Math.floor(x), k = (1 - Math.cos(Math.PI * (x - i))) / 2; // smooth between knots
                return knots[i] * (1 - k) + knots[i + 1] * k;
            };
        },
    },
    /** A band gradually rushing over the song. */
    accelerando: {
        likely: song => 0.3 * song.style.energy * song.style.feel,
        make: (rng, song) => {
            const gain = rng.float(0.02, 0.06);
            return step => 1 + (gain * step) / song.steps;
        },
    },
};

/** { time(step) -> seconds, stepAt(seconds) -> step (swing ignored), tempo: names of the changes } */
export function timing(rng, song) {
    const { steps, duration, swing, swingUnit } = song;
    const factors = bias(song.style, 'tempo');
    const tempo = Object.keys(CHANGES).filter(name => rng.chance(Math.min(1, CHANGES[name].likely(song) * (factors[name] ?? 1))));
    const rates = tempo.map(name => CHANGES[name].make(rng.fork(name), song));
    const rate = step => rates.reduce((r, f) => r * f(step), 1);

    // Seconds at each whole step, scaled to fill the duration.
    const at = [0];
    for (let i = 0; i < steps; i++) at.push(at[i] + 1 / rate(i + 0.5));
    const scale = duration / at[steps];
    for (let i = 0; i <= steps; i++) at[i] *= scale;

    /** Between whole steps (and past the end) time runs at the nearest step's pace. */
    const straight = step => {
        const i = clamp(Math.floor(step), 0, steps - 1);
        return at[i] + (step - i) * (at[i + 1] - at[i]);
    };
    const swung = step => {
        if (!swing) return step;
        const x = mod(step, 2 * swingUnit);
        const warped = x < swingUnit ? x * (1 + swing) : swingUnit * (1 + swing) + (x - swingUnit) * (1 - swing);
        return step - x + warped;
    };
    const stepAt = seconds => {
        let lo = 0, hi = steps;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (at[mid] <= seconds) lo = mid; else hi = mid;
        }
        return lo + clamp((seconds - at[lo]) / (at[lo + 1] - at[lo]), 0, 1);
    };
    return { time: step => straight(swung(step)), stepAt, tempo };
}
