/**
 * The song's mix: reverb and delay sends, a tone filter, a chain of insert
 * effects, sidechain pumping and a loudness trim; their automation over the
 * song (filter sweeps, the fade-out); and how long the song keeps sounding
 * after its last note. player.js builds the audio graph from this
 * description.
 */
import { clamp } from './theory.js';
import { WORLDS } from './worlds.js';
import { bias } from './types.js';
import { ENDINGS } from './cuts.js';

/** Share of the song a fade-out ending takes. */
const FADE = 0.12;

/** The median song's estimated loudness, which every song is trimmed towards. */
const LOUDNESS_TARGET = 0.63;

export function mix(rng, song) {
    const fx = chooseFx(rng.fork('fx'), song);
    const automation = automate(rng.fork('automation'), song, fx);
    return { fx, automation };
}

function chooseFx(rng, song) {
    const { style } = song;
    const pulse = song.stepDur * song.meter.pulse;
    const delayTime = rng.pick([0.75, 0.5, 1, 2 / 3]) * pulse;
    return {
        reverb: { seconds: 0.6 + style.space * 3.4, damp: 0.3 + (1 - style.brightness) * 0.6, mix: 0.5 + style.space * 0.7 },
        delay: style.space > 0.35 && rng.chance(0.65) && delayTime < 1.5
            ? { time: delayTime, feedback: rng.float(0.2, 0.5), tone: rng.float(1500, 5000) } : null,
        tone: style.brightness < 0.25 ? rng.float(3500, 8000) : 20000,
        inserts: inserts(rng.fork('inserts'), song),
        pump: pump(rng.fork('pump'), song),
        trim: trim(song),
    };
}

/**
 * Gain towards the target loudness. The loudness is a model: the RMS over the
 * song of every note's amplitude (velocity, part gain, patch level), each note
 * counted for as long as it sounds at level. So the trim corrects only half
 * the difference (in dB), and at most 6 dB either way.
 */
function trim(song) {
    let energy = 0;
    for (const e of song.events) {
        const part = song.parts[e.part];
        const amp = e.vel * part.gain * (part.patch?.level ?? 1);
        const env = part.patch?.env;
        const sounding = e.drum ? 0.15 : env.s > 0.2 ? e.d * env.s * env.s : Math.min(e.d, env.d);
        energy += amp * amp * sounding;
    }
    const loudness = Math.sqrt(energy / song.duration);
    return clamp(Math.sqrt(LOUDNESS_TARGET / Math.max(loudness, 1e-3)), 0.5, 2);
}

/**
 * Insert effects on the song bus, in chain order: how likely each is for a
 * song (times the song type's factor, types.js 'fx'), and its settings.
 * player.js has a builder for each type.
 */
const INSERTS = {
    /** Soft saturation, harder the grittier the song. { amount } */
    drive: {
        likely: s => (s.style.grit > 0.6 ? 1 : 0),
        make: (rng, s) => ({ amount: (s.style.grit - 0.6) * 5 }),
    },
    /** Bit reduction, for lo-fi worlds. { bits } */
    crush: {
        likely: s => (WORLDS[s.style.world].lofi && s.style.grit > 0.75 ? 1 : 0),
        make: rng => ({ bits: rng.int(6, 8) }),
    },
    /** Tape wobble: a slowly swung delay, fully wet, so the pitch drifts. { depth (s), rate (Hz), mix } */
    wobble: {
        likely: s => 0.35 * s.style.grit,
        make: rng => ({ depth: rng.float(0.0006, 0.0018), rate: rng.float(0.3, 1), mix: 1 }),
    },
    /** Chorus: a faster swung delay mixed with the dry sound, a shimmer. { depth (s), rate (Hz), mix } */
    chorus: {
        likely: s => 0.4 * s.style.space,
        make: rng => ({ depth: rng.float(0.0015, 0.004), rate: rng.float(0.5, 1.5), mix: rng.float(0.35, 0.55) }),
    },
    /** Phaser: notches sweeping slowly through the sound. { rate (Hz), base (Hz), depth (share of base), stages, mix } */
    phaser: {
        likely: s => 0.25 * s.style.exotic,
        make: rng => ({ rate: rng.float(0.1, 0.6), base: rng.float(300, 1200), depth: rng.float(0.5, 0.9), stages: rng.pick([4, 6]), mix: 0.5 }),
    },
    /** Tremolo in time with the beat; a square shape chops the sound (a gate). { rate (Hz), depth, shape } */
    tremolo: {
        likely: s => 0.25 * s.style.repetition,
        make: (rng, s) => ({ rate: rng.pick([0.5, 1, 2]) / (s.stepDur * s.meter.pulse), depth: rng.float(0.3, 0.8), shape: rng.pick(['sine', 'triangle', 'square']) }),
    },
};

/** The song's insert chain: [{ type, ...settings }] in chain order. */
function inserts(rng, song) {
    const factors = bias(song.style, 'fx');
    return Object.entries(INSERTS).flatMap(([type, insert]) => {
        const r = rng.fork(type);
        return r.chance(Math.min(1, insert.likely(song) * (factors[type] ?? 1))) ? [{ type, ...insert.make(r, song) }] : [];
    });
}

/**
 * Sidechain pumping: everything but the percussion ducks under each kick and
 * swells back within the beat. For energetic, sequenced music with a kick.
 */
function pump(rng, song) {
    const { style } = song;
    const kick = song.parts.some(p => p.events.some(e => e.drum === 'kick'));
    if (!kick || !rng.chance(style.energy * (1 - style.feel))) return null;
    return { depth: rng.float(0.3, 0.7), release: rng.float(0.5, 0.9) * song.stepDur * song.meter.pulse };
}

/**
 * Filter sweeps over a section (form.js sweep): how likely, and the cutoff
 * curve from its start a to its end b (seconds), given the open cutoff.
 */
const SWEEPS = {
    /** Closes at once, then opens across the section (a build). */
    rise: { chance: 1, curve: (a, b, open) => [[a, open], [a + 0.01, 600], [b - 0.01, open]] },
    /** Muffled for the section, as if from the next room (a break). */
    dip:  { chance: 0.5, curve: (a, b, open) => [[a, open], [a + 0.01, 1800], [b - 0.01, 1800], [b, open]] },
    /** Opens from dark across the section (an intro). */
    open: { chance: 0.35, curve: (a, b, open) => [[a, 400], [b, open]] },
};

/** Song-bus filter sweeps and the fade-out. */
function automate(rng, song, fx) {
    const T = step => song.time(step);
    const tone = [[0, fx.tone]];
    for (const s of song.sections) {
        const sweep = SWEEPS[s.sweep];
        if (sweep && rng.chance(sweep.chance)) tone.push(...sweep.curve(T(s.start), T(s.end), fx.tone));
    }
    const gain = [[0, 1]];
    if (ENDINGS[song.ending].fade) {
        const last = song.sections[song.sections.length - 1];
        gain.push([Math.max(T(last.start), song.duration * (1 - FADE)), 1], [song.duration, 0]);
    }
    return { tone: tone.sort((x, y) => x[0] - y[0]), gain };
}

/** Seconds from the song's start until it is silent: the last release, then the reverb tail. */
export function ringOut(song) {
    const lastEnd = Math.max(0, ...song.events.map(e => e.t + e.d));
    const release = Math.max(song.kit.ring, ...song.parts.filter(p => p.patch).map(p => p.patch.env.r * 1.3 + 0.05));
    return lastEnd + release + song.fx.reverb.seconds;
}
