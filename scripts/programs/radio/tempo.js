/**
 * Tempo plan: how fast each section goes, relative to the song's home tempo
 * (1). It is part of the form: a tempo changes at a section, or across one,
 * for a reason the form gives (new material, a build, a return).
 *
 * The plan is generated like the form, by a grammar. A song first picks the
 * moves it uses (most songs only hold); each section then makes one of them
 * from the tempo the last section ended on. Material keeps its tempo: a
 * section that returns can come back at the tempo it was first heard at.
 *
 * Each section gets tempo: [start, end], its relative tempo at its first and
 * last step (equal unless the tempo changes across it). paced() turns the
 * plan into time. Inflections (rubato, a final
 * ritardando) are not planned here but played on top (timing.js).
 */
import { bias } from './types.js';

/**
 * Slowest and fastest pulse (per minute) a section may have. The plan is
 * scaled afterwards so the song fills its slot, which moves the home tempo
 * to somewhere between the plan's slowest and fastest tempos; so the plan's
 * spread (fastest / slowest) is kept small enough that every section stays
 * in range wherever the home tempo lands.
 */
const PULSE_RANGE = [40, 200];

/**
 * Moves: how likely a song is to use each (times the song type's factor,
 * types.js 'tempo'; hold is always available), how much a section wants it,
 * and make(g) -> [start, end]. g: { rng, style, section, prev (section),
 * now (the tempo the last section ended on), known (this section's tempo
 * when heard before, or undefined), fits(tempo) (whether it stays in range) }.
 */
const MOVES = {
    /** Carry on at the same tempo. */
    hold: {
        likely: 1,
        weight: 3,
        make: g => [g.now, g.now],
    },
    /** Back to the tempo this section was heard at before. */
    recall: {
        likely: 1,
        weight: g => (g.known !== undefined && g.known !== g.now ? 5 : 0),
        make: g => [g.known, g.known],
    },
    /** A little faster or slower for new material, the way its energy goes. */
    nudge: {
        likely: s => 0.1 + 0.4 * s.feel,
        weight: g => (g.section.material !== g.prev.material ? 1.5 : 0.2),
        make: g => {
            const rise = g.section.energy - g.prev.energy;
            const dir = g.rng.chance(0.5 + Math.max(-0.4, Math.min(0.4, 2 * rise))) ? 1 : -1;
            const t = g.now * (1 + dir * g.rng.float(0.03, 0.09));
            return g.fits(t) ? [t, t] : [g.now, g.now];
        },
    },
    /**
     * A metric modulation: new material at a tempo in a simple ratio to the
     * old, so a subdivision of the old pulse becomes the new pulse (or the
     * other way round), and the change is heard as related, not arbitrary.
     */
    modulate: {
        likely: s => 0.05 + 0.3 * s.complexity * s.exotic,
        weight: g => (g.section.material !== g.prev.material ? 1.5 : 0),
        make: g => {
            const ratios = [[3 / 2, 1], [2 / 3, 1], [4 / 3, 0.7], [3 / 4, 0.7], [2, 0.3], [1 / 2, 0.3]].filter(([k]) => g.fits(g.now * k));
            const t = ratios.length ? g.now * g.rng.weighted(ratios) : g.now;
            return [t, t];
        },
    },
    /** Speeding up across the section (above all a build), or slowing down where energy falls. */
    ramp: {
        likely: s => 0.1 + 0.4 * s.energy,
        weight: g => (g.section.ramp ? 4 : 0.3),
        make: g => {
            const up = g.section.ramp || g.rng.chance(0.5 + g.section.energy - g.prev.energy);
            const t = g.now * (up ? g.rng.float(1.04, 1.15) : g.rng.float(0.85, 0.96));
            return g.fits(t) ? [g.now, t] : [g.now, g.now];
        },
    },
};

/** Plans section.tempo for every section; returns the names of the moves made (not hold or recall). */
export function planTempo(rng, style, sections, pulse) {
    const factors = bias(style, 'tempo');
    const used = Object.keys(MOVES).filter(name => {
        const { likely } = MOVES[name];
        return rng.fork('use', name).chance(Math.min(1, (typeof likely === 'function' ? likely(style) : likely) * (factors[name] ?? 1)));
    });
    const table = Object.fromEntries(used.map(name => [name, MOVES[name]]));
    const spread = Math.min(pulse / PULSE_RANGE[0], PULSE_RANGE[1] / pulse);
    let slowest = 1, fastest = 1;
    const fits = t => Math.max(fastest, t) / Math.min(slowest, t) <= spread;
    const heard = {};
    const made = new Set();
    let now = 1;
    sections.forEach((section, i) => {
        const key = `${section.material}.${section.role}`;
        if (i === 0) {
            section.tempo = [1, 1];
        } else {
            const g = { rng: rng.fork('section', i), style, section, prev: sections[i - 1], now, known: heard[key], fits };
            const move = rng.choose(table, g);
            section.tempo = MOVES[move].make(g);
            if (section.tempo[0] !== now || section.tempo[1] !== now) made.add(move);
        }
        heard[key] ??= section.tempo[0];
        slowest = Math.min(slowest, ...section.tempo);
        fastest = Math.max(fastest, ...section.tempo);
        now = section.tempo[1];
    });
    return [...made].filter(name => name !== 'recall');
}

/**
 * The plan as time, for sections filling `duration` seconds: { pace(step)
 * (the relative tempo at a step), stepDur (seconds per step at the home
 * tempo), stepDurAt(step), shortest (seconds per step in the fastest section) }.
 */
export function paced(sections, duration) {
    const pace = step => {
        const s = sections.find(x => step < x.end) ?? sections[sections.length - 1];
        const [a, b] = s.tempo;
        return a + ((b - a) * (step - s.start)) / (s.end - s.start);
    };
    let length = 0; // the song's length in steps at the home tempo
    for (let i = 0; i < sections[sections.length - 1].end; i++) length += 1 / pace(i + 0.5);
    const stepDur = duration / length;
    return {
        pace, stepDur,
        stepDurAt: step => stepDur / pace(step),
        shortest: Math.min(...sections.map(s => stepDur / Math.max(...s.tempo))),
    };
}
