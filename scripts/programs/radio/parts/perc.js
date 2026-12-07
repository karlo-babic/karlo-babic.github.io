/**
 * Hand percussion: two or three voices, each on its own euclidean (or clave/bell)
 * pattern. Works alongside the kit or alone, for lighter or more "world" grooves.
 * A voice's pattern spans a bar, or a cycle against the bar (cross-rhythm),
 * and is sparser or denser with the section's layer (texture.js).
 */
import { euclid, pickCycle } from '../meter.js';

const VOICES = ['shaker', 'clave', 'rim', 'conga', 'congaLow', 'bongo', 'cowbell'];

/** Share of a pattern's steps struck, in each layer: [lo, hi] for the shaker and for the other voices. */
const FILL = {
    slow: { shaker: [0.2, 0.3], other: [0.1, 0.25] },
    mid:  { shaker: [0.4, 0.55], other: [0.2, 0.5] },
    fast: { shaker: [0.6, 0.9], other: [0.4, 0.7] },
};

export default {
    name: 'perc',
    role: 'rhythm',
    likely: (s, has) => (has('drums') ? 0.2 : 0.4),
    gain: 0.6,
    sends: [0.25, 0.15],
    sound: 'kit',
    dynamics: [0.7, 1],
    leads: 0.4,
    layers: { slow: 0.3, mid: 1, fast: 0.6 },

    compose(ctx) {
        const { rng, meter, style } = ctx;
        const voices = rng.shuffle(VOICES).slice(0, rng.int(2, 3));
        const special = {
            '4/4': [0, 3, 6, 10, 12],             // son clave
            '12/8': [0, 4, 8, 10, 14, 18, 20],     // standard bell pattern (in sixteenths)
            '6/8': [0, 4, 6, 8],
        }[meter.name];

        const lines = voices.map((voice, i) => {
            const r = rng.fork(voice);
            const frame = voice !== 'shaker' && i > 0 && r.chance(0.1 + 0.4 * style.complexity) ? pickCycle(r.fork('cycle'), meter) : meter;
            const clave = special && i === 0 && r.chance(0.5);
            return { voice, frame, clave };
        });
        /** A line's pattern in a layer: the clave or bell pattern as it is, or a euclidean one. */
        const patternOf = ({ voice, frame, clave }, layer) => ctx.memo(voice, layer, r => {
            const { steps } = frame;
            if (clave && layer === 'mid') return [...Array(steps)].map((_, p) => (special.includes(p) ? 1 : 0));
            const [lo, hi] = FILL[layer][voice === 'shaker' ? 'shaker' : 'other'];
            const count = Math.max(1, Math.round(steps * r.float(lo, hi)));
            return euclid(steps, count, voice === 'shaker' ? 0 : r.int(0, steps - 1));
        });

        const events = [];
        for (const { section, level, layer } of ctx.activeSections()) {
            for (const line of lines) {
                const { voice, frame } = line;
                const pattern = patternOf(line, layer);
                if (voice === 'cowbell' && level < 0.6) continue;
                for (let at = section.start; at < section.end; at++) {
                    const p = (at - section.start) % frame.steps;
                    if (pattern[p]) events.push({ at, drum: voice, vel: (0.45 + 0.4 * frame.accent[p]) * ctx.loudness(level) });
                }
            }
        }
        const crossed = lines.filter(l => l.frame !== meter).map(l => `${l.voice} in ${l.frame.name}`);
        return { events, label: [voices.join('+'), ...crossed].join(', ') };
    },
};
