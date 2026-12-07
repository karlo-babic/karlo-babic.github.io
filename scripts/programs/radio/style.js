/**
 * A song's style is a point in a continuous space, not a genre label. Every
 * axis is uniform, so no region of the space is favoured; later choices lean
 * on these values so the result is coherent.
 *
 * Within every block of BLOCK consecutive songs, each axis visits each of
 * BLOCK equal strata exactly once (a Latin hypercube), so any stretch of
 * listening covers the space evenly.
 */
import { Rng, hash } from './rng.js';
import { mod } from './theory.js';

/** Sound worlds: a song's instruments mostly come from one of these. */
export const ERAS = ['chip', 'analog', 'fm', 'organic'];

const BLOCK = 8; // songs, i.e. 16 minutes of broadcast

export function sampleStyle(id) {
    const block = Math.floor(id / BLOCK);
    const slot = mod(id, BLOCK);
    const u = axis => {
        const stratum = new Rng(hash('style', block, axis)).shuffle([...Array(BLOCK).keys()])[slot];
        return (stratum + new Rng(hash('style', id, axis)).next()) / BLOCK;
    };
    const swing = u('swing');
    return {
        energy: u('energy'),         // calm .. driving
        complexity: u('complexity'), // plain .. intricate (harmony, syncopation)
        mood: 2 * u('mood') - 1,     // dark .. bright (scale choice)
        exotic: u('exotic'),         // familiar .. unusual (scales, meters, harmony)
        brightness: u('brightness'), // dull .. bright timbre
        space: u('space'),           // dry and dense .. spacious (reverb, delay, fewer parts)
        grit: u('grit'),             // clean .. dirty
        repetition: u('repetition'), // developing .. loop-based
        feel: u('feel'),             // sequenced and exact .. played and loose (timing, dynamics)
        swing: swing < 0.3 ? 0.25 + 2.5 * swing : 0, // 30% of songs swing, by 0.25 .. 1 of a full triplet
        era: ERAS[Math.floor(u('era') * ERAS.length)],
    };
}

/** Target pulse rate (beats per minute of the meter's pulse), before fitting to the slot. */
export function pickTempo(rng, style, meter) {
    const u = 0.65 * rng.next() + 0.35 * style.energy;
    const bpm = 52 * Math.pow(3.4, u); // 52 .. 177
    return meter.compound ? bpm * 0.7 : bpm;
}
