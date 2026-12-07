/**
 * Arpeggios and broken chords: the chord's notes in a fixed order (up, down,
 * up-down, a shuffled order, Alberti, pinky) at a fixed rate.
 */
import { voiceChord } from '../theory.js';

export default {
    name: 'arp',
    role: 'harmony',
    gain: 0.24,
    sends: [0.35, 0.3],
    makesRoom: true,
    sound: 'keys',
    register: [55, 86],

    compose(ctx) {
        const { rng, meter, song, style } = ctx;
        const [lo, hi] = ctx.register;
        const rates = [[1, 0.5 + style.energy], [2, 1], [3, meter.compound ? 0.8 : 0], [4, 0.5], [4 / 3, meter.compound ? 0 : 0.3]]
            .filter(([r]) => r * song.stepDur >= 0.075);
        const rate = rng.weighted(rates.length ? rates : [[4, 1]]);
        const order = rng.weighted([['up', 1], ['down', 0.6], ['updown', 1], ['shuffle', 0.8], ['alberti', 0.6], ['pinky', 0.4]]);
        const octaves = rng.chance(0.4) ? 2 : 1;
        const gate = rng.float(0.5, 1);
        if (rng.chance(0.4)) ctx.useSound(rng.pick(['pluck', 'lead', 'bell']));
        ctx.label(`${order}@${Math.round(rate * 100) / 100}`);

        const perm = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
        const sequence = (notes) => {
            const n = notes.length;
            if (order === 'up') return notes;
            if (order === 'down') return notes.slice().reverse();
            if (order === 'updown') return [...notes, ...notes.slice(1, -1).reverse()];
            if (order === 'shuffle') return perm.filter(i => i < n).map(i => notes[i]);
            if (order === 'alberti') return [notes[0], notes[n - 1], notes[Math.floor(n / 2)], notes[n - 1]];
            return notes.slice(0, -1).flatMap(m => [m, notes[n - 1]]); // pinky: alternate with the top note
        };

        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const step = level < 0.5 && rate < 2 ? rate * 2 : rate;
            for (const reg of ctx.regionsIn(section.start, section.end)) {
                const base = voiceChord(reg.chord, { lo, hi: hi - 12 * (octaves - 1), count: 3, prev });
                prev = base;
                const notes = octaves === 2 ? [...base, ...base.map(m => m + 12)] : base;
                const seq = sequence(notes);
                const first = Math.ceil(reg.at / step);
                for (let i = first; i * step < reg.at + reg.len; i++) {
                    const at = i * step;
                    const accent = meter.accent[Math.floor(at) % meter.steps] >= 0.65 && Number.isInteger(at);
                    events.push({ at, len: step * gate, midi: seq[i % seq.length], vel: (0.55 + 0.3 * level) * (accent ? 1 : 0.8) });
                }
            }
        }
        return events;
    },
};
