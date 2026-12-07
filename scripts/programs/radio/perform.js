/**
 * Performance: the score (events in steps, per part) becomes one time-sorted
 * list of events in seconds, which is what the player schedules. Pitches
 * become sounding pitches here, in the song's tuning (tuning.js).
 *
 * This is where the players' feel lives. Every voice (a pitched part, or one
 * drum of a kit) leans steadily ahead of or behind the beat: a laid-back
 * snare, a pushing hat, a lazy bass. On top of that each onset is scattered a
 * little in time and in velocity. Notes struck together (a chord) move
 * together. How loose the band plays is the style's feel axis: at 0 the music
 * is exactly on the grid, as from a sequencer.
 *
 * The band also shapes the dynamics across sections: toward the end of a
 * section it may swell into a louder next section or fade into a quieter one
 * (velocity also brightens the tone, synth.js). The part a section focuses
 * on (texture.js) plays out a little.
 */
import { clamp } from './theory.js';

/** Largest steady lean and random scatter (seconds), and velocity scatter, at the loosest feel. */
const LEAN = 0.014;
const SCATTER = 0.008;
const VEL_SCATTER = 0.15;

/** Velocity change per unit of energy change at the end of a swell. */
const SWELL = 0.6;

/** Velocity factor of the part in focus. */
const FOCUS = 1.12;

export function perform(rng, song) {
    const end = song.duration;
    const loose = song.style.feel;
    const swell = swells(rng.fork('swells'), song);
    const { tune } = song.tuning;
    const events = [];
    song.parts.forEach((part, index) => {
        const r = rng.fork(part.name);
        // Foundation parts hold the band together, so they drift less.
        const steady = part.role === 'foundation' ? 0.5 : 1;
        const leans = {};
        const lean = voice => (leans[voice] ??= r.fork('lean', voice).float(-1, 1) * LEAN * loose * steady);
        const lift = step => (song.sections.find(s => step < s.end)?.focus === part.name ? FOCUS : 1);
        for (const e of part.events) {
            const voice = e.drum ?? 'note';
            const hand = r.fork(voice, e.at); // the same for every note of one onset
            const nudge = lean(voice) + (hand.next() + hand.next() - 1) * SCATTER * loose * steady;
            const t = Math.max(0, song.time(e.at) + (e.offset ?? 0) + nudge);
            if (t >= end) continue;
            const d = e.drum ? 0 : Math.min(song.time(e.at + e.len) - song.time(e.at), end + 1 - t);
            const vel = e.vel * swell(e.at) * lift(e.at) * (1 + (2 * hand.next() - 1) * VEL_SCATTER * loose);
            events.push({
                t, d, part: index, vel: clamp(vel, 0, 1.2), drum: e.drum,
                midi: e.drum ? undefined : tune(e.midi), slide: e.slide === undefined ? undefined : tune(e.slide), glide: e.glide,
            });
        }
    });
    return events.sort((a, b) => a.t - b.t);
}

/**
 * Velocity factor per step. Before a clear change of energy the band may
 * move toward the next section over its last bar or two (at most half the
 * section); a returning transition (same material, role and next material)
 * is played the same way each time.
 */
function swells(rng, song) {
    const { sections, meter } = song;
    const ramps = [];
    sections.slice(0, -1).forEach((s, i) => {
        const next = sections[i + 1];
        const change = next.energy - s.energy;
        const r = rng.fork(s.material, s.role, next.material);
        if (Math.abs(change) < 0.1 || !r.chance(0.6)) return;
        const length = Math.min(r.int(1, 2), s.bars / 2) * meter.steps;
        ramps.push({ from: s.end - length, to: s.end, change });
    });
    return step => {
        const ramp = ramps.find(x => step >= x.from && step < x.to);
        return ramp ? 1 + SWELL * ramp.change * ((step - ramp.from) / (ramp.to - ramp.from)) : 1;
    };
}
