/**
 * Cloud: soft notes scattered irregularly in time and over the register,
 * like rain or wind chimes. No grid and no pattern: the gaps between notes
 * are random (a Poisson process), shorter in louder sections. Mostly chord
 * tones, sometimes other notes of the scale. It favours quiet sections.
 */
import { fold } from '../theory.js';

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

    compose(ctx) {
        const { rng, song } = ctx;
        const [lo, hi] = ctx.register;
        const rate = rng.float(0.5, 3);      // notes per second at full level
        const colour = rng.float(0, 0.4);    // share of notes off the chord
        const length = rng.float(0.2, 1.5);  // seconds
        const sound = rng.chance(0.5) ? rng.pick(['pluck', 'keys']) : undefined;
        const events = [];
        for (const { section, level } of ctx.activeSections()) {
            const r = rng.fork('section', section.index);
            const gap = () => -Math.log(1 - r.next()) / (rate * level * song.stepDur); // in steps
            for (let at = section.start + gap(); at < section.end; at += gap()) {
                const chord = ctx.chordAt(Math.floor(at));
                const midi = fold(r.pick(r.chance(colour) ? chord.scale : chord.pcs) + 12 * r.int(5, 8), lo, hi);
                events.push({ at, len: (length * r.float(0.5, 1.5)) / song.stepDur, midi, vel: r.float(0.3, 1) * ctx.loudness(level) });
            }
        }
        return { events, sound, label: `${Math.round(rate * 10) / 10}/s` };
    },
};
