/**
 * Sound design as data. A patch describes one instrument voice:
 *
 *   osc:     [{ wave, detune (cents), octave, gain }]
 *            wave = 'sine' | 'triangle' | 'square' | 'sawtooth' | { pulse: duty } | { harmonics: [...] }
 *   fm:      { ratio, index, decay, sustain }      frequency modulation of every oscillator
 *   noise:   level of breath noise
 *   filter:  { type, base (Hz), track (x note frequency), q, env (octaves), decay (s) }
 *   env:     { a, d, s, r }                         amplitude ADSR (seconds, sustain 0-1)
 *   vibrato: { rate, depth (cents), delay }
 *   tremolo: { rate, depth }
 *   glide:   seconds of portamento for slid notes
 *   level:   loudness compensation
 *
 * Instruments come in families grouped by sound world (era), so a song's
 * instruments usually belong together. Every patch then gets general
 * modifiers (envelope pace, filter, sub and octave layers, unison, breath,
 * vibrato), so a family sounds different from song to song. synth.js is the
 * only code that turns these descriptions into audio.
 */
import { ERAS } from './style.js';

const P = over => ({ osc: [{ wave: 'sine' }], env: { a: 0.005, d: 0.2, s: 0.7, r: 0.12 }, level: 1, ...over });
const pulse = r => ({ pulse: r.pick([0.125, 0.25, 0.5]) });
const vibrato = (r, depth = 1) => ({ rate: r.float(4.5, 6.5), depth: r.float(6, 18) * depth, delay: r.float(0.15, 0.4) });

const FAMILIES = {
    // bass
    chipBass: r => P({ osc: [{ wave: r.pick(['triangle', { pulse: 0.5 }, { pulse: 0.25 }]) }], env: { a: 0.002, d: 0.1, s: 0.85, r: 0.03 } }),
    squareBass: (r, b) => P({ osc: [{ wave: 'square' }, { wave: 'sine', gain: 0.5 }], filter: { type: 'lowpass', base: r.float(250, 700) * b, track: 1, q: r.float(1, 4), env: r.float(1, 2.5), decay: r.float(0.1, 0.3) }, env: { a: 0.003, d: 0.3, s: 0.6, r: 0.06 } }),
    sawBass: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(4, 12) }], filter: { type: 'lowpass', base: r.float(180, 500) * b, track: 1.5, q: r.float(2, 8), env: r.float(1.5, 3), decay: r.float(0.08, 0.3) }, env: { a: 0.003, d: 0.25, s: 0.6, r: 0.06 } }),
    subBass: () => P({ osc: [{ wave: 'sine' }, { wave: 'triangle', gain: 0.35 }], env: { a: 0.005, d: 0.3, s: 0.85, r: 0.08 } }),
    fmBass: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([1, 1, 2, 0.5]), index: r.float(1.5, 4), decay: r.float(0.1, 0.35), sustain: 0.15 }, env: { a: 0.003, d: 0.3, s: 0.5, r: 0.06 } }),
    pluckBass: (r, b) => P({ osc: [{ wave: 'triangle' }, { wave: 'sawtooth', gain: 0.3 }], filter: { type: 'lowpass', base: r.float(400, 900) * b, track: 1, q: 1, env: 2, decay: 0.15 }, env: { a: 0.002, d: 0.6, s: 0.25, r: 0.1 } }),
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
    choir: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(8, 15) }], filter: { type: 'lowpass', base: r.float(900, 1600) * b, track: 0, q: r.float(3, 6), env: 0, decay: 1 }, env: { a: r.float(0.3, 0.6), d: 1, s: 0.9, r: 0.8 }, vibrato: { rate: r.float(4.5, 5.5), depth: 10, delay: 0.2 } }),

    // keys and plucks
    chipKeys: r => P({ osc: [{ wave: pulse(r) }], env: { a: 0.002, d: r.float(0.15, 0.4), s: r.float(0.3, 0.6), r: 0.05 } }),
    pluck: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'square', gain: 0.3 }], filter: { type: 'lowpass', base: r.float(500, 1300) * b, track: 0.5, q: r.float(1, 4), env: r.float(2, 3.5), decay: r.float(0.1, 0.25) }, env: { a: 0.002, d: r.float(0.4, 0.9), s: 0, r: 0.2 } }),
    brass: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(5, 10) }], filter: { type: 'lowpass', base: r.float(600, 1400) * b, track: 1, q: 1.5, env: 1.5, decay: 0.25 }, env: { a: r.float(0.03, 0.07), d: 0.3, s: 0.75, r: 0.15 } }),
    ePiano: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', octave: 1, gain: 0.15 }], fm: { ratio: 1, index: r.float(1, 2.5), decay: r.float(0.3, 0.8), sustain: 0.1 }, env: { a: 0.002, d: r.float(1.2, 2.5), s: 0.15, r: 0.35 } }),
    marimba: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: 4, index: r.float(1, 2), decay: r.float(0.03, 0.06), sustain: 0 }, env: { a: 0.001, d: r.float(0.3, 0.6), s: 0, r: 0.15 } }),
    harp: (r, b) => P({ osc: [{ wave: 'triangle' }, { wave: 'sine', octave: 1, gain: 0.3 }], filter: { type: 'lowpass', base: r.float(2000, 4000) * b, track: 0, q: 0.7, env: 1, decay: 0.2 }, env: { a: 0.002, d: r.float(0.8, 1.5), s: 0, r: 0.5 } }),

    // leads
    chipLead: r => P({ osc: [{ wave: pulse(r) }], env: { a: 0.005, d: 0.2, s: 0.8, r: 0.06 }, vibrato: vibrato(r, 1.5), glide: r.chance(0.4) ? 0.04 : 0 }),
    sawLead: (r, b) => P({ osc: [{ wave: 'sawtooth' }, { wave: 'sawtooth', detune: r.float(5, 15) }], filter: { type: 'lowpass', base: r.float(1500, 4000) * b, track: 0.5, q: r.float(1, 4), env: 1, decay: 0.2 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.1 }, vibrato: vibrato(r), glide: r.chance(0.5) ? r.float(0.03, 0.08) : 0 }),
    squareLead: (r, b) => P({ osc: [{ wave: r.pick(['square', { pulse: 0.3 }]) }], filter: { type: 'lowpass', base: r.float(1800, 5000) * b, track: 0.5, q: 1, env: 0.5, decay: 0.2 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.1 }, vibrato: vibrato(r) }),
    fmLead: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([1, 2, 3]), index: r.float(1, 3), decay: 0.5, sustain: 0.7 }, env: { a: 0.01, d: 0.3, s: 0.8, r: 0.12 }, vibrato: vibrato(r) }),
    flute: r => P({ osc: [{ wave: 'sine' }, { wave: 'triangle', gain: 0.15 }], noise: r.float(0.05, 0.12), filter: { type: 'lowpass', base: 3000, track: 0, q: 0.7, env: 0, decay: 1 }, env: { a: r.float(0.04, 0.09), d: 0.2, s: 0.85, r: 0.12 }, vibrato: vibrato(r, 1.2) }),
    softLead: r => P({ osc: [{ wave: 'triangle' }, { wave: 'sine', octave: 1, gain: 0.2 }], env: { a: 0.02, d: 0.3, s: 0.8, r: 0.15 }, vibrato: vibrato(r) }),

    // bells
    fmBell: r => P({ osc: [{ wave: 'sine' }], fm: { ratio: r.pick([3.5, 2.76, 1.41, 4.2]), index: r.float(2, 5), decay: r.float(0.8, 2), sustain: 0.05 }, env: { a: 0.001, d: r.float(1.5, 3), s: 0, r: 0.8 } }),
    glock: r => P({ osc: [{ wave: 'sine' }, { wave: 'sine', octave: 2, gain: 0.3 }], fm: { ratio: 2.76, index: r.float(0.3, 0.8), decay: 0.4, sustain: 0 }, env: { a: 0.001, d: r.float(1, 2), s: 0, r: 0.6 } }),
    chipBell: () => P({ osc: [{ wave: 'triangle' }, { wave: { pulse: 0.125 }, octave: 1, gain: 0.2 }], env: { a: 0.001, d: 0.6, s: 0, r: 0.3 } }),
};

