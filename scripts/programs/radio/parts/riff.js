/**
 * Riff / ostinato: a short figure, repeated. It is a span of the line
 * grammar (lines.js) that leads back to its own first note, so it loops,
 * derived from the lead's memory: where the lead has a figure of the same
 * length, the riff may take it up (a repetition of the theme, a rhyme of
 * its rhythm). It either follows the chords (moved to each chord's root) or
 * holds its notes, with only accented clashes adjusted, like a guitar riff
 * or a minimalist pattern. Its period is one or two bars or (more often in
 * complex songs) a cycle against the bar, so it drifts across the barline
 * as in minimalism and IDM. Its density follows the section's layer
 * (texture.js): one figure per layer and relation.
 */
import { mod, clamp } from '../theory.js';
import { pickCycle } from '../meter.js';
import { deriveFigure, renderLine, degrees, recalling, recalledShare } from '../lines.js';

/** Notes per pulse in each layer. */
const DENSITY = { slow: [0.5, 1], mid: [1.2, 2], fast: [2, 3.5] };

/** Semitones the figure keeps from the register's edges, so it can move with the chords. */
const MARGIN = 5;

export default {
    name: 'riff',
    role: 'color',
    likely: s => 0.2 + 0.3 * s.repetition,
    gain: 0.3,
    sends: [0.2, 0.15],
    sound: 'pluck',
    register: [52, 76],
    leads: 0.8,
    dynamics: [0.55, 0.9],
    layers: { slow: 0.3, mid: 1, fast: 0.7 },
    relations: { lock: 0.7, answer: 0.5, apart: 0.7 },

    compose(ctx) {
        const { rng, meter, song, style } = ctx;
        const [lo, hi] = ctx.register;
        const cycle = rng.chance(0.15 + 0.35 * style.complexity) ? pickCycle(rng.fork('cycle'), meter) : null;
        const frame = cycle ?? meter; // the riff's own bar
        const period = frame.steps * (cycle || meter.steps >= 20 ? 1 : rng.pick([1, 1, 2]));
        const follow = rng.chance(0.6);
        const legato = rng.float(0.4, 0.9);
        const memory = recalling(ctx.shared.memory), tally = new Map();
        const echo = rng.float(0.5, 4);
        const scale = song.key.scale.pcs.length;

        /** The figure for a layer and relation, derived over the first section that plays it, and the degree of the chord it was derived over. */
        const figureFor = (section, layer, relation) => ctx.memo('figure', `${layer}.${relation}`, r => {
            const [dlo, dhi] = DENSITY[layer];
            const figure = deriveFigure(r, ctx, section, period, {
                lo: lo + MARGIN, hi: hi - MARGIN, density: r.float(dlo, dhi), legato, echo, memory, tally, meter: frame,
                lean: cycle ? null : ctx.lean(relation), // a cycle runs against the bar, and so against the groove
            });
            return { ...figure, root: degrees(ctx, section, lo, hi).degreeOf(ctx.chordAt(section.start).root) };
        });

        /** Degrees to move the figure by at step `at`: to the chord's root, the shorter way round the scale. */
        const shift = (section, figure, at) => {
            const root = degrees(ctx, section, lo, hi).degreeOf(ctx.chordAt(at).root);
            if (!follow || root === null || figure.root === null) return 0;
            return mod(root - figure.root + Math.floor(scale / 2), scale) - Math.floor(scale / 2);
        };

        const events = [];
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const figure = figureFor(section, layer, relation);
            const notes = [];
            for (let at0 = 0; section.start + at0 < section.end; at0 += period) {
                const by = shift(section, figure, section.start + at0);
                notes.push(...figure.notes.map(n => ({ ...n, at: at0 + n.at, deg: n.deg + by })));
            }
            events.push(...renderLine(ctx, section, { notes }, { lo, hi, vel: ctx.loudness(level) }));
        }
        const sound = rng.chance(0.5) ? rng.pick(['keys', 'lead', 'bass']) : undefined;
        const recalled = Math.round(100 * clamp(recalledShare(tally)));
        return { events, sound, label: `${follow ? 'follow' : 'fixed'}${recalled ? ` recalled ${recalled}%` : ''}${cycle ? ` in ${cycle.name}` : ''}` };
    },
};
