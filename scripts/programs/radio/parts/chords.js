/**
 * Rhythmic chords: stabs, off-beat skanks, driving eighths, syncopated comping
 * or strummed chords, voiced with smooth voice leading.
 */
import { voiceChord } from '../theory.js';
import { makeRhythm } from '../melody.js';

export default {
    name: 'chords',
    role: 'harmony',
    gain: 0.3,
    sends: [0.25, 0.1],
    sound: 'keys',
    register: [52, 79],

    compose(ctx) {
        const { rng, meter, style } = ctx;
        const { steps, starts, groups } = meter;
        const kind = rng.weighted([
            ['offbeat', 0.8], ['pulse', 0.8], ['eighths', 0.3 + style.energy * 0.7], ['syncopated', 0.6 + style.complexity],
            ['charleston', meter.groups.length >= 3 ? 0.4 : 0], ['strum', 0.6], ['long', 0.5 + (1 - style.energy) * 0.5],
        ]);
        const gate = rng.float(0.35, 0.9);
        const count = rng.int(3, 4);
        const [lo, hi] = ctx.register;
        ctx.label(kind);

        const patterns = {};
        const patternFor = material => {
            if (patterns[material]) return patterns[material];
            const r = rng.fork('pattern', material);
            let ats;
            if (kind === 'offbeat') ats = starts.map((s, i) => s + groups[i] / 2);
            else if (kind === 'pulse' || kind === 'strum') ats = starts.slice();
            else if (kind === 'eighths') ats = [...Array(steps).keys()].filter(p => p % 2 === 0);
            else if (kind === 'charleston') ats = [0, starts[1] + groups[1] / 2];
            else if (kind === 'long') ats = [0];
            else ats = makeRhythm(r, meter, 1, { density: r.float(0.6, 1.4), syncopation: r.float(0.5, 0.9), grid: ctx.fine ? 1 : 2 }).map(n => n.at);
            return (patterns[material] = ats);
        };

        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const ats = patternFor(section.material);
            const vel = (0.6 + 0.35 * level);
            for (const { bar0 } of ctx.bars(section)) {
                ats.forEach((p, i) => {
                    const at = bar0 + p;
                    const room = (ats[i + 1] ?? steps) - p;
                    const chord = ctx.chordAt(at);
                    const notes = voiceChord(chord, { lo, hi, count, prev });
                    prev = notes;
                    const len = kind === 'long' ? steps : Math.max(1, room * gate);
                    const down = i % 2 === 0;
                    notes.forEach((midi, k) => {
                        const offset = kind === 'strum' ? (down ? k : notes.length - 1 - k) * 0.018 : 0;
                        events.push({ at, len, midi, vel: (vel * (p === 0 ? 1 : 0.85)) / Math.sqrt(notes.length), offset });
                    });
                });
            }
        }
        return events;
    },
};
