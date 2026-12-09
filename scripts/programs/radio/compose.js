/**
 * compose(id) -> song. A pure function: the same id gives the same song on
 * every machine, so all listeners hear the same broadcast.
 *
 * Pipeline: style (type, world, axes and the song's lean on every named
 * choice: style.js, dialect.js) -> meter, key, harmonic plan,
 * tempo -> form (fitted to the slot) -> tempo plan (tempo.js) -> chord
 * timeline -> palette and kit -> ensemble -> arrangement -> texture
 * (texture.js: groove, focus, rhythmic layers) -> ending kind -> parts
 * -> cuts (cuts.js: pushes, stops, ending) -> ornaments (ornaments.js) ->
 * timing (timing.js: swing and tempo inflections) -> performance
 * (perform.js): a flat, time-sorted event list in seconds -> mix (mix.js).
 */
import { Rng, hash } from './rng.js';
import { SLOT_SECONDS } from './clock.js';
import { clamp, NOTE_NAMES, pickKey } from './theory.js';
import { pickMeter } from './meter.js';
import { sampleStyle, pickTempo } from './style.js';
import { planForm } from './form.js';
import { planTempo, paced } from './tempo.js';
import { planHarmony, buildTimeline, chordAt, regionsIn } from './harmony.js';
import { arrange } from './arrange.js';
import { texture, lean } from './texture.js';
import { chooseEnsemble, placeRegisters } from './parts/index.js';
import { makePatch } from './sounds.js';
import { makeKit } from './kits.js';
import { pickPalette } from './worlds.js';
import { pickTuning } from './tuning.js';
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
    form.sections.forEach(s => { s.start = s.startBar * meter.steps; s.end = s.start + s.bars * meter.steps; });
    const tempoMoves = planTempo(rng.fork('tempo plan'), style, form.sections, targetPulse);
    const { pace, stepDur, stepDurAt, shortest } = paced(form.sections, duration);

    const swingRng = rng.fork('swing');
    const swing = meter.compound ? 0 : (style.swing / 3);
    const swingUnit = shortest * 2 < 0.2 ? 2 : swingRng.pick([1, 2]);

    const song = {
        id, style, meter, key, plan, duration,
        phrase: form.phrase, sections: form.sections,
        bars, steps, swing, swingUnit,
        /** Seconds per step at the home tempo, and as planned at a step (tempo.js). */
        stepDur, stepDurAt, pace,
        bpm: 60 / (stepDur * meter.pulse),
        /** Sixteenths are slow enough to be heard as distinct notes, even in the fastest section. */
        fine: shortest >= 0.08,
        /** Shortest comfortable note, in steps, in the fastest section. */
        minLen: Math.max(1, Math.ceil(0.1 / shortest)),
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
    texture(rng.fork('texture'), song);
    song.ending = pickEnding(rng.fork('ending'), style);

    for (const part of song.parts) {
        const prng = rng.fork('part', part.name);
        const { events, label = '', sound = part.def.sound } = part.def.compose(context(song, part, prng.fork('compose')));
        Object.assign(part, { events, label, sound });
        if (sound !== 'kit') part.patch = makePatch(prng.fork('sound'), sound, { palette: song.palette, style, lowEnd: !!part.def.lowEnd });
    }

    Object.assign(song, cut(rng.fork('cuts'), song));
    song.ornaments = ornament(rng.fork('ornaments'), song);
    const { time, stepAt, inflections } = timing(rng.fork('timing'), song);
    Object.assign(song, { time, stepAt, tempo: [...tempoMoves, ...inflections] });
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
    const idioms = new Map();
    const [quiet, loud] = part.def.dynamics ?? [1, 1];
    const plays = (entry, layer) => !layer || !entry.layers || entry.layers.includes(layer);
    const keeps = (entry, relation) => !relation || (entry.relations ?? ['apart']).includes(relation);
    const ctx = {
        song, part, rng,
        meter: song.meter,
        style: song.style,
        register: part.register,
        sections: song.sections,
        shared: song.shared,
        minLen: song.minLen,
        fine: song.fine,
        /** Every bar of a section: { b, bar0 } (index within the section, first step). */
        bars: section => Array.from({ length: section.bars }, (_, b) => ({ b, bar0: section.start + b * song.meter.steps })),
        chordAt: step => chordAt(song.chords, step),
        regionsIn: (from, to) => regionsIn(song.chords, from, to),
        /** The sections the part plays in: { section, level, layer, relation, focus } (texture.js). */
        activeSections: () => song.sections
            .map(section => {
                const i = section.index;
                return { section, level: part.levels[i], layer: part.layers[i], relation: part.relations[i], focus: section.focus === part.name };
            })
            .filter(x => x.level > 0),
        /** For a relation to the groove, a weight per step (at -> factor), or null (texture.js). */
        lean: relation => lean(song, relation),
        /** Velocity scale for a section level (0.4 .. 1), from the part's dynamics [quiet, loud]. */
        loudness: level => quiet + (loud - quiet) * level,
        /**
         * build(rng.fork(label, key)), made once per (label, key) and then reused:
         * material that returns with its section (a groove, a riff, a line).
         */
        memo: (label, key, build) => {
            const id = `${label}/${key}`;
            if (!memos.has(id)) memos.set(id, build(rng.fork(label, key)));
            return memos.get(id);
        },
        /**
         * A key of the part's idiom table (weights may be functions of ctx),
         * as the song leans on it (style.lean, by the part's name). With a
         * layer and a relation to the groove (texture.js), one of the idioms
         * that play in that layer (entry.layers, all if absent) and keep that
         * relation (entry.relations, only apart if absent); failing that, one
         * that plays in the layer. The choice is made once per layer and
         * relation; a part keeps the idioms it already plays where they fit,
         * so it changes idiom only where the texture asks.
         */
        choose: (table, layer, relation) => {
            if (!idioms.has(table)) idioms.set(table, { r: rng.fork('idiom', idioms.size), by: new Map() });
            const { r, by } = idioms.get(table);
            const key = `${layer}.${relation}`;
            if (!by.has(key)) {
                const entries = Object.entries(table);
                const fitting = [
                    entries.filter(([, entry]) => plays(entry, layer) && keeps(entry, relation)),
                    entries.filter(([, entry]) => plays(entry, layer)),
                    entries,
                ].find(list => list.length);
                const kept = new Set(by.values());
                const lean = name => song.style.lean(part.name, name) * (kept.has(name) ? 4 : 1);
                by.set(key, r.fork(key).choose(Object.fromEntries(fitting), ctx, lean));
            }
            return by.get(key);
        },
    };
    return ctx;
}

/** A section as role:material+bars, its tempo if not home (start>end), and its focus: verse:A8x1.5/lead. */
function section(s) {
    const r = x => Math.round(x * 100) / 100;
    const [a, b] = s.tempo;
    const tempo = a === 1 && b === 1 ? '' : a === b ? `x${r(a)}` : `x${r(a)}>${r(b)}`;
    return `${s.role}:${s.material}${s.bars}${tempo}/${s.focus}`;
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
        + `${song.swing ? ' swing' : ''}, ${song.groove.name} groove · ${song.sections.map(section).join(' ')}`
        + ` · ${song.plan.shape} harmony ${song.plan.motions.join('+')}${harmony ? ` (${harmony})` : ''} · ${song.palette.map(([w]) => w).join('+')}${song.tuning.name === 'equal' ? '' : `, ${song.tuning.name} tuning`}${effects ? ` (${effects})` : ''}`
        + ` · ${parts.join(', ')}${song.stops.length ? ` · stops: ${tags(song.stops)}` : ''}${song.ornaments.length ? ` · ornaments: ${song.ornaments.join(', ')}` : ''} · ending: ${song.ending}`;
}
