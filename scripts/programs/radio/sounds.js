/**
 * Sound design as data. A patch describes one instrument voice:
 *
 *   osc:     [{ wave, detune (cents), octave, gain }]
 *            wave = 'sine' | 'triangle' | 'square' | 'sawtooth' | { pulse: duty } | { harmonics: [...] }
 *                 | { string: { pick (brightness of the pluck, 0-1), ring (seconds to fade) } }
 *   fm:      { ratio, index, decay, sustain }      frequency modulation of every oscillator but strings
 *   noise:   level of breath noise
 *   formants: { from, to: [[freq (Hz), gain, bandwidth (Hz)], ...], glide (s) }
 *            resonances of a voice: a vowel, or a glide from one vowel to another
 *   filter:  { type, base (Hz), track (x note frequency), q, env (octaves), decay (s) }
 *   env:     { a, d, s, r }                         amplitude ADSR (seconds, sustain 0-1)
 *   vibrato: { rate, depth (cents), delay }
 *   tremolo: { rate, depth }
 *   glide:   seconds of portamento for slid notes
 *   level:   loudness compensation
 *
 * A kit describes the drums and percussion of one song:
 *
 *   kick:   { wave, f0, f1 (Hz: the pitch falls from f0 to f1), bend (s), decay, click }
 *   snare:  { tone (Hz), toneDecay, toneMix, noiseDecay, color (Hz: the noise band) }
 *   hat:    { cutoff (Hz), closed, open (decays), metal: square-wave frequencies, or null for noise }
 *   tom:    the low tom's pitch;  crash: { decay, cutoff }
 *   perc:   { conga, bongo, clave, cowbell } pitches
 *   tone:   a lowpass on the whole kit (Hz)
 *
 * Instruments and kits come in families grouped by sound world (era), so a
 * song's sounds usually belong together. Every patch and kit then gets
 * general modifiers (for patches: envelope pace, filter, sub and octave
 * layers, unison, breath, vibrato; for kits: tuning and length), so a family
 * sounds different from song to song. synth.js is the only code that turns
 * these descriptions into audio.
 */
import { ERAS } from './style.js';

const P = over => ({ osc: [{ wave: 'sine' }], env: { a: 0.005, d: 0.2, s: 0.7, r: 0.12 }, level: 1, ...over });
const pulse = r => ({ pulse: r.pick([0.125, 0.25, 0.5]) });
const string = (pick, ring) => ({ string: { pick, ring } });
/** Formants of sung vowels: [frequency (Hz), gain, bandwidth (Hz)]. */
const VOWELS = {
    a: [[800, 1, 130], [1150, 0.5, 150], [2900, 0.25, 200]],
    e: [[400, 1, 110], [1700, 0.4, 150], [2600, 0.25, 200]],
    i: [[300, 1, 100], [2200, 0.3, 150], [3000, 0.2, 200]],
    o: [[450, 1, 110], [800, 0.6, 130], [2830, 0.15, 200]],
    u: [[325, 1, 100], [700, 0.4, 120], [2530, 0.1, 200]],
};

/** A vowel, or with `glide` a move to another vowel at each note's start, sung by a voice of random size. */
function vowel(r, glide = 0) {
    const size = r.float(0.85, 1.2); // a larger voice has lower formants
    const shape = v => VOWELS[v].map(([f, gain, bw]) => [f / size, gain, bw]);
    const from = r.pick(Object.keys(VOWELS));
    return { from: shape(from), to: shape(glide ? r.pick(Object.keys(VOWELS)) : from), glide };
}

const vibrato = (r, depth = 1) => ({ rate: r.float(4.5, 6.5), depth: r.float(6, 18) * depth, delay: r.float(0.15, 0.4) });

