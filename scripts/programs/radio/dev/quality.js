/**
 * How good the songs are, read from their scores: node dev/quality.js [count] [worst]
 *
 * Measures from music theory and the psychology of music, each a number per
 * song, with the range music usually keeps to: melodies move mostly by
 * step and turn back after leaps, rhythms syncopate some but not all the
 * time, parts do not crowd one register or rub a semitone apart on the
 * beat, a song's energy rises to a peak and its sections differ where the
 * material changes. The ranges are rules of thumb, not targets: a measure
 * outside its range marks a song worth listening to, not a fault.
 *
 * The report gives each measure's distribution over the songs and the
 * share outside its range, then the `worst` songs (default 10): those
 * outside the most ranges, by the most, with what each is outside of.
 */
import { compose } from '../compose.js';

const count = Number(process.argv[2] ?? 300);
const worst = Number(process.argv[3] ?? 10);

const mod = (x, n) => ((x % n) + n) % n;
const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const share = (xs, test) => (xs.length ? xs.filter(test).length / xs.length : null);

/** A part's notes in time order, without ornament notes (quick ones, and those placed before the beat). */
const notesOf = part => (part?.events ?? [])
    .filter(e => e.midi !== undefined && e.len >= 1 && !e.offset)
    .sort((a, b) => a.at - b.at || b.midi - a.midi);

/** The song's main melody: the lead, or else the counter-melody. One note per onset (the highest). */
function melody(song) {
    const part = song.parts.find(p => p.name === 'lead') ?? song.parts.find(p => p.name === 'counter');
    return notesOf(part).filter((n, i, all) => i === 0 || n.at !== all[i - 1].at);
}

/**
 * Whether two notes are a step apart: neighbours in the key's scale (as the
 * section transposes it), so a minor third across a gap of a pentatonic
 * scale is a step, or a semitone or tone between notes outside it.
 */
function isStep(song, a, b) {
    const d = Math.abs(b.midi - a.midi);
    if (d <= 2) return true;
    if (d > 3) return false;
    const section = song.sections.find(x => a.at < x.end);
    const scale = song.key.pcs.map(pc => mod(pc + section.transpose, 12));
    const low = Math.min(a.midi, b.midi);
    return [1, 2].every(k => !scale.includes(mod(low + k, 12)));
}

/** Moves between consecutive notes, in semitones (signed). */
const moves = notes => notes.slice(1).map((n, i) => n.midi - notes[i].midi);

const chordAt = (song, step) => song.chords.findLast(r => r.at <= step).chord;
const strong = (song, step) => song.meter.accent[mod(step, song.meter.steps)] >= 0.8; // the downbeat and the middle of longer bars

/** For each pulse of the song, the pitched notes sounding at it: [{ part, midi }]. */
function pulses(song) {
    const { pulse } = song.meter;
    const out = Array.from({ length: Math.ceil(song.steps / pulse) }, () => []);
    for (const part of song.parts) {
        for (const n of notesOf(part)) {
            for (let p = Math.ceil(n.at / pulse - 1e-9); p * pulse < n.at + n.len && p < out.length; p++) out[p].push({ part, midi: n.midi });
        }
    }
    return out;
}

/** Krumhansl and Kessler's key profiles: how well each pitch class fits a major or minor key on C. */
const PROFILES = [
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
];

