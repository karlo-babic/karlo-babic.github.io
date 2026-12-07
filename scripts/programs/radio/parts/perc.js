/**
 * Hand percussion: two or three voices, each on its own euclidean (or clave/bell)
 * pattern. Works alongside the kit or alone, for lighter or more "world" grooves.
 */
import { euclid } from '../meter.js';

const VOICES = ['shaker', 'clave', 'rim', 'conga', 'congaLow', 'bongo', 'cowbell'];

export default {
    name: 'perc',
    role: 'rhythm',
    gain: 0.6,
    sends: [0.25, 0.15],
    sound: 'kit',
    dynamics: [0.7, 1],

    compose(ctx) {
        const { rng, meter } = ctx;
        const steps = meter.steps;
        const voices = rng.shuffle(VOICES).slice(0, rng.int(2, 3));
        const special = {
            '4/4': [0, 3, 6, 10, 12],             // son clave
            '12/8': [0, 4, 8, 10, 14, 18, 20],     // standard bell pattern (in sixteenths)
            '6/8': [0, 4, 6, 8],
        }[meter.name];

        const lines = voices.map((voice, i) => {
            const r = rng.fork(voice);
            let pattern;
            if (voice === 'shaker') pattern = euclid(steps, Math.ceil(steps * r.float(0.5, 0.9)), 0);
            else if (special && i === 0 && r.chance(0.5)) pattern = [...Array(steps)].map((_, p) => (special.includes(p) ? 1 : 0));
            else pattern = euclid(steps, r.int(2, Math.ceil(steps / 2)), r.int(0, steps - 1));
            return { voice, pattern };
        });

        const events = [];
        for (const { section, level } of ctx.activeSections()) {
            for (const { bar0 } of ctx.bars(section)) {
                for (const { voice, pattern } of lines) {
                    if (voice === 'cowbell' && level < 0.6) continue;
                    for (let p = 0; p < steps; p++) {
                        if (!pattern[p]) continue;
                        const vel = (0.45 + 0.4 * meter.accent[p]) * ctx.loudness(level);
                        events.push({ at: bar0 + p, drum: voice, vel });
                    }
                }
            }
        }
        return { events, label: voices.join('+') };
    },
};