const FAMILIES = {
    // bass
    chipBass: r => P({ osc: [{ wave: r.pick(['triangle', { pulse: 0.5 }, { pulse: 0.25 }]) }], env: { a: 0.002, d: 0.1, s: 0.85, r: 0.03 } }),
    squareBass: (r, b) => P({ osc: [{ wave: 'square' }, { wave: 'sine', gain: 0.5 }], filter: { type: 'lowpass', base: r.float(250, 700) * b, track: 1, q: r.float(1, 4), env: r.float(1, 2.5), decay: r.float(0.1, 0.3) }, env: { a: 0.003, d: 0.3, s: 0.6, r: 0.06 } }),
    sawBass: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(4, 12) }], filter: { type: 'lowpass', base: r.float(180, 500) * b, track: 1.5, q: r.float(2, 8), env: r.float(1.5, 3), decay: r.float(0.08, 0.3) }, env: { a: 0.003, d: 0.25, s: 0.6, r: 0.06 } }),
    subBass: () => P({ osc: [{ wave: 'sine' }, { wave: 'triangle', gain: 0.35 }], env: { a: 0.005, d: 0.3, s: 0.85, r: 0.08 } }),
    fmBass: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([1, 1, 2, 0.5]), index: r.float(1.5, 4), decay: r.float(0.1, 0.35), sustain: 0.15 }, env: { a: 0.003, d: 0.3, s: 0.5, r: 0.06 } }),
    pluckBass: (r, b) => P({ osc: [{ wave: 'triangle' }, { wave: 'sawtooth', gain: 0.3 }], filter: { type: 'lowpass', base: r.float(400, 900) * b, track: 1, q: 1, env: 2, decay: 0.15 }, env: { a: 0.002, d: 0.6, s: 0.25, r: 0.1 } }),
    stringBass: r => P({ osc: [{ wave: string(r.float(0.15, 0.35), r.float(1.5, 3)) }], env: { a: 0.002, d: r.float(0.8, 1.5), s: 0, r: 0.15 } }),
    acidBass: r => P({ osc: [{ wave: r.pick(['sawtooth', 'square']) }], filter: { type: 'lowpass', base: r.float(250, 500), track: 1, q: r.float(10, 18), env: r.float(2.5, 4.5), decay: r.float(0.12, 0.25) }, env: { a: 0.002, d: 0.2, s: 0.7, r: 0.04 }, glide: r.float(0.04, 0.08) }),

    // the low background drone
    drone: r => P({
        osc: [{ wave: r.pick(['sine', 'triangle']) }, { wave: 'sine', octave: 1, gain: r.float(0, 0.25) }],
        filter: { type: 'lowpass', base: r.float(120, 350), track: 0, q: r.float(0.7, 3), env: 0, decay: 1 },
        env: { a: r.float(1.5, 4), d: 1, s: 1, r: r.float(2, 5) },
        tremolo: { rate: r.float(0.05, 0.25), depth: r.float(0.15, 0.45) },
    }),

    // pads
    chipPad: r => { const w = pulse(r); return P({ osc: [{ wave: w }, { wave: w, detune: r.float(6, 12) }], env: { a: r.float(0.05, 0.3), d: 0.5, s: 0.8, r: 0.3 }, vibrato: vibrato(r, 0.7) }); },
    strings: (r, b) => P({ osc: [-1, 0, 1].map(k => ({ wave: 'sawtooth', detune: k * r.float(6, 14) })), filter: { type: 'lowpass', base: r.float(1200, 3500) * b, track: 0, q: 0.7, env: 0, decay: 1 }, env: { a: r.float(0.4, 1.2), d: 1, s: 0.85, r: r.float(0.8, 1.6) } }),
    warmPad: (r, b) => P({ osc: [{ wave: r.pick(['square', 'triangle']) }, { wave: 'triangle', detune: r.float(5, 12) }], filter: { type: 'lowpass', base: r.float(800, 2000) * b, track: 0, q: 1, env: 0, decay: 1 }, env: { a: r.float(0.3, 0.8), d: 1, s: 0.8, r: 1 } }),
    fmPad: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', detune: r.float(4, 9) }], fm: { ratio: r.pick([1, 2]), index: r.float(0.5, 1.5), decay: 1.5, sustain: 0.6 }, env: { a: r.float(0.3, 0.9), d: 1, s: 0.9, r: 1.2 } }),
    glassPad: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', octave: 2, gain: 0.15 }], fm: { ratio: 3, index: r.float(0.2, 0.5), decay: 2, sustain: 0.5 }, env: { a: r.float(0.4, 1), d: 1, s: 0.9, r: 1.5 } }),
    organ: r => P({ osc: [{ wave: { harmonics: [1, r.float(0, 0.8), r.float(0, 0.6), r.float(0, 0.5), 0, r.float(0, 0.4), 0, r.float(0, 0.3)] } }], env: { a: 0.01, d: 0.1, s: 1, r: 0.08 }, vibrato: { rate: r.float(5.5, 6.8), depth: r.float(5, 10), delay: 0 } }),
    choir: r => P({ osc: [-1, 0, 1].map(k => ({ wave: 'sawtooth', detune: k * r.float(8, 15) })), formants: vowel(r), env: { a: r.float(0.3, 0.6), d: 1, s: 0.9, r: 0.8 }, vibrato: { rate: r.float(4.5, 5.5), depth: 10, delay: 0.2 } }),
    vox: r => P({ osc: [{ wave: 'square' }, { wave: 'sawtooth', detune: r.float(5, 12) }], formants: vowel(r), env: { a: r.float(0.2, 0.6), d: 1, s: 0.85, r: 0.7 } }),

    // keys and plucks
    chipKeys: r => P({ osc: [{ wave: pulse(r) }], env: { a: 0.002, d: r.float(0.15, 0.4), s: r.float(0.3, 0.6), r: 0.05 } }),
    pluck: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'square', gain: 0.3 }], filter: { type: 'lowpass', base: r.float(500, 1300) * b, track: 0.5, q: r.float(1, 4), env: r.float(2, 3.5), decay: r.float(0.1, 0.25) }, env: { a: 0.002, d: r.float(0.4, 0.9), s: 0, r: 0.2 } }),
    brass: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(5, 10) }], filter: { type: 'lowpass', base: r.float(600, 1400) * b, track: 1, q: 1.5, env: 1.5, decay: 0.25 }, env: { a: r.float(0.03, 0.07), d: 0.3, s: 0.75, r: 0.15 } }),
    ePiano: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', octave: 1, gain: 0.15 }], fm: { ratio: 1, index: r.float(1, 2.5), decay: r.float(0.3, 0.8), sustain: 0.1 }, env: { a: 0.002, d: r.float(1.2, 2.5), s: 0.15, r: 0.35 } }),
    marimba: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: 4, index: r.float(1, 2), decay: r.float(0.03, 0.06), sustain: 0 }, env: { a: 0.001, d: r.float(0.3, 0.6), s: 0, r: 0.15 } }),
    nylon: (r, b) => P({ osc: [{ wave: string(r.float(0.25, 0.5), r.float(2, 4)) }], filter: { type: 'lowpass', base: r.float(2500, 5000) * b, track: 0, q: 0.7, env: 0.5, decay: 0.3 }, env: { a: 0.002, d: r.float(1.5, 3), s: 0, r: 0.3 } }),
    steel: (r, b) => P({ osc: [{ wave: string(r.float(0.6, 0.9), r.float(3, 6)) }, { wave: string(r.float(0.6, 0.9), 3), octave: r.chance(0.4) ? 1 : 0, detune: r.float(3, 8), gain: 0.6 }], filter: { type: 'lowpass', base: r.float(4000, 8000) * b, track: 0, q: 0.7, env: 0.5, decay: 0.2 }, env: { a: 0.001, d: r.float(1.5, 3), s: 0, r: 0.4 } }),
    koto: r => P({ osc: [{ wave: string(r.float(0.8, 1), r.float(1, 2)) }], env: { a: 0.001, d: r.float(0.8, 1.6), s: 0, r: 0.25 }, glide: r.float(0.05, 0.12) }),
    harp: (r, b) => P({ osc: [{ wave: 'triangle' }, { wave: 'sine', octave: 1, gain: 0.3 }], filter: { type: 'lowpass', base: r.float(2000, 4000) * b, track: 0, q: 0.7, env: 1, decay: 0.2 }, env: { a: 0.002, d: r.float(0.8, 1.5), s: 0, r: 0.5 } }),

    // leads
    chipLead: r => P({ osc: [{ wave: pulse(r) }], env: { a: 0.005, d: 0.2, s: 0.8, r: 0.06 }, vibrato: vibrato(r, 1.5), glide: r.chance(0.4) ? 0.04 : 0 }),
    sawLead: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(5, 15) }], filter: { type: 'lowpass', base: r.float(1500, 4000) * b, track: 0.5, q: r.float(1, 4), env: 1, decay: 0.2 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.1 }, vibrato: vibrato(r), glide: r.chance(0.5) ? r.float(0.03, 0.08) : 0 }),
    squareLead: (r, b) => P({ osc: [{ wave: r.pick(['square', { pulse: 0.3 }]) }], filter: { type: 'lowpass', base: r.float(1800, 5000) * b, track: 0.5, q: 1, env: 0.5, decay: 0.2 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.1 }, vibrato: vibrato(r) }),
    fmLead: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([1, 2, 3]), index: r.float(1, 3), decay: 0.5, sustain: 0.7 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.12 }, vibrato: vibrato(r) }),
    flute: r => P({ osc: [{ wave: 'sine' }, { wave: 'triangle', gain: 0.15 }], noise: r.float(0.05, 0.12), filter: { type: 'lowpass', base: 3000, track: 0, q: 0.7, env: 0, decay: 1 }, env: { a: r.float(0.04, 0.09), d: 0.2, s: 0.85, r: 0.12 }, vibrato: vibrato(r, 1.2) }),
    voice: r => P({ osc: [{ wave: r.pick(['sawtooth', { pulse: 0.3 }]) }], formants: vowel(r, r.float(0.1, 0.4)), env: { a: r.float(0.03, 0.08), d: 0.3, s: 0.85, r: 0.15 }, vibrato: vibrato(r, 1.3), glide: r.chance(0.5) ? r.float(0.04, 0.1) : 0 }),
    softLead: r => P({ osc: [{ wave: 'triangle' }, { wave: 'sine', octave: 1, gain: 0.2 }], env: { a: 0.02, d: 0.3, s: 0.8, r: 0.15 }, vibrato: vibrato(r) }),

    // bells
    fmBell: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([3.5, 2.76, 1.41, 4.2]), index: r.float(2, 5), decay: r.float(0.8, 2), sustain: 0.05 }, env: { a: 0.001, d: r.float(1.5, 3), s: 0, r: 0.8 } }),
    glock: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', octave: 2, gain: 0.3 }], fm: { ratio: 2.76, index: r.float(0.3, 0.8), decay: 0.4, sustain: 0 }, env: { a: 0.001, d: r.float(1, 2), s: 0, r: 0.6 } }),
    chipBell: () => P({ osc: [{ wave: 'triangle' }, { wave: { pulse: 0.125 }, octave: 1, gain: 0.2 }], env: { a: 0.001, d: 0.6, s: 0, r: 0.3 } }),
};

