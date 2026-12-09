/**
 * Drum kits as data. A kit is made in two steps.
 *
 * Its character: the settings of each group of drums, sampled from the
 * ranges of a kit family (families are regions of one space, not presets):
 *
 *   kick:    { wave, from, to (Hz: the pitch falls from one to the other), bend (s), decay, click }
 *   snare:   { pitch, body (level of the drum's tone), bodyDecay, decay (of the rattle), color (Hz) }
 *   hat:     { cutoff (Hz), closed, open (decays), metal (square-wave pitches, or null for noise) }
 *   crash:   { decay, cutoff }
 *   tom:     { pitch (the low tom), decay }
 *   hand:    { conga, bongo (pitches), decay }
 *   clap:    { color, decay }
 *   rim, clave, cowbell: { pitch }
 *   shaker:  { cutoff, decay }
 *
 * Each group usually comes from the kit's family and sometimes from another,
 * as a producer mixes kits. The whole character is then tuned, lengthened
 * and brightened (every setting knows what it measures: MEASURES).
 *
 * Its voices: each drum the parts can play, as layers that synth.js sounds:
 *
 *   { source: 'tone', wave, from, to, bend, decay, level }    a pitched sweep
 *   { source: 'noise', filter, decay, level, at?, attack? }  filtered noise (at: delay in s)
 *   { source: 'metal', freqs, filter, decay, level }        square waves at inharmonic pitches
 *
 * filter: { type, freq, q }; its frequency rises with velocity.
 */
import { WORLDS, worldFor } from './worlds.js';

/** The square waves of an analog drum machine's metallic hats (Hz). */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];

/** Groups every family shares unless it has its own. */
const COMMON = r => ({
    tom: { pitch: r.float(85, 150), decay: 0.3 },
    hand: { conga: r.float(180, 260), bongo: r.float(330, 450), decay: 0.2 },
    clap: { color: r.float(900, 1600), decay: 0.18 },
    rim: { pitch: r.float(1500, 1900) },
    clave: { pitch: r.float(2000, 2800) },
    cowbell: { pitch: r.float(520, 600) },
    shaker: { cutoff: r.float(5000, 7500), decay: 0.06 },
});

