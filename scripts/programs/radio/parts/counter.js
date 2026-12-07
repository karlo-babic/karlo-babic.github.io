/**
 * Second voice. With a lead it either harmonises it (a third or sixth below),
 * answers it in its rests, or moves slowly through chord tones (guide tones).
 * Without a lead it becomes a gentle secondary melody.
 */
import { scaleStep, snap, fold, mod } from '../theory.js';
import { makeMotif, realize } from '../melody.js';

export default {
    name: 'counter',
    role: 'melody',
    gain: 0.28,
    sends: [0.35, 0.2],
    sound: 'lead',
    register: [52, 76],

    compose(ctx) {
        const { rng, meter, style } = ctx;
        const [lo, hi] = ctx.register;
        const lead = ctx.shared.lead ?? [];
        const kind = lead.length
            ? rng.weighted([['harmony', 0.8], ['answer', 1], ['guide', 1]])
            : rng.weighted([['answer', 1], ['guide', 1]]);
        if (rng.chance(0.5)) ctx.useSound(rng.pick(['keys', 'pluck', 'pad']));
        ctx.label(kind);

        const events = [];
        const sections = ctx.activeSections();

        if (kind === 'harmony') {
            const below = rng.pick([-2, -2, -5]);
            const active = new Set(sections.map(s => s.section.index));
            const sectionOf = at => ctx.sections.find(s => at >= s.start && at < s.end);
            for (const n of lead) {
                if (!active.has(sectionOf(n.at).index)) continue;
                const chord = ctx.chordAt(n.at);
                let midi = scaleStep(n.midi, below, chord.scale);
                if (midi >= n.midi) midi -= 12;
                if (meter.accent[n.at % meter.steps] >= 0.65) midi = snap(midi, chord.pcs);
                if (midi >= n.midi) midi -= 12;
                events.push({ ...n, midi: fold(midi, lo, hi), vel: n.vel * 0.7 });
            }
            return events;
        }

        if (kind === 'guide') {
            let prev = (lo + hi) / 2;
            for (const { section, level } of sections) {
                for (const reg of ctx.regionsIn(section.start, section.end)) {
                    const chord = reg.chord;
                    // Prefer the third and seventh, closest to the previous note.
                    const colour = chord.tones.length > 1 ? [chord.tones[1], chord.tones[3] ?? chord.tones[1]].map(t => mod(chord.root + t, 12)) : chord.pcs;
                    const midi = fold(snap(Math.round(prev), colour), lo, hi);
                    prev = midi;
                    events.push({ at: reg.at, len: reg.len, midi, vel: 0.5 + 0.3 * level });
                }
            }
            return events;
        }

        // answer: short motifs placed where the lead is silent (or freely, with no lead)
        const busy = new Set();
        for (const n of lead) for (let t = Math.floor(n.at); t < n.at + n.len; t++) busy.add(t);
        const free = n => { for (let t = Math.floor(n.at); t < n.at + Math.max(1, n.len); t++) if (busy.has(t)) return false; return true; };
        const motifs = {};
        for (const { section, level } of sections) {
            const r = rng.fork('motif', section.material);
            const motif = motifs[section.material] ??= makeMotif(r, meter, 1, { density: r.float(0.8, 1.6), syncopation: r.float(0.2, 0.7), grid: Math.max(1, ctx.minLen), leap: 0.3 });
            for (const { b, bar0 } of ctx.bars(section)) {
                if (lead.length === 0 && b % 2 === 0 && style.space > 0.3) continue; // breathe
                const notes = realize(motif, bar0, ctx, { center: (lo + hi) / 2, lo, hi, vel: 0.5 + 0.3 * level });
                events.push(...notes.filter(free));
            }
        }
        return events;
    },
};
