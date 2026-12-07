/**
 * Song form: the sequence of sections, their lengths and energies.
 *
 * Forms are written as small plans ("A.verse B.chorus ...") where the letter
 * is the musical material (same letter = same harmony and themes) and the
 * word is the section's role. Plans are picked uniformly, mutated, and then
 * stretched to fill the slot: section lengths are whole phrases, and the
 * tempo is later adjusted so the bars fill the slot exactly.
 */
import { clamp } from './theory.js';

const ROLES = {
    intro:   { energy: 0.25, size: 1 },
    verse:   { energy: 0.5,  size: 2 },
    chorus:  { energy: 0.8,  size: 2 },
    bridge:  { energy: 0.45, size: 1.5 },
    theme:   { energy: 0.6,  size: 2 },
    episode: { energy: 0.5,  size: 1.5 },
    solo:    { energy: 0.7,  size: 2 },
    build:   { energy: 0.55, size: 1, ramp: true },
    drop:    { energy: 1,    size: 2 },
    break:   { energy: 0.2,  size: 1 },
    coda:    { energy: 0.35, size: 1 },
    outro:   { energy: 0.3,  size: 1 },
    stage:   { energy: 'arc',    size: 1 },   // process music: energy rises and falls
    var:     { energy: 'random', size: 2 },   // variations: each one different
};

const FORMS = [
    { name: 'verse-chorus',     plan: 'intro? A.verse B.chorus A.verse B.chorus C.bridge B.chorus outro?' },
    { name: 'chorus-first',     plan: 'intro? B.chorus A.verse B.chorus A.verse B.chorus outro?' },
    { name: 'AABA',             plan: 'intro? A.theme A.theme B.bridge A.theme outro?' },
    { name: 'strophic',         plan: 'intro? A.verse A.verse A.verse A.verse outro?', repetitive: true },
    { name: 'rondo',            plan: 'A.theme B.episode A.theme C.episode A.theme' },
    { name: 'arch',             plan: 'A.theme B.verse C.bridge B.verse A.theme' },
    { name: 'through-composed', plan: 'A.theme B.episode C.chorus D.bridge E.coda' },
    { name: 'build-drop',       plan: 'intro A.build B.drop C.break A.build B.drop outro' },
    { name: 'binary',           plan: 'A.theme A.theme B.episode B.episode' },
    { name: 'ternary',          plan: 'intro? A.theme B.bridge A.theme outro?' },
    { name: 'head-solos-head',  plan: 'intro? A.theme A.solo A.solo A.theme outro?' },
    { name: 'process',          plan: 'A.stage A.stage A.stage A.stage A.stage A.stage', repetitive: true },
    { name: 'drift',            plan: 'A.stage B.stage A.stage B.stage' },
    { name: 'variations',       plan: 'A.theme A.var A.var A.var A.var' },
];

function parse(plan) {
    return plan.split(/\s+/).map(token => {
        const optional = token.endsWith('?');
        const [material, role] = token.replace('?', '').split('.');
        return role ? { material, role, optional } : { material: null, role: material, optional };
    });
}

/** Resolve optional tokens, apply small structural mutations, name intro/outro material. */
function realize(rng, tokens) {
    let out = tokens.filter(t => !t.optional || rng.chance(0.6)).map(t => ({ ...t }));
    const mains = out.filter(t => t.material);
    // A breakdown before the last main section.
    if (mains.length >= 3 && rng.chance(0.15)) {
        const last = out.lastIndexOf(mains[mains.length - 1]);
        out.splice(last, 0, { material: mains[mains.length - 1].material, role: 'break' });
    }
    // Repeat the final main section.
    if (rng.chance(0.15)) {
        const last = out.lastIndexOf(mains[mains.length - 1]);
        out.splice(last + 1, 0, { ...out[last] });
    }
    const first = mains[0].material;
    const final = mains[mains.length - 1].material;
    return out.map(t => t.material ? t : { ...t, material: t.role === 'intro' ? first : rng.pick([first, final]) });
}

/** Phrases per section so the total is as close to the target as possible. error: relative miss. */
function fit(rng, tokens, targetBars, unit) {
    const edge = { intro: rng.pick([0.5, 1]), outro: rng.pick([0.5, 1]) };
    const sizes = tokens.map(t => edge[t.role] ?? ROLES[t.role].size);
    let best = null;
    for (let k = 0.25; k <= 8; k += 0.05) {
        const phrases = sizes.map(s => Math.max(1, Math.round(s * k)));
        const total = phrases.reduce((sum, p) => sum + p * unit, 0);
        if (!best || Math.abs(total - targetBars) < Math.abs(best.total - targetBars)) best = { phrases, total };
    }
    return { ...best, unit, error: best.total / targetBars - 1 };
}

export function planForm(rng, style, { targetBars, units }) {
    const forms = FORMS.map(f => [f, f.repetitive ? 0.4 + style.repetition : 1]);
    let best = null;
    for (let attempt = 0; attempt < 12 && !(best && Math.abs(best.fit.error) <= 0.1); attempt++) {
        const form = rng.weighted(forms);
        const tokens = realize(rng, parse(form.plan));
        for (const unit of units) {
            const f = fit(rng, tokens, targetBars, unit);
            if (!best || Math.abs(f.error) < Math.abs(best.fit.error)) best = { form, tokens, fit: f };
        }
    }
    return { name: best.form.name, phrase: best.fit.unit, sections: buildSections(rng, style, best) };
}

/**
 * Sections with their energies: the role's energy, shifted by the style's,
 * and raised a little on every return of the same material, so the song
 * develops (the arrangement and every part respond to energy).
 */
function buildSections(rng, style, { tokens, fit: { phrases, unit } }) {
    const growth = rng.float(0.03, 0.08); // energy added per return
    const seen = {};
    let bar = 0;
    const sections = tokens.map((t, i) => {
        const role = ROLES[t.role];
        let energy = role.energy;
        if (energy === 'arc') {
            const x = (i + 0.5) / tokens.length;
            energy = 0.2 + 0.75 * 4 * x * (1 - x);
        } else if (energy === 'random') {
            energy = rng.float(0.3, 0.9);
        }
        const occurrence = seen[t.material] = (seen[t.material] ?? -1) + 1;
        energy = clamp(0.6 * energy + 0.5 * style.energy - 0.05 + growth * occurrence + rng.float(-0.07, 0.07), 0.05, 1);
        const bars = phrases[i] * unit;
        const section = { index: i, material: t.material, role: t.role, startBar: bar, bars, energy, ramp: !!role.ramp, occurrence };
        bar += bars;
        return section;
    });
    // The last return of a recurring high point is the climax.
    const peak = sections.reduce((a, b) => (b.energy > a.energy ? b : a));
    const repeats = sections.filter(s => s.material === peak.material && s.role === peak.role);
    if (repeats.length > 1) repeats[repeats.length - 1].energy = clamp(peak.energy + 0.08);
    return sections;
}
