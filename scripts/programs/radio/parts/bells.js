/**
 * Bells: sparse, high chord tones that ring out (and catch the delay). Where
 * the lead is silent (intros, breaks, outros) they play a slow line recalling
 * its figures instead (lines.js, from the lead's memory): a foreshadowing,
 * an echo.
 */
import { fold } from '../theory.js';
import { deriveLine, renderLine, recalling } from '../lines.js';

export default {
    name: 'bells',
    role: 'color',
    likely: s => 0.1 + 0.35 * s.space,
    gain: 0.22,
    sends: [0.6, 0.5],
    sound: 'bell',
    register: [74, 98],
    echoes: true,
    dynamics: [0.7, 1],
    leads: 0.5,
    layers: { slow: 1 },

    compose(ctx) {
        const { rng, meter } = ctx;
        const [lo, hi] = ctx.register;
        const { lead = [], memory } = ctx.shared;
        const density = rng.float(0.5, 2); // notes per bar
        const spots = [...Array(meter.steps).keys()].filter(p => meter.accent[p] >= 0.4);
        const leadIn = section => lead.some(e => e.at >= section.start && e.at < section.end);
        const events = [];
        let echoed = false;
        for (const { section, level } of ctx.activeSections()) {
            if (memory?.size && !leadIn(section)) {
                echoed = true;
                const line = ctx.memo('line', `${section.material}.${section.role}.${section.bars}`, r => deriveLine(r, ctx, section, {
                    lo, hi, density: r.float(0.3, 0.6), legato: 1, echo: 6, lean: null, memory: recalling(memory), tally: new Map(),
                }));
                events.push(...renderLine(ctx, section, line, { lo, hi, vel: 0.7 * ctx.loudness(level) }));
                continue;
            }
            for (const { b, bar0 } of ctx.bars(section)) {
                const r = rng.fork(section.material, b % 4);
                const count = Math.floor(density + r.next());
                for (let k = 0; k < count; k++) {
                    const at = bar0 + r.pick(spots);
                    const chord = ctx.chordAt(at);
                    const midi = fold(r.pick(chord.pcs) + 12 * r.int(6, 8), lo, hi);
                    events.push({ at, len: meter.pulse * 2, midi, vel: r.float(0.4, 0.8) * ctx.loudness(level) });
                }
            }
        }
        return { events, label: `${Math.round(density * 10) / 10}/bar${echoed ? ' + echoes' : ''}` };
    },
};
