/**
 * Drone: a deep, slowly breathing sustained tone under the music. It favours
 * calm sections (intros, breaks, quiet songs) and either holds the tonic as a
 * pedal or follows the bass note when it changes. Under a bass part it
 * follows: a pedal against a moving bass is mud in that register.
 */
import { mod, placeAbove } from '../theory.js';

export default {
    name: 'drone',
    role: 'foundation',
    likely: (s, has) => (has('bass') ? 0.2 : 0.6) + 0.3 * s.space * (1 - s.energy),
    calm: true,
    entry: 0.15,
    gain: 0.5,
    sends: [0.2, 0],
    pan: 'center',
    lowEnd: true,
    sound: 'drone',
    register: [24, 40],
    dynamics: [0.6, 1],
    leads: 0.1,
    layers: { slow: 1 },

    compose(ctx) {
        const { rng, song, meter } = ctx;
        const follow = song.parts.some(p => p.name === 'bass') || rng.chance(0.5);
        const fifth = rng.chance(0.35);
        const low = ctx.register[0] + rng.int(0, 6);
        const maxLen = meter.steps * 16;
        const events = [];
        const hold = (at, len, pc, vel) => {
            for (let t = at; t < at + len; t += maxLen) {
                const l = Math.min(maxLen, at + len - t);
                const midi = placeAbove(pc, low);
                events.push({ at: t, len: l, midi, vel });
                if (fifth) events.push({ at: t, len: l, midi: midi + 7, vel: vel * 0.5 });
            }
        };

        for (const { section, level } of ctx.activeSections()) {
            const { end } = section;
            const vel = ctx.loudness(level);
            if (!follow) {
                hold(section.start, end - section.start, mod(song.key.root + section.transpose, 12), vel);
                continue;
            }
            let runAt = section.start;
            let runPc = ctx.chordAt(section.start).bass;
            for (const reg of ctx.regionsIn(section.start, end)) {
                if (reg.chord.bass !== runPc) {
                    hold(runAt, reg.at - runAt, runPc, vel);
                    runAt = reg.at;
                    runPc = reg.chord.bass;
                }
            }
            hold(runAt, end - runAt, runPc, vel);
        }
        return { events, label: follow ? 'follow' : 'pedal' };
    },
};
