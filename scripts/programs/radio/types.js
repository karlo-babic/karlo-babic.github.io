/**
 * Song types: regions of the dialect space (dialect.js) named and seeded by
 * hand. A type is not a separate composer: every song goes through the same
 * pipeline and leans on its choices through its dialect, and a type only
 * adds to that lean. It narrows style axes (style: axis -> [lo, hi], the
 * part of the axis it uses) and multiplies the song's factors for named
 * choices (lean: kind -> { name: factor }, 0 rules a choice out).
 *
 * Every weighted choice is a kind and a name, so any can be leaned on: a
 * grammar's symbol and alternative (cycle: { static }, span: { echo }), a
 * part joining (part: { drums }), a part's idiom by the part's name
 * (counter: { canon }), and the world, role, move, focus, groove, tempo,
 * fx, ending, tuning and ornament choices.
 */
export const TYPES = {
    /** A song: whatever the style and dialect lead to. */
    song: { weight: 3 },

    /** Free time: no drums, a tempo that wanders, loose playing. */
    free: {
        weight: 1,
        style: { energy: [0, 0.45], feel: [0.6, 1] },
        lean: {
            part: { drums: 0, perc: 0, cloud: 4, loops: 3 }, tempo: { drift: 40 }, ending: { dissolve: 3, fade: 2, hit: 0.2 },
            tuning: { warped: 2, just: 1.5 }, ornament: { scoop: 2, grace: 1.5 },
        },
    },

    /** A drone: one chord through the whole piece, and sounds changing over it. */
    drone: {
        weight: 1,
        style: { energy: [0, 0.6], repetition: [0.4, 1] },
        lean: {
            cycle: { static: 200 }, part: { drone: 10, pad: 2, loops: 4, cloud: 2, chords: 0.3, drums: 0.3 },
            role: { stage: 4 }, move: { contrast: 0.3 }, ending: { dissolve: 3, fade: 2, hit: 0.2 },
            tuning: { just: 3, septimal: 2, equal: 0.5 },
        },
    },

    /** A beat: drums and percussion up front, little melody. */
    beat: {
        weight: 1,
        style: { energy: [0.45, 1], space: [0, 0.6] },
        lean: { part: { drums: 50, perc: 4, riff: 3, lead: 0.1, counter: 0, pad: 0.4 }, focus: { drums: 4, perc: 3 }, role: { drop: 3 }, ending: { hit: 2 } },
    },

    /** A canon: a second voice imitates the melody, a bar or two behind. */
    canon: {
        weight: 1,
        style: { complexity: [0.3, 1], space: [0, 0.8] },
        lean: { part: { lead: 30, counter: 30 }, focus: { counter: 0.3 }, counter: { canon: 300 }, ornament: { mordent: 2, trill: 2, turn: 2 } },
    },
};
