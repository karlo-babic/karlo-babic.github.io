/**
 * The lead's melodies (lines.js): node dev/lines.js [count]
 *
 * Per song, of its lead: wide leaps (10+ semitones), strong beats on chord
 * tones, notes repeated more than four times running, bars whose rhythm
 * repeats an earlier bar's (rhythmic identity), steps among the moves, and
 * notes per second. Means over the songs, and the spread between songs (a
 * standard deviation: how different the songs' melodies are from each other).
 */
import { compose } from '../compose.js';

const count = Number(process.argv[2] ?? 300);

function measure(song) {
    const lead = song.parts.find(p => p.name === 'lead');
    if (!lead || lead.events.length < 8) return null;
    const notes = lead.events.slice().sort((a, b) => a.at - b.at || a.midi - b.midi);
    const { meter } = song;
    let wide = 0, steps = 0, strong = 0, onChord = 0, run = 1, runs = 0;
    notes.forEach((n, i) => {
        if (meter.accent[n.at % meter.steps] >= 0.65) {
            strong++;
            const chord = song.chords.findLast(r => r.at <= n.at).chord;
            if (chord.pcs.includes(((n.midi % 12) + 12) % 12)) onChord++;
        }
        if (!i) return;
        const move = Math.abs(n.midi - notes[i - 1].midi);
        if (move >= 10) wide++;
        if (move >= 1 && move <= 2) steps++;
        run = move ? 1 : run + 1;
        if (run > 4) runs++;
    });
    const bars = new Map();
    for (const n of notes) {
        const b = Math.floor(n.at / meter.steps);
        bars.set(b, `${bars.get(b) ?? ''} ${n.at % meter.steps}`);
    }
    const seen = new Set();
    let repeated = 0;
    for (const rhythm of bars.values()) { if (seen.has(rhythm)) repeated++; seen.add(rhythm); }
    return {
        'wide leaps %': (100 * wide) / notes.length,
        'strong on chord %': strong ? (100 * onChord) / strong : 100,
        'long runs %': (100 * runs) / notes.length,
        'bars rhythm repeated %': (100 * repeated) / bars.size,
        'steps %': (100 * steps) / notes.length,
        'notes / s': notes.length / song.duration,
    };
}

const stats = list => {
    const m = list.reduce((a, b) => a + b, 0) / list.length;
    return [m, Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / list.length)];
};

const results = [];
const labels = [];
for (let id = 0; id < count; id++) {
    const song = compose(id);
    const m = measure(song);
    if (!m) continue;
    results.push(m);
    if (labels.length < 8) labels.push(`#${id} ${song.parts.find(p => p.name === 'lead').label}`);
}

console.log(`${results.length} songs with a lead. mean ± spread between songs`);
for (const key of Object.keys(results[0])) {
    const [m, s] = stats(results.map(r => r[key]));
    console.log(`  ${key.padEnd(24)}${`${m.toFixed(1)} ± ${s.toFixed(1)}`.padStart(14)}`);
}
console.log('Some leads:');
labels.forEach(l => console.log('  ' + l));