export const KITS = {
    /** Console drums: a pitched triangle kick, short bursts of noise. */
    chip: r => ({
        kick: { wave: 'triangle', from: r.float(150, 300), to: r.float(45, 70), bend: r.float(0.03, 0.08), decay: r.float(0.1, 0.25), click: 0 },
        snare: { pitch: r.float(180, 300), body: r.float(0.4, 0.8), bodyDecay: 0.05, decay: r.float(0.06, 0.15), color: r.float(3000, 7000) },
        hat: { cutoff: r.float(7000, 10000), closed: 0.03, open: 0.15, metal: null },
        crash: { decay: r.float(0.5, 1), cutoff: 5000 },
        tom: { pitch: r.float(110, 200), decay: 0.15 },
    }),
    /** A drum machine with a long, pitched kick and metallic hats. */
    boom: r => ({
        kick: { wave: 'sine', from: r.float(100, 160), to: r.float(40, 52), bend: r.float(0.04, 0.12), decay: r.float(0.5, 1.1), click: r.float(0, 0.1) },
        snare: { pitch: r.float(160, 240), body: r.float(0.5, 0.8), bodyDecay: r.float(0.08, 0.15), decay: r.float(0.1, 0.2), color: r.float(3000, 6000) },
        hat: { cutoff: r.float(7000, 9000), closed: r.float(0.03, 0.06), open: r.float(0.25, 0.5), metal: METAL },
        crash: { decay: r.float(1, 2), cutoff: 5000 },
        tom: { pitch: r.float(70, 120), decay: r.float(0.3, 0.6) },
        clap: { color: r.float(1000, 1400), decay: r.float(0.15, 0.3) },
    }),
    /** A punchy drum machine: a short kick with a click, a noisy snare. */
    punch: r => ({
        kick: { wave: 'sine', from: r.float(180, 260), to: r.float(45, 58), bend: r.float(0.02, 0.05), decay: r.float(0.15, 0.3), click: r.float(0.2, 0.45) },
        snare: { pitch: r.float(180, 260), body: r.float(0.2, 0.45), bodyDecay: r.float(0.04, 0.08), decay: r.float(0.15, 0.28), color: r.float(4000, 7000) },
        hat: { cutoff: r.float(8000, 11000), closed: r.float(0.03, 0.06), open: r.float(0.2, 0.4), metal: null },
        crash: { decay: r.float(1.2, 2), cutoff: r.float(5000, 7000) },
    }),
    /** Digital and thin: a very short kick, a high snare, glassy metallic hats. */
    tight: r => ({
        kick: { wave: 'sine', from: r.float(200, 300), to: r.float(55, 75), bend: r.float(0.01, 0.03), decay: r.float(0.08, 0.16), click: r.float(0.3, 0.5) },
        snare: { pitch: r.float(250, 350), body: r.float(0.3, 0.6), bodyDecay: r.float(0.03, 0.06), decay: r.float(0.06, 0.14), color: r.float(5000, 8000) },
        hat: { cutoff: r.float(9000, 12000), closed: r.float(0.02, 0.04), open: r.float(0.12, 0.25), metal: METAL.map(f => f * 1.5) },
        crash: { decay: r.float(0.6, 1.2), cutoff: r.float(6000, 8000) },
        clap: { color: r.float(1500, 2500), decay: r.float(0.08, 0.14) },
    }),
    /** A played kit: a dull kick, a rattling snare, washy cymbals. */
    acoustic: r => ({
        kick: { wave: 'sine', from: r.float(90, 130), to: r.float(50, 65), bend: r.float(0.02, 0.05), decay: r.float(0.2, 0.35), click: r.float(0.1, 0.25) },
        snare: { pitch: r.float(170, 230), body: r.float(0.3, 0.5), bodyDecay: r.float(0.06, 0.1), decay: r.float(0.18, 0.3), color: r.float(1800, 3500) },
        hat: { cutoff: r.float(6000, 8500), closed: r.float(0.05, 0.09), open: r.float(0.35, 0.6), metal: null },
        crash: { decay: r.float(1.4, 2.2), cutoff: r.float(3000, 5000) },
        tom: { pitch: r.float(80, 130), decay: r.float(0.3, 0.5) },
        tone: r.float(5000, 9000),
    }),
    /** Played softly: a felt kick, a brushed snare (almost all noise), dark cymbals. */
    brush: r => ({
        kick: { wave: 'sine', from: r.float(80, 110), to: r.float(48, 60), bend: r.float(0.03, 0.06), decay: r.float(0.25, 0.4), click: 0 },
        snare: { pitch: r.float(170, 230), body: r.float(0.05, 0.15), bodyDecay: 0.06, decay: r.float(0.25, 0.4), color: r.float(1500, 3000) },
        hat: { cutoff: r.float(5000, 7000), closed: r.float(0.06, 0.1), open: r.float(0.4, 0.7), metal: null },
        crash: { decay: r.float(1.5, 2.2), cutoff: r.float(2500, 4000) },
        shaker: { cutoff: r.float(3500, 5000), decay: r.float(0.08, 0.14) },
        tone: r.float(3000, 6000),
    }),
};

/** What a setting measures, for the kit-wide modifiers: a pitch, a length, or a colour (a filter frequency). */
const MEASURES = {
    from: 'pitch', to: 'pitch', pitch: 'pitch', conga: 'pitch', bongo: 'pitch', metal: 'pitch',
    decay: 'length', bodyDecay: 'length', closed: 'length', open: 'length',
    color: 'colour', cutoff: 'colour',
};

/** No drum rings longer than this (s), so a song's ring-out stays bounded. */
const RING_MAX = 2.3;

const tone = (wave, from, to, bend, decay, level) => ({ source: 'tone', wave, from, to, bend, decay, level });
const noise = (type, freq, q, decay, level, extra = {}) => ({ source: 'noise', filter: { type, freq, q }, decay, level, ...extra });
const metal = (freqs, type, freq, decay, level) => ({ source: 'metal', freqs, filter: { type, freq, q: 0.7 }, decay, level });
const hand = (pitch, decay, level) => [tone('sine', pitch * 1.15, pitch, 0.02, decay, level)];
const tom = ratio => ({ tom: t }) => [tone('sine', t.pitch * ratio * 1.6, t.pitch * ratio, 0.05, t.decay, 0.8)];
const hat = (open, level) => ({ hat: h }) => {
    const decay = open ? h.open : h.closed, cutoff = open ? h.cutoff * 0.9 : h.cutoff;
    return [h.metal ? metal(h.metal, 'highpass', cutoff, decay, 0.4) : noise('highpass', cutoff, 0.7, decay, level)];
};