const KINDS = {
    bass:  { chip: ['chipBass'], analog: ['sawBass', 'squareBass', 'subBass'], fm: ['fmBass'], organic: ['pluckBass', 'subBass'] },
    pad:   { chip: ['chipPad'], analog: ['strings', 'warmPad'], fm: ['fmPad', 'glassPad'], organic: ['organ', 'choir'] },
    keys:  { chip: ['chipKeys'], analog: ['pluck', 'brass'], fm: ['ePiano', 'marimba'], organic: ['ePiano', 'harp', 'organ', 'marimba'] },
    pluck: { chip: ['chipKeys'], analog: ['pluck'], fm: ['marimba', 'ePiano'], organic: ['harp', 'marimba'] },
    lead:  { chip: ['chipLead'], analog: ['sawLead', 'squareLead'], fm: ['fmLead'], organic: ['flute', 'softLead'] },
    bell:  { chip: ['chipBell'], analog: ['fmBell'], fm: ['fmBell', 'glock'], organic: ['glock', 'marimba'] },
};

// Rough loudness of each waveform, so bright waves don't drown soft ones.
const LOUDNESS = { sine: 1, triangle: 0.95, square: 0.5, sawtooth: 0.6, pulse: 0.6, harmonics: 0.75 };
const waveName = w => (typeof w === 'string' ? w : w.pulse ? 'pulse' : 'harmonics');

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
    patch.level = patch.level / loud / Math.sqrt(total) * (patch.filter && patch.filter.base < 1000 ? 1.3 : 1);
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

/** Drum and percussion sounds for one song. */
export function makeKit(rng, style) {
    const chip = style.era === 'chip';
    const boomy = rng.chance(0.25 + 0.3 * (1 - style.brightness));
    return {
        kick: {
            wave: chip ? 'triangle' : 'sine',
            f0: rng.float(110, 260), f1: rng.float(38, 58), bend: rng.float(0.02, 0.09),
            decay: boomy ? rng.float(0.4, 0.9) : rng.float(0.12, 0.3), click: rng.float(0, 0.4),
        },
        snare: { tone: rng.float(150, 260), toneDecay: rng.float(0.04, 0.1), noiseDecay: rng.float(0.08, 0.25), color: rng.float(1200, 6000), toneMix: rng.float(0.2, 0.7) },
        hat: { cutoff: rng.float(5500, 10000) * (0.7 + style.brightness * 0.4), closed: rng.float(0.025, 0.07), open: rng.float(0.18, 0.45) },
        tom: rng.float(85, 150),
        crash: { decay: rng.float(0.8, 2.2), cutoff: rng.float(3000, 7000) },
        perc: { conga: rng.float(180, 260), bongo: rng.float(330, 450), clave: rng.float(2000, 2800), cowbell: rng.float(520, 600) },
        tone: style.brightness < 0.3 || (style.era === 'organic' && rng.chance(0.5)) ? rng.float(3000, 8000) : 20000,
    };
}
