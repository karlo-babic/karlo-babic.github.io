/**
 * Riff / ostinato: a short, rhythmic, repeating figure. It either follows the
 * chords (re-anchored on each one) or holds fixed pitches with only clashing
 * notes adjusted, like a guitar riff or a minimalist pattern. Its period is
 * one or two bars, or (more often in complex songs) a cycle against the bar,
 * so it drifts across the barline as in minimalism and IDM. Its density
 * follows the section's layer (texture.js): one figure per layer.
 */
import { mod } from '../theory.js';
import { pickCycle } from '../meter.js';
import { makeMotif, realize } from '../melody.js';

/** Notes per pulse, and the grid in steps, in each layer. */
const DENSITY = { slow: [[0.5, 1], 2], mid: [[1.2, 2], 2], fast: [[2, 3.5], 1] };

export default {
    name: 'riff',
    role: 'color',
    likely: s => 0.2 + 0.3 * s.repetition,
    gain: 0.3,
    sends: [0.2, 0.15],
    sound: 'pluck',
    register: [52, 76],
    dynamics: [0.55, 0.9],
    leads: 0.8,
    layers: { slow: 0.3, mid: 1, fast: 0.7 },
    relations: { lock: 0.7, answer: 0.5, apart: 0.7 },

    compose(ctx) {
        const { rng, meter, song, style } = ctx;
        const [lo, hi] = ctx.register;
        const cycle = rng.chance(0.15 + 0.35 * style.complexity) ? pickCycle(rng.fork('cycle'), meter) : null;
        const frame = cycle ?? meter; // the riff's own bar
        const bars = cycle || meter.steps >= 20 ? 1 : rng.pick([1, 1, 2]);
        const period = frame.steps * bars;
        const follow = rng.chance(0.6);
        const syncopation = rng.float(0.3, 0.8), legato = rng.float(0.4, 0.9);
        const motifFor = (layer, relation) => ctx.memo('motif', `${layer}.${relation}`, r => {
            const [[lo, hi], grid] = DENSITY[layer];
            const lean = cycle ? null : ctx.lean(relation); // a cycle runs against the bar, and so against the groove
            return makeMotif(r, frame, bars, { density: r.float(lo, hi), syncopation, grid, leap: 0.15, range: 0.6, legato, lean });
        });
        const sound = rng.chance(0.5) ? rng.pick(['keys', 'lead', 'bass']) : undefined;
        const center = rng.int(lo + 4, hi - 6);

        const events = [];
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const motif = motifFor(layer, relation);
            // Fixed riffs anchor on the tonic every time instead of on the current chord.
            const anchorPcs = follow ? null : [mod(song.key.root + section.transpose, 12)];
            for (let at0 = section.start; at0 < section.end; at0 += period) {
                const notes = realize(motif, at0, ctx, { center, lo, hi, vel: ctx.loudness(level), anchorPcs });
                events.push(...notes.filter(n => n.at < section.end));
            }
        }
        return { events, sound, label: `${follow ? 'follow' : 'fixed'}${cycle ? ` in ${cycle.name}` : ''}` };
    },
};
