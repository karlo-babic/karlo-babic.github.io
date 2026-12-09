/**
 * Sound worlds: the instrument families (sounds.js) a song's parts draw on,
 * for each kind of sound, and its drum kits. A world is one entry here; its
 * families and kits can be shared with other worlds.
 *
 * A song's palette is its main world (a style axis), often with a second one
 * blended in: each part, and the kit, comes from one of the palette's worlds,
 * weighted. A kind a world lacks comes from another world of the palette, or
 * from any world that has it.
 */

/** kinds: bass, pad, keys, pluck, lead, bell -> families. kits: kit families. lofi: bit-crushed when gritty. */
export const WORLDS = {
    /** Game consoles: pulse and triangle waves, noise drums. */
    chip: {
        bass: ['chipBass'], pad: ['chipPad'], keys: ['chipKeys'], pluck: ['chipKeys'], lead: ['chipLead'], bell: ['chipBell'],
        kits: ['chip'], lofi: true,
    },
    /** Analog synthesizers: saws and squares through filters, drum machines. */
    analog: {
        bass: ['sawBass', 'squareBass', 'subBass'], pad: ['strings', 'warmPad', 'vox'], keys: ['synthPluck', 'brass'], pluck: ['synthPluck'],
        lead: ['sawLead', 'squareLead'], bell: ['fmBell'], kits: ['boom', 'punch'],
    },
    /** Dance floors: squelching acid bass, bright saws, hard drum machines. */
    rave: {
        bass: ['acidBass', 'sawBass'], pad: ['strings', 'vox'], keys: ['synthPluck', 'brass'], pluck: ['synthPluck'],
        lead: ['sawLead', 'squareLead'], bell: ['fmBell'], kits: ['punch', 'boom'],
    },
    /** Digital FM: electric pianos, mallets, glassy bells, tight drums. */
    fm: {
        bass: ['fmBass'], pad: ['fmPad', 'glassPad'], keys: ['ePiano', 'marimba'], pluck: ['marimba', 'ePiano'],
        lead: ['fmLead'], bell: ['fmBell', 'glock'], kits: ['tight', 'punch'],
    },
    /** Ambient glass: soft pads, mallets and harps, quiet drums. */
    glass: {
        bass: ['subBass', 'fmBass'], pad: ['glassPad', 'fmPad', 'vox'], keys: ['ePiano', 'harp'], pluck: ['marimba', 'harp'],
        lead: ['softLead', 'fmLead'], bell: ['glock', 'fmBell'], kits: ['brush', 'tight'],
    },
    /** A band: organ, electric piano, brass, a played kit. */
    band: {
        bass: ['pluckBass', 'subBass'], pad: ['organ', 'warmPad'], keys: ['ePiano', 'organ', 'brass'], pluck: ['ePiano', 'steel'],
        lead: ['softLead', 'sawLead', 'voice'], bell: ['glock', 'marimba'], kits: ['acoustic', 'punch'],
    },
    /** Chamber music: strings, harp, guitar, flute, voices. */
    chamber: {
        bass: ['stringBass'], pad: ['strings', 'choir'], keys: ['harp', 'nylon'], pluck: ['harp', 'nylon'],
        lead: ['flute', 'voice', 'softLead'], bell: ['glock'], kits: ['brush'],
    },
    /** Folk instruments: plucked strings, flute, voice, hand drums. */
    folk: {
        bass: ['stringBass', 'pluckBass'], pad: ['organ', 'choir'], keys: ['steel', 'nylon'], pluck: ['steel', 'koto', 'nylon'],
        lead: ['flute', 'voice', 'koto'], bell: ['marimba', 'glock'], kits: ['acoustic', 'brush'],
    },
};

/** The palette: [[world, weight], ...], main world first. */
export function pickPalette(rng, style) {
    const palette = [[style.world, 1]];
    if (rng.chance(0.5)) {
        const other = rng.weighted(Object.keys(WORLDS).filter(w => w !== style.world).map(w => [w, style.lean('world', w)]));
        palette.push([other, rng.float(0.15, 0.6)]);
    }
    return palette;
}

/** One world of the palette (weighted) that has `kind` ('bass', 'kits'...), or any world that has it. */
export function worldFor(rng, palette, kind) {
    const having = palette.filter(([w]) => WORLDS[w][kind]);
    return having.length ? rng.weighted(having) : rng.pick(Object.keys(WORLDS).filter(w => WORLDS[w][kind]));
}
