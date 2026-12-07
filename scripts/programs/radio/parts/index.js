/**
 * The part catalog and ensemble selection.
 *
 * A part definition is { name, role, likely, gain, sends, sound, compose(ctx), ... }:
 *   role:          rhythm | foundation | harmony | melody | color
 *   likely:        (style, has) -> how likely the part joins a song; has(name): whether that part joined already
 *   sends:         [reverb, delay] send levels
 *   register:      [lo, hi] MIDI range (pitched parts)
 *   dynamics:      [quiet, loud] velocity scale from the quietest to the loudest section (ctx.loudness)
 *   leads:         how likely the part is a section's focus (texture.js)
 *   layers:        { slow, mid, fast }: how readily it plays in each rhythmic layer (texture.js);
 *                  ctx.activeSections() gives each section's layer, and the part plays it
 *   pan:           'center' or 'front'; otherwise parts alternate left and right
 *   lowEnd:        keeps its low frequencies (everything else is high-passed)
 *   calm, bias:    arrangement hints (plays in quiet sections; entry threshold shift)
 *   sitsOutBreaks: drops out of breakdowns
 *   echoes:        plays the theme in intros, breaks and outros that have no melody
 *   makesRoom:     moves down out of a melody's way
 * compose(ctx) returns { events, label?, sound? }: events in steps, { at, len, midi, vel, slide?, glide?, offset? }
 * (slide: the pitch to glide from, over glide seconds or the patch's; offset: seconds off the step)
 * or { at, drum, vel }; a label for the song summary; a sound kind replacing the default.
 * A part with several idioms keeps them in a table of { weight, layers?, ... } and picks one with
 * ctx.choose(table, layer) (so song types can lean on them, types.js).
 * Catalog order is composition order, so later parts can read earlier ones
 * through ctx.shared (bass locks to the kick, counter-melody follows the lead,
 * bells and counter-melody quote the lead's theme).
 * Adding an instrument means adding a file here and listing it in CATALOG.
 */
import { clamp } from '../theory.js';
import { bias } from '../types.js';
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

export const CATALOG = [drums, perc, bass, drone, pad, loops, chords, arp, lead, counter, riff, bells, cloud];

/** Parts that can carry a song on their own (not only rhythm or bass). */
const carries = def => def.role !== 'rhythm' && def.role !== 'foundation';

/**
 * Which instruments play this song: from a solo to eight parts, fewer the
 * more spacious the style, drawn one by one by likelihood. At least one part
 * carries the music (a melody, harmony or colour part).
 */
export function chooseEnsemble(rng, style) {
    const size = 1 + Math.floor(8 * clamp(1 - style.space + rng.float(-0.1, 0.1), 0, 0.999));
    const factors = bias(style, 'part');
    const chosen = new Set();
    const has = name => [...chosen].some(def => def.name === name);
    while (chosen.size < size) {
        const mustCarry = chosen.size === size - 1 && ![...chosen].some(carries);
        const options = CATALOG.filter(def => !chosen.has(def) && (!mustCarry || carries(def)));
        chosen.add(rng.weighted(options.map(def => [def, def.likely(style, has) * (factors[def.name] ?? 1)])));
    }
    return CATALOG.filter(def => chosen.has(def));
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
