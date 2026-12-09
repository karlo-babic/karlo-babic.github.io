/**
 * Loops: a few voices, each repeating one note on its own period. The
 * periods are unrelated to one another and to the bar, so the voices drift
 * in and out of phase and the texture never quite repeats, as with tape
 * loops of different lengths. Each repeat takes the nearest tone of the
 * chord sounding then, and ends where that chord does.
 */
import { fold, snap } from '../theory.js';

export default {
    name: 'loops',
    role: 'harmony',
    likely: s => 0.1 + 0.3 * s.space * s.repetition,
    gain: 0.22,
    sends: [0.6, 0.3],
    sound: 'pad',
    register: [52, 84],
    dynamics: [0.5, 0.8],
    leads: 0.3,
    layers: { slow: 1 },

    compose(ctx) {
        const { rng, song, meter } = ctx;
        const [lo, hi] = ctx.register;
        const levels = new Map(ctx.activeSections().map(({ section, level }) => [section, level]));
        const sound = rng.chance(0.5) ? rng.pick(['keys', 'bell', 'pluck']) : undefined;
        const voices = Array.from({ length: rng.int(3, 5) }, () => ({
            period: meter.steps * rng.float(1.2, 4), // in steps
            phase: rng.next(),
            pitch: rng.int(lo, hi),
            hold: rng.float(0.4, 0.9),               // share of the period the note lasts
        }));
        const events = [];
        for (const { period, phase, pitch, hold } of voices) {
            for (let at = phase * period; at < song.steps; at += period) {
                const section = ctx.sections.find(s => at < s.end);
                const level = levels.get(section);
                if (!level) continue;
                const [region] = ctx.regionsIn(Math.floor(at), Math.floor(at) + 1);
                const len = Math.min(period * hold, region.at + region.len - at);
                if (len < 1) continue;
                events.push({ at, len, midi: fold(snap(pitch, region.chord.pcs), lo, hi), vel: ctx.loudness(level) * 0.8 });
            }
        }
        events.sort((a, b) => a.at - b.at);
        return { events, sound, label: `${voices.length} loops` };
    },
};
