/**
 * Dialects: how each song leans on every choice the radio makes.
 *
 * Every weighted choice has a name, 'kind.name': a grammar's alternative
 * ('span.echo', 'approach.fifth'), a part joining ('part.drums'), an idiom
 * ('bass.walking'), a tempo move, an effect, an ending... A song's dialect
 * is a factor for every such name, so the song speaks its own variant of
 * the shared rules: consistent with itself (one set of factors, applied
 * everywhere) and unlike other songs. The factors are computed from the
 * name when asked, so any new choice anywhere takes part without being
 * listed.
 *
 * The factors are sparse: most stay near 1, a few are pushed far (z|z| of
 * a normal z), so a song commits to a few traits instead of being a little
 * of everything. What a listener would call a kind of music (no drums and a
 * wandering tempo, a one-chord drone, a canon) is a region of this space,
 * and there is no end of them; song types (types.js) are a few such regions
 * named and seeded by hand.
 *
 * They also drift: part of each factor is smooth along the song ids, so
 * songs near each other in the broadcast share some of their dialect, like
 * the songs of one artist, and the station moves from one to the next.
 */
import { hash } from './rng.js';

/** Songs over which the shared part of a dialect changes completely. */
const DRIFT = 6;

/** How much of a factor's exponent is shared with neighbouring songs. */
const SHARED = 0.6;

/** How far factors are pushed: exp(STRENGTH * z|z|). */
const STRENGTH = 0.7;

/** A standard normal number from a hash of `parts` (Box-Muller). */
function normal(...parts) {
    const u = (hash('u', ...parts) + 1) / 4294967297;
    const v = hash('v', ...parts) / 4294967296;
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Smooth noise along x: normals at whole x, eased in between (rescaled to unit variance). */
function drift(key, x) {
    const i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f);
    return (normal(key, i) * (1 - k) + normal(key, i + 1) * k) / Math.sqrt(k * k + (1 - k) * (1 - k));
}

/** Song `id`'s dialect: (kind, name) -> its factor for that choice. */
export function dialect(id) {
    const factors = new Map();
    return (kind, name) => {
        const key = `${kind}.${name}`;
        if (!factors.has(key)) {
            const z = SHARED * drift(key, id / DRIFT) + Math.sqrt(1 - SHARED * SHARED) * normal(key, id);
            factors.set(key, Math.exp(STRENGTH * z * Math.abs(z)));
        }
        return factors.get(key);
    };
}
