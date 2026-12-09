/**
 * Bass. One of several bass idioms: held roots, pulsing quarters or eighths,
 * octave jumps, melodic lines (walking at a note a pulse), riffs on the
 * groove, broken chords, dub off-beats, acid sixteenths. Each idiom plays in some layers (texture.js); the bass keeps
 * one where it can.
 *
 * Most idioms write one bar at a time through play(pos, len, tone), where
 * tone names a note relative to the chord sounding at that step: root,
 * octave, fifth, tone (another chord tone), step (a neighbouring scale note)
 * or approach (a note leading into the next chord's root). A line writes the
 * whole section at once, as a melody through the chords' bass notes.
 */
import { mod, placeAbove, snap, scaleStep } from '../theory.js';
import { makeRhythm } from '../meter.js';
import { deriveThrough, renderLine, degrees } from '../lines.js';

const IDIOMS = {
    sustain: {
        weight: ({ style }) => 0.4 + (1 - style.energy),
        layers: ['slow'],
        bar({ ctx, bar0, play }) {
            for (const reg of ctx.regionsIn(bar0, bar0 + ctx.meter.steps)) play(reg.at - bar0, reg.len, 'root');
        },
    },
    pulse: {
        weight: ({ style }) => 0.5 + style.energy * 0.5,
        layers: ['slow', 'mid'],
        bar({ ctx: { meter }, layer, b, r, play, beforeChange }) {
            const grid = layer === 'slow' ? meter.pulse : 2;
            for (let p = 0; p < meter.steps; p += grid) {
                play(p, grid * 0.8 + 0.2, beforeChange(p) && r.chance(0.3) ? 'approach' : (p > 0 && b % 2 && r.chance(0.15) ? 'fifth' : 'root'));
            }
        },
    },
    octave: {
        weight: ({ meter, style }) => (meter.compound ? 0.1 : 0.2 + style.energy * 0.4),
        layers: ['mid'],
        bar({ ctx: { meter }, play }) {
            for (let p = 0; p < meter.steps; p += 2) play(p, 1, (p / 2) % 2 ? 'octave' : 'root');
        },
    },
    /** A line through the chords' bass notes (lines.js): a walk at a note a pulse, a melodic bass when faster. */
    line: {
        weight: ({ style }) => 0.2 + style.swing + style.complexity * 0.4,
        layers: ['slow', 'mid'],
        relations: ['lock', 'answer', 'apart'],
        section({ ctx, section, layer, relation, vel }) {
            const [low] = ctx.register;
            const lo = low + 3, hi = low + 22;
            const points = through(ctx, section, lo, hi);
            const line = ctx.memo('line', `${layer}.${relation}.${points.map(p => `${p.at}:${p.deg}`).join(' ')}`, r => deriveThrough(r, ctx, section, points, {
                lo, hi, density: layer === 'slow' ? 0.85 : 1.6, legato: r.float(0.75, 0.95), echo: 0.5, lean: ctx.lean(relation),
            }));
            return renderLine(ctx, section, line, { lo, hi, vel });
        },
    },
    riff: {
        weight: 0.8,
        layers: ['mid'],
        relations: ['lock', 'answer', 'apart'],
        bar({ ctx, section, relation, play }) {
            for (const n of ctx.memo('riff', `${section.material}.${relation}`, r => makeRiff(r, ctx, relation))) play(n.at, n.len, n.tone);
        },
    },
    broken: {
        weight: 0.5,
        layers: ['mid'],
        bar({ ctx: { meter }, r, vel, play }) {
            const cell = r.pick([['root', 'fifth', 'octave', 'fifth'], ['root', 'tone', 'fifth', 'tone'], ['root', 'octave', 'fifth', 'octave']]);
            for (let p = 0, i = 0; p < meter.steps; p += 2, i++) play(p, 2, cell[i % cell.length], vel * (p === 0 ? 1 : 0.85));
        },
    },
    offbeat: {
        weight: 0.3,
        layers: ['slow'],
        relations: ['answer'],
        bar({ ctx: { meter }, r, play }) {
            meter.starts.forEach((p, i) => play(p + meter.groups[i] / 2, meter.groups[i] / 2, i % 2 ? r.pick(['fifth', 'tone', 'root']) : 'root'));
        },
    },
    acid: {
        weight: ({ style }) => 0.1 + style.grit * 0.5,
        layers: ['fast'],
        sound: 'acidBass',
        bar({ ctx: { meter }, section, b, r, vel, play }) {
            for (let p = 0; p < meter.steps; p++) {
                if (p > 0 && !r.fork(section.material, b % 2, p).chance(0.6)) continue;
                const pr = r.fork('n', section.material, b % 2, p);
                play(p, 1, p === 0 ? 'root' : pr.weighted([['root', 2], ['octave', 1], ['tone', 0.8], ['step', 0.6]]),
                    vel * (pr.chance(0.3) ? 1 : 0.7), pr.chance(0.25));
            }
        },
    },
};

/**
 * The bass notes a line goes through: each chord's (on the nearest even step,
 * so pushed chords keep the line on its grid), each in the octave nearest
 * the one before, and the next section's at the end.
 */
