/**
 * Bass. One of several bass idioms, each a rule for which chord-relative note
 * goes on which beat: held roots, pulsing eighths, octave jumps, walking
 * lines, kick-locked riffs, broken chords, dub off-beats, acid sixteenths.
 */
import { mod, placeAbove, snap, scaleStep } from '../theory.js';
import { makeRhythm } from '../melody.js';

export default {
    name: 'bass',
    role: 'foundation',
    gain: 0.75,
    sends: [0, 0],
    pan: 'center',
    lowEnd: true,
    sound: 'bass',
    register: [28, 55],

    compose(ctx) {
        const { rng, meter, style, fine } = ctx;
        const steps = meter.steps;
        const kind = rng.weighted([
            ['sustain', 0.4 + (1 - style.energy)],
            ['pulse', 0.5 + style.energy * 0.5],
            ['octave', meter.compound ? 0.1 : 0.2 + style.energy * 0.4],
            ['walking', 0.2 + style.swing + style.complexity * 0.4],
            ['riff', 0.8],
            ['broken', 0.5],
            ['offbeat', 0.3],
            ['acid', fine ? 0.1 + style.grit * 0.5 : 0],
        ]);
        ctx.label(kind);
        if (kind === 'acid') ctx.useSound('acidBass');

        const low = ctx.register[0] + 3;
        const rootOf = chord => placeAbove(chord.bass, low);
        const toneAbove = (chord, root, n) => {
            const pcs = chord.pcs.filter(p => p !== mod(root, 12));
            return pcs.length ? placeAbove(pcs[n % pcs.length], root + 1) : root + 12;
        };
        const fifthOf = (chord, root) => (chord.pcs.includes(mod(root + 7, 12)) ? root + 7 : toneAbove(chord, root, 1));

        // Per-material riff: rhythm (locked to the kick when there is one) and a degree pattern.
        const riffs = {};
        const riffFor = material => {
            if (!riffs[material]) {
                const r = rng.fork('riff', material);
                const notes = makeRhythm(r, meter, 1, { density: r.float(1, 2.2), syncopation: r.float(0.3, 0.8), grid: fine ? 1 : 2, legato: r.float(0.5, 0.95) });
                const kick = ctx.shared.kick?.[material];
                if (kick && r.chance(0.6)) {
                    const ats = new Set(notes.map(n => n.at));
                    kick.forEach((k, p) => { if (k && !ats.has(p)) notes.push({ at: p, len: 2 }); });
                    notes.sort((a, b) => a.at - b.at);
                    notes.forEach((n, i) => { n.len = Math.max(1, Math.min(n.len, (notes[i + 1]?.at ?? steps) - n.at)); });
                }
                notes.forEach((n, i) => { n.tone = i === 0 ? 'root' : r.weighted([['root', 3], ['octave', 1], ['fifth', 1], ['tone', 0.6], ['step', 0.5]]); });
                riffs[material] = notes;
            }
            return riffs[material];
        };

        const events = [];
        let prev = null;
        const push = (at, len, midi, vel, slide = false) => {
            events.push({ at, len, midi, vel, slide: slide && prev ? prev.midi : undefined });
            prev = { at, midi };
        };

        for (const { section, level } of ctx.activeSections()) {
            const r = rng.fork('section', section.material);
            const vel = 0.75 + 0.25 * level;
            const sectionEnd = section.end;
            for (const { b, bar0 } of ctx.bars(section)) {
                const nextChordAt = at => {
                    const here = ctx.chordAt(at);
                    for (let p = at + 1; p < sectionEnd && p < at + steps * 2; p++) if (ctx.chordAt(p) !== here) return p;
                    return null;
                };
                const play = (pos, len, tone, v = vel, slide = false) => {
                    const at = bar0 + pos;
                    if (at >= sectionEnd) return;
                    const chord = ctx.chordAt(at);
                    const root = rootOf(chord);
                    let midi = root;
                    if (tone === 'octave') midi = root + 12;
                    else if (tone === 'fifth') midi = fifthOf(chord, root);
                    else if (tone === 'tone') midi = toneAbove(chord, root, b + pos);
                    else if (tone === 'step') midi = scaleStep(root, r.pick([-1, 1, 2]), chord.scale);
                    else if (tone === 'approach') {
                        const change = nextChordAt(at);
                        const target = change !== null ? rootOf(ctx.chordAt(change)) : root;
                        midi = r.chance(0.5) ? target + r.pick([-1, 1]) : snap(target + r.pick([-2, 2]), chord.scale);
                    }
                    push(at, Math.max(1, Math.min(len, sectionEnd - at)), midi, v, slide);
                };
                const before = (pos) => { const c = nextChordAt(bar0 + pos); return c !== null && c <= bar0 + pos + meter.pulse; };

                if (kind === 'sustain') {
                    for (const reg of ctx.regionsIn(bar0, bar0 + steps)) play(reg.at - bar0, reg.len, 'root');
                } else if (kind === 'pulse') {
                    const grid = style.energy > 0.6 && fine ? 2 : meter.pulse;
                    for (let p = 0; p < steps; p += grid) play(p, grid * 0.8 + 0.2, before(p) && r.chance(0.3) ? 'approach' : (p > 0 && b % 2 && r.chance(0.15) ? 'fifth' : 'root'));
                } else if (kind === 'octave') {
                    for (let p = 0; p < steps; p += 2) play(p, 1, (p / 2) % 2 ? 'octave' : 'root');
                } else if (kind === 'walking') {
                    meter.starts.forEach((p, i) => {
                        const tone = i === 0 ? 'root' : before(p) ? 'approach' : r.pick(['tone', 'fifth', 'step', 'octave']);
                        play(p, meter.groups[i], tone);
                    });
                } else if (kind === 'riff') {
                    for (const n of riffFor(section.material)) play(n.at, n.len, n.tone);
                } else if (kind === 'broken') {
                    const cell = r.pick([['root', 'fifth', 'octave', 'fifth'], ['root', 'tone', 'fifth', 'tone'], ['root', 'octave', 'fifth', 'octave']]);
                    for (let p = 0, i = 0; p < steps; p += 2, i++) play(p, 2, cell[i % cell.length], vel * (p === 0 ? 1 : 0.85));
                } else if (kind === 'offbeat') {
                    meter.starts.forEach((p, i) => play(p + meter.groups[i] / 2, meter.groups[i] / 2, i % 2 ? r.pick(['fifth', 'tone', 'root']) : 'root'));
                } else if (kind === 'acid') {
                    for (let p = 0; p < steps; p++) {
                        if (p > 0 && !r.fork(section.material, b % 2, p).chance(0.6)) continue;
                        const pr = r.fork('n', section.material, b % 2, p);
                        play(p, 1, p === 0 ? 'root' : pr.weighted([['root', 2], ['octave', 1], ['tone', 0.8], ['step', 0.6]]),
                            vel * (pr.chance(0.3) ? 1 : 0.7), pr.chance(0.25));
                    }
                }
            }
        }
        return events;
    },
};
