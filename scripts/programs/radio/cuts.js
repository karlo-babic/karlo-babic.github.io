/**
 * Cuts: edits to the written parts that concern the whole band at once, so
 * they are made after every part is composed, in this order:
 *
 *   pushes:  where a chord change arrives early (harmony.js), the bass and
 *            harmony parts play its downbeat early too;
 *   stops:   before some sections the band falls silent, or only drums and
 *            melody carry on, or everyone plays one short hit;
 *   ending:  a final hit or a held final chord.
 */
import { snap } from './theory.js';
import { chordAt } from './harmony.js';

/** Parts that articulate the harmony, and so move with a pushed chord change. */
const HARMONIC = new Set(['foundation', 'harmony']);

/** Edits the song's parts in place; returns { stops }: the kinds of stop used. */
export function cut(rng, song) {
    followPushes(song);
    const stops = stop(rng.fork('stops'), song);
    end(song);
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
        const name = r.choose(STOPS);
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
 * A final hit or a held final chord (a fade needs nothing here): nothing starts
 * after the last downbeat, and everything sounding there is cut short (hit)
 * or held (ring). A pitched part still playing into the last bar, but not on
 * its downbeat, moves its last onset there, so melodies land instead of stopping.
 */
function end(song) {
    if (song.ending === 'fade') return;
    const lastBar = song.steps - song.meter.steps;
    const home = chordAt(song.chords, lastBar);
    const len = song.ending === 'hit' ? song.meter.pulse * 2 : song.meter.steps;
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
