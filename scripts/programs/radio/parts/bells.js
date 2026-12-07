/**
 * Bells: sparse, high chord tones that ring out (and catch the delay).
 */
import { fold } from '../theory.js';

export default {
    name: 'bells',
    role: 'color',
    gain: 0.22,
    sends: [0.6, 0.5],
    sound: 'bell',
    register: [74, 98],
    dynamics: [0.7, 1],

    compose(ctx) {
        const { rng, meter } = ctx;
        const [lo, hi] = ctx.register;
        const density = rng.float(0.5, 2); // notes per bar
        const spots = [...Array(meter.steps).keys()].filter(p => meter.accent[p] >= 0.4);
        const events = [];
        for (const { section, level } of ctx.activeSections()) {
            for (const { b, bar0 } of ctx.bars(section)) {
                const r = rng.fork(section.material, b % 4);
                const count = Math.floor(density + r.next());
                for (let k = 0; k < count; k++) {
                    const at = bar0 + r.pick(spots);
                    const chord = ctx.chordAt(at);
                    const midi = fold(r.pick(chord.pcs) + 12 * r.int(6, 8), lo, hi);
                    events.push({ at, len: meter.pulse * 2, midi, vel: r.float(0.4, 0.8) * ctx.loudness(level) });
                }
            }
        }
        return { events, label: `${Math.round(density * 10) / 10}/bar` };
    },
};
