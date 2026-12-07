/**
 * compose(id) -> song. A pure function: the same id gives the same song on
 * every machine, so all listeners hear the same broadcast.
 *
 * Pipeline: style -> meter, key, harmonic plan, tempo -> form (fitted to the
 * slot) -> chord timeline -> ensemble -> arrangement -> ending kind -> parts
 * -> ending -> mix (mix.js) -> performance (perform.js): a flat, time-sorted
 * event list in seconds.
 */
import { Rng, hash } from './rng.js';
import { SLOT_SECONDS } from './clock.js';
import { mod, clamp, snap, NOTE_NAMES, pickKey } from './theory.js';
import { pickMeter } from './meter.js';
import { sampleStyle, pickTempo } from './style.js';
import { planForm } from './form.js';
import { planHarmony, buildTimeline, chordAt, regionsIn } from './harmony.js';
import { arrange } from './arrange.js';
import { chooseEnsemble, placeRegisters } from './parts/index.js';
import { makePatch, makeKit } from './sounds.js';
import { mix, ringOut } from './mix.js';
import { perform } from './perform.js';

/** Seconds of silence (and reverb tail) between songs. */
const TAIL_SECONDS = 3;

export function compose(id) {
    const rng = new Rng(hash('radio', id));
    const duration = SLOT_SECONDS - TAIL_SECONDS;
    const style = sampleStyle(id);
    const meter = pickMeter(rng.fork('meter'), style);
    const key = pickKey(rng.fork('key'), style);
    const plan = planHarmony(rng.fork('harmony plan'), style, meter, key);

    // Fit whole phrases into the slot, then derive the exact tempo from the bar count.
    const targetPulse = pickTempo(rng.fork('tempo'), style, meter);
    const targetBars = duration / ((60 / targetPulse) * meter.groups.length);
    const form = planForm(rng.fork('form'), style, { targetBars, units: plan.units });
    const bars = form.sections.reduce((sum, s) => sum + s.bars, 0);
    const steps = bars * meter.steps;
    const stepDur = duration / steps;
    form.sections.forEach(s => { s.start = s.startBar * meter.steps; s.end = s.start + s.bars * meter.steps; });

    const swingRng = rng.fork('swing');
    const swing = meter.compound ? 0 : (style.swing / 3);
    const swingUnit = stepDur * 2 < 0.2 ? 2 : swingRng.pick([1, 2]);

    const song = {
        id, style, meter, key, plan, duration,
        form: form.name, phrase: form.phrase, sections: form.sections,
        bars, steps, stepDur, swing, swingUnit,
        bpm: 60 / (stepDur * meter.pulse),
        shared: {},
    };
    // Swing warps time inside each pair of swing units: the first half stretches, the second shrinks.
    song.time = step => {
        if (!swing) return step * stepDur;
        const cell = 2 * swingUnit;
        const x = mod(step, cell);
        const long = swingUnit * (1 + swing);
        const warped = x < swingUnit ? x * (1 + swing) : long + (x - swingUnit) * (1 - swing);
        return (step - x + warped) * stepDur;
    };
    /** What is going on `seconds` into the song: { step, chord, section } (swing ignored). */
    song.at = seconds => {
        const step = clamp(Math.floor(seconds / stepDur), 0, steps - 1);
        return { step, chord: chordAt(song.chords, step), section: song.sections.find(s => step < s.end) };
    };
    song.chords = buildTimeline(rng.fork('harmony'), song);
    song.kit = makeKit(rng.fork('kit'), style);

    const defs = chooseEnsemble(rng.fork('ensemble'), style);
    const registers = placeRegisters(rng.fork('registers'), defs);
    const panRng = rng.fork('pan');
    let side = panRng.pick([-1, 1]);
    song.parts = defs.map((def, i) => {
        const pan = def.pan === 'center' ? 0 : def.pan === 'front' ? panRng.float(-0.12, 0.12) : (side = -side) * panRng.float(0.2, 0.55);
        const [reverb, delay] = def.sends;
        return {
            name: def.name, role: def.role, def, register: registers[i],
            gain: def.gain, pan, sends: { reverb: reverb * (0.5 + style.space), delay },
        };
    });
    arrange(rng.fork('arrange'), song);
    song.ending = rng.fork('ending').weighted([['hit', 0.4], ['ring', 0.3], ['fade', 0.3]]);

    for (const part of song.parts) {
        const prng = rng.fork('part', part.name);
        const { events, label = '', sound = part.def.sound } = part.def.compose(context(song, part, prng.fork('compose')));
        Object.assign(part, { events, label, sound });
        if (sound !== 'kit') part.patch = makePatch(prng.fork('sound'), sound, style);
    }

    applyEnding(song);
    Object.assign(song, mix(rng, song));
    song.events = perform(rng.fork('perform'), song);
    song.ringOut = ringOut(song);
    song.hue = rng.fork('look').int(0, 359);
    song.summary = describe(song);
    return song;
}

