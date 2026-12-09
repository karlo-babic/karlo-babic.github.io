/**
 * Cuts: edits to the written parts that concern the whole band at once, so
 * they are made after every part is composed, in this order:
 *
 *   pushes:  where a chord change arrives early (harmony.js), the bass and
 *            harmony parts play its downbeat early too;
 *   stops:   before some sections the band falls silent, or only drums and
 *            melody carry on, or everyone plays one short hit;
 *   ending:  the way the song ends (ENDINGS).
 */
import { snap } from './theory.js';
import { chordAt } from './harmony.js';

/**
 * Endings: how likely each is (times the song's lean, style.lean 'ending'),
 * and how the band plays it. hold: how long the last downbeat
 * sounds (steps), with nothing starting after it; fade: the mix fades the
 * song out instead (mix.js); leave: the parts drop out one by one first.
 */
export const ENDINGS = {
    /** One short hit on the last downbeat. */
    hit: { weight: 0.4, hold: meter => meter.pulse * 2 },
    /** A final chord, held for a bar and ringing out. */
    ring: { weight: 0.3, hold: meter => meter.steps },
    /** The band plays on as the song fades. */
    fade: { weight: 0.3, fade: true },
    /** The parts leave one by one, and the last rings out alone. */
    dissolve: { weight: 0.3, hold: meter => meter.steps, leave: true },
};

export const pickEnding = (rng, style) => rng.choose(ENDINGS, null, name => style.lean('ending', name));

/** Parts that articulate the harmony, and so move with a pushed chord change. */
const HARMONIC = new Set(['foundation', 'harmony']);

/** Edits the song's parts in place; returns { stops }: the kinds of stop used. */
export function cut(rng, song) {
    followPushes(song);
    const stops = stop(rng.fork('stops'), song);
    end(rng.fork('ending'), song);
    return { stops };
}

/**
 * Each pushed region starts `push` steps before its downbeat. A harmonic part
 * with nothing of its own in that gap moves its downbeat notes into it, and
 * whatever it was holding stops there.
 */
function followPushes(song) {
    for (const region of song.chords) {
        if (!region.push) continue;
        const from = region.at, downbeat = from + region.push;
        for (const part of song.parts) {
            if (!HARMONIC.has(part.role) || part.events.some(e => e.at >= from && e.at < downbeat)) continue;
            const moved = part.events.filter(e => e.at === downbeat);
            if (!moved.length) continue;
            silence(part, from, from);
            for (const e of moved) { e.at = from; e.len += region.push; }
        }
    }
}

/** Kinds of stop: how many steps before the section's end it starts, and who plays on. */
const STOPS = {
    /** Everyone rests on the section's last pulse. */
    breath: { weight: 1, gap: meter => meter.groups[meter.groups.length - 1], keeps: () => false },
    /** The band drops out for the last half bar; drums and melody carry on. */
    break:  { weight: 1, gap: meter => meter.steps - meter.halfBar, keeps: role => role === 'rhythm' || role === 'melody' },
    /** Everyone plays the last bar's downbeat short, then rests. */
    hit:    { weight: 0.6, gap: meter => meter.steps, keeps: () => false, hit: true },
};

/**
 * Stops before some sections that do not drop in energy. Energetic songs are
 * likelier to have them; a returning transition (same material, role and
 * next material) stops the same way each time. Returns the kinds used.
 */
function stop(rng, song) {
    const { sections, meter } = song;
    const likely = rng.chance(0.3 + 0.4 * song.style.energy) ? rng.float(0.3, 0.9) : 0;
    const used = [];
    sections.slice(0, -1).forEach((s, i) => {
        const next = sections[i + 1];
        const r = rng.fork(s.material, s.role, next.material);
        if (s.bars < 2 || next.energy < s.energy - 0.05 || !r.chance(likely)) return;
        const name = r.choose(STOPS, null, kind => song.style.lean('stop', kind));
        const kind = STOPS[name];
        const from = s.end - kind.gap(meter);
        for (const part of song.parts) {
            if (kind.keeps(part.role)) continue;
            silence(part, from, s.end, kind.hit);
            // The hit: what starts on the stop's first step stays, one pulse long.
            if (kind.hit) for (const e of part.events) if (e.at === from && !e.drum) e.len = Math.min(e.len, meter.pulse);
        }
        used.push(name);
    });
    return used;
}

/**
 * Nothing of the part starts in [from, to) (onsets at `from` stay if
 * `keepFirst`), and notes sounding into `from` end there. With to === from it
 * only cuts what is held into `from`.
 */
function silence(part, from, to, keepFirst = false) {
    part.events = part.events.filter(e => e.at < from || e.at >= to || (keepFirst && e.at === from));
    for (const e of part.events) if (!e.drum && e.at < from && e.at + e.len > from) e.len = from - e.at;
}

/**
 * The ending (a fade needs nothing here): nothing starts after the last
 * downbeat, and everything sounding there lasts as the ending holds it. A
 * pitched part still playing into the last bar, but not on its downbeat,
 * moves its last onset there, so melodies land instead of stopping.
 */
function end(rng, song) {
    const ending = ENDINGS[song.ending];
    if (ending.leave) leave(rng, song);
    if (!ending.hold) return;
    const lastBar = song.steps - song.meter.steps;
    const home = chordAt(song.chords, lastBar);
    const len = ending.hold(song.meter);
    for (const part of song.parts) {
        const late = part.events.filter(e => e.at > lastBar && !e.drum);
        part.events = part.events.filter(e => e.at <= lastBar);
        if (late.length && !part.events.some(e => e.at === lastBar)) {
            const lastAt = Math.max(...late.map(e => e.at));
            part.events.push(...late.filter(e => e.at === lastAt).map(e => ({ ...e, at: lastBar, midi: snap(e.midi, home.pcs) })));
        }
        for (const e of part.events) {
            if (e.drum) continue;
            if (e.at === lastBar) e.len = len;
            else if (e.at + e.len > lastBar) e.len = lastBar - e.at;
        }
    }
}

/**
 * Parts drop out one by one at bar lines over the last section (at least the
 * last four bars); one part, pitched if there is one, stays to the end.
 */
function leave(rng, song) {
    const { meter } = song;
    const lastBar = song.steps - meter.steps;
    const from = Math.max(0, Math.min(song.sections[song.sections.length - 1].start, lastBar - 4 * meter.steps));
    const order = rng.shuffle(song.parts.filter(p => p.events.some(e => e.at >= from)));
    const stays = order.find(p => p.role !== 'rhythm') ?? order[order.length - 1];
    const leaving = order.filter(p => p !== stays);
    const bars = (lastBar - from) / meter.steps;
    leaving.forEach((part, i) => silence(part, from + Math.floor(((i + 1) / (leaving.length + 1)) * bars) * meter.steps, song.steps));
}
