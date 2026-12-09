/**
 * Deterministic randomness.
 *
 * Every listener must hear the same song, so composition never touches
 * Math.random(). All decisions come from an Rng seeded by the song id, and
 * independent decisions draw from independent streams via fork(label):
 * adding a draw in one module never reshuffles the choices of another.
 */

/** 32-bit hash of any list of values (FNV-1a, finished with murmur3's mixer). */
export function hash(...parts) {
    let h = 0x811c9dc5;
    for (const part of parts) {
        const s = String(part);
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
        h = Math.imul(h ^ 0x1f, 0x01000193); // separator: ('ab','c') != ('a','bc')
    }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}

export class Rng {
    constructor(seed) {
        this.seed = seed >>> 0;
        this.state = this.seed;
    }

    /** An independent stream, determined only by this stream's seed and the labels. */
    fork(...labels) {
        return new Rng(hash(this.seed, ...labels));
    }

    /** Uniform in [0, 1) (mulberry32). */
    next() {
        let t = (this.state = (this.state + 0x6D2B79F5) | 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    float(lo = 0, hi = 1) { return lo + (hi - lo) * this.next(); }

    /** Integer in [lo, hi], both inclusive. */
    int(lo, hi) { return lo + Math.floor(this.next() * (hi - lo + 1)); }

    chance(p) { return this.next() < p; }

    pick(list) { return list[Math.floor(this.next() * list.length)]; }

    /** Pick from [[value, weight], ...]. Non-positive weights are never picked (unless all are). */
    weighted(options) {
        let total = 0;
        for (const [, w] of options) if (w > 0) total += w;
        if (total <= 0) return this.pick(options)[0];
        let r = this.next() * total;
        for (const [value, w] of options) {
            if (w <= 0) continue;
            r -= w;
            if (r < 0) return value;
        }
        return options[options.length - 1][0];
    }

    /**
     * One key of `table`, whose entries are { weight, ... }: the weight is a
     * number or a function of `arg`, times lean(name) (the song's lean on
     * that choice, style.lean). So each option keeps its weight next to its
     * definition.
     */
    choose(table, arg, lean = () => 1) {
        const weight = (name, w) => (typeof w === 'function' ? w(arg) : w) * lean(name);
        return this.weighted(Object.entries(table).map(([name, entry]) => [name, weight(name, entry.weight)]));
    }

    /**
     * The keys of `table` taken, each on its own: entries are { likely, ... },
     * the chance a number or a function of `arg`, times lean(name), at most
     * certain. For choices of several things at once (effects, ornaments,
     * tempo moves). Each key decides from its own stream.
     */
    uses(table, arg, lean = () => 1) {
        return Object.keys(table).filter(name => {
            const { likely } = table[name];
            return this.fork('use', name).chance(Math.min(1, (typeof likely === 'function' ? likely(arg) : likely) * lean(name)));
        });
    }

    shuffle(list) {
        const out = list.slice();
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(this.next() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    }
}
