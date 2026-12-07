/**
 * Pad: sustained chords with smooth voice leading. Either held for each chord
 * or re-articulated every bar.
 */
import { voiceChord } from '../theory.js';

export default {
    name: 'pad',
    role: 'harmony',
    likely: s => 0.3 + 0.6 * s.space + 0.3 * (1 - s.energy),
    gain: 0.3,
    sends: [0.5, 0.1],
    sound: 'pad',
    register: [50, 77],
    dynamics: [0.55, 0.85],
    leads: 0.2,
    layers: { slow: 1 },

    compose(ctx) {
        const { rng, meter } = ctx;
        const [lo, hi] = ctx.register;
        const count = rng.int(3, 4);
        const perBar = rng.chance(0.3);
        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const vel = ctx.loudness(level);
            for (const reg of ctx.regionsIn(section.start, section.end)) {
                const notes = voiceChord(reg.chord, { lo, hi, count, prev });
                prev = notes;
                const chunks = [];
                if (perBar) for (let t = reg.at; t < reg.at + reg.len; t += meter.steps) chunks.push([t, Math.min(meter.steps, reg.at + reg.len - t)]);
                else chunks.push([reg.at, reg.len]);
                for (const [at, len] of chunks) for (const midi of notes) events.push({ at, len, midi, vel: vel / Math.sqrt(notes.length) });
            }
        }
        return { events, label: perBar ? 'pulsing' : 'held' };
    },
};
