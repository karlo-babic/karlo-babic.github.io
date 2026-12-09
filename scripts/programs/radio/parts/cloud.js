/**
 * Cloud: soft notes scattered irregularly in time and over the register,
 * like rain or wind chimes. No grid and no pattern: the gaps between notes
 * are random (a Poisson process), shorter in louder sections and in the mid
 * layer (texture.js). Mostly chord tones, sometimes other notes of the
 * scale. It favours quiet sections.
 */
import { fold } from '../theory.js';

/** Notes per pulse at full level, in each layer. */
const RATE = { slow: [0.15, 0.6], mid: [0.6, 1.5] };

export default {
    name: 'cloud',
    role: 'color',
    calm: true,
    likely: s => 0.1 + 0.3 * s.space * (1 - s.repetition),
    gain: 0.2,
    sends: [0.6, 0.4],
    sound: 'bell',
    register: [60, 96],
    dynamics: [0.4, 0.75],
    leads: 0.5,
    layers: { slow: 1, mid: 0.6 },

    compose(ctx) {
        const { rng, song, meter } = ctx;
        const [lo, hi] = ctx.register;
        const place = rng.next();            // where in each layer's range the rate falls
        const colour = rng.float(0, 0.4);    // share of notes off the chord
        const length = rng.float(0.2, 1.5);  // seconds
        const sound = rng.chance(0.5) ? rng.pick(['pluck', 'keys']) : undefined;
        const events = [];
        const rates = new Set();
        for (const { section, level, layer } of ctx.activeSections()) {
            const r = rng.fork('section', section.index);
            const [slo, shi] = RATE[layer];
            const rate = slo + (shi - slo) * place;
            rates.add(Math.round(rate * 10) / 10);
            const gap = () => (-Math.log(1 - r.next()) * meter.pulse) / (rate * level); // in steps
            for (let at = section.start + gap(); at < section.end; at += gap()) {
                const chord = ctx.chordAt(Math.floor(at));
                const midi = fold(r.pick(r.chance(colour) ? chord.scale : chord.pcs) + 12 * r.int(5, 8), lo, hi);
                events.push({ at, len: (length * r.float(0.5, 1.5)) / song.stepDurAt(at), midi, vel: r.float(0.3, 1) * ctx.loudness(level) });
            }
        }
        return { events, sound, label: rates.size ? `${[...rates].join('/')}/pulse` : '' };
    },
};
