/**
 * Harmony: chord progressions per material, laid out as a timeline of
 * regions { at, len, chord } (in steps) covering the whole song.
 *
 * Several unrelated harmonic languages are available (functional cadences,
 * modal vamps, pedal points, root walks, stepwise lines, circle of fifths,
 * chromatic planing, 12-bar blues); none is a default. Complex songs then
 * colour a few chords from outside the key (see colour()).
 */
import { mod, makeChord, transposeChord, transposePcs, consonance, alterScale } from './theory.js';

/** Chord built by stacking scale degrees (step 2 = thirds, step 3 = fourths). */
export function degreeChord(key, degree, { size = 3, step = 2 } = {}) {
    const rel = key.scale.pcs;
    const n = rel.length;
    const at = d => rel[mod(d, n)] + 12 * Math.floor(d / n);
    const base = at(degree);
    let tones;
    if (size === 2) {
        const fifth = rel.includes(mod(base + 7, 12));
        tones = [0, fifth ? 7 : at(degree + 2 * step) - base];
    } else {
        tones = Array.from({ length: size }, (_, k) => at(degree + k * step) - base);
    }
    return makeChord(mod(key.root + base, 12), tones, key.pcs);
}

/** Degrees with stable chords (all degrees in scales that have none, like whole tone). */
function goodDegrees(key, opts) {
    const all = key.scale.pcs.map((_, d) => d);
    const good = all.filter(d => consonance(degreeChord(key, d, { ...opts, size: 3 })) >= 0.7);
    return good.length >= 3 ? good : all;
}

/** Fill `count` slots from a short pattern over a few chords. */
function tile(rng, count, a, b) {
    const shapes = {
        1: [[0]],
        2: [[0, a], [0, b]],
        3: [[0, a, b], [0, 0, a], [0, a, a]],
        4: [[0, a, 0, b], [0, a, b, a], [0, 0, a, a], [0, a, 0, a], [0, a, b, b]],
    };
    if (count <= 4) return rng.pick(shapes[count]);
    const half = tile(rng, Math.floor(count / 2), a, b);
    const rest = tile(rng, count - half.length, a, b);
    return [...half, ...rest];
}

const GENERATORS = {
    functional(rng, key, count, opts) {
        const NEXT = {
            0: [[3, 1], [4, 1], [5, 1], [1, 0.6], [2, 0.3]],
            1: [[4, 1.2], [6, 0.3], [3, 0.3]],
            2: [[5, 1], [3, 0.6]],
            3: [[4, 1], [0, 0.8], [1, 0.6], [5, 0.3]],
            4: [[0, 1.2], [5, 0.6], [3, 0.4]],
            5: [[1, 1], [3, 1], [4, 0.6], [2, 0.3]],
            6: [[0, 1], [2, 0.4]],
        };
        let degs = [0];
        for (let tries = 0; tries < 20; tries++) {
            degs = [0];
            while (degs.length < count) degs.push(rng.weighted(NEXT[degs[degs.length - 1]]));
            if (count === 1 || [1, 3, 4, 6].includes(degs[count - 1])) break; // loops back home
        }
        return degs.map(d => degreeChord(key, d, opts));
    },

    vamp(rng, key, count, opts) {
        const others = goodDegrees(key, opts).filter(d => d !== 0);
        const a = rng.pick(others), b = rng.pick(others);
        return tile(rng, count, a, b).map(d => degreeChord(key, d, opts));
    },

    pedal(rng, key, count, opts) {
        return GENERATORS.vamp(rng, key, count, opts).map(c => ({ ...c, bass: key.root }));
    },

    walk(rng, key, count, opts) {
        const n = key.scale.pcs.length;
        const degs = [0];
        while (degs.length < count) {
            const prev = degs[degs.length - 1];
            const options = [];
            for (const move of [-4, -3, -2, -1, 1, 2, 3, 4]) {
                const d = mod(prev + move, n);
                if (d === prev) continue;
                const w = (Math.abs(move) === 1 ? 0.5 : 1) * consonance(degreeChord(key, d, opts)) * (d === 0 ? 0.5 : 1);
                options.push([d, w]);
            }
            degs.push(rng.weighted(options));
        }
        return degs.map(d => degreeChord(key, d, opts));
    },

    stepwise(rng, key, count, opts) {
        const dir = rng.pick([-1, 1]);
        return Array.from({ length: count }, (_, i) => degreeChord(key, i * dir, opts));
    },

    circle(rng, key, count, opts) {
        // Roots rise by fourths and land on the tonic: ... vi ii V I.
        return Array.from({ length: count }, (_, i) => degreeChord(key, 3 * (i - count + 1), opts));
    },

    planing(rng, key, count) {
        // One chord shape moved around freely (cinematic / impressionist).
        const [tones, scale] = rng.pick([
            [[0, 4, 7], [0, 2, 4, 7, 9]],
            [[0, 3, 7], [0, 3, 5, 7, 10]],
            [[0, 2, 7], [0, 2, 5, 7, 10]],
            [[0, 5, 7], [0, 2, 5, 7, 10]],
            [[0, 4, 7, 11], [0, 2, 4, 7, 9, 11]],
            [[0, 3, 7, 10], [0, 3, 5, 7, 10]],
        ]);
        const moves = [[3, 1], [-3, 1], [4, 1], [-4, 1], [2, 0.6], [-2, 0.6], [5, 0.5], [-5, 0.5], [1, 0.3], [-1, 0.3]];
        const roots = [0];
        while (roots.length < count) roots.push(roots[roots.length - 1] + rng.weighted(moves));
        return roots.map(r => makeChord(mod(key.root + r, 12), tones, transposePcs(scale, key.root + r)));
    },

    blues(rng, key) {
        const third = key.scale.pcs.includes(4) ? 4 : 3;
        const tones = [0, third, 7, 10];
        const form = rng.chance(0.5)
            ? [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7]
            : [0, 5, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7];
        return form.map(r => makeChord(mod(key.root + r, 12), tones, key.pcs));
    },
};

