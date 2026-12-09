/**
 * The part catalog and ensemble selection.
 *
 * A part definition is { name, role, likely, gain, sends, sound, compose(ctx), ... }:
 *   role:          rhythm | foundation | harmony | melody | color
 *   likely:        (style, has) -> how likely the part joins a song; has(name): whether that part joined already
 *   sends:         [reverb, delay] send levels
 *   register:      [lo, hi] MIDI range (pitched parts), moved up or down to make room (placeRegisters)
 *   dynamics:      [quiet, loud] velocity scale from the quietest to the loudest section (ctx.loudness)
 *   leads:         how likely the part is a section's focus (texture.js)
 *   layers:        { slow, mid, fast }: how readily it plays in each rhythmic layer (texture.js)
 *   relations:     { lock, answer, apart }: how readily it locks to the groove, answers it, or keeps apart (texture.js; apart if absent)
 *                  ctx.activeSections() gives each section's layer and relation, and the part plays them
 *   pan:           'center' or 'front'; otherwise parts alternate left and right
 *   lowEnd:        keeps its low frequencies (everything else is high-passed)
 *   calm, entry:   arrangement hints (plays in quiet sections; shift of its entry threshold, higher enters later)
 *   sitsOutBreaks: drops out of breakdowns
 *   echoes:        recalls the lead in intros, breaks and outros that have no melody
 * compose(ctx) returns { events, label?, sound? }: events in steps, { at, len, midi, vel, slide?, glide?, offset? }
 * (slide: the pitch to glide from, over glide seconds or the patch's; offset: seconds off the step)
 * or { at, drum, vel }; a label for the song summary; a sound kind replacing the default.
 * A part with several idioms keeps them in a table of { weight, layers?, relations?, ... } and picks
 * one with ctx.choose(table, layer, relation): one that plays in the section's layer and keeps its
 * relation to the groove, as the song leans on it (style.lean).
 * Every part plays to the same texture plan (texture.js), so composition order does not matter
 * except where one part follows another's notes: catalog order is composition order, and later
 * parts read earlier ones through ctx.shared (the counter-melody follows the lead; it, riffs
 * and bells recall the lead's figures from its memory).
 * Adding an instrument means adding a file here and listing it in CATALOG.
 */
import { clamp } from '../theory.js';
import drums from './drums.js';
import perc from './perc.js';
import bass from './bass.js';
import drone from './drone.js';
import pad from './pad.js';
import chords from './chords.js';
import arp from './arp.js';
import lead from './lead.js';
import counter from './counter.js';
import riff from './riff.js';
import bells from './bells.js';
import cloud from './cloud.js';
import loops from './loops.js';

const CATALOG = [drums, perc, bass, drone, pad, loops, chords, arp, lead, counter, riff, bells, cloud];

/** Parts that can carry a song on their own (not only rhythm or bass). */
const carries = def => def.role !== 'rhythm' && def.role !== 'foundation';

/**
 * Which instruments play this song: from a solo to eight parts, fewer the
 * more spacious the style, drawn one by one by likelihood. At least one part
 * carries the music (a melody, harmony or colour part).
 */
export function chooseEnsemble(rng, style) {
    const size = 1 + Math.floor(8 * clamp(1 - style.space + rng.float(-0.1, 0.1), 0, 0.999));
    const chosen = new Set();
    const has = name => [...chosen].some(def => def.name === name);
    while (chosen.size < size) {
        const mustCarry = chosen.size === size - 1 && ![...chosen].some(carries);
        const options = CATALOG.filter(def => !chosen.has(def) && (!mustCarry || carries(def)));
        chosen.add(rng.weighted(options.map(def => [def, def.likely(style, has) * style.lean('part', def.name)])));
    }
    return CATALOG.filter(def => chosen.has(def));
}

/** How far (semitones) a part's register may move to make room: [down, up]. */
const SHIFT = [-9, 6];

/**
 * Registers, so the parts sit in bands of their own. The first melody takes
 * its range at a random height and the foundation keeps its own; every
 * other pitched part then moves its range to where it overlaps the parts
 * already placed least (a melody's range counting double), staying near its
 * own range where it can. Returns [lo, hi] per definition, or null.
 */
export function placeRegisters(rng, defs) {
    const placed = [];
    const overlap = ([a, b], [c, d]) => Math.max(0, Math.min(b, d) - Math.max(a, c));
    const cost = range => placed.reduce((sum, p) => sum + overlap(range, p.range) * (p.def.role === 'melody' ? 2 : 1), 0);
    const order = [
        ...defs.filter(d => d.role === 'melody').slice(0, 1),
        ...defs.filter(d => d.role === 'foundation'),
        ...defs.filter(d => d.role !== 'foundation'),
    ];
    for (const def of new Set(order)) {
        if (!def.register) continue;
        const [lo, hi] = def.register;
        const shifts = !placed.length && def.role === 'melody' ? [rng.int(-4, 3)]
            : def.role === 'foundation' ? [0]
            : Array.from({ length: SHIFT[1] - SHIFT[0] + 1 }, (_, k) => SHIFT[0] + k);
        const best = rng.weighted(shifts.map(k => [k, Math.exp(-(cost([lo + k, hi + k]) + 0.5 * Math.abs(k)) / 4)]));
        placed.push({ def, range: [lo + best, hi + best] });
    }
    return defs.map(def => placed.find(p => p.def === def)?.range ?? null);
}
