/**
 * Rhythmic chords: stabs, off-beat skanks, driving eighths, syncopated comping
 * or strummed chords, voiced with smooth voice leading. The comping follows
 * the section's layer (texture.js), keeping one style where it can.
 */
import { voiceChord } from '../theory.js';
import { makeRhythm } from '../meter.js';

/**
 * Comping styles: onsets(meter, r, layer, lean) -> where in the bar the chord
 * is struck (steps), per material and layer. relations: the relations to the
 * groove a style keeps (apart if absent): off-beat chords answer it, and
 * syncopated comping follows the groove as asked.
 */
const COMPING = {
    offbeat:    { weight: 0.8, layers: ['slow'], relations: ['answer'], onsets: ({ starts, groups }) => starts.map((s, i) => s + groups[i] / 2) },
    pulse:      { weight: 0.8, layers: ['slow'], onsets: ({ starts }) => starts.slice() },
    eighths:    { weight: ({ style }) => 0.3 + style.energy * 0.7, layers: ['mid'], onsets: ({ steps }) => [...Array(steps).keys()].filter(p => p % 2 === 0) },
    syncopated: {
        weight: ({ style }) => 0.6 + style.complexity,
        layers: ['mid', 'fast'],
        relations: ['lock', 'answer', 'apart'],
        onsets: (meter, r, layer, lean) => makeRhythm(r, meter, 1, layer === 'fast'
            ? { density: r.float(1.6, 2.6), syncopation: r.float(0.4, 0.8), grid: 1, lean }
            : { density: r.float(0.6, 1.4), syncopation: r.float(0.5, 0.9), grid: 2, lean }).map(n => n.at),
    },
    charleston: { weight: ({ meter }) => (meter.groups.length >= 3 ? 0.4 : 0), layers: ['slow'], onsets: ({ starts, groups }) => [0, starts[1] + groups[1] / 2] },
    strum:      { weight: 0.6, layers: ['slow', 'mid'], onsets: ({ starts, steps }, r, layer) => (layer === 'mid' ? [...Array(steps).keys()].filter(p => p % 2 === 0) : starts.slice()), strum: true },
    long:       { weight: ({ style }) => 0.5 + (1 - style.energy) * 0.5, layers: ['slow'], onsets: () => [0], hold: true },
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
    leads: 0.3,
    layers: { slow: 1, mid: 0.8, fast: 0.3 },
    relations: { lock: 0.6, answer: 0.6, apart: 0.6 },

    compose(ctx) {
        const { rng, meter } = ctx;
        const used = new Set();
        const gate = rng.float(0.35, 0.9);
        const count = rng.int(3, 4);
        const [lo, hi] = ctx.register;

        const events = [];
        let prev = null;
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const name = ctx.choose(COMPING, layer, relation);
            const comping = COMPING[name];
            used.add(name);
            const ats = ctx.memo('pattern', `${section.material}.${name}.${layer}.${relation}`, r => comping.onsets(meter, r, layer, ctx.lean(relation)));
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
        return { events, label: [...used].join('+') };
    },
};
