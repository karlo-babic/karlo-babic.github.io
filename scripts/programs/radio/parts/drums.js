/**
 * Drum kit. Its bar is built from the meter (accents, backbeats) and the
 * song's groove (texture.js), so it works in any meter and meets the other
 * parts: the feel decides where snares go and which of the groove's hits the
 * kick plays, the hat mode decides the subdivision. Both follow the
 * section's layer: half time and quarter hats when slow, sixteenths when
 * fast. Each material gets its own bar (plus an alternate one, and a busier
 * version for its returns), with fills at phrase ends, crashes on arrivals
 * and snare rolls in builds.
 */
import { euclid } from '../meter.js';

/** Where kicks and snares go. */
/**
 * Feels: snares({ meter, r }) -> the snare's steps; kicks({ meter, r, hits,
 * extra }) -> the kick's steps, from the groove's hits (extra(n): n more
 * kicks off the groove). The kick never falls on a snare.
 */
const FEELS = {
    /** Snare on the backbeats, kick on the groove. */
    backbeat: {
        weight: 1.2, layers: ['mid', 'fast'],
        snares: ({ meter }) => meter.backbeats,
        kicks: ({ hits }) => hits,
    },
    /** Kick on every pulse. */
    four: {
        weight: ({ meter, style }) => (meter.compound || meter.odd ? 0.2 : 0.5 + style.energy), layers: ['mid', 'fast'],
        snares: ({ meter }) => meter.backbeats,
        kicks: ({ meter }) => meter.starts,
    },
    /** Snare halfway through the bar, kick on the groove's first half. */
    half: {
        weight: 1, layers: ['slow'],
        snares: ({ meter }) => [meter.halfBar],
        kicks: ({ meter, hits }) => hits.filter(p => p < meter.halfBar),
    },
    /** Backbeats, the groove and a few kicks more, off it. */
    broken: {
        weight: ({ style }) => 0.3 + style.complexity, layers: ['mid', 'fast'],
        snares: ({ meter }) => meter.backbeats,
        kicks: ({ r, hits, extra }) => [...hits, ...extra(r.int(1, 3))],
    },
    /** The downbeat, maybe one more of the groove, and at most one snare. */
    sparse: {
        weight: ({ style }) => 1.1 - style.energy, layers: ['slow', 'mid'],
        snares: ({ meter, r }) => (r.chance(0.5) ? [meter.backbeats[meter.backbeats.length - 1] ?? meter.halfBar] : []),
        kicks: ({ r, hits }) => [0, ...(hits.length > 1 && r.chance(0.5) ? [r.pick(hits.slice(1))] : [])],
    },
};

/** The hats' subdivision: whether a step of a pulse group gets a hat (o: the step's offset in its group, g: the group's length), or a euclidean spread. */
const HATS = {
    pulse:      { weight: 1, layers: ['slow'], at: o => o === 0 },
    eighths:    { weight: 1.2, layers: ['mid'], at: o => o % 2 === 0 },
    offbeat:    { weight: 0.6, layers: ['mid'], at: (o, g) => (g === 4 ? o === 2 : o === 2 || o === 4) },
    sixteenths: { weight: 1, layers: ['fast'], at: () => true },
    euclid:     { weight: ({ style }) => 0.2 + style.complexity * 0.5, layers: ['mid', 'fast'], euclid: true },
};

