/**
 * Lead melody. Its voice is a point in a continuous space: density (set by
 * the section's layer, texture.js), syncopation, articulation, interval
 * vocabulary (repeated notes, steps, skips, leaps), and sometimes motifs
 * built from a repeated cell (ostinato) or a rising or falling one (sequence). Each material gets a few motifs and
 * a phrase plan (sentence, period, call-and-response...). Phrases alternate
 * open and closed cadences, repeated sections return with small variations,
 * and free sections (solos) develop the theme more freely. The main material's opening motif
 * is shared as the song's theme (ctx.shared.theme), which other parts quote.
 */
import { clamp } from '../theory.js';

/** Notes per pulse in each layer. */
const DENSITY = { slow: [0.3, 0.8], mid: [0.8, 1.6], fast: [1.6, 2.6] };
import { makeMotif, vary, realize, phrasePlan, cellSizes } from '../melody.js';

export default {
    name: 'lead',
    role: 'melody',
    likely: () => 0.85,
    bias: -0.1,
    gain: 0.42,
    sends: [0.3, 0.2],
    pan: 'front',
    sound: 'lead',
    register: [62, 86],
    dynamics: [0.7, 1],
    leads: 3,
    layers: { slow: 0.7, mid: 1, fast: 0.6 },
    relations: { apart: 1, lock: 0.3, answer: 0.15 },

    compose(ctx) {
        const { rng, meter, song, style } = ctx;
        const [lo, hi] = ctx.register;
        const motifBars = meter.steps >= 20 ? 1 : rng.pick([1, 1, 2]);
        const segments = Math.max(1, Math.round(song.phrase / motifBars));
        const syncopation = rng.float(0.05, 0.4 + style.complexity * 0.4);
        const motion = { repeat: rng.float(0, 0.5), skip: rng.float(0.1, 0.6), leap: rng.float(0.1, 0.8) };
        const legato = rng.float(0.35, 1);
        const cells = cellSizes(meter, motifBars);
        const cell = cells.length && rng.chance(0.15 + 0.35 * style.repetition) ? rng.pick(cells) : 0;
        const shift = cell ? rng.pick([0, 1, -1, 2, -2]) : 0;
        const place = rng.next(); // where in each layer's range the density falls

        /** Motifs, phrase plan and pitch centre per material, layer and relation (distinct sections get their own). */
        const materialFor = (section, { layer, relation }) => ctx.memo('material', `${section.material}.${section.distinct ? section.role : ''}.${layer}.${relation}`, r => {
            const [dlo, dhi] = DENSITY[layer];
            const density = (dlo + (dhi - dlo) * clamp(place + r.float(-0.15, 0.15))) * (meter.compound ? 1.3 : 1);
            const grid = Math.max(ctx.minLen, density < 0.9 ? 2 : 1);
            const opts = {
                density: density * section.activity,
                syncopation, ...motion, grid: section.free ? ctx.minLen : grid,
                legato: clamp(legato + r.float(-0.15, 0.15), 0.25, 1),
                cell: section.free ? 0 : cell, shift,
                lean: section.free ? null : ctx.lean(relation),
            };
            const a = makeMotif(r, meter, motifBars, opts);
            const related = m => (r.chance(0.5) ? vary(r, m, 0.8) : makeMotif(r, meter, motifBars, opts));
            const b = related(a);
            const motifs = { a, b, c: related(b), d: related(a) };
            const center = lo + (hi - lo) * 0.4 + (section.activity > 1 ? 3 : 0) + r.int(-2, 2);
            return { motifs, plan: phrasePlan(r, segments), center, density, cache: {} };
        });

        const events = [];
        const densities = new Set();
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const mat = materialFor(section, { layer, relation });
            densities.add(Math.round(mat.density * 10) / 10);
            const phraseSteps = motifBars * segments * meter.steps;
            const phrases = Math.ceil((section.bars * meter.steps) / phraseSteps);
            const { end } = section;
            const vel = ctx.loudness(level);
            for (let p = 0; p < phrases; p++) {
                mat.plan.forEach((sym, k) => {
                    if (sym.rest) return;
                    const at0 = section.start + p * phraseSteps + k * motifBars * meter.steps;
                    if (at0 >= end) return;
                    const id = `${sym.motif}${sym.variant}`;
                    let motif = mat.cache[id] ??= sym.variant ? vary(rng.fork('variant', section.material, id), mat.motifs[sym.motif], 0.3) : mat.motifs[sym.motif];
                    const fresh = rng.fork('occurrence', section.material, section.occurrence, p, k);
                    if (section.occurrence > 0 && fresh.chance(0.15 + 0.3 * (1 - style.repetition))) motif = vary(fresh, motif, 0.3);
                    const lastSegment = k === mat.plan.length - 1;
                    const cadence = lastSegment ? (p % 2 === 1 || p === phrases - 1 ? 'home' : 'open') : null;
                    const notes = realize(motif, at0, ctx, { center: mat.center, lo, hi, vel, cadence });
                    if (lastSegment && notes.length) {
                        const tail = notes[notes.length - 1];
                        tail.len = Math.max(tail.len, Math.min(at0 + motifBars * meter.steps, end) - tail.at - 1);
                    }
                    events.push(...notes.filter(n => n.at < end));
                });
            }
        }
        ctx.shared.lead = events;
        // The song's theme, for other parts to quote: the opening motif of the material heard longest.
        const heard = {};
        for (const s of ctx.sections) heard[s.material] = (heard[s.material] ?? 0) + s.bars;
        const main = ctx.sections.reduce((a, s) => (heard[s.material] > heard[a.material] ? s : a));
        const { motifs, center } = materialFor(main, { layer: ctx.part.layers[main.index] ?? 'mid', relation: ctx.part.relations[main.index] ?? 'apart' });
        ctx.shared.theme = { motif: motifs.a, center };
        const figure = cell ? (shift ? `sequence ${shift > 0 ? '+' : ''}${shift}` : 'ostinato') : '';
        return { events, label: [`${[...densities].join('/')}/pulse`, figure].filter(Boolean).join(' ') };
    },
};
