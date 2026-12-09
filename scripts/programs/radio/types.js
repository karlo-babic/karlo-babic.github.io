/**
 * Song types: what kind of piece a song is. A type is not a separate
 * composer: every song goes through the same pipeline, and its type only
 * leans on the choices made there. It narrows style axes (style: axis ->
 * [lo, hi], the part of the axis it uses) and multiplies the weights of
 * named choices (bias: kind -> { name: factor }, 0 rules a choice out).
 * The kinds of choice:
 *
 *   world    the main sound world (worlds.js)
 *   role     roles for new material (form.js)
 *   move     form moves (form.js)
 *   harmony  harmonic methods (harmony.js)
 *   part     parts joining the ensemble (parts/)
 *   focus    the part a section's listener follows (texture.js)
 *   groove   the song's groove (texture.js)
 *   tempo    tempo moves (tempo.js) and inflections (timing.js)
 *   fx       insert effects (mix.js)
 *   ending   endings (cuts.js)
 *   tuning   tunings (tuning.js)
 *   ornament melodic ornaments (ornaments.js)
 *   <part>   that part's idioms, by the part's name (counter: { canon })
 *
 * A new type is an entry here; a new kind of choice is one bias() lookup
 * where the choice is made.
 */
export const TYPES = {
    /** A song: whatever the style leads to. */
    song: { weight: 3 },

    /** Free time: no drums, a tempo that wanders, loose playing. */
    free: {
        weight: 1,
        style: { energy: [0, 0.45], feel: [0.6, 1] },
        bias: {
            part: { drums: 0, perc: 0, cloud: 4, loops: 3 }, tempo: { drift: 40 }, ending: { dissolve: 3, fade: 2, hit: 0.2 },
            tuning: { warped: 2, just: 1.5 }, ornament: { scoop: 2, grace: 1.5 },
        },
    },

    /** A drone: one chord through the whole piece, and sounds changing over it. */
    drone: {
        weight: 1,
        style: { energy: [0, 0.6], repetition: [0.4, 1] },
        bias: {
            harmony: { static: 200 }, part: { drone: 10, pad: 2, loops: 4, cloud: 2, chords: 0.3, drums: 0.3 },
            role: { stage: 4 }, move: { contrast: 0.3 }, ending: { dissolve: 3, fade: 2, hit: 0.2 },
            tuning: { just: 3, septimal: 2, equal: 0.5 },
        },
    },

    /** A beat: drums and percussion up front, little melody. */
    beat: {
        weight: 1,
        style: { energy: [0.45, 1], space: [0, 0.6] },
        bias: { part: { drums: 50, perc: 4, riff: 3, lead: 0.1, counter: 0, pad: 0.4 }, focus: { drums: 4, perc: 3 }, role: { drop: 3 }, ending: { hit: 2 } },
    },

    /** A canon: a second voice imitates the melody, a bar or two behind. */
    canon: {
        weight: 1,
        style: { complexity: [0.3, 1], space: [0, 0.8] },
        bias: { part: { lead: 30, counter: 30 }, focus: { counter: 0.3 }, counter: { canon: 300 }, ornament: { mordent: 2, trill: 2, turn: 2 } },
    },
};

/** The song type's factors for choices of `kind`: { name: factor }, missing names are 1. */
export const bias = (style, kind) => TYPES[style.type].bias?.[kind] ?? {};