/** Methods with their own chromatic language, which colour() leaves alone. */
const CHROMATIC = new Set(['planing', 'blues']);

/** Scales for an applied dominant, by the quality of the chord it leads to (harmonic minor has a major V). */
const LOCAL = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 11] };

/** The dominant of `target` (V/ii, V/vi, a major V in a minor key...), with the scale of the target's own key. */
function appliedDominant(target, size) {
    const minor = target.pcs.includes(mod(target.root + 3, 12)) && !target.pcs.includes(mod(target.root + 4, 12));
    const tones = size === 2 ? [0, 7] : [0, 4, 7, 10, minor ? 13 : 14].slice(0, Math.max(3, size));
    return { ...makeChord(mod(target.root + 7, 12), tones, transposePcs(LOCAL[minor ? 'minor' : 'major'], target.root)), colour: 'applied' };
}

/**
 * The chord on the same degree of a scale one or two notes away from the key's
 * (iv in major, IV in minor, bVII, bII...), with that scale; null if no
 * altered scale gives a different, stable chord there.
 */
function borrowedChord(rng, key, chord, opts) {
    const degree = key.scale.pcs.indexOf(mod(chord.root - key.root, 12));
    if (degree < 0) return null;
    const same = (a, b) => [...a].sort().join() === [...b].sort().join();
    for (let tries = 0; tries < 8; tries++) {
        let pcs = key.scale.pcs;
        for (let k = rng.int(1, 2); k > 0 && pcs; k--) pcs = alterScale(rng, pcs);
        if (!pcs) continue;
        const borrowed = degreeChord({ root: key.root, scale: { pcs }, pcs: transposePcs(pcs, key.root) }, degree, opts);
        if (!same(borrowed.pcs, chord.pcs) && consonance(borrowed) >= 0.7) return { ...borrowed, colour: 'borrowed' };
    }
    return null;
}

/**
 * Chromatic colour: each chord but the first is, with probability `amount`,
 * replaced by the applied dominant of the chord after it (the progression
 * loops, so the last leads back to the first) or by a borrowed chord. A pedal
 * bass stays. Melodies and bass lines follow, as every chord carries its scale.
 */
function colour(rng, key, chords, opts, amount) {
    const out = chords.slice();
    for (let i = out.length - 1; i > 0; i--) {
        if (!rng.chance(amount)) continue;
        const chord = out[i];
        const swap = rng.chance(0.5) ? appliedDominant(out[(i + 1) % out.length], opts.size) : borrowedChord(rng, key, chord, opts);
        if (swap) out[i] = chord.bass === chord.root ? swap : { ...swap, bass: chord.bass };
    }
    return out;
}

function methodWeights(style, key, meter) {
    const diatonic = key.scale.pcs.length === 7;
    const bluesy = key.scale.pcs.includes(7) && key.scale.pcs.includes(10) && ['4/4', '12/8'].includes(meter.name);
    return [
        ['functional', diatonic ? 1.3 : 0],
        ['vamp', 1],
        ['pedal', 0.4 + (1 - style.complexity) * 0.5],
        ['walk', 0.9],
        ['stepwise', diatonic ? 0.6 : 0.2],
        ['circle', diatonic ? 0.5 : 0],
        ['planing', 0.15 + style.exotic * 0.6],
        ['blues', bluesy ? 0.8 : 0],
    ];
}

/**
 * Song-wide harmonic language: method, cycle length, harmonic rhythm, chord
 * size, and the phrase lengths (in bars) that fit the cycle.
 */