function correlation(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Lempel-Ziv complexity of a sequence, normalised so a random one of its alphabet scores about 1. */
function complexity(tokens) {
    const n = tokens.length, k = new Set(tokens).size;
    if (n < 8 || k < 2) return 0;
    const s = tokens.map(String);
    let c = 0;
    for (let i = 0; i < n;) {
        let len = 1;
        const seen = prefix => {
            for (let j = 0; j + prefix.length <= i + prefix.length - 1; j++) if (s.slice(j, j + prefix.length).join() === prefix.join()) return true;
            return false;
        };
        while (i + len <= n && seen(s.slice(i, i + len))) len++;
        c++;
        i += len;
    }
    return (c * Math.log(n)) / Math.log(k) / n;
}

/** What a section sounds like, for telling sections apart: which parts play, and how busy and high the music is. */
function sectionSound(song, section) {
    const playing = song.parts.filter(p => p.levels[section.index] > 0).map(p => p.name);
    const notes = song.parts.flatMap(p => notesOf(p).filter(n => n.at >= section.start && n.at < section.end));
    const bars = section.bars;
    return { playing: new Set(playing), density: notes.length / bars, pitch: mean(notes.map(n => n.midi)) ?? 0 };
}

/**
 * The measures: of(song, cache) -> a number, or null where it does not
 * apply; range: [lo, hi], what music usually keeps to.
 */
const MEASURES = {
    melody: {
        /** Moves to a neighbouring note of the scale, among the moves that change the note. */
        steps: {
            range: [0.45, 0.9],
            of: s => {
                const notes = melody(s);
                const pairs = notes.slice(1).map((n, i) => [notes[i], n]).filter(([a, b]) => a.midi !== b.midi);
                return share(pairs, ([a, b]) => isStep(s, a, b));
            },
        },
        /** Leaps of a fourth or more followed by a move back the other way. */
        'leaps recovered': {
            range: [0.5, 1],
            of: s => {
                const m = moves(melody(s));
                const leaps = m.slice(0, -1).map((x, i) => [x, m[i + 1]]).filter(([x]) => Math.abs(x) >= 5);
                return leaps.length >= 3 ? share(leaps, ([x, y]) => Math.sign(y) === -Math.sign(x)) : null;
            },
        },
        /** Moves that repeat the note. */
        repeats: { range: [0, 0.35], of: s => share(moves(melody(s)), m => m === 0) },
        /** The span the melody mostly keeps to (5th to 95th percentile), in semitones. */
        range: {
            range: [7, 24],
            of: s => {
                const p = melody(s).map(n => n.midi).sort((a, b) => a - b);
                return p.length >= 8 ? p[Math.floor(0.95 * (p.length - 1))] - p[Math.floor(0.05 * (p.length - 1))] : null;
            },
        },
        /** Strong-beat notes that are chord tones. */
        'strong on chord': {
            range: [0.85, 1],
            of: s => share(melody(s).filter(n => strong(s, n.at)), n => chordAt(s, n.at).pcs.includes(mod(n.midi, 12))),
        },
        /** Sections whose last melody note is a chord tone: phrases that arrive. */
        cadences: {
            range: [0.6, 1],
            of: s => {
                const notes = melody(s);
                const ends = s.sections.map(x => notes.findLast(n => n.at >= x.start && n.at < x.end)).filter(Boolean);
                return ends.length ? share(ends, n => chordAt(s, n.at).pcs.includes(mod(n.midi, 12))) : null;
            },
        },
        /** How patterned the melody is (Lempel-Ziv complexity of its intervals and lengths): 0 a loop, 1 random. */
        patterning: {
            range: [0.15, 0.7],
            of: s => {
                const notes = melody(s);
                return notes.length >= 16 ? complexity(notes.slice(1).map((n, i) => `${n.midi - notes[i].midi}/${n.at - notes[i].at}`)) : null;
            },
        },
    },

    rhythm: {
        /** Melody notes struck off the beat and held over the next stronger one (syncopations). */
        syncopation: {
            range: [0.02, 0.45],
            of: s => {
                const { accent, steps } = s.meter;
                const notes = melody(s);
                return share(notes, n => {
                    const here = accent[mod(n.at, steps)];
                    for (let t = n.at + 1; t < n.at + n.len; t++) if (accent[mod(t, steps)] > here) return true;
                    return false;
                });
            },
        },
        /** The groove's hits struck by the parts locked to it, in the bars they play locked (a locked bass plays with the kick). */
        'lock kept': {
            range: [0.6, 1],
            of: s => {
                const { steps } = s.meter;
                let hits = 0, struck = 0;
                for (const part of s.parts) {
                    const onsets = new Set(notesOf(part).map(n => n.at));
                    for (const section of s.sections.filter(x => part.relations[x.index] === 'lock' && part.levels[x.index] > 0)) {
                        for (let bar = section.start; bar < section.end; bar += steps) {
                            if (![...onsets].some(at => at >= bar && at < bar + steps)) continue;
                            for (const h of s.groove.hits) { hits++; if (onsets.has(bar + h)) struck++; }
                        }
                    }
                }
                return hits >= 16 ? struck / hits : null;
            },
        },
    },

    texture: {
        /** Pulses where two notes below C3 sound a third or closer apart (octaves and fifths are clear there): mud. */
        mud: {
            range: [0, 0.15],
            of: (s, c) => share(c.pulses.filter(x => x.length), x => {
                const low = x.filter(n => n.midi < 48);
                return low.some(a => low.some(b => Math.min(mod(a.midi - b.midi, 12), mod(b.midi - a.midi, 12)) % 12 >= 1 && Math.min(mod(a.midi - b.midi, 12), mod(b.midi - a.midi, 12)) <= 4));
            }),
        },
        /** Strong beats where two parts sound a semitone (or a seventh or ninth) apart, one of them off the chord. */
        clashes: {
            range: [0, 0.1],
            of: (s, c) => {
                const beats = c.pulses.map((x, i) => ({ x, at: i * s.meter.pulse })).filter(({ x, at }) => x.length >= 2 && strong(s, at));
                return share(beats, ({ x, at }) => {
                    const pcs = chordAt(s, at).pcs;
                    const off = n => !pcs.includes(mod(n.midi, 12));
                    return x.some((a, i) => x.some((b, j) => j > i && a.part !== b.part && [1, 11].includes(mod(a.midi - b.midi, 12)) && (off(a) || off(b))));
                });
            },
        },
        /** Pulses where two parts other than the bass sound within a whole tone of each other: crowding one register. */
        crowding: {
            range: [0, 0.25],
            of: (s, c) => share(c.pulses.filter(x => x.length >= 2), x => {
                const upper = x.filter(n => n.part.role !== 'foundation');
                return upper.some((a, i) => upper.some((b, j) => j > i && a.part !== b.part && Math.abs(a.midi - b.midi) >= 1 && Math.abs(a.midi - b.midi) <= 2));
            }),
        },
        /** Pulses with notes sounding but none in the middle register (G3 to G5): a hole between bass and top. */
        hollow: {
            range: [0, 0.3],
            of: (s, c) => share(c.pulses.filter(x => x.length), x => !x.some(n => n.midi >= 55 && n.midi <= 79)),
        },
    },

    harmony: {
        /** How clearly the song is in a key (the best correlation of its pitch content with a major or minor key profile). */
        'key clarity': {
            range: [0.6, 1],
            of: s => {
                const weight = new Array(12).fill(0);
                for (const p of s.parts) for (const n of notesOf(p)) weight[mod(n.midi, 12)] += n.len;
                let best = -1;
                for (const profile of PROFILES) for (let k = 0; k < 12; k++) best = Math.max(best, correlation(weight, weight.map((_, pc) => profile[mod(pc - k, 12)])));
                return best;
            },
        },
        /** Chord changes per bar. */
        'chord rate': { range: [0.1, 2], of: s => (s.chords.length - 1) / s.bars },
    },

    form: {
        /** Where the most energetic section sits, as a fraction of the song (its middle). */
        peak: {
            range: [0.3, 0.97],
            of: s => {
                const top = s.sections.reduce((a, b) => (b.energy > a.energy ? b : a));
                return (top.start + top.end) / 2 / s.steps;
            },
        },
        /** The difference between the most and least energetic sections. */
        'energy span': { range: [0.15, 1], of: s => Math.max(...s.sections.map(x => x.energy)) - Math.min(...s.sections.map(x => x.energy)) },
        /** Boundaries to new material where the sound changes: other parts, or a clearly busier, sparser, higher or lower texture. */
        contrast: {
            range: [0.5, 1],
            of: s => {
                const sound = s.sections.map(x => sectionSound(s, x));
                const changes = s.sections.slice(1).map((x, i) => [i, x]).filter(([i, x]) => x.material !== s.sections[i].material);
                return changes.length ? share(changes, ([i]) => {
                    const a = sound[i], b = sound[i + 1];
                    const parts = [...a.playing].some(p => !b.playing.has(p)) || [...b.playing].some(p => !a.playing.has(p));
                    const busy = Math.abs(Math.log((b.density + 1) / (a.density + 1))) > 0.25;
                    return parts || busy || Math.abs(b.pitch - a.pitch) > 3;
                }) : null;
            },
        },
    },
};

const flat = Object.entries(MEASURES).flatMap(([group, list]) => Object.entries(list).map(([name, m]) => ({ group, name, ...m })));

/** How far a value lies outside its range, in widths of the range (0 inside). */
const outside = (x, [lo, hi]) => (x < lo ? (lo - x) / (hi - lo) : x > hi ? (x - hi) / (hi - lo) : 0);

const results = Array.from({ length: count }, (_, id) => {
    const song = compose(id);
    const cache = { pulses: pulses(song) };
    const values = Object.fromEntries(flat.map(m => [m.name, m.of(song, cache)]));
    return { song, values };
});

const pct = x => `${(100 * x).toFixed(0)}%`.padStart(4);
const num = x => (Math.abs(x) >= 10 ? x.toFixed(0) : x.toFixed(2)).padStart(5);
const quantile = (xs, q) => xs[Math.floor(q * (xs.length - 1))];

console.log(`${count} songs. Per measure: 10th percentile, median, 90th percentile; the range music usually keeps to; songs outside it.`);
for (const [group, list] of Object.entries(MEASURES)) {
    console.log(`\n${group}`);
    for (const [name, m] of Object.entries(list)) {
        const xs = results.map(r => r.values[name]).filter(x => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
        if (!xs.length) continue;
        const out = share(xs, x => outside(x, m.range) > 0);
        console.log(`  ${name.padEnd(16)} ${num(quantile(xs, 0.1))} ${num(quantile(xs, 0.5))} ${num(quantile(xs, 0.9))}   [${m.range.join(', ')}]`.padEnd(64) + `${pct(out)} outside  (${xs.length} songs)`);
    }
}

const ranked = results
    .map(({ song, values }) => {
        const flags = flat.filter(m => values[m.name] !== null && outside(values[m.name], m.range) > 0);
        return { song, values, flags, score: flags.reduce((sum, m) => sum + 1 + outside(values[m.name], m.range), 0) };
    })
    .sort((a, b) => b.score - a.score);

console.log(`\nThe ${worst} songs outside the most ranges:`);
for (const { song, values, flags } of ranked.slice(0, worst)) {
    const what = flags.map(m => `${m.name} ${num(values[m.name]).trim()}`).join(', ');
    console.log(`  #${song.id} ${song.style.type} ${song.meter.name} ${song.parts.map(p => p.name).join(' ')}\n      ${what}`);
}
