/**
 * Arrangement: which parts play in which sections, and how hard.
 *
 * Each part gets an entry threshold; it plays in a section when the section's
 * energy clears it. Calm parts (like the drone) use inverted energy, so they
 * appear in quiet sections. The noise is keyed by material and role, so
 * repeated sections keep the same instrumentation. A few rules then shape
 * intros, breaks and outros (where no melody plays, a part that echoes the
 * theme comes in) and make sure no section is empty.
 */
import { clamp } from './theory.js';

const THRESHOLD = { rhythm: 0.35, foundation: 0.15, harmony: 0.12, melody: 0.3, color: 0.5 };
const pitched = p => p.def.role !== 'rhythm';

export function arrange(rng, song) {
    const { sections, parts } = song;

    for (const part of parts) {
        const r = rng.fork(part.name);
        part.threshold = clamp(THRESHOLD[part.def.role] + (part.def.bias ?? 0) + r.float(-0.2, 0.2), 0, 0.85);
        part.levels = sections.map(s => {
            const e = part.def.calm ? 1 - s.energy : s.energy;
            const x = e + r.fork(s.material, s.role).float(-0.12, 0.12) - part.threshold;
            return x >= 0 ? clamp(0.4 + x * 1.5, 0.4, 1) : 0;
        });
    }

    const byThreshold = parts.slice().sort((a, b) => a.threshold - b.threshold);
    const off = (i, keep) => parts.forEach(p => { if (!keep(p)) p.levels[i] = 0; });

    sections.forEach((s, i) => {
        const r = rng.fork('rules', i);
        if (s.role === 'intro') {
            const keep = new Set(byThreshold.filter(p => p.levels[i] > 0 && p.def.role !== 'melody').slice(0, r.int(1, 2)));
            off(i, p => keep.has(p));
        } else if (s.role === 'break') {
            off(i, p => !p.def.sitsOutBreaks);
        } else if (s.role === 'outro' && i > 0) {
            const keep = new Set(byThreshold.filter(p => p.levels[i] > 0 && p.levels[i - 1] > 0).slice(0, r.int(1, 3)));
            off(i, p => keep.has(p));
        }

        const edge = s.role === 'intro' || s.role === 'outro' || s.role === 'break';
        if (edge && !parts.some(p => p.levels[i] > 0 && p.def.role === 'melody')) {
            for (const p of parts) if (p.def.echoes) p.levels[i] = Math.max(p.levels[i], 0.4);
        }
        const want = edge ? 1 : 2;
        for (const p of byThreshold) {
            if (parts.filter(q => q.levels[i] > 0).length >= want) break;
            if (!p.levels[i] && !(s.role === 'break' && p.def.sitsOutBreaks)) p.levels[i] = 0.4;
        }
        if (!parts.some(p => p.levels[i] > 0 && pitched(p))) {
            const p = byThreshold.find(pitched);
            if (p) p.levels[i] = 0.4;
        }
    });
}