function through(ctx, section, lo, hi) {
    const space = degrees(ctx, section, lo, hi);
    const size = ctx.song.key.scale.pcs.length;
    const len = section.end - section.start;
    const degreeOf = pc => space.degreeOf(pc) ?? space.degreeOf(mod(pc - 1, 12)) ?? space.degreeOf(mod(pc + 1, 12)) ?? 0;
    const marks = ctx.regionsIn(section.start, section.end).map(reg => ({ at: 2 * Math.round((reg.at - section.start) / 2), pc: reg.chord.bass }));
    marks.push({ at: len, pc: ctx.chordAt(section.end).bass });
    const points = [];
    let prev = Math.round((space.lo + space.hi) / 3);
    for (const { at, pc } of marks) {
        if (points.length && at <= points[points.length - 1].at) continue;
        const base = degreeOf(pc);
        const options = [-2, -1, 0, 1, 2].map(k => base + k * size).filter(deg => deg >= space.lo && deg <= space.hi);
        const deg = options.reduce((a, b) => (Math.abs(b - prev) < Math.abs(a - prev) ? b : a), options[0] ?? base);
        points.push({ at, deg });
        prev = deg;
    }
    if (points[0].at > 0) points[0].at = 0;
    return points;
}

/** A one-bar riff: a rhythm in its relation to the groove, and a tone for every note. */
function makeRiff(r, ctx, relation) {
    const { meter, fine } = ctx;
    const notes = makeRhythm(r, meter, 1, {
        density: r.float(1, 2.2), syncopation: r.float(0.3, 0.8), grid: fine ? 1 : 2, legato: r.float(0.5, 0.95), lean: ctx.lean(relation),
    });
    notes.forEach((n, i) => { n.tone = i === 0 ? 'root' : r.weighted([['root', 3], ['octave', 1], ['fifth', 1], ['tone', 0.6], ['step', 0.5]]); });
    return notes;
}

export default {
    name: 'bass',
    role: 'foundation',
    likely: () => 0.85,
    gain: 0.75,
    sends: [0, 0],
    pan: 'center',
    lowEnd: true,
    sound: 'bass',
    register: [28, 55],
    dynamics: [0.75, 1],
    leads: 0.3,
    layers: { slow: 1, mid: 1, fast: 0.4 },
    relations: { lock: 1, answer: 0.2, apart: 0.4 },

    compose(ctx) {
        const { rng, meter } = ctx;
        const steps = meter.steps;
        const used = new Set();

        const low = ctx.register[0] + 3;
        const rootOf = chord => placeAbove(chord.bass, low);
        const toneAbove = (chord, root, n) => {
            const pcs = chord.pcs.filter(p => p !== mod(root, 12));
            return pcs.length ? placeAbove(pcs[n % pcs.length], root + 1) : root + 12;
        };
        const fifthOf = (chord, root) => (chord.pcs.includes(mod(root + 7, 12)) ? root + 7 : toneAbove(chord, root, 1));

        const events = [];
        let prev = null;
        for (const { section, level, layer, relation } of ctx.activeSections()) {
            const name = ctx.choose(IDIOMS, layer, relation);
            used.add(name);
            const r = rng.fork('section', section.material);
            const vel = ctx.loudness(level);
            if (IDIOMS[name].section) {
                events.push(...IDIOMS[name].section({ ctx, section, layer, relation, vel }));
                prev = events[events.length - 1] ?? prev;
                continue;
            }
            const end = section.end;
            /** The next chord change within two bars of `at` (and in this section), or null. */
            const nextChange = at => {
                const here = ctx.chordAt(at);
                for (let p = at + 1; p < end && p < at + steps * 2; p++) if (ctx.chordAt(p) !== here) return p;
                return null;
            };
            for (const { b, bar0 } of ctx.bars(section)) {
                const pitch = (tone, at, b, pos) => {
                    const chord = ctx.chordAt(at);
                    const root = rootOf(chord);
                    if (tone === 'octave') return root + 12;
                    if (tone === 'fifth') return fifthOf(chord, root);
                    if (tone === 'tone') return toneAbove(chord, root, b + pos);
                    if (tone === 'step') return scaleStep(root, r.pick([-1, 1, 2]), chord.scale);
                    if (tone === 'approach') {
                        const change = nextChange(at);
                        const target = change !== null ? rootOf(ctx.chordAt(change)) : root;
                        return r.chance(0.5) ? target + r.pick([-1, 1]) : snap(target + r.pick([-2, 2]), chord.scale);
                    }
                    return root;
                };
                const play = (pos, len, tone, v = vel, slide = false) => {
                    const at = bar0 + pos;
                    if (at >= end) return;
                    const midi = pitch(tone, at, b, pos);
                    events.push({ at, len: Math.max(1, Math.min(len, end - at)), midi, vel: v, slide: slide && prev ? prev.midi : undefined });
                    prev = { at, midi };
                };
                const beforeChange = pos => { const c = nextChange(bar0 + pos); return c !== null && c <= bar0 + pos + meter.pulse; };
                IDIOMS[name].bar({ ctx, section, layer, relation, b, bar0, r, vel, play, beforeChange });
            }
        }
        const names = [...used];
        return { events, label: names.join('+'), sound: names.map(n => IDIOMS[n].sound).find(Boolean) };
    },
};