const KINDS = {
    bass:  { chip: ['chipBass'], analog: ['sawBass', 'squareBass', 'subBass'], fm: ['fmBass'], organic: ['pluckBass', 'subBass', 'stringBass'] },
    pad:   { chip: ['chipPad'], analog: ['strings', 'warmPad', 'vox'], fm: ['fmPad', 'glassPad'], organic: ['organ', 'choir'] },
    keys:  { chip: ['chipKeys'], analog: ['pluck', 'brass'], fm: ['ePiano', 'marimba'], organic: ['ePiano', 'harp', 'organ', 'marimba', 'nylon', 'steel'] },
    pluck: { chip: ['chipKeys'], analog: ['pluck'], fm: ['marimba', 'ePiano'], organic: ['harp', 'marimba', 'nylon', 'steel', 'koto'] },
    lead:  { chip: ['chipLead'], analog: ['sawLead', 'squareLead'], fm: ['fmLead'], organic: ['flute', 'softLead', 'koto', 'voice'] },
    bell:  { chip: ['chipBell'], analog: ['fmBell'], fm: ['fmBell', 'glock'], organic: ['glock', 'marimba'] },
};

// Rough loudness of each waveform, so bright waves don't drown soft ones.
const LOUDNESS = { sine: 1, triangle: 0.95, square: 0.5, sawtooth: 0.6, pulse: 0.6, harmonics: 0.75, string: 0.8 };
const waveName = w => (typeof w === 'string' ? w : w.pulse ? 'pulse' : w.string ? 'string' : 'harmonics');

