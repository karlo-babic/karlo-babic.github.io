/**
 * Lead melody: lines derived from the line grammar (lines.js), in the song's
 * dialect. Its density follows the section's layer (texture.js), its
 * rhythm leans on the groove as its relation says, its articulation is its
 * own. Each material, layer and relation gets a line (distinct sections get
 * their own), and every line draws on one memory, so later material can
 * recall earlier. A returning section repeats its line or, the less
 * loop-based the song, derives it again with recalling made likelier: a
 * development. Free sections (solos) recall less and leave the groove. The
 * opening bar of the material heard longest is shared as the song's theme
 * (ctx.shared.theme), which other parts quote.
 */
import { clamp } from '../theory.js';
import { deriveLine, renderLine, degrees } from '../lines.js';

/** Notes per pulse in each layer. */
const DENSITY = { slow: [0.3, 0.8], mid: [0.8, 1.6], fast: [1.6, 2.6] };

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
        const { rng, meter, style } = ctx;
        const [lo, hi] = ctx.register;
        const place = rng.next(); // where in each layer's range the density falls
        const legato = rng.float(0.35, 1);
        const memory = new Map(), tally = new Map();
        const echo = 0.2 + 1.5 * style.repetition;

        const lineFor = (section, layer, relation, again = 0) => ctx.memo('line', `${section.material}.${section.distinct ? section.role : ''}.${layer}.${relation}.${section.bars}.${again}`, r => {
            const [dlo, dhi] = DENSITY[layer];
            const density = (dlo + (dhi - dlo) * clamp(place + r.float(-0.15, 0.15))) * (meter.compound ? 1.3 : 1) * section.activity;
            return deriveLine(r, ctx, section, {
                lo, hi, density, memory, tally,
                legato: clamp(legato + r.float(-0.15, 0.15), 0.25, 1),
                echo: (section.free ? 0.3 : 1) * echo * (again ? 4 : 1),
                lean: section.free ? null : ctx.lean(relation),
            });
        });

        const events = [];
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const develops = section.occurrence > 0 && rng.fork('develop', section.material, section.occurrence).chance(0.15 + 0.3 * (1 - style.repetition));
            lineFor(section, layer, relation); // the material as first stated, in memory before any development
            const line = lineFor(section, layer, relation, develops ? section.occurrence : 0);
            events.push(...renderLine(ctx, section, line, { lo, hi, vel: ctx.loudness(level) }));
        }
        ctx.shared.lead = events;
        ctx.shared.memory = memory; // the lead's figures, for parts that imitate it

        // The theme, for other parts to quote: the opening bar of the material heard longest, from its first note.
        const heard = {};
        for (const s of ctx.sections) heard[s.material] = (heard[s.material] ?? 0) + s.bars;
        const main = ctx.sections.reduce((a, s) => (heard[s.material] > heard[a.material] ? s : a));
        const { notes } = lineFor(main, ctx.part.layers[main.index] ?? 'mid', ctx.part.relations[main.index] ?? 'apart');
        const opening = notes.filter(n => n.at < meter.steps);
        if (opening.length >= 2) {
            const first = opening[0];
            ctx.shared.theme = {
                motif: { bars: 1, notes: opening.map(n => ({ at: n.at, len: Math.min(n.len, meter.steps - n.at), deg: n.deg - first.deg, strong: meter.accent[n.at % meter.steps] >= 0.65 })) },
                center: degrees(ctx, main, lo, hi).pitch(first.deg),
            };
        }

        const count = alt => tally.get(alt) ?? 0;
        const recalls = ['echo', 'rhyme', 'answer'].reduce((sum, alt) => sum + count(`span.${alt}`), 0);
        const recalled = Math.round((100 * recalls) / Math.max(1, recalls + count('span.split')));
        const accent = [...tally].filter(([k]) => k.startsWith('divide.') && k !== 'divide.even').sort((a, b) => b[1] - a[1])[0]?.[0].slice(7);
        return { events, label: [`recalled ${recalled}%`, accent].filter(Boolean).join(' ') };
    },
};
