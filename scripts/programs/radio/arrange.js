/**
 * Arrangement: which parts play in which sections, and how hard.
 *
 * Each part gets an entry threshold; it plays in a section when the section's
 * energy clears it. Calm parts (like the drone) use inverted energy, so they
 * appear in quiet sections. The noise is keyed by material and role, so
 * repeated sections keep the same instrumentation. Thinned sections (form.js
 * texture) then keep only some of the band; where no melody plays in them, a
 * part that echoes the lead comes in. No section is left empty.
 */
import { clamp } from './theory.js';

const THRESHOLD = { rhythm: 0.35, foundation: 0.15, harmony: 0.12, melody: 0.3, color: 0.5 };
const pitched = p => p.def.role !== 'rhythm';
const keeping = list => { const set = new Set(list); return p => set.has(p); };

/**
 * Which parts a thinned section keeps, as a predicate: an opening keeps one
 * or two of the first parts to enter (not the melody), a closing one to
 * three of those still playing from before, a breakdown every part that
 * does not sit out breaks.
 */
const TEXTURES = {
    opening:   (i, { r, byThreshold }) => keeping(byThreshold.filter(p => p.levels[i] > 0 && p.def.role !== 'melody').slice(0, r.int(1, 2))),
    closing:   (i, { r, byThreshold }) => (i ? keeping(byThreshold.filter(p => p.levels[i] > 0 && p.levels[i - 1] > 0).slice(0, r.int(1, 3))) : () => true),
    breakdown: () => p => !p.def.sitsOutBreaks,
};

export function arrange(rng, song) {
    const { sections, parts } = song;

    for (const part of parts) {
        const r = rng.fork(part.name);
        part.threshold = clamp(THRESHOLD[part.def.role] + (part.def.entry ?? 0) + r.float(-0.2, 0.2), 0, 0.85);
        part.levels = sections.map(s => {
            const e = part.def.calm ? 1 - s.energy : s.energy;
            const x = e + r.fork(s.material, s.role).float(-0.12, 0.12) - part.threshold;
            return x >= 0 ? clamp(0.4 + x * 1.5, 0.4, 1) : 0;
        });
    }

    const byThreshold = parts.slice().sort((a, b) => a.threshold - b.threshold);
    const off = (i, keep) => parts.forEach(p => { if (!keep(p)) p.levels[i] = 0; });

    sections.forEach((s, i) => {
        const thin = !!s.texture;
        if (thin) off(i, TEXTURES[s.texture](i, { r: rng.fork('rules', i), byThreshold }));
        if (thin && !parts.some(p => p.levels[i] > 0 && p.def.role === 'melody')) {
            for (const p of parts) if (p.def.echoes) p.levels[i] = Math.max(p.levels[i], 0.4);
        }
        const want = thin ? 1 : 2;
        for (const p of byThreshold) {
            if (parts.filter(q => q.levels[i] > 0).length >= want) break;
            if (!p.levels[i] && !(s.texture === 'breakdown' && p.def.sitsOutBreaks)) p.levels[i] = 0.4;
        }
        if (!parts.some(p => p.levels[i] > 0 && pitched(p))) {
            const p = byThreshold.find(pitched);
            if (p) p.levels[i] = 0.4;
        }
    });
}
