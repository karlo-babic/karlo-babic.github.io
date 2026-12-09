/**
 * How different songs are from each other: node dev/variety.js [count]
 *
 * For each aspect, the chance that two songs share it (lower is more
 * varied) and its most common value. Then, over all aspects plus a vector
 * of measured features (tempo, density, register, mix...), each song's
 * nearest neighbour, and how often nearest neighbours share each aspect:
 * the aspects that make similar songs similar.
 */
import { compose } from '../compose.js';

const count = Number(process.argv[2] ?? 1000);
const songs = Array.from({ length: count }, (_, id) => compose(id));

/** Section materials renamed in order of appearance (A, B, ...), with roles. */
const form = song => {
    const names = {};
    return song.sections.map(s => `${names[s.material] ??= String.fromCharCode(65 + Object.keys(names).length)}.${s.role}`).join(' ');
};
const family = name => song => song.parts.find(p => p.name === name)?.patch?.family ?? '-';

const ASPECTS = {
    type: s => s.style.type,
    form,
    meter: s => s.meter.name,
    scale: s => s.key.scale.name,
    harmony: s => `${s.plan.method} ${s.plan.motions.join('+')}`,
    world: s => s.palette.map(([w]) => w).join('+'),
    kit: s => s.kit.family,
    ensemble: s => s.parts.map(p => p.name).join(' '),
    'lead sound': family('lead'),
    'bass sound': family('bass'),
    idioms: s => s.parts.map(p => `${p.name}:${(p.label ?? '').split(/[@/ :]/)[0]}`).join(' '),
    tempo: s => s.tempo.join(' ') || 'steady',
    groove: s => `${s.groove.name} ${s.groove.hits}`,
    texture: s => s.sections.map((x, i) => `${x.focus}:${s.parts.map(p => p.layers[i]?.[0] ?? '.').join('')}`).join(' '),
    focus: s => [...new Set(s.sections.map(x => x.focus))].join(' '),
    tuning: s => s.tuning.name,
    ornaments: s => s.ornaments.join(' ') || 'none',
    ending: s => s.ending,
};

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const FEATURES = {
    tempo: s => Math.log(s.bpm),
    notes: s => Math.log1p(s.events.filter(e => !e.drum).length / s.duration),
    drums: s => Math.log1p(s.events.filter(e => e.drum).length / s.duration),
    pitch: s => mean(s.events.filter(e => !e.drum).map(e => e.midi)),
    parts: s => s.parts.length,
    sections: s => s.sections.length,
    'chord rate': s => Math.log(s.chords.length / s.bars),
    reverb: s => s.fx.reverb.mix,
    tone: s => Math.log(s.fx.tone),
    swing: s => s.swing,
    energy: s => mean(s.sections.map(x => x.energy)),
};

console.log(`${count} songs. Chance two songs share an aspect, and its most common value:`);
const values = Object.entries(ASPECTS).map(([name, of]) => {
    const list = songs.map(of);
    const counts = {};
    for (const v of list) counts[v] = (counts[v] ?? 0) + 1;
    const shared = Object.values(counts).reduce((sum, c) => sum + (c / count) ** 2, 0);
    const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    console.log(`  ${name.padEnd(11)} ${(100 * shared).toFixed(1).padStart(5)}%   ${(100 * n / count).toFixed(1).padStart(4)}% ${top.slice(0, 60)}`);
    return list;
});

// Distance: standardised features, plus 1 for every aspect that differs.
const raw = songs.map(s => Object.values(FEATURES).map(f => f(s)));
const columns = raw[0].map((_, j) => {
    const m = mean(raw.map(r => r[j]));
    return [m, Math.sqrt(mean(raw.map(r => (r[j] - m) ** 2))) || 1];
});
const z = raw.map(r => r.map((x, j) => (x - columns[j][0]) / columns[j][1]));
const distance = (a, b) => Math.sqrt(z[a].reduce((sum, x, j) => sum + (x - z[b][j]) ** 2, 0) + values.filter(v => v[a] !== v[b]).length);

const shared = values.map(() => 0);
for (let a = 0; a < count; a++) {
    let nearest = -1, best = Infinity;
    for (let b = 0; b < count; b++) {
        if (b === a) continue;
        const d = distance(a, b);
        if (d < best) { best = d; nearest = b; }
    }
    values.forEach((v, i) => { if (v[a] === v[nearest]) shared[i]++; });
}
console.log('Nearest neighbours share:');
console.log('  ' + Object.keys(ASPECTS).map((name, i) => `${name} ${Math.round(100 * shared[i] / count)}%`).join(', '));
