/**
 * A song's style: its type (types.js), its main sound world (worlds.js), a
 * point in a continuous space, not a genre label, and its lean on every
 * named choice (style.lean(kind, name): the dialect, dialect.js, times the
 * type's seed). Every axis is uniform over the range the type allows, so no
 * region of it is favoured; later choices lean on these values so the
 * result is coherent.
 *
 * Within every block of BLOCK consecutive songs, each axis visits each of
 * BLOCK equal strata exactly once (a Latin hypercube), so any stretch of
 * listening covers the space evenly. The type and world are axes too: each
 * takes a share of the axis in proportion to its weight.
 */
import { Rng, hash } from './rng.js';
import { mod } from './theory.js';
import { TYPES } from './types.js';
import { WORLDS } from './worlds.js';
import { dialect } from './dialect.js';

const BLOCK = 8; // songs

/** The option at position x (0..1) of [[value, weight], ...] laid end to end. */
function at(x, options) {
    const total = options.reduce((sum, [, w]) => sum + w, 0);
    let end = 0;
    for (const [value, w] of options) if (x < (end += w / total)) return value;
    return options[options.length - 1][0];
}

export function sampleStyle(id) {
    const block = Math.floor(id / BLOCK);
    const slot = mod(id, BLOCK);
    const u = axis => {
        const stratum = new Rng(hash('style', block, axis)).shuffle([...Array(BLOCK).keys()])[slot];
        return (stratum + new Rng(hash('style', id, axis)).next()) / BLOCK;
    };
    const type = at(u('type'), Object.entries(TYPES).map(([name, t]) => [name, t.weight]));
    const ranges = TYPES[type].style ?? {};
    const axis = name => {
        const [lo, hi] = ranges[name] ?? [0, 1];
        return lo + (hi - lo) * u(name);
    };
    const own = dialect(id);
    const seed = TYPES[type].lean ?? {};
    const lean = (kind, name) => own(kind, name) * (seed[kind]?.[name] ?? 1);
    const swing = axis('swing');
    return {
        type,
        lean,
        world: at(u('world'), Object.keys(WORLDS).map(w => [w, lean('world', w)])),
        energy: axis('energy'),         // calm .. driving
        complexity: axis('complexity'), // plain .. intricate (harmony, syncopation)
        mood: 2 * axis('mood') - 1,     // dark .. bright (scale choice)
        exotic: axis('exotic'),         // familiar .. unusual (scales, meters, harmony)
        brightness: axis('brightness'), // dull .. bright timbre
        space: axis('space'),           // dry and dense .. spacious (reverb, delay, fewer parts)
        grit: axis('grit'),             // clean .. dirty
        repetition: axis('repetition'), // developing .. loop-based
        feel: axis('feel'),             // sequenced and exact .. played and loose (timing, dynamics)
        swing: swing < 0.3 ? 0.25 + 2.5 * swing : 0, // 30% of songs swing, by 0.25 .. 1 of a full triplet
    };
}

/** Target pulse rate (beats per minute of the meter's pulse), before fitting to the slot. */
export function pickTempo(rng, style, meter) {
    const u = 0.65 * rng.next() + 0.35 * style.energy;
    const bpm = 52 * Math.pow(3.4, u); // 52 .. 177
    return meter.compound ? bpm * 0.7 : bpm;
}
