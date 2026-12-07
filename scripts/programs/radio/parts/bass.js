/**
 * Bass. One of several bass idioms, each a rule for which chord-relative note
 * goes on which beat: held roots, pulsing eighths, octave jumps, walking
 * lines, kick-locked riffs, broken chords, dub off-beats, acid sixteenths.
 *
 * An idiom writes one bar at a time through play(pos, len, tone), where tone
 * names a note relative to the chord sounding at that step: root, octave,
 * fifth, tone (another chord tone), step (a neighbouring scale note) or
 * approach (a note leading into the next chord's root).
 */
import { mod, placeAbove, snap, scaleStep } from '../theory.js';
import { makeRhythm } from '../melody.js';

const IDIOMS = {
    sustain: {
        weight: ({ style }) => 0.4 + (1 - style.energy),
        bar({ ctx, bar0, play }) {
            for (const reg of ctx.regionsIn(bar0, bar0 + ctx.meter.steps)) play(reg.at - bar0, reg.len, 'root');
        },
    },
    pulse: {
        weight: ({ style }) => 0.5 + style.energy * 0.5,
        bar({ ctx: { meter, style, fine }, b, r, play, beforeChange }) {
            const grid = style.energy > 0.6 && fine ? 2 : meter.pulse;
            for (let p = 0; p < meter.steps; p += grid) {
                play(p, grid * 0.8 + 0.2, beforeChange(p) && r.chance(0.3) ? 'approach' : (p > 0 && b % 2 && r.chance(0.15) ? 'fifth' : 'root'));
            }
        },
    },
    octave: {
        weight: ({ meter, style }) => (meter.compound ? 0.1 : 0.2 + style.energy * 0.4),
        bar({ ctx: { meter }, play }) {
            for (let p = 0; p < meter.steps; p += 2) play(p, 1, (p / 2) % 2 ? 'octave' : 'root');
        },
    },
    walking: {
        weight: ({ style }) => 0.2 + style.swing + style.complexity * 0.4,
        bar({ ctx: { meter }, r, play, beforeChange }) {
            meter.starts.forEach((p, i) => {
                const tone = i === 0 ? 'root' : beforeChange(p) ? 'approach' : r.pick(['tone', 'fifth', 'step', 'octave']);
                play(p, meter.groups[i], tone);
            });
        },
    },
    riff: {
        weight: 0.8,
        bar({ ctx, section, play }) {
            for (const n of ctx.memo('riff', section.material, r => makeRiff(r, ctx, section.material))) play(n.at, n.len, n.tone);
        },
    },
    broken: {
        weight: 0.5,
        bar({ ctx: { meter }, r, vel, play }) {
            const cell = r.pick([['root', 'fifth', 'octave', 'fifth'], ['root', 'tone', 'fifth', 'tone'], ['root', 'octave', 'fifth', 'octave']]);
            for (let p = 0, i = 0; p < meter.steps; p += 2, i++) play(p, 2, cell[i % cell.length], vel * (p === 0 ? 1 : 0.85));
        },
    },
    offbeat: {
        weight: 0.3,
        bar({ ctx: { meter }, r, play }) {
            meter.starts.forEach((p, i) => play(p + meter.groups[i] / 2, meter.groups[i] / 2, i % 2 ? r.pick(['fifth', 'tone', 'root']) : 'root'));
        },
    },
    acid: {
        weight: ({ style, fine }) => (fine ? 0.1 + style.grit * 0.5 : 0),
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

/** A one-bar riff for a material: its own rhythm, often locked to the kick, and a tone for every note. */
function makeRiff(r, ctx, material) {
    const { meter, fine } = ctx;
    const notes = makeRhythm(r, meter, 1, { density: r.float(1, 2.2), syncopation: r.float(0.3, 0.8), grid: fine ? 1 : 2, legato: r.float(0.5, 0.95) });
    const kick = ctx.shared.kick?.[material];
    if (kick && r.chance(0.6)) {
        const ats = new Set(notes.map(n => n.at));
        kick.forEach((k, p) => { if (k && !ats.has(p)) notes.push({ at: p, len: 2 }); });
        notes.sort((a, b) => a.at - b.at);
        notes.forEach((n, i) => { n.len = Math.max(1, Math.min(n.len, (notes[i + 1]?.at ?? meter.steps) - n.at)); });
    }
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

    compose(ctx) {
        const { rng, meter } = ctx;
        const steps = meter.steps;
        const name = rng.choose(IDIOMS, ctx);
        const idiom = IDIOMS[name];

        const low = ctx.register[0] + 3;
        const rootOf = chord => placeAbove(chord.bass, low);
        const toneAbove = (chord, root, n) => {
            const pcs = chord.pcs.filter(p => p !== mod(root, 12));
            return pcs.length ? placeAbove(pcs[n % pcs.length], root + 1) : root + 12;
        };
        const fifthOf = (chord, root) => (chord.pcs.includes(mod(root + 7, 12)) ? root + 7 : toneAbove(chord, root, 1));

        const events = [];
        let prev = null;
        for (const { section, level } of ctx.activeSections()) {
            const r = rng.fork('section', section.material);
            const vel = ctx.loudness(level);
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
                idiom.bar({ ctx, section, b, bar0, r, vel, play, beforeChange });
            }
        }
        return { events, label: name, sound: idiom.sound };
    },
};
