/**
 * compose(id) -> song. A pure function: the same id gives the same song on
 * every machine, so all listeners hear the same broadcast.
 *
 * Pipeline: style -> meter, key, harmonic plan, tempo -> form (fitted to the
 * slot) -> chord timeline -> ensemble -> arrangement -> ending kind -> parts
 * -> ending, effects, automation -> a flat, time-sorted event list in seconds.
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

/** Seconds of silence (and reverb tail) between songs. */
export const TAIL_SECONDS = 3;
const PLAY_SECONDS = SLOT_SECONDS - TAIL_SECONDS;

export function compose(id) {
    const rng = new Rng(hash('radio', id));
    const style = sampleStyle(id);
    const meter = pickMeter(rng.fork('meter'), style);
    const key = pickKey(rng.fork('key'), style);
    const plan = planHarmony(rng.fork('harmony plan'), style, meter, key);

    // Fit whole phrases into the slot, then derive the exact tempo from the bar count.
    const targetPulse = pickTempo(rng.fork('tempo'), style, meter);
    const targetBars = PLAY_SECONDS / ((60 / targetPulse) * meter.groups.length);
    const form = planForm(rng.fork('form'), style, { targetBars, units: plan.units });
    const bars = form.sections.reduce((sum, s) => sum + s.bars, 0);
    const steps = bars * meter.steps;
    const stepDur = PLAY_SECONDS / steps;
    form.sections.forEach(s => { s.start = s.startBar * meter.steps; s.end = s.start + s.bars * meter.steps; });

    const swingRng = rng.fork('swing');
    const swing = meter.compound ? 0 : (style.swing / 3);
    const swingUnit = stepDur * 2 < 0.2 ? 2 : swingRng.pick([1, 2]);

    const song = {
        id, style, meter, key, plan,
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
            name: def.name, role: def.role, def, register: registers[i], sound: def.sound,
            gain: def.gain, pan, sends: { reverb: reverb * (0.5 + style.space), delay }, label: '',
        };
    });
    arrange(rng.fork('arrange'), song);
    song.ending = rng.fork('ending').weighted([['hit', 0.4], ['ring', 0.3], ['fade', 0.3]]);

    for (const part of song.parts) {
        const prng = rng.fork('part', part.name);
        part.events = part.def.compose(context(song, part, prng.fork('compose')));
        if (part.sound !== 'kit') part.patch = makePatch(prng.fork('sound'), part.sound, style);
    }

    applyEnding(song);
    song.fx = chooseFx(rng.fork('fx'), song);
    song.automation = automate(rng.fork('automation'), song);
    song.events = render(song);
    song.hue = rng.fork('look').int(0, 359);
    song.summary = describe(song);
    return song;
}

function context(song, part, rng) {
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
        useSound: kind => { part.sound = kind; },
        label: text => { part.label = text; },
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

function chooseFx(rng, song) {
    const { style } = song;
    const pulse = song.stepDur * song.meter.pulse;
    const delayTime = rng.pick([0.75, 0.5, 1, 2 / 3]) * pulse;
    return {
        reverb: { seconds: 0.6 + style.space * 3.4, damp: 0.3 + (1 - style.brightness) * 0.6, mix: 0.5 + style.space * 0.7 },
        delay: style.space > 0.35 && rng.chance(0.65) && delayTime < 1.5
            ? { time: delayTime, feedback: rng.float(0.2, 0.5), tone: rng.float(1500, 5000) } : null,
        tone: style.brightness < 0.25 ? rng.float(3500, 8000) : 20000,
        drive: style.grit > 0.6 ? (style.grit - 0.6) * 5 : 0,
        crush: style.era === 'chip' && style.grit > 0.75 ? rng.int(6, 8) : 0,
    };
}

/** Song-bus filter sweeps (builds, breaks, filtered intros) and the fade-out. */
function automate(rng, song) {
    const T = step => song.time(step);
    const open = song.fx.tone;
    const tone = [[0, open]];
    const set = (t, v) => tone.push([t, v]);
    for (const s of song.sections) {
        const a = T(s.start), b = T(s.end);
        if (s.role === 'build') { set(a, open); set(a + 0.01, 600); set(b - 0.01, open); }
        else if (s.role === 'break' && rng.chance(0.5)) { set(a, open); set(a + 0.01, 1800); set(b - 0.01, 1800); set(b, open); }
        else if (s.role === 'intro' && rng.chance(0.35)) { set(a, 400); set(b, open); }
    }
    const gain = [[0, 1]];
    if (song.ending === 'fade') {
        const last = song.sections[song.sections.length - 1];
        gain.push([Math.max(T(last.start), PLAY_SECONDS - 14), 1], [PLAY_SECONDS, 0]);
    }
    return { tone: tone.sort((x, y) => x[0] - y[0]), gain };
}

/** Steps to seconds; one time-sorted list for the whole song. */
function render(song) {
    const events = [];
    song.parts.forEach((part, index) => {
        for (const e of part.events) {
            const t = song.time(e.at) + (e.offset ?? 0);
            if (t >= PLAY_SECONDS) continue;
            const d = e.drum ? 0 : Math.min(song.time(e.at + e.len) - song.time(e.at), PLAY_SECONDS + 1 - t);
            events.push({ t, d, part: index, midi: e.midi, vel: clamp(e.vel, 0, 1.2), drum: e.drum, slide: e.slide });
        }
    });
    return events.sort((a, b) => a.t - b.t);
}

function describe(song) {
    const parts = song.parts.map(p => `${p.name}${p.label ? `:${p.label}` : ''}${p.patch ? `(${p.patch.family})` : ''}`);
    return `#${song.id} · ${NOTE_NAMES[song.key.root]} ${song.key.scale.name} · ${song.meter.name} @ ${Math.round(song.bpm)}`
        + `${song.swing ? ' swing' : ''} · ${song.form} (${song.sections.map(s => s.material + s.bars).join(' ')})`
        + ` · ${song.plan.method} harmony · ${song.style.era} · ${parts.join(', ')} · ending: ${song.ending}`;
}