/**
 * A patch for a kind ('bass', 'pad', ...) or a family name ('acidBass'),
 * shaped by the song's style. lowEnd: the part plays the bass register, so
 * it gets no sub layer.
 */
export function makePatch(rng, kind, style, { lowEnd = false } = {}) {
    const era = rng.chance(0.75) ? style.era : rng.pick(ERAS);
    const family = KINDS[kind] ? rng.pick(KINDS[kind][era]) : kind;
    const patch = modify(rng.fork('modifiers'), FAMILIES[family](rng, 0.6 + style.brightness * 0.8), lowEnd);
    const total = patch.osc.reduce((sum, o) => sum + (o.gain ?? 1), 0);
    const loud = patch.osc.reduce((sum, o) => sum + (o.gain ?? 1) * LOUDNESS[waveName(o.wave)], 0) / total;
    patch.level = patch.level / loud / Math.sqrt(total) * (patch.filter && patch.filter.base < 1000 ? 1.3 : 1) * (patch.formants ? 4 : 1);
    return { family, ...patch };
}

/** General modifiers on top of a family's patch, each drawn independently. */
function modify(rng, patch, lowEnd) {
    const octaves = range => Math.pow(2, rng.float(-range, range));
    const pace = octaves(0.8); // the whole envelope slower or quicker
    const out = { ...patch, osc: patch.osc.map(o => ({ ...o })), env: { ...patch.env, a: patch.env.a * pace, d: patch.env.d * pace, r: patch.env.r * pace } };
    if (patch.filter) out.filter = { ...patch.filter, base: patch.filter.base * octaves(0.7), q: patch.filter.q * octaves(0.5) };
    if (!lowEnd && rng.chance(0.25)) out.osc.push({ wave: 'sine', octave: -1, gain: rng.float(0.2, 0.5) });
    if (rng.chance(0.2)) out.osc.push({ wave: rng.pick(['sine', 'triangle']), octave: 1, gain: rng.float(0.1, 0.3) });
    if (rng.chance(0.25)) {
        const spread = rng.float(5, 15);
        out.osc.push(...patch.osc.map(o => ({ ...o, detune: (o.detune ?? 0) + spread })));
    }
    if (!patch.noise && rng.chance(0.15)) out.noise = rng.float(0.02, 0.08);
    if (!patch.vibrato && rng.chance(0.15)) out.vibrato = vibrato(rng);
    return out;
}

