/**
 * Rhythmic chords: stabs, off-beat skanks, driving eighths, syncopated comping
 * or strummed chords, voiced with smooth voice leading.
 */
import { voiceChord } from '../theory.js';
import { makeRhythm } from '../melody.js';

/** Comping styles: where in the bar the chord is struck (steps), per material. */
const COMPING = {
    offbeat:    { weight: 0.8, onsets: ({ starts, groups }) => starts.map((s, i) => s + groups[i] / 2) },
    pulse:      { weight: 0.8, onsets: ({ starts }) => starts.slice() },
    eighths:    { weight: ({ style }) => 0.3 + style.energy * 0.7, onsets: ({ steps }) => [...Array(steps).keys()].filter(p => p % 2 === 0) },
    syncopated: {
        weight: ({ style }) => 0.6 + style.complexity,
        onsets: (meter, r, fine) => makeRhythm(r, meter, 1, { density: r.float(0.6, 1.4), syncopation: r.float(0.5, 0.9), grid: fine ? 1 : 2 }).map(n => n.at),
    },
    charleston: { weight: ({ meter }) => (meter.groups.length >= 3 ? 0.4 : 0), onsets: ({ starts, groups }) => [0, starts[1] + groups[1] / 2] },
    strum:      { weight: 0.6, onsets: ({ starts }) => starts.slice(), strum: true },
    long:       { weight: ({ style }) => 0.5 + (1 - style.energy) * 0.5, onsets: () => [0], hold: true },
};

export default {
    name: 'chords',
    role: 'harmony',
    likely: s => 0.4 + 0.6 * s.energy,
    gain: 0.3,
    sends: [0.25, 0.1],
    sound: 'keys',
    register: [52, 79],
    dynamics: [0.6, 0.95],

    compose(ctx) {
        const { rng, meter } = ctx;
        const name = rng.choose(COMPING, ctx);
        const comping = COMPING[name];
        const gate = rng.float(0.35, 0.9);
        const count = rng.int(3, 4);
        const [lo, hi] = ctx.register;

        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const ats = ctx.memo('pattern', section.material, r => comping.onsets(meter, r, ctx.fine));
            const vel = ctx.loudness(level);
            for (const { bar0 } of ctx.bars(section)) {
                ats.forEach((p, i) => {
                    const at = bar0 + p;
                    const room = (ats[i + 1] ?? meter.steps) - p;
                    const notes = voiceChord(ctx.chordAt(at), { lo, hi, count, prev });
                    prev = notes;
                    const len = comping.hold ? meter.steps : Math.max(1, room * gate);
                    const down = i % 2 === 0;
                    notes.forEach((midi, k) => {
                        const offset = comping.strum ? (down ? k : notes.length - 1 - k) * 0.018 : 0;
                        events.push({ at, len, midi, vel: (vel * (p === 0 ? 1 : 0.85)) / Math.sqrt(notes.length), offset });
                    });
                });
            }
        }
        return { events, label: name };
    },
};
