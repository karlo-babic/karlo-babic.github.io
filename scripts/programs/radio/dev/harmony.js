/**
 * The songs' harmony (harmony.js): node dev/harmony.js [count] [shown]
 *
 * The first `shown` songs' progressions, one line per material (chord
 * symbols with their length in bars; * marks a chromatic chord), then over
 * all songs: how the cycles are made, how often each approach is taken,
 * chords per cycle, and how many materials' progressions are unique.
 */
import { compose } from '../compose.js';
import { NOTE_NAMES, mod } from '../theory.js';

const count = Number(process.argv[2] ?? 300);
const shown = Number(process.argv[3] ?? 10);

/** A chord symbol: root, m for a minor third without a major one, /bass, * if chromatic. */
const symbol = c => {
    const minor = c.pcs.includes(mod(c.root + 3, 12)) && !c.pcs.includes(mod(c.root + 4, 12));
    return `${NOTE_NAMES[c.root]}${minor ? 'm' : ''}${c.bass !== c.root ? `/${NOTE_NAMES[c.bass]}` : ''}${c.colour ? '*' : ''}`;
};

const kinds = {}, motions = {};
const progressions = new Set();
let materials = 0, chords = 0;
for (let id = 0; id < count; id++) {
    const song = compose(id);
    const { plan, meter } = song;
    kinds[plan.method] = (kinds[plan.method] ?? 0) + 1;
    for (const m of plan.motions) motions[m] = (motions[m] ?? 0) + 1;
    const lines = [];
    const seen = new Set();
    for (const s of song.sections) {
        if (seen.has(s.material)) continue;
        seen.add(s.material);
        const cycleEnd = s.start + Math.min(s.bars, plan.cycle) * meter.steps;
        const regions = song.chords.filter(r => r.at >= s.start - 2 && r.at < cycleEnd);
        const text = regions.map(r => `${symbol(r.chord)}(${Math.round((r.len / meter.steps) * 100) / 100})`).join(' ');
        materials++;
        chords += regions.length;
        progressions.add(regions.map(r => `${mod(r.chord.root - song.key.root - s.transpose, 12)}${symbol(r.chord).replace(/^[A-G]#?/, '')}`).join(' '));
        lines.push(`${s.material}: ${text}`);
    }
    if (id < shown) console.log(`#${id} ${song.style.type} ${NOTE_NAMES[song.key.root]} ${song.key.scale.name} ${meter.name} | ${plan.method} ${plan.motions.join('+')}\n   ${lines.join('\n   ')}`);
}

const share = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${Math.round((100 * n) / count)}%`).join(', ');
console.log(`\n${count} songs`);
console.log(`  cycles:     ${share(kinds)}`);
console.log(`  approaches: ${share(motions)} (songs using each among their two most used)`);
console.log(`  chords per cycle: ${(chords / materials).toFixed(1)}; unique progressions (relative to the key): ${progressions.size} of ${materials} materials`);