/** The square waves of an analog drum machine's metallic hats (Hz). */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];

const KITS = {
    /** Console drums: a pitched triangle kick, short bursts of noise. */
    chip: r => ({
        kick: { wave: 'triangle', f0: r.float(150, 300), f1: r.float(45, 70), bend: r.float(0.03, 0.08), decay: r.float(0.1, 0.25), click: 0 },
        snare: { tone: r.float(180, 300), toneDecay: 0.05, toneMix: r.float(0.4, 0.8), noiseDecay: r.float(0.06, 0.15), color: r.float(3000, 7000) },
        hat: { cutoff: r.float(7000, 10000), closed: 0.03, open: 0.15, metal: null },
        crash: { decay: r.float(0.5, 1), cutoff: 5000 },
    }),
    /** A drum machine with a long, pitched kick and metallic hats. */
    boom: r => ({
        kick: { wave: 'sine', f0: r.float(100, 160), f1: r.float(40, 52), bend: r.float(0.04, 0.12), decay: r.float(0.5, 1.1), click: r.float(0, 0.1) },
        snare: { tone: r.float(160, 240), toneDecay: r.float(0.08, 0.15), toneMix: r.float(0.5, 0.8), noiseDecay: r.float(0.1, 0.2), color: r.float(3000, 6000) },
        hat: { cutoff: r.float(7000, 9000), closed: r.float(0.03, 0.06), open: r.float(0.25, 0.5), metal: METAL },
        crash: { decay: r.float(1, 2), cutoff: 5000 },
    }),
    /** A punchy drum machine: a short kick with a click, a noisy snare. */
    punch: r => ({
        kick: { wave: 'sine', f0: r.float(180, 260), f1: r.float(45, 58), bend: r.float(0.02, 0.05), decay: r.float(0.15, 0.3), click: r.float(0.2, 0.45) },
        snare: { tone: r.float(180, 260), toneDecay: r.float(0.04, 0.08), toneMix: r.float(0.2, 0.45), noiseDecay: r.float(0.15, 0.28), color: r.float(4000, 7000) },
        hat: { cutoff: r.float(8000, 11000), closed: r.float(0.03, 0.06), open: r.float(0.2, 0.4), metal: null },
        crash: { decay: r.float(1.2, 2), cutoff: r.float(5000, 7000) },
    }),
    /** Digital and thin: a very short kick, a high snare, glassy metallic hats. */
    tight: r => ({
        kick: { wave: 'sine', f0: r.float(200, 300), f1: r.float(55, 75), bend: r.float(0.01, 0.03), decay: r.float(0.08, 0.16), click: r.float(0.3, 0.5) },
        snare: { tone: r.float(250, 350), toneDecay: r.float(0.03, 0.06), toneMix: r.float(0.3, 0.6), noiseDecay: r.float(0.06, 0.14), color: r.float(5000, 8000) },
        hat: { cutoff: r.float(9000, 12000), closed: r.float(0.02, 0.04), open: r.float(0.12, 0.25), metal: METAL.map(f => f * 1.5) },
        crash: { decay: r.float(0.6, 1.2), cutoff: r.float(6000, 8000) },
    }),
    /** A played kit: a dull kick, a rattling snare, washy cymbals. */
    acoustic: r => ({
        kick: { wave: 'sine', f0: r.float(90, 130), f1: r.float(50, 65), bend: r.float(0.02, 0.05), decay: r.float(0.2, 0.35), click: r.float(0.1, 0.25) },
        snare: { tone: r.float(170, 230), toneDecay: r.float(0.06, 0.1), toneMix: r.float(0.3, 0.5), noiseDecay: r.float(0.18, 0.3), color: r.float(1800, 3500) },
        hat: { cutoff: r.float(6000, 8500), closed: r.float(0.05, 0.09), open: r.float(0.35, 0.6), metal: null },
        crash: { decay: r.float(1.4, 2.2), cutoff: r.float(3000, 5000) },
        tone: r.float(5000, 9000),
    }),
    /** Played softly: a felt kick, a brushed snare (almost all noise), dark cymbals. */
    brush: r => ({
        kick: { wave: 'sine', f0: r.float(80, 110), f1: r.float(48, 60), bend: r.float(0.03, 0.06), decay: r.float(0.25, 0.4), click: 0 },
        snare: { tone: r.float(170, 230), toneDecay: 0.06, toneMix: r.float(0.05, 0.15), noiseDecay: r.float(0.25, 0.4), color: r.float(1500, 3000) },
        hat: { cutoff: r.float(5000, 7000), closed: r.float(0.06, 0.1), open: r.float(0.4, 0.7), metal: null },
        crash: { decay: r.float(1.5, 2.2), cutoff: r.float(2500, 4000) },
        tone: r.float(3000, 6000),
    }),
};

