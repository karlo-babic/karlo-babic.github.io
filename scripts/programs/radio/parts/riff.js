/**
 * Riff / ostinato: a short, rhythmic, repeating figure. It either follows the
 * chords (re-anchored on each one) or holds fixed pitches with only clashing
 * notes adjusted, like a guitar riff or a minimalist pattern.
 */
import { mod } from '../theory.js';
import { makeMotif, realize } from '../melody.js';

export default {
    name: 'riff',
    role: 'color',
    gain: 0.3,
    sends: [0.2, 0.15],
    makesRoom: true,
    sound: 'pluck',
    register: [52, 76],
    dynamics: [0.55, 0.9],

    compose(ctx) {
        const { rng, meter, song } = ctx;
        const [lo, hi] = ctx.register;
        const bars = meter.steps >= 20 ? 1 : rng.pick([1, 1, 2]);
        const follow = rng.chance(0.6);
        const motif = makeMotif(rng, meter, bars, {
            density: rng.float(1.5, 3), syncopation: rng.float(0.3, 0.8), grid: ctx.fine ? 1 : 2,
            leap: 0.15, range: 0.6, legato: rng.float(0.4, 0.9),
        });
        const sound = rng.chance(0.5) ? rng.pick(['keys', 'lead', 'bass']) : undefined;
        const center = rng.int(lo + 4, hi - 6);

        const events = [];
        for (const { section, level } of ctx.activeSections()) {
            // Fixed riffs anchor on the tonic every time instead of on the current chord.
            const anchorPcs = follow ? null : [mod(song.key.root + section.transpose, 12)];
            for (const { b, bar0 } of ctx.bars(section)) {
                if (b % bars) continue;
                const notes = realize(motif, bar0, ctx, { center, lo, hi, vel: ctx.loudness(level), anchorPcs });
                events.push(...notes.filter(n => n.at < section.end));
            }
        }
        return { events, sound, label: follow ? 'follow' : 'fixed' };
    },
};
