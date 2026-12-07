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

/** Which instruments play this song. Every role is optional; at least three parts, one of them pitched. */
export function chooseEnsemble(rng, style) {
    const chosen = new Set();
    const maybe = (def, p) => { if (rng.chance(p)) chosen.add(def); };

    maybe(drums, 0.1 + 0.95 * style.energy);
    maybe(perc, chosen.has(drums) ? 0.2 : 0.4);
    maybe(bass, 0.85);
    maybe(drone, (chosen.has(bass) ? 0.2 : 0.6) + 0.3 * style.space * (1 - style.energy));

    const harmony = [[pad, 0.3 + style.space * 0.6 + (1 - style.energy) * 0.3], [chords, 0.4 + style.energy * 0.6], [arp, 0.3 + style.complexity * 0.5]];
    const harmonyCount = rng.weighted([[0, 0.1], [1, 0.6], [2, 0.3]]);
    for (let i = 0; i < harmonyCount; i++) {
        const def = rng.weighted(harmony.filter(([d]) => !chosen.has(d)));
        chosen.add(def);
    }

    maybe(lead, 0.85);
    maybe(counter, chosen.has(lead) ? 0.2 + 0.35 * style.complexity : 0.5);
    maybe(riff, 0.2 + 0.3 * style.repetition);
    maybe(bells, 0.1 + 0.35 * style.space);

    const fillers = rng.shuffle([lead, pad, chords, arp, riff, bass]);
    while (chosen.size < 3 || ![...chosen].some(d => d.role !== 'rhythm')) chosen.add(fillers.find(d => !chosen.has(d)));
    return CATALOG.filter(d => chosen.has(d));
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
