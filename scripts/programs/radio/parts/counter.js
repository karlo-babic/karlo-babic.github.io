/**
 * Second voice. With a lead it either harmonises it (a third or sixth below),
 * answers it in its rests, imitates it a little later (a canon), or moves
 * slowly through chord tones (guide tones).
 * Without a lead it becomes a gentle secondary melody. Its answers vary the
 * song's theme, so the two voices imitate each other.
 */
import { scaleStep, snap, fold, mod } from '../theory.js';
import { makeMotif, vary, realize } from '../melody.js';

/**
 * Idioms: each writes the counter-melody for one section, write({ ctx, section,
 * level, lead, lo, hi }). Harmony and canon follow the lead, so they play in
 * any layer; answers move, guide tones hold still.
 */
const IDIOMS = {
    /** The lead's notes a third (or sixth) below, on chord tones at strong beats. */
    harmony: {
        weight: ({ shared }) => (shared.lead?.length ? 0.8 : 0),
        write({ ctx, section, lead, lo, hi }) {
            const { meter } = ctx;
            const below = ctx.memo('harmony', 'interval', r => r.pick([-2, -2, -5]));
            const events = [];
            for (const n of lead) {
                if (n.at < section.start || n.at >= section.end) continue;
                const chord = ctx.chordAt(n.at);
                let midi = scaleStep(n.midi, below, chord.scale);
                if (midi >= n.midi) midi -= 12;
                if (meter.accent[n.at % meter.steps] >= 0.65) midi = snap(midi, chord.pcs);
                if (midi >= n.midi) midi -= 12;
                events.push({ ...n, midi: fold(midi, lo, hi), vel: n.vel * 0.7 });
            }
            return events;
        },
    },

    /** The lead itself, half a bar to two bars later and a few scale steps away: a canon. Strong beats land on chord tones. */
    canon: {
        weight: ({ shared }) => (shared.lead?.length ? 0.15 : 0),
        write({ ctx, section, lead, lo, hi }) {
            const { meter } = ctx;
            const { delay, steps } = ctx.memo('canon', 'imitation', r => ({
                delay: r.pick([meter.halfBar, meter.steps, 2 * meter.steps]),
                steps: r.pick([0, -2, -4, 2]), // the same note (an octave away), a third or fifth
            }));
            const events = [];
            for (const n of lead) {
                const at = n.at + delay;
                if (at < section.start || at >= section.end) continue;
                const chord = ctx.chordAt(at);
                let midi = scaleStep(n.midi, steps, chord.scale);
                if (meter.accent[at % meter.steps] >= 0.65) midi = snap(midi, chord.pcs);
                events.push({ ...n, at, midi: fold(midi, lo, hi), vel: n.vel * 0.8 });
            }
            return events;
        },
    },

    /** Variations of the theme (or, with no lead, short motifs of its own every other bar) where the lead is silent. */
    answer: {
        weight: 1,
        layers: ['mid'],
        write({ ctx, section, level, lead, lo, hi }) {
            const { meter, style } = ctx;
            const { theme } = ctx.shared;
            const busy = new Set();
            for (const n of lead) for (let t = Math.floor(n.at); t < n.at + n.len; t++) busy.add(t);
            const free = n => { for (let t = Math.floor(n.at); t < n.at + Math.max(1, n.len); t++) if (busy.has(t)) return false; return true; };
            const motif = ctx.memo('motif', section.material, r => (theme
                ? vary(r, theme.motif, 0.5)
                : makeMotif(r, meter, 1, { density: r.float(0.8, 1.6), syncopation: r.float(0.2, 0.7), grid: Math.max(1, ctx.minLen), leap: 0.3 })));
            const events = [];
            for (const { b, bar0 } of ctx.bars(section)) {
                if (b % motif.bars) continue;
                if (lead.length === 0 && b % 2 === 0 && style.space > 0.3) continue; // breathe
                const notes = realize(motif, bar0, ctx, { center: (lo + hi) / 2, lo, hi, vel: ctx.loudness(level) });
                events.push(...notes.filter(free));
            }
            return events;
        },
    },

    /** One long note per chord, on its third or seventh, moving as little as possible. */
    guide: {
        weight: 1,
        layers: ['slow'],
        write({ ctx, section, level, lo, hi }) {
            const events = [];
            let prev = (lo + hi) / 2;
            for (const reg of ctx.regionsIn(section.start, section.end)) {
                const chord = reg.chord;
                const colour = chord.tones.length > 1 ? [chord.tones[1], chord.tones[3] ?? chord.tones[1]].map(t => mod(chord.root + t, 12)) : chord.pcs;
                const midi = fold(snap(Math.round(prev), colour), lo, hi);
                prev = midi;
                events.push({ at: reg.at, len: reg.len, midi, vel: ctx.loudness(level) });
            }
            return events;
        },
    },
};

export default {
    name: 'counter',
    role: 'melody',
    likely: (s, has) => (has('lead') ? 0.2 + 0.35 * s.complexity : 0.5),
    gain: 0.28,
    sends: [0.35, 0.2],
    sound: 'lead',
    register: [52, 76],
    dynamics: [0.5, 0.8],
    leads: 0.8,
    layers: { slow: 1, mid: 1, fast: 0.3 },

    compose(ctx) {
        const { rng } = ctx;
        const [lo, hi] = ctx.register;
        const lead = ctx.shared.lead ?? [];
        const sound = rng.chance(0.5) ? rng.pick(['keys', 'pluck', 'pad']) : undefined;
        const used = new Set();
        const events = [];
        for (const { section, level, layer } of ctx.activeSections()) {
            const name = ctx.choose(IDIOMS, layer);
            used.add(name);
            events.push(...IDIOMS[name].write({ ctx, section, level, lead, lo, hi }));
        }
        return { events, sound, label: [...used].join('+') };
    },
};
