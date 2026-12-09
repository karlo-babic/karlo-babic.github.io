/**
 * Hand percussion: two or three voices, each on its own euclidean pattern,
 * locked to the groove, answering it, or apart (texture.js). Works alongside
 * the kit or alone, for lighter or more "world" grooves. A voice's pattern
 * spans a bar, or a cycle against the bar (cross-rhythm), and is sparser or
 * denser with the section's layer.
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
    relations: { lock: 0.6, answer: 0.6, apart: 0.6 },

    compose(ctx) {
        const { rng, meter, style } = ctx;
        const voices = rng.shuffle(VOICES).slice(0, rng.int(2, 3));
        const lines = voices.map((voice, i) => {
            const r = rng.fork(voice);
            const frame = voice !== 'shaker' && i > 0 && r.chance(0.1 + 0.4 * style.complexity) ? pickCycle(r.fork('cycle'), meter) : meter;
            return { voice, frame };
        });
        /**
         * A line's pattern in a layer: a euclidean spread of hits, turned to
         * sit on the groove or between its hits as the relation says (a
         * shaker starts on the beat, a line in a cycle runs free).
         */
        const patternOf = ({ voice, frame }, layer, relation) => ctx.memo(voice, `${layer}.${relation}`, r => {
            const { steps } = frame;
            const [lo, hi] = FILL[layer][voice === 'shaker' ? 'shaker' : 'other'];
            const base = euclid(steps, Math.max(1, Math.round(steps * r.float(lo, hi))));
            const lean = voice === 'shaker' || frame !== meter ? null : ctx.lean(relation);
            if (!lean) return voice === 'shaker' ? base : euclid(steps, base.filter(Boolean).length, r.int(0, steps - 1));
            const turns = [...Array(steps).keys()].map(k => base.map((_, p) => base[(p + k) % steps]));
            const fit = pattern => pattern.reduce((sum, hit, p) => sum + (hit ? Math.log(lean(p)) : 0), 0);
            return r.weighted(turns.map(t => [t, Math.exp(2 * fit(t))]));
        });

        const events = [];
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            for (const line of lines) {
                const { voice, frame } = line;
                const pattern = patternOf(line, layer, relation);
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