/**
 * What a part's compose(ctx) sees: the song, its own rng and register, and
 * helpers for walking the song. It returns { events, label?, sound? }.
 */
function context(song, part, rng) {
    const memos = new Map();
    const [quiet, loud] = part.def.dynamics ?? [1, 1];
    return {
        song, part, rng,
        meter: song.meter,
        style: song.style,
        register: part.register,
        sections: song.sections,
        shared: song.shared,
        /** Shortest comfortable note, in steps. */
        minLen: Math.max(1, Math.ceil(0.1 / song.stepDur)),
        /** Sixteenths are slow enough to be heard as distinct notes. */
        fine: song.stepDur >= 0.08,
        /** Every bar of a section: { b, bar0 } (index within the section, first step). */
        bars: section => Array.from({ length: section.bars }, (_, b) => ({ b, bar0: section.start + b * song.meter.steps })),
        chordAt: step => chordAt(song.chords, step),
        regionsIn: (from, to) => regionsIn(song.chords, from, to),
        activeSections: () => song.sections
            .map(section => ({ section, level: part.levels[section.index] }))
            .filter(x => x.level > 0),
        /** Velocity scale for a section level (0.4 .. 1), from the part's dynamics [quiet, loud]. */
        loudness: level => quiet + (loud - quiet) * level,
        /**
         * build(rng.fork(label, key)), made once per (label, key) and then reused:
         * material that returns with its section (a groove, a riff, a motif).
         */
        memo: (label, key, build) => {
            const id = `${label}/${key}`;
            if (!memos.has(id)) memos.set(id, build(rng.fork(label, key)));
            return memos.get(id);
        },
    };
}

/**
 * A final hit or a held final chord (a fade needs nothing here): nothing starts
 * after the last downbeat, and everything sounding there is cut short (hit)
 * or held (ring). A pitched part still playing into the last bar, but not on
 * its downbeat, moves its last onset there, so melodies land instead of stopping.
 */
function applyEnding(song) {
    if (song.ending === 'fade') return;
    const lastBar = song.steps - song.meter.steps;
    const home = chordAt(song.chords, lastBar);
    const len = song.ending === 'hit' ? song.meter.pulse * 2 : song.meter.steps;
    for (const part of song.parts) {
        const late = part.events.filter(e => e.at > lastBar && !e.drum);
        part.events = part.events.filter(e => e.at <= lastBar);
        if (late.length && !part.events.some(e => e.at === lastBar)) {
            const lastAt = Math.max(...late.map(e => e.at));
            part.events.push(...late.filter(e => e.at === lastAt).map(e => ({ ...e, at: lastBar, midi: snap(e.midi, home.pcs) })));
        }
        for (const e of part.events) {
            if (e.drum) continue;
            if (e.at === lastBar) e.len = len;
            else if (e.at + e.len > lastBar) e.len = lastBar - e.at;
        }
    }
}

function describe(song) {
    const colours = [...new Set(song.chords.map(r => r.chord.colour).filter(Boolean))];
    const parts = song.parts.map(p => `${p.name}${p.label ? `:${p.label}` : ''}${p.patch ? `(${p.patch.family})` : ''}`);
    return `#${song.id} · ${NOTE_NAMES[song.key.root]} ${song.key.scale.name} · ${song.meter.name} @ ${Math.round(song.bpm)}`
        + `${song.swing ? ' swing' : ''} · ${song.form} (${song.sections.map(s => s.material + s.bars).join(' ')})`
        + ` · ${song.plan.method} harmony${colours.length ? ` (${colours.join(', ')})` : ''} · ${song.style.era} · ${parts.join(', ')} · ending: ${song.ending}`;
}