export function planHarmony(rng, style, meter, key) {
    const method = rng.weighted(methodWeights(style, key, meter));
    const still = method === 'vamp' || method === 'pedal';
    const cycle = method === 'blues' ? 12 : rng.weighted([[1, still ? 0.6 : 0.1], [2, 1], [4, 2], [8, 0.8]]);
    const rhythms = [[0.5, style.complexity * 0.8], [1, 1], [2, 0.8], [4, 0.3 + (1 - style.complexity)]]
        .filter(([b]) => b <= cycle && cycle / b <= 8);
    const barsPerChord = method === 'blues' ? 1 : rng.weighted(rhythms);
    const size = rng.weighted([[2, style.grit * 0.4], [3, 1.2 - style.complexity * 0.6], [4, 0.3 + style.complexity], [5, style.complexity * 0.5]]);
    const step = rng.chance(0.08 + style.exotic * 0.15) ? 3 : 2;
    const units = method === 'blues' ? [12] : cycle >= 8 ? [cycle, cycle / 2] : [4, 2];
    return { method, cycle, barsPerChord, size, step, units };
}

function progression(rng, song, method) {
    const { cycle, barsPerChord, size, step } = song.plan;
    const count = method === 'blues' ? 12 : Math.max(1, Math.round(cycle / barsPerChord));
    const bars = method === 'blues' ? 1 : barsPerChord;
    const opts = { size, step };
    const chords = GENERATORS[method](rng, song.key, count, opts);
    const amount = CHROMATIC.has(method) ? 0 : 0.3 * song.style.complexity;
    return colour(rng.fork('colour'), song.key, chords, opts, amount).map(chord => ({ chord, bars }));
}

/** The whole song's chord timeline. Also sets section.transpose. */
export function buildTimeline(rng, song) {
    const { sections, meter, key, plan, style } = song;
    const materials = [...new Set(sections.map(s => s.material))];
    const others = methodWeights(style, key, meter).filter(([m]) => m !== 'blues');
    const progs = {};
    const shift = {};
    materials.forEach((m, i) => {
        const r = rng.fork('material', m);
        const method = i === 0 || plan.method === 'blues' || r.chance(0.55) ? plan.method : r.weighted(others);
        progs[m] = progression(r, song, method);
        shift[m] = i > 0 && r.chance(0.15) ? r.pick([5, 7, -2, 3, -3, 2]) : 0;
    });

    // Optional lift: from the last return of the climactic material onwards, up a step.
    const lift = rng.chance(0.2) ? rng.pick([1, 2]) : 0;
    const peak = sections.reduce((a, b) => (b.energy > a.energy ? b : a));
    const returns = sections.filter(s => s.material === peak.material);
    const liftFrom = lift && returns.length > 1 ? returns[returns.length - 1].index : Infinity;
    sections.forEach(s => { s.transpose = shift[s.material] + (s.index >= liftFrom ? lift : 0); });

    const regions = [];
    for (const s of sections) {
        const prog = progs[s.material];
        let at = s.start;
        for (let i = 0; at < s.end; i++) {
            const { chord, bars } = prog[i % prog.length];
            let len = bars >= 1 ? bars * meter.steps
                : (at % meter.steps === 0 ? meter.halfBar : meter.steps - meter.halfBar);
            len = Math.min(len, s.end - at);
            regions.push({ at, len, chord: transposeChord(chord, s.transpose) });
            at += len;
        }
    }

    // Cadence: the last bar is home; sometimes approached from V or IV.
    const last = sections[sections.length - 1];
    const opening = progs[sections[0].material].map(p => p.chord);
    const tonic = opening.find(c => c.root === key.root) ?? degreeChord(key, 0, { size: plan.size, step: plan.step });
    const home = transposeChord({ ...tonic, bass: tonic.root }, last.transpose);
    const lastBar = song.steps - meter.steps;
    const cut = (from) => {
        while (regions.length && regions[regions.length - 1].at >= from) regions.pop();
        const tail = regions[regions.length - 1];
        if (tail && tail.at + tail.len > from) tail.len = from - tail.at;
    };
    if (key.scale.pcs.length === 7 && song.bars >= 4 && rng.chance(0.4)) {
        cut(lastBar - meter.steps);
        const approach = degreeChord(key, rng.pick([4, 3]), { size: plan.size, step: plan.step });
        regions.push({ at: lastBar - meter.steps, len: meter.steps, chord: transposeChord(approach, last.transpose) });
    } else {
        cut(lastBar);
    }
    regions.push({ at: lastBar, len: meter.steps, chord: home });
    return regions;
}

export function chordAt(regions, step) {
    let lo = 0, hi = regions.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (regions[mid].at <= step) lo = mid; else hi = mid - 1;
    }
    return regions[lo].chord;
}

/** Regions overlapping [from, to), clipped to it. */
export function regionsIn(regions, from, to) {
    const out = [];
    for (const r of regions) {
        const a = Math.max(r.at, from), b = Math.min(r.at + r.len, to);
        if (b > a) out.push({ at: a, len: b - a, chord: r.chord });
    }
    return out;
}
