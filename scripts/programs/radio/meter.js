/**
 * Meters. The grid unit (a "step") is a sixteenth note. A bar is a list of
 * pulse groups: 4 steps for a quarter-note pulse, 6 for a dotted quarter.
 *
 * Any grouping of 2s and 3s (in eighths) is a meter: 4/4, 6/8, 9/8,
 * 7/8 = 2+2+3 and 11/8 = 3+3+3+2 come from the same rule, and accents and
 * backbeats are derived from the grouping. Also rhythms over a meter: cycles
 * against it, Euclidean patterns, and weighted onsets.
 */

/** A meter from its pulse groups in steps: [4, 4, 6] is 7/8 as 2+2+3. */
function buildMeter(groups) {
    const starts = [];
    let steps = 0;
    for (const g of groups) { starts.push(steps); steps += g; }
    const n = groups.length;
    const uniform = groups.every(g => g === groups[0]);
    const compound = uniform && groups[0] === 6;
    const name = !uniform ? `${steps / 2}/8 (${groups.map(g => g / 2).join('+')})`
        : compound ? `${3 * n}/8` : `${n}/4`;

    // The pulse boundary closest to the middle of the bar.
    let halfBar = starts[n - 1];
    for (const s of starts) {
        if (s > 0 && Math.abs(s - steps / 2) < Math.abs(halfBar - steps / 2)) halfBar = s;
    }
    // Strong pulses: the downbeat, and in longer bars the pulse halfway through.
    const strong = n >= 4 ? [0, starts.indexOf(halfBar)] : [0];

    // Metric weight of every step: downbeat > strong pulses > pulses > eighths > sixteenths.
    const accent = new Array(steps).fill(0.2);
    groups.forEach((len, i) => {
        const s = starts[i];
        accent[s] = i === 0 ? 1 : strong.includes(i) ? 0.8 : 0.65;
        for (let o = 2; o < len; o += 2) accent[s + o] = 0.4;
    });

    // Backbeats: the weak pulse right after each strong one (2 and 4 in 4/4).
    const backbeats = starts.filter((_, i) => {
        if (strong.includes(i)) return false;
        const lastStrong = Math.max(...strong.filter(s => s <= i));
        return (i - lastStrong) % 2 === 1;
    });

    const weight = step => accent[((step % steps) + steps) % steps];
    return {
        name, groups, steps, starts, strong, accent, backbeats, halfBar, compound,
        odd: !uniform || n > 4,
        pulse: compound ? 6 : 4,
        /** Whether a step starts a pulse (a beat). */
        isBeat: step => weight(step) >= 0.65,
        /** Whether a step starts a strong pulse: the downbeat, or the middle of a longer bar. A melody note there is heard as part of the harmony. */
        isStrong: step => weight(step) >= 0.8,
    };
}

/**
 * Regular meters (2, 3 or 4 equal pulses, simple or compound) or, more often
 * the more exotic the style, irregular ones: 5 or 7 quarters, or an additive
 * bar of 2s and 3s.
 */
export function pickMeter(rng, style) {
    if (!rng.chance(0.6 * style.exotic)) return buildMeter(new Array(rng.int(2, 4)).fill(rng.pick([4, 6])));
    if (rng.chance(0.25)) return buildMeter(new Array(rng.pick([5, 7])).fill(4));
    for (;;) {
        const twos = rng.int(1, 4), threes = rng.int(1, 3);
        if (2 * twos + 3 * threes <= 13) return buildMeter(rng.shuffle([...new Array(twos).fill(4), ...new Array(threes).fill(6)]));
    }
}

/**
 * A cycle that runs against the bar: a short meter (one to three pulses of 2
 * or 3 eighths) that neither divides the bar nor spans whole bars, so a
 * pattern built on it drifts across the barline and realigns only every few
 * bars: 3 against 4, 5 against 4, 3/4 against 4/4...
 */
export function pickCycle(rng, meter) {
    for (;;) {
        const groups = Array.from({ length: rng.int(1, 3) }, () => rng.pick([4, 6]));
        const steps = groups.reduce((a, b) => a + b, 0);
        if (meter.steps % steps && steps % meter.steps && steps < 2 * meter.steps) return buildMeter(groups);
    }
}

/** Euclidean rhythm: `pulses` onsets spread as evenly as possible over `steps`. */
export function euclid(steps, pulses, rotate = 0) {
    const pattern = new Array(steps).fill(0);
    for (let i = 0; i < pulses; i++) pattern[Math.floor((i * steps) / pulses)] = 1;
    return pattern.map((_, i) => pattern[(i + rotate) % steps]);
}

/**
 * Onsets over `bars` bars. density: notes per pulse. syncopation: 0 favours
 * strong beats, 1 favours off-beats. grid: smallest spacing in steps. lean:
 * a further weight per step (the groove, ctx.lean), or null.
 */
export function makeRhythm(rng, meter, bars, { density = 1, syncopation = 0.3, grid = 1, legato = 0.9, lean = null } = {}) {
    const total = meter.steps * bars;
    const slots = [];
    for (let at = 0; at < total; at += grid) slots.push(at);
    const weight = at => {
        const a = meter.accent[at % meter.steps];
        return ((1 - syncopation) * a + syncopation * (1.05 - a) * 0.7 + 0.05) * (lean ? lean(at) : 1);
    };
    const mean = slots.reduce((sum, at) => sum + weight(at), 0) / slots.length;
    const perSlot = (density * meter.groups.length * bars) / slots.length;
    let onsets = slots.filter(at => rng.chance(Math.min(0.95, (perSlot * weight(at)) / mean)));
    if (onsets[0] !== 0 && rng.chance(1 - syncopation * 0.6)) onsets.unshift(0);
    if (onsets.length < 2) {
        onsets = [...new Set([0, ...onsets, meter.starts[Math.min(1, meter.starts.length - 1)]])].sort((a, b) => a - b);
    }
    return onsets.map((at, i) => {
        const gap = (i + 1 < onsets.length ? onsets[i + 1] : total) - at;
        return { at, len: Math.max(1, Math.min(gap, Math.round(gap * legato))) };
    });
}