const KIT_ERAS = { chip: ['chip'], analog: ['boom', 'punch'], fm: ['tight', 'punch'], organic: ['acoustic', 'brush'] };

/** The longest a crash may ring (s), so the song's ring-out stays bounded. */
const CRASH_MAX = 2.3;

/**
 * Drum and percussion sounds for one song: a kit family of the song's sound
 * world (usually), tuned up or down and made longer or shorter as a whole.
 * Dark songs dull the kit further.
 */
export function makeKit(rng, style) {
    const era = rng.chance(0.75) ? style.era : rng.pick(ERAS);
    const family = rng.pick(KIT_ERAS[era]);
    const kit = KITS[family](rng);
    const tune = Math.pow(2, rng.float(-0.3, 0.3));
    const length = Math.pow(2, rng.float(-0.5, 0.5));
    const bright = 0.7 + style.brightness * 0.4;
    const { kick, snare, hat, crash } = kit;
    return {
        family,
        kick: { ...kick, f0: kick.f0 * tune, f1: kick.f1 * tune, decay: kick.decay * length },
        snare: { ...snare, tone: snare.tone * tune, toneDecay: snare.toneDecay * length, noiseDecay: snare.noiseDecay * length, color: snare.color * bright },
        hat: { ...hat, cutoff: hat.cutoff * bright, closed: hat.closed * length, open: hat.open * length, metal: hat.metal?.map(f => f * tune) ?? null },
        tom: rng.float(85, 150) * tune,
        crash: { ...crash, decay: Math.min(crash.decay * length, CRASH_MAX) },
        perc: { conga: rng.float(180, 260), bongo: rng.float(330, 450), clave: rng.float(2000, 2800), cowbell: rng.float(520, 600) },
        tone: Math.min(kit.tone ?? 20000, style.brightness < 0.3 ? rng.float(3000, 8000) : 20000),
    };
}
