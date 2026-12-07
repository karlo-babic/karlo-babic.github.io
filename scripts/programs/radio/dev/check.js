/**
 * Checks that songs are well formed and play: node dev/check.js [count]
 *
 *   data:        every family and kit a sound world names exists;
 *   determinism: the same id composes the same song;
 *   texture:     every section's focus plays in it, every playing part has a layer it can play;
 *   score:       every note has a positive length and one of the twelve notes, every chord region
 *                follows the last, and the timeline ends with the song;
 *   events:      times inside the song, sane pitches, velocities, durations,
 *                drums the kit has;
 *   timing:      time runs forward, fills the duration, and stepAt inverts it;
 *   playback:    the player mounts, schedules and unmounts every song.
 *
 * Prints the first failures and exits with 1 if there are any.
 */
import { compose } from '../compose.js';
import { Player } from '../player.js';
import { mockAudio } from './mock-audio.js';
import { WORLDS } from '../worlds.js';
import { FAMILIES } from '../sounds.js';
import { KITS } from '../kits.js';

const count = Number(process.argv[2] ?? 1000);
const failures = [];
const fail = (id, what) => failures.push(`#${id}: ${what}`);
const near = (a, b) => Math.abs(a - b) < 1e-6;

for (const [name, world] of Object.entries(WORLDS)) {
    for (const [kind, list] of Object.entries(world)) {
        if (!Array.isArray(list)) continue;
        for (const family of list) if (!(kind === 'kits' ? KITS : FAMILIES)[family]) fail(name, `unknown ${kind === 'kits' ? 'kit' : 'family'} ${family}`);
    }
}

const { ctx } = mockAudio();
const player = new Player(ctx);
const started = Date.now();

for (let id = 0; id < count; id++) {
    const song = compose(id);

    if (compose(id).summary !== song.summary) fail(id, 'not deterministic');

    song.sections.forEach((section, i) => {
        const focus = song.parts.find(p => p.name === section.focus);
        if (!focus || !(focus.levels[i] > 0)) fail(id, `section ${i}: focus ${section.focus} does not play`);
        for (const p of song.parts) if (p.levels[i] > 0 && !p.def.layers[p.layers[i]]) fail(id, `section ${i}: ${p.name} in layer ${p.layers[i]}`);
    });

    for (const part of song.parts) {
        for (const e of part.events) {
            if (!e.drum && !(e.len > 0)) fail(id, `${part.name}: length ${e.len} at step ${e.at}`);
            if (!e.drum && !Number.isInteger(e.midi)) fail(id, `${part.name}: pitch ${e.midi} off the twelve notes`);
        }
    }
    song.chords.forEach((r, i) => {
        const prev = song.chords[i - 1];
        if (!(r.len > 0) || (prev && prev.at + prev.len !== r.at)) fail(id, `chord timeline breaks at step ${r.at}`);
    });
    const last = song.chords[song.chords.length - 1];
    if (last.at + last.len !== song.steps) fail(id, 'chord timeline does not end with the song');

    for (const e of song.events) {
        if (!(e.t >= 0 && e.t < song.duration)) fail(id, `event at ${e.t} s`);
        if (!e.drum && !(e.midi > 10 && e.midi < 120)) fail(id, `pitch ${e.midi}`);
        if (e.drum && !song.kit.voices[e.drum]) fail(id, `no drum ${e.drum} in the kit`);
        if (!(e.vel >= 0 && e.vel <= 1.2) || !(e.d >= 0)) fail(id, `velocity ${e.vel} or duration ${e.d}`);
    }

    let prev = -Infinity;
    for (let step = 0; step <= song.steps; step += 0.25) {
        const t = song.time(step);
        if (!(t >= prev)) { fail(id, `time runs backwards at step ${step}`); break; }
        prev = t;
    }
    if (!song.swing) {
        if (!near(song.time(song.steps), song.duration)) fail(id, 'time does not fill the duration');
        for (const t of [0, song.duration / 3, song.duration - 0.01]) if (!near(song.time(song.stepAt(t)), t)) fail(id, `stepAt(${t}) is not the inverse of time`);
    }

    try {
        const deck = player.mount(song, 0, song.duration / 2); // tune in mid-song
        player.schedule(deck, song.duration / 2, song.duration + 10);
        player.unmount(deck, song.duration + 10);
        player.drain(Infinity, () => {});
    } catch (err) {
        fail(id, `playback: ${err.message}`);
    }
}

console.log(`${count} songs, ${((Date.now() - started) / count).toFixed(1)} ms each, ${failures.length} failures`);
failures.slice(0, 10).forEach(f => console.log('  ' + f));
process.exit(failures.length ? 1 : 0);