/** Every drum the parts can play, as layers made from the character. */
const VOICES = {
    kick: ({ kick: k }) => [tone(k.wave, k.from, k.to, k.bend, k.decay, 1.1), ...(k.click ? [noise('highpass', 2000, 0.7, 0.012, k.click)] : [])],
    snare: ({ snare: s }) => [tone('triangle', s.pitch * 1.3, s.pitch, 0.02, s.bodyDecay, s.body), noise('bandpass', s.color, 0.8, s.decay, 0.6)],
    clap: ({ clap: c }) => [0, 0.011, 0.022].map((at, i) => noise('bandpass', c.color, 1.2, i === 2 ? c.decay : 0.012, 0.5, { at })),
    rim: ({ rim }) => [tone('triangle', rim.pitch, rim.pitch, 0, 0.03, 0.4), noise('bandpass', rim.pitch * 1.75, 2, 0.02, 0.2)],
    hat: hat(false, 0.3),
    open: hat(true, 0.25),
    crash: ({ crash: c }) => [noise('highpass', c.cutoff, 0.7, c.decay, 0.3)],
    tomLow: tom(1), tomMid: tom(1.33), tomHigh: tom(1.78),
    conga: ({ hand: h }) => hand(h.conga, h.decay, 0.7),
    congaLow: ({ hand: h }) => hand(h.conga * 0.72, h.decay, 0.7),
    bongo: ({ hand: h }) => hand(h.bongo, h.decay, 0.7),
    clave: ({ clave }) => [tone('sine', clave.pitch, clave.pitch, 0, 0.05, 0.35)],
    cowbell: ({ cowbell }) => [metal([1, 1.48].map(m => cowbell.pitch * m), 'bandpass', cowbell.pitch * 2, 0.3, 0.18)],
    shaker: ({ shaker: s }) => [noise('highpass', s.cutoff, 0.7, s.decay, 0.15, { attack: 0.01 })],
};

/**
 * The drums of one song: { family, voices: { name: layers }, tone (a lowpass
 * on the whole kit, Hz), ring (the longest a drum sounds, s) }. The family
 * comes from a world of the palette (as the song leans on each, style.lean
 * 'kit'); dark songs dull the kit.
 */
export function makeKit(rng, { palette, style }) {
    const family = rng.weighted(WORLDS[worldFor(rng, palette, 'kits')].kits.map(k => [k, style.lean('kit', k)]));
    const own = { ...COMMON(rng.fork('common')), ...KITS[family](rng.fork(family)) };
    const borrowed = new Set();
    const character = Object.fromEntries(Object.entries(own).map(([group, settings]) => {
        if (group === 'tone' || !rng.chance(0.2)) return [group, settings];
        const other = rng.pick(Object.keys(KITS).filter(k => k !== family));
        const theirs = KITS[other](rng.fork(other))[group];
        if (!theirs) return [group, settings];
        borrowed.add(other);
        return [group, theirs];
    }));

    const factor = {
        pitch: Math.pow(2, rng.float(-0.3, 0.3)),
        length: Math.pow(2, rng.float(-0.5, 0.5)),
        colour: 0.7 + style.brightness * 0.4,
    };
    const scale = (key, v) => {
        const f = factor[MEASURES[key]] ?? 1;
        const scaled = Array.isArray(v) ? v.map(x => x * f) : typeof v === 'number' ? v * f : v;
        return MEASURES[key] === 'length' ? Math.min(scaled, RING_MAX) : scaled;
    };
    for (const group of Object.keys(character)) {
        if (group !== 'tone') character[group] = Object.fromEntries(Object.entries(character[group]).map(([k, v]) => [k, scale(k, v)]));
    }

    const voices = Object.fromEntries(Object.entries(VOICES).map(([name, make]) => [name, make(character)]));
    const ring = Math.max(...Object.values(voices).flat().map(l => (l.at ?? 0) + l.decay * 1.5 + 0.05));
    const tone = Math.min(character.tone ?? 20000, style.brightness < 0.3 ? rng.float(3000, 8000) : 20000);
    return { family: [family, ...borrowed].join('+'), voices, tone, ring };
}