export default {
    name: 'drums',
    role: 'rhythm',
    likely: s => 0.1 + 0.95 * s.energy,
    gain: 0.9,
    sends: [0.1, 0],
    pan: 'center',
    lowEnd: true,
    sitsOutBreaks: true,
    sound: 'kit',
    dynamics: [0.7, 1],
    leads: 0.4,
    layers: { slow: 0.6, mid: 1, fast: 0.8 },

    compose(ctx) {
        const { rng, meter, song, style, fine } = ctx;
        const { steps, starts, accent } = meter;

        const snareVoice = rng.weighted([['snare', 1], ['clap', 0.5], ['rim', 0.1 + 0.6 * (1 - style.energy)]]);
        const ghosts = style.complexity * 0.25;

        const groupOf = p => starts.filter(s => s <= p).length - 1;
        const offset = p => p - starts[groupOf(p)];
        const empty = () => new Array(steps).fill(0);

        const groove = (r, layer) => {
            const feel = ctx.choose(FEELS, layer);
            const hats = ctx.choose(HATS, layer);
            const kick = empty(), snare = empty(), hat = empty(), open = empty();
            FEELS[feel].snares({ meter, r }).forEach(p => { snare[p] = 1; });
            const extra = n => {
                const free = [...Array(steps).keys()].filter(p => p > 0 && !snare[p] && !song.groove.hits.includes(p) && (fine || p % 2 === 0));
                return r.shuffle(free).slice(0, n);
            };
            kick[0] = 1;
            FEELS[feel].kicks({ meter, r, hits: song.groove.hits, extra }).forEach(p => { if (!snare[p]) kick[p] = 1; });

            const eu = layer === 'fast'
                ? euclid(steps, r.int(Math.ceil(steps / 2), Math.ceil(steps * 0.8)), r.int(0, steps - 1))
                : euclid(steps, r.int(Math.ceil(steps / 4), Math.ceil(steps / 2)), r.int(0, steps - 1));
            for (let p = 0; p < steps; p++) hat[p] = HATS[hats].euclid ? eu[p] : HATS[hats].at(offset(p), meter.groups[groupOf(p)]) ? 1 : 0;
            if (r.chance(hats === 'offbeat' ? 0.5 : 0.2)) {
                const opens = [...Array(steps).keys()].filter(p => hat[p] && accent[p] < 0.6);
                if (opens.length) open[r.pick(opens)] = 1;
            }
            for (let p = 0; p < steps; p++) if (!snare[p] && accent[p] <= 0.2 && r.chance(ghosts)) snare[p] = 0.3;
            return { kick, snare, hat, open, label: `${feel}/${hats}` };
        };

        /** The groove grown busier for a returning section: one more kick, filled-in hats, maybe an open hat. */
        const develop = (r, { kick, snare, hat, open, label }, layer) => {
            const more = { kick: kick.slice(), snare, hat: hat.slice(), open: open.slice(), label };
            const free = [...Array(steps).keys()].filter(p => p > 0 && !kick[p] && !snare[p] && (fine || p % 2 === 0));
            if (free.length) more.kick[r.pick(free)] = 1;
            const grid = layer === 'fast' ? 1 : layer === 'mid' ? 2 : meter.pulse;
            for (let p = 0; p < steps; p += grid) if (r.chance(0.5)) more.hat[p] = 1;
            const opens = [...Array(steps).keys()].filter(p => more.hat[p] && accent[p] < 0.6);
            if (opens.length && r.chance(0.4)) more.open[r.pick(opens)] = 1;
            return more;
        };

        /**
         * A material's groove in a layer: a main bar and an alternate one in
         * the same feel that keeps the main bar's first-half kicks; on its
         * returns, both grown busier.
         */
        const grooveFor = (section, layer) => {
            const key = `${section.material}.${layer}`;
            const base = ctx.memo('groove', key, r => {
                const A = groove(r, layer);
                const B = r.chance(0.5) ? groove(r.fork('alt'), layer) : A;
                B.kick = B.kick.map((v, p) => (p < steps / 2 ? A.kick[p] : v));
                return { A, B };
            });
            if (!section.occurrence) return base;
            return ctx.memo('return', key, r => ({ A: develop(r, base.A, layer), B: develop(r.fork('alt'), base.B, layer) }));
        };

        const events = [];
        const hit = (at, drum, vel) => events.push({ at, drum, vel });
        const fillLen = Math.min(steps, meter.groups[meter.groups.length - 1] * (rng.chance(0.4) ? 2 : 1));
        const fill = (bar0, r) => {
            const kind = r.weighted([['roll', 1], ['toms', 1], ['stop', 0.3]]);
            const from = steps - fillLen;
            const grid = fine ? 1 : 2;
            for (let p = from; p < steps; p += grid) {
                const x = (p - from) / fillLen;
                if (kind === 'roll') hit(bar0 + p, 'snare', 0.4 + 0.5 * x);
                if (kind === 'toms' && (p % 2 === 0 || r.chance(0.5))) hit(bar0 + p, ['tomHigh', 'tomMid', 'tomLow'][Math.min(2, Math.floor(x * 3))], 0.8);
            }
        };

        let prevEnergy = 0;
        const labels = new Set();
        for (const { section, level, layer } of ctx.activeSections()) {
            const { A, B } = grooveFor(section, layer);
            labels.add(A.label);
            const r = rng.fork('section', section.index);
            for (const { b, bar0 } of ctx.bars(section)) {
                const lvl = section.ramp ? level * (0.45 + 0.55 * (b / Math.max(1, section.bars - 1))) : level;
                const pat = b % 2 ? B : A;
                const endOfSection = b === section.bars - 1;
                const endOfPhrase = (b + 1) % song.phrase === 0;
                const doFill = lvl >= 0.5 && (endOfSection ? r.chance(0.7) : endOfPhrase && r.chance(0.35));
                const until = doFill ? steps - fillLen : steps;
                const roll = section.ramp && b >= section.bars - 2;
                for (let p = 0; p < until; p++) {
                    const at = bar0 + p;
                    if (pat.kick[p] && lvl >= 0.35) hit(at, 'kick', 0.9 + 0.1 * accent[p]);
                    if (pat.snare[p] && lvl >= 0.5 && !roll) hit(at, pat.snare[p] < 1 ? 'snare' : snareVoice, pat.snare[p] < 1 ? 0.25 : 0.85);
                    if ((pat.hat[p] || pat.open[p]) && (lvl >= 0.6 || accent[p] >= 0.4)) {
                        hit(at, pat.open[p] && lvl >= 0.5 ? 'open' : 'hat', (0.45 + 0.35 * accent[p]) * ctx.loudness(lvl));
                    }
                }
                if (roll) {
                    const grid = b === section.bars - 1 && fine ? 1 : 2;
                    for (let p = 0; p < steps; p += grid) hit(bar0 + p, 'snare', 0.3 + 0.6 * (p / steps));
                } else if (doFill) {
                    fill(bar0, r.fork(b));
                }
                if (b === 0 && section.index > 0 && lvl >= 0.55 && section.energy >= prevEnergy - 0.05) hit(bar0, 'crash', 0.7);
            }
            prevEnergy = section.energy;
        }
        const active = ctx.activeSections();
        if (song.ending !== 'fade' && active.at(-1)?.section === ctx.sections.at(-1)) hit(song.steps - steps, 'crash', 0.8);
        return { events, label: [...labels].join(' ') };
    },
};
