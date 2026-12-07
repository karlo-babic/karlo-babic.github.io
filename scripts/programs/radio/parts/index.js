/**
 * The part catalog and ensemble selection.
 *
 * A part definition is { name, role, gain, sends, sound, compose(ctx), ... }:
 *   role:          rhythm | foundation | harmony | melody | color
 *   sends:         [reverb, delay] send levels
 *   register:      [lo, hi] MIDI range (pitched parts)
 *   dynamics:      [quiet, loud] velocity scale from the quietest to the loudest section (ctx.loudness)
 *   pan:           'center' or 'front'; otherwise parts alternate left and right
 *   lowEnd:        keeps its low frequencies (everything else is high-passed)
 *   calm, bias:    arrangement hints (plays in quiet sections; entry threshold shift)
 *   sitsOutBreaks: drops out of breakdowns
 *   echoes:        plays the theme in intros, breaks and outros that have no melody
 *   makesRoom:     moves down out of a melody's way
 * compose(ctx) returns { events, label?, sound? }: events in steps, { at, len, midi, vel, slide?, offset? }
 * or { at, drum, vel }; a label for the song summary; a sound kind replacing the default.
 * A part with several idioms keeps them in a table of { weight, ... } and picks one with rng.choose.
 * Catalog order is composition order, so later parts can read earlier ones
 * through ctx.shared (bass locks to the kick, counter-melody follows the lead,
 * bells and counter-melody quote the lead's theme).
 * Adding an instrument means adding a file here.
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

export const CATALOG = [drums, perc, bass, drone, pad, chords, arp, lead, counter, riff, bells];

/** How likely each part is to join, given the style and `has` (whether a part has joined already). */
const LIKELIHOOD = [
    [drums,   s => 0.1 + 0.95 * s.energy],
    [perc,    (s, has) => (has(drums) ? 0.2 : 0.4)],
    [bass,    () => 0.85],
    [drone,   (s, has) => (has(bass) ? 0.2 : 0.6) + 0.3 * s.space * (1 - s.energy)],
    [pad,     s => 0.3 + 0.6 * s.space + 0.3 * (1 - s.energy)],
    [chords,  s => 0.4 + 0.6 * s.energy],
    [arp,     s => 0.3 + 0.5 * s.complexity],
    [lead,    () => 0.85],
    [counter, (s, has) => (has(lead) ? 0.2 + 0.35 * s.complexity : 0.5)],
    [riff,    s => 0.2 + 0.3 * s.repetition],
    [bells,   s => 0.1 + 0.35 * s.space],
];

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
    const has = def => chosen.has(def);
    while (chosen.size < size) {
        const mustCarry = chosen.size === size - 1 && ![...chosen].some(carries);
        const options = LIKELIHOOD.filter(([def]) => !has(def) && (!mustCarry || carries(def)));
        chosen.add(rng.weighted(options.map(([def, likely]) => [def, likely(style, has)])));
    }
    return CATALOG.filter(has);
}

/** Melodies sit at a random height, and parts that make room for them step down. */
export function placeRegisters(rng, defs) {
    const melody = defs.some(d => d.role === 'melody');
    const shift = rng.int(-4, 3);
    return defs.map(def => {
        if (!def.register) return null;
        const [lo, hi] = def.register;
        if (def.role === 'melody') return [lo + shift, hi + shift];
        if (def.makesRoom && melody) return [lo - 3, hi - 7];
        return [lo, hi];
    });
}
