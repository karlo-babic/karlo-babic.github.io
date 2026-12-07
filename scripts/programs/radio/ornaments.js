/**
 * Ornaments: small figures players add to melody notes once the music is
 * written. A song uses a few kinds, each at its own rate, in every part that
 * carries a melody, and only where a note has room. Ornaments move in
 * neighbouring notes of the scale, take a set time in seconds (a grace note
 * sounds as quick at any tempo) and sit before the beat (offset) or inside
 * the note.
 */
import { scaleStep } from './theory.js';
import { chordAt } from './harmony.js';
import { bias } from './types.js';

/**
 * The kinds: how likely a song is to use each (times the song type's
 * factor, types.js 'ornament'), and apply(note, o) -> the events replacing
 * the note, or null where it does not fit. o: { quick (one ornament note, in
 * steps), before (free time before the note, in steps), near(dir) (the
 * neighbouring scale note above or below), rng, stepDur }.
 */
const ORNAMENTS = {
    /** A quick neighbour note just before the beat. */
    grace: {
        weight: s => 0.2 + 0.4 * s.feel,
        apply: (n, o) => (o.before < 2 * o.quick ? null : [early(n, o.near(o.rng.pick([-1, 1])), 1, o), n]),
    },
    /** The note, its neighbour, and the note again, at the start of the note. */
    mordent: {
        weight: s => 0.1 + 0.3 * s.complexity,
        apply: (n, o) => {
            if (n.len < 4 * o.quick) return null;
            return [
                { ...n, len: o.quick },
                { ...n, at: n.at + o.quick, len: o.quick, midi: o.near(o.rng.pick([-1, 1])), vel: n.vel * 0.8 },
                { ...n, at: n.at + 2 * o.quick, len: n.len - 2 * o.quick },
            ];
        },
    },
    /** The neighbours above and below wound around the note, before the beat. */
    turn: {
        weight: s => 0.15 * s.complexity,
        apply: (n, o) => (o.before < 4 * o.quick ? null : [early(n, o.near(1), 3, o), early(n, n.midi, 2, o), early(n, o.near(-1), 1, o), n]),
    },
    /** The note and the one above alternating quickly for most of its length. */
    trill: {
        weight: s => 0.1 + 0.2 * s.complexity,
        apply: (n, o) => {
            const step = 1.5 * o.quick;
            if (n.len < 8 * step) return null;
            const count = Math.floor((0.75 * n.len) / step);
            const upper = o.near(1);
            const trill = Array.from({ length: count }, (_, i) => ({ ...n, at: n.at + i * step, len: step, midi: i % 2 ? upper : n.midi, vel: n.vel * (i ? 0.75 : 1) }));
            return [...trill, { ...n, at: n.at + count * step, len: n.len - count * step }];
        },
    },
    /** Sliding up into the note from the one below. */
    scoop: {
        weight: s => 0.1 + 0.3 * s.feel,
        apply: (n, o) => [{ ...n, slide: o.near(-1), glide: o.rng.float(0.05, 0.15) }],
    },
    /** The note struck again and again through its length, as on a mandolin or koto. */
    tremolo: {
        weight: 0.15,
        apply: (n, o) => {
            const step = 2 * o.quick;
            if (n.len < 6 * step) return null;
            return Array.from({ length: Math.floor(n.len / step) }, (_, i) => ({ ...n, at: n.at + i * step, len: step, vel: n.vel * (i ? 0.7 : 1) }));
        },
    },
};

/** An ornament note `k` quick notes before `n`, timed by offset so it falls before the beat. */
const early = (n, midi, k, o) => ({ ...n, midi, len: o.quick, offset: (n.offset ?? 0) - k * o.quick * o.stepDur, vel: n.vel * 0.7 });

/** Ornaments the melody parts in place; returns the kinds played. */
export function ornament(rng, song) {
    const factors = bias(song.style, 'ornament');
    const used = Object.keys(ORNAMENTS)
        .filter(name => {
            const { weight } = ORNAMENTS[name];
            return rng.fork('use', name).chance(Math.min(1, (typeof weight === 'function' ? weight(song.style) : weight) * (factors[name] ?? 1)));
        })
        .map(name => ({ name, rate: rng.fork('rate', name).float(0.05, 0.3) }));
    if (!used.length) return [];
    const quick = rng.float(0.035, 0.07); // seconds
    const played = new Set();

    for (const part of song.parts.filter(p => p.role === 'melody')) {
        const r = rng.fork(part.name);
        const notes = part.events.slice().sort((a, b) => a.at - b.at);
        const out = [];
        notes.forEach((n, i) => {
            const chord = chordAt(song.chords, Math.floor(n.at));
            const prev = notes[i - 1], next = notes[i + 1];
            const alone = (!prev || prev.at !== n.at) && (!next || next.at !== n.at);
            const stepDur = song.stepDurAt(n.at);
            const o = {
                quick: quick / stepDur, rng: r, stepDur,
                before: prev ? n.at - (prev.at + prev.len) : n.at,
                near: dir => scaleStep(n.midi, dir, chord.scale),
            };
            let figure = null;
            for (const u of used) {
                if (!alone || figure) break;
                if (r.chance(u.rate)) figure = ORNAMENTS[u.name].apply(n, o);
                if (figure) played.add(u.name);
            }
            out.push(...(figure ?? [n]));
        });
        part.events = out;
    }
    return used.map(u => u.name).filter(name => played.has(name));
}
