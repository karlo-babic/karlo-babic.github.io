/**
 * Texture: how the parts playing together share time and the listener's
 * attention. Planned before any part is written, so every part plays to the
 * same plan, whatever order they are written in.
 *
 * The song has a groove: the steps of the bar its rhythm meets on (on the
 * pulses, pushed ahead of them, or spread against them like a clave).
 *
 * In each section one playing part is the focus, the one the ear follows,
 * and every playing part gets
 *
 *   a layer, how often it moves:
 *     slow  a note a pulse or less: held chords, drones, half-time drums
 *     mid   about two notes a pulse
 *     fast  about four notes a pulse
 *   a relation to the groove:
 *     lock    its notes fall on the groove's hits (a bass with the kick)
 *     answer  its notes fall between them (an off-beat skank)
 *     apart   it keeps its own rhythm
 *
 * Parts spread over the layers. Each part already in a layer turns the
 * others away from it, busy layers more than the slow one, and the focus
 * counts twice: a busy melody is accompanied by parts that hold still, a
 * still one by parts that move. The section's energy leans the whole band
 * slower or faster.
 *
 * Parts keep their choices, and the focus stays where it was, unless a
 * section gives a reason to change: the more loop-based the style, the
 * stronger the habit. A section that returns (same material and role)
 * returns with its texture.
 *
 * Parts declare what they can do (def.leads, def.layers, def.relations) and
 * turn the plan into playing of their own (ctx.activeSections, ctx.lean).
 */
import { euclid } from './meter.js';
import { bias } from './types.js';

export const LAYERS = ['slow', 'mid', 'fast'];

/** The layer a rhythm of `density` notes per pulse moves in (the boundaries lie between 1, 2 and 4). */
export const layerOf = density => (density < Math.SQRT2 ? 'slow' : density < 2 * Math.SQRT2 ? 'mid' : 'fast');

/** How strongly each part already in a layer turns others away from it. */
const CROWD = { slow: 0.15, mid: 0.6, fast: 1.2 };

/** How the section's energy leans each layer; with notes too short to hear, there is no fast layer. */
const ENERGY = {
    slow: e => 1.4 - e,
    mid: () => 0.8,
    fast: (e, song) => (song.fine ? 0.15 + e : 0),
};

/**
 * Grooves: hits({ meter, rng, grid }) -> the steps of the bar the rhythm
 * meets on, always with the downbeat; grid is the finest spacing in steps.
 */
const GROOVES = {
    /** On the pulses. */
    straight: {
        weight: s => 1.2 - s.complexity,
        hits: ({ meter }) => meter.starts,
    },
    /** On the pulses, some of them anticipated: the hit comes a little early. */
    pushed: {
        weight: 0.7,
        hits: ({ meter, rng, grid }) => {
            const pushes = meter.starts.slice(1).filter(() => rng.chance(0.5));
            const pushed = pushes.length ? pushes : [meter.starts[meter.starts.length - 1]];
            return meter.starts.map(s => (pushed.includes(s) ? s - grid : s));
        },
    },
    /**
     * Three hits up to one more than the bar has pulses, spread evenly but
     * not on the pulses: across them, like the tresillo (3 in 8), a clave,
     * or a hemiola (3 against 2).
     */
    spread: {
        weight: s => 0.3 + s.complexity,
        hits: ({ meter, rng, grid }) => {
            const slots = meter.steps / grid;
            const pulses = meter.starts.join();
            const spreads = [];
            for (let k = 3; k <= meter.starts.length + 1 && k < slots; k++) {
                const hits = euclid(slots, k).flatMap((hit, i) => (hit ? [i * grid] : []));
                if (hits.join() !== pulses) spreads.push(hits);
            }
            return spreads.length ? rng.pick(spreads) : meter.starts;
        },
    },
};

/** How a relation weighs a step of the bar against the groove: a factor for hits and one for the rest. */
const RELATIONS = {
    lock:   { hit: 4, other: 0.5 },
    answer: { hit: 0.1, other: 1.5 },
    apart:  null,
};

/**
 * Plans the texture: song.groove ({ name, hits }), section.focus (a part
 * name) and, per section index, part.layers and part.relations.
 */
export function texture(rng, song) {
    const { style, meter } = song;
    const name = rng.choose(GROOVES, style, bias(style, 'groove'));
    const grid = song.fine && rng.chance(style.complexity) ? 1 : 2;
    song.groove = { name, hits: GROOVES[name].hits({ meter, rng: rng.fork('groove'), grid }) };

    const factors = bias(style, 'focus');
    const habit = 1 + 4 * style.repetition; // weight of carrying on as before
    const planned = new Map(); // material.role -> the plan made for it
    const last = { focus: null, layers: new Map(), relations: new Map() };
    for (const part of song.parts) {
        part.layers = song.sections.map(() => null);
        part.relations = song.sections.map(() => null);
    }

    song.sections.forEach((section, i) => {
        const key = `${section.material}.${section.role}`;
        const r = rng.fork(key);
        const before = planned.get(key);
        const playing = song.parts.filter(p => p.levels[i] > 0);
        /** An option weighted, times the habit for the part's last choice of this kind. */
        const decide = (kind, part, weights) => before?.[kind].get(part)
            ?? r.fork(kind, part.name).weighted(weights.map(([option, w]) => [option, w * (last[kind].get(part) === option ? habit : 1)]));

        const focus = playing.find(p => p === before?.focus)
            ?? r.weighted(playing.map(p => [p, (p.def.leads ?? 0.1) * (factors[p.name] ?? 1) * (p === last.focus ? habit : 1)]));
        const plan = { focus, layers: new Map(), relations: new Map() };
        const taken = { slow: 0, mid: 0, fast: 0 };
        for (const part of [focus, ...playing.filter(p => p !== focus)]) {
            const layer = decide('layers', part, LAYERS.map(l => [l, (part.def.layers[l] ?? 0) * ENERGY[l](section.energy, song) / (1 + CROWD[l] * taken[l])]));
            const relation = decide('relations', part, Object.entries(part.def.relations ?? { apart: 1 }));
            taken[layer] += part === focus ? 2 : 1;
            for (const [kind, value] of [['layers', layer], ['relations', relation]]) {
                part[kind][i] = value;
                plan[kind].set(part, value);
                last[kind].set(part, value);
            }
        }
        section.focus = focus.name;
        last.focus = focus;
        if (!before) planned.set(key, plan);
    });
}

/** For a relation to the song's groove, a weight per step of the bar (at -> factor), or null for apart. */
export function lean(song, relation) {
    const r = RELATIONS[relation];
    if (!r) return null;
    const hits = new Set(song.groove.hits);
    const { steps } = song.meter;
    return at => (hits.has(((at % steps) + steps) % steps) ? r.hit : r.other);
}
