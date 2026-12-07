/**
 * Arpeggios and broken chords: the chord's notes in a fixed order (up, down,
 * up-down, a shuffled order, Alberti, pinky) at a fixed rate. Accents fall
 * on the bar's strong beats, or on those of a cycle against the bar.
 */
import { voiceChord } from '../theory.js';
import { pickCycle } from '../meter.js';

/** Note orders: each turns a voiced chord (low to high) into the sequence that cycles. */
const ORDERS = {
    up:      { weight: 1,   order: notes => notes },
    down:    { weight: 0.6, order: notes => notes.slice().reverse() },
    updown:  { weight: 1,   order: notes => [...notes, ...notes.slice(1, -1).reverse()] },
    shuffle: { weight: 0.8, order: (notes, perm) => perm.filter(i => i < notes.length).map(i => notes[i]) },
    alberti: { weight: 0.6, order: notes => [notes[0], notes[notes.length - 1], notes[Math.floor(notes.length / 2)], notes[notes.length - 1]] },
    pinky:   { weight: 0.4, order: notes => notes.slice(0, -1).flatMap(m => [m, notes[notes.length - 1]]) }, // alternate with the top note
};

export default {
    name: 'arp',
    role: 'harmony',
    likely: s => 0.3 + 0.5 * s.complexity,
    gain: 0.24,
    sends: [0.35, 0.3],
    makesRoom: true,
    sound: 'keys',
    register: [55, 86],
    dynamics: [0.55, 0.85],

    compose(ctx) {
        const { rng, meter, song, style } = ctx;
        const [lo, hi] = ctx.register;
        const rates = [[1, 0.5 + style.energy], [2, 1], [3, meter.compound ? 0.8 : 0], [4, 0.5], [4 / 3, meter.compound ? 0 : 0.3]]
            .filter(([r]) => r * song.stepDur >= 0.075);
        const rate = rng.weighted(rates.length ? rates : [[4, 1]]);
        const name = rng.choose(ORDERS);
        const octaves = rng.chance(0.4) ? 2 : 1;
        const gate = rng.float(0.5, 1);
        const sound = rng.chance(0.4) ? rng.pick(['pluck', 'lead', 'bell']) : undefined;
        const perm = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
        const { order } = ORDERS[name];
        const cycle = rng.chance(0.1 + 0.3 * style.complexity) ? pickCycle(rng.fork('cycle'), meter) : null;
        const frame = cycle ?? meter; // whose strong beats are accented

        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const step = level < 0.5 && rate < 2 ? rate * 2 : rate;
            for (const reg of ctx.regionsIn(section.start, section.end)) {
                const base = voiceChord(reg.chord, { lo, hi: hi - 12 * (octaves - 1), count: 3, prev });
                prev = base;
                const seq = order(octaves === 2 ? [...base, ...base.map(m => m + 12)] : base, perm);
                for (let i = Math.ceil(reg.at / step); i * step < reg.at + reg.len; i++) {
                    const at = i * step;
                    const accent = Number.isInteger(at) && frame.accent[(at - section.start) % frame.steps] >= 0.65;
                    events.push({ at, len: step * gate, midi: seq[i % seq.length], vel: ctx.loudness(level) * (accent ? 1 : 0.8) });
                }
            }
        }
        return { events, sound, label: `${name}@${Math.round(rate * 100) / 100}${cycle ? ` in ${cycle.name}` : ''}` };
    },
};
