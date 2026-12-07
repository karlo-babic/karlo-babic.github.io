/**
 * Texture: how the parts playing together in a section share its time and
 * the listener's attention.
 *
 * One playing part is the section's focus, the one the ear follows. Every
 * playing part gets a rhythmic layer, how often it moves:
 *
 *   slow  a note a pulse or less: held chords, drones, half-time drums
 *   mid   about two notes a pulse
 *   fast  about four notes a pulse
 *
 * Parts spread over the layers. Each part already in a layer turns the
 * others away from it, busy layers more than the slow one, and the focus
 * counts twice: a busy melody is accompanied by parts that hold still, a
 * still one by parts that move. The section's energy leans the whole band
 * slower or faster.
 *
 * Parts keep their layer, and the focus stays where it was, unless a
 * section gives a reason to change: the more loop-based the style, the
 * stronger the habit. A section that returns (same material and role)
 * returns with its texture.
 *
 * Parts declare what they can do (def.leads, def.layers) and turn their
 * layer into an idiom of their own.
 */
import { bias } from './types.js';

export const LAYERS = ['slow', 'mid', 'fast'];

/** How strongly each part already in a layer turns others away from it. */
const CROWD = { slow: 0.15, mid: 0.6, fast: 1.2 };

/** How the section's energy leans each layer; with notes too short to hear, there is no fast layer. */
const LEAN = {
    slow: e => 1.4 - e,
    mid: () => 0.8,
    fast: (e, song) => (song.fine ? 0.15 + e : 0),
};

/** Sets section.focus (a part name) and part.layers[section index] for every playing part. */
export function texture(rng, song) {
    const factors = bias(song.style, 'focus');
    const habit = 1 + 4 * song.style.repetition; // weight of carrying on as before
    const planned = new Map(); // material.role -> { focus, layers: part -> layer }
    const last = new Map();    // part -> its layer where it last played
    let lastFocus = null;
    for (const part of song.parts) part.layers = song.sections.map(() => null);

    song.sections.forEach((section, i) => {
        const key = `${section.material}.${section.role}`;
        const r = rng.fork(key);
        const before = planned.get(key);
        const playing = song.parts.filter(p => p.levels[i] > 0);
        const focus = playing.find(p => p === before?.focus)
            ?? r.weighted(playing.map(p => [p, (p.def.leads ?? 0.1) * (factors[p.name] ?? 1) * (p === lastFocus ? habit : 1)]));
        const taken = { slow: 0, mid: 0, fast: 0 };
        const layers = new Map();
        for (const part of [focus, ...playing.filter(p => p !== focus)]) {
            const weight = layer => (part.def.layers[layer] ?? 0) * LEAN[layer](section.energy, song)
                * (last.get(part) === layer ? habit : 1) / (1 + CROWD[layer] * taken[layer]);
            const layer = before?.layers.get(part) ?? r.fork(part.name).weighted(LAYERS.map(l => [l, weight(l)]));
            layers.set(part, layer);
            part.layers[i] = layer;
            last.set(part, layer);
            taken[layer] += part === focus ? 2 : 1;
        }
        section.focus = focus.name;
        lastFocus = focus;
        if (!before) planned.set(key, { focus, layers });
    });
}
