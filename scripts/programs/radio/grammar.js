/**
 * Grammars: the one engine every generative level can share.
 *
 * A grammar is a table of symbols, each a table of alternatives, written
 * like every other table of choices here:
 *
 *   { symbol: { alt: { weight: number | (a, d) => number, expand: (a, d) => value } } }
 *
 * d.expand(symbol, a) picks one alternative of the symbol by weight and
 * returns what its expand returns. `a` is what flows down the tree (the
 * inherited attributes: a time span, a starting note, a goal), the return
 * value is what flows back up (notes, a length, a chord). So rules are plain
 * functions, and a derivation is ordinary recursion; the engine only adds
 * what music needs on top:
 *
 *   randomness   each expansion draws from its own stream (rng.js), forked
 *                from its parent's by symbol and call index;
 *   lean         every alternative's weight is multiplied by the song's
 *                lean on it, lean(symbol, alt) (style.lean, dialect.js),
 *                so a song speaks its own variant of the shared grammar;
 *   memory       what was derived can be stored and recalled (d.remember,
 *                d.recall): material that returns, a motif echoed later, a
 *                sequence. Context-free trees never return to anything;
 *                music is made of returns;
 *   env          constants of the whole derivation (the meter, the chords,
 *                a range) that every rule may read: d.env;
 *   tally        how often each alternative was taken, for labels and
 *                statistics: d.tally;
 *   critics      d.best(n, make, score): derive n candidates, keep the one
 *                the critic scores highest (generate and test).
 *
 * An alternative whose weight is not positive is never taken. Every symbol
 * lists an alternative that always applies first: if none has a positive
 * weight, that one is taken.
 */
import { Rng } from './rng.js';

export class Derivation {
    /**
     * rules: the grammar. rng: an Rng. lean: (symbol, alt) -> factor.
     * env: constants for the rules. memory: Map key -> [values], shared
     * with derivations that should remember the same material.
     */
    constructor(rules, { rng, lean = () => 1, env = {}, memory = new Map(), tally = new Map(), depth = 0 }) {
        Object.assign(this, { rules, rng, lean, env, memory, tally, depth });
        this.calls = 0;
    }

    /** One alternative of `symbol`, chosen by weight, expanded with attributes `a`. */
    expand(symbol, a = {}) {
        const table = this.rules[symbol];
        if (!table) throw new Error(`grammar: no symbol ${symbol}`);
        const r = this.rng.fork(symbol, this.calls++);
        const child = new Derivation(this.rules, { ...this, rng: r.fork('below'), depth: this.depth + 1 });
        const options = Object.entries(table).map(([alt, rule]) => {
            const w = typeof rule.weight === 'function' ? rule.weight(a, child) : rule.weight;
            return [alt, w > 0 ? w * this.lean(symbol, alt) : 0];
        });
        const alt = options.some(([, w]) => w > 0) ? r.weighted(options) : options[0][0];
        const key = `${symbol}.${alt}`;
        this.tally.set(key, (this.tally.get(key) ?? 0) + 1);
        return table[alt].expand(a, child);
    }

    /** Store `value` under `key` for later recall. */
    remember(key, value) {
        if (!this.memory.has(key)) this.memory.set(key, []);
        this.memory.get(key).push(value);
    }

    /** Everything stored under `key`, oldest first. */
    recall(key) {
        return this.memory.get(key) ?? [];
    }

    /**
     * Generate and test: `make(d)` n times, each from its own stream and its
     * own copy of the memory; the candidate `score` rates highest is kept,
     * and its memory becomes this derivation's.
     */
    best(n, make, score) {
        let top = null;
        for (let k = 0; k < n; k++) {
            const memory = new Map([...this.memory].map(([key, list]) => [key, list.slice()]));
            const tally = new Map();
            const d = new Derivation(this.rules, { ...this, rng: this.rng.fork('try', k), memory, tally });
            const value = make(d);
            const s = score(value);
            if (!top || s > top.s) top = { value, s, memory, tally };
        }
        this.memory.clear();
        for (const [key, list] of top.memory) this.memory.set(key, list);
        for (const [key, n] of top.tally) this.tally.set(key, (this.tally.get(key) ?? 0) + n);
        return top.value;
    }
}

/** A fresh derivation: derive(rules, opts).expand(symbol, a). */
export const derive = (rules, opts) => new Derivation(rules, { rng: opts.rng ?? new Rng(0), ...opts });

