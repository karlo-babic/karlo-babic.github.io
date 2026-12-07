/**
 * compose(id) -> song. A pure function: the same id gives the same song on
 * every machine, so all listeners hear the same broadcast.
 *
 * Pipeline: style (type, world, axes: style.js) -> meter, key, harmonic plan,
 * tempo -> form (fitted to the slot) -> chord timeline -> palette and kit ->
 * ensemble -> arrangement -> ending kind -> parts
 * -> cuts (cuts.js: pushes, stops, ending) -> ornaments (ornaments.js) ->
 * timing (timing.js: swing and tempo changes) -> performance (perform.js): a
 * flat, time-sorted event list in seconds -> mix (mix.js).
 */
import { Rng, hash } from './rng.js';
import { SLOT_SECONDS } from './clock.js';
import { clamp, NOTE_NAMES, pickKey } from './theory.js';
import { pickMeter } from './meter.js';
import { sampleStyle, pickTempo } from './style.js';
import { planForm } from './form.js';
import { planHarmony, buildTimeline, chordAt, regionsIn } from './harmony.js';
import { arrange } from './arrange.js';
import { chooseEnsemble, placeRegisters } from './parts/index.js';
import { makePatch } from './sounds.js';
import { makeKit } from './kits.js';
import { pickPalette } from './worlds.js';
import { pickTuning } from './tuning.js';
import { bias } from './types.js';
import { cut, pickEnding } from './cuts.js';
import { mix, ringOut } from './mix.js';
import { ornament } from './ornaments.js';
import { timing } from './timing.js';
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
        phrase: form.phrase, sections: form.sections,
        bars, steps, stepDur, swing, swingUnit,
        bpm: 60 / (stepDur * meter.pulse),
        /** Sixteenths are slow enough to be heard as distinct notes. */
        fine: stepDur >= 0.08,
        shared: {},
    };
    song.chords = buildTimeline(rng.fork('harmony'), song);
    song.palette = pickPalette(rng.fork('palette'), style);
    song.tuning = pickTuning(rng.fork('tuning'), song);
    song.kit = makeKit(rng.fork('kit'), song);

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
    song.ending = pickEnding(rng.fork('ending'), style);

    for (const part of song.parts) {
        const prng = rng.fork('part', part.name);
        const { events, label = '', sound = part.def.sound } = part.def.compose(context(song, part, prng.fork('compose')));
        Object.assign(part, { events, label, sound });
        if (sound !== 'kit') part.patch = makePatch(prng.fork('sound'), sound, { palette: song.palette, style, lowEnd: !!part.def.lowEnd });
    }

    Object.assign(song, cut(rng.fork('cuts'), song));
    song.ornaments = ornament(rng.fork('ornaments'), song);
    Object.assign(song, timing(rng.fork('timing'), song));
    /** What is going on `seconds` into the song: { step, chord, section } (swing ignored). */
    song.at = seconds => {
        const step = clamp(Math.floor(song.stepAt(seconds)), 0, steps - 1);
        return { step, chord: chordAt(song.chords, step), section: song.sections.find(s => step < s.end) };
    };
    song.events = perform(rng.fork('perform'), song);
    Object.assign(song, mix(rng.fork('mix'), song));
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
    const ctx = {
        song, part, rng,
        meter: song.meter,
        style: song.style,
        register: part.register,
        sections: song.sections,
        shared: song.shared,
        /** Shortest comfortable note, in steps. */
        minLen: Math.max(1, Math.ceil(0.1 / song.stepDur)),
        fine: song.fine,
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
        /** A key of the part's idiom table (weights may be functions of ctx), leaning as the song's type says. */
        choose: table => rng.choose(table, ctx, bias(song.style, part.name)),
    };
    return ctx;
}

function describe(song) {
    const { chords, fx } = song;
    const tags = list => [...new Set(list.filter(Boolean))].join(', ');
    const harmony = tags([
        ...chords.map(r => r.chord.colour),
        chords.some(r => r.chord.passing) && 'passing',
        chords.some(r => r.chord.inverted) && 'inversions',
        chords.some(r => r.push) && 'pushed',
    ]);
    const effects = tags([fx.delay && 'delay', fx.pump && 'pump', ...fx.inserts.map(i => i.type)]);
    const parts = song.parts.map(p => `${p.name}${p.label ? `:${p.label}` : ''}(${p.patch?.family ?? song.kit.family})`);
    return `#${song.id} · ${song.style.type} · ${NOTE_NAMES[song.key.root]} ${song.key.scale.name} · ${song.meter.name} @ ${Math.round(song.bpm)}${song.tempo.map(t => ` ${t}`).join('')}`
        + `${song.swing ? ' swing' : ''} · ${song.sections.map(s => `${s.role}:${s.material}${s.bars}`).join(' ')}`
        + ` · ${song.plan.method} harmony${harmony ? ` (${harmony})` : ''} · ${song.palette.map(([w]) => w).join('+')}${song.tuning.name === 'equal' ? '' : `, ${song.tuning.name} tuning`}${effects ? ` (${effects})` : ''}`
        + ` · ${parts.join(', ')}${song.stops.length ? ` · stops: ${tags(song.stops)}` : ''}${song.ornaments.length ? ` · ornaments: ${song.ornaments.join(', ')}` : ''} · ending: ${song.ending}`;
}
