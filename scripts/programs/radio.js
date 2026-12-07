import { BaseGridSimulation } from './engines/base_grid_simulation.js';
import { Station } from './radio/station.js';
import { StationClock } from './radio/clock.js';
import { mod } from './radio/theory.js';
import { chordAt } from './radio/harmony.js';
import { Plumes, hsl } from './radio/plumes.js';

/**
 * Procedural radio.
 *
 * A broadcast of generated songs: every slot of the wall clock has its own
 * song, composed deterministically from the slot number (see radio/compose.js),
 * so everyone tuned in hears the same music at the same moment.
 *
 * The screen is a rising cellular automaton (radio/plumes.js) fed by what is
 * played: drums flicker on the floor, notes spark at their pitch. A spark's hue
 * is the current chord's place on the circle of fifths, counted from the
 * song's home hue, and its tone comes from the part's role. Cells keep their
 * colour as they rise, so the screen scrolls through the harmony. The current
 * section's energy sets how tall and branchy the plumes grow.
 */

/** How each part role looks: saturation and lightness, and spark width at full velocity. */
const TONES = {
    rhythm:     { s: 35,  l: 80, width: 1 },
    foundation: { s: 100, l: 32, width: 4 },
    harmony:    { s: 85,  l: 52, width: 2 },
    melody:     { s: 100, l: 72, width: 3 },
    color:      { s: 70,  l: 62, width: 2 },
};

/** Where each drum lights the floor: [from, to] as fractions of the width, and density. */
const DRUM_ZONES = {
    kick: [0.4, 0.6, 1], snare: [0, 1, 0.5], clap: [0, 1, 0.5], crash: [0, 1, 0.9],
    hat: [0.8, 1, 0.8], open: [0.75, 1, 0.9], shaker: [0.85, 1, 0.5],
    hand: [0, 0.2, 0.8], // toms and hand percussion
};

/** The pitch range spread across the width (MIDI). */
const LOW = 24, HIGH = 100;

class RadioProgram extends BaseGridSimulation {
    constructor(screenEl, config, { startId = null } = {}) {
        super(screenEl, config);
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.audioCtx = new AudioContext();
        this.station = new Station(this.audioCtx, { startId });
        this.station.onSong = song => console.log(`[radio] ${song.summary}`);
        this.frame = document.createElement('canvas').getContext('2d'); // the grid at one pixel per cell
        this.hue = 0;
        this.energy = 0.5;
    }

    init() {
        super.init();
        this.isRunning = true;
        // Browsers only start audio after a user gesture.
        this.unlock = () => {
            if (!this.isRunning) return;
            const go = () => { if (this.isRunning) this.station.start(); };
            if (this.audioCtx.state === 'suspended') this.audioCtx.resume().then(go);
            else go();
        };
        ['click', 'keydown', 'touchstart'].forEach(type => window.addEventListener(type, this.unlock, { once: true }));
        this.unlock();
    }

    unload() {
        this.isRunning = false;
        ['click', 'keydown', 'touchstart'].forEach(type => window.removeEventListener(type, this.unlock));
        this.station.stop();
        this.audioCtx.close();
        super.unload();
    }

    createEmptyGrid() {
        return new Plumes(Math.max(1, this.cols), Math.max(1, this.rows));
    }

    /** The screen starts empty: only the music draws. */
    randomizeGrid() {}

    onResize() {
        super.onResize();
        this.frame.canvas.width = this.grid.cols;
        this.frame.canvas.height = this.grid.rows;
        this.render();
    }

    update() {
        this.followMusic();
        this.grid.step({ spread: 0.02 + 0.08 * this.energy, fade: 0.08 - 0.05 * this.energy });
    }

    render() {
        const { cols, rows, pixels } = this.grid;
        const size = this.config.cellSize;
        this.frame.putImageData(new ImageData(pixels, cols, rows), 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.imageSmoothingEnabled = false;
        this.ctx.drawImage(this.frame.canvas, 0, 0, cols * size, rows * size);
    }

    drawOnGrid(point) {
        const cell = this.cellAt(point);
        if (cell) this.grid.fill(cell.x, cell.x + 1, cell.y, cell.y + 1, this.colour('melody'));
    }

    /** Hue and energy from the chord and section on air; sparks from the notes just heard. */
    followMusic() {
        const onAir = this.station.nowPlaying();
        if (onAir) {
            const { song, position } = onAir;
            const step = Math.min(song.steps - 1, Math.floor(position / song.stepDur));
            const fifths = mod((chordAt(song.chords, step).root - song.key.root) * 7, 12);
            this.hue = song.hue + 30 * fifths;
            this.energy = song.sections.find(s => step < s.end).energy;
        }
        this.station.player.drain(this.audioCtx.currentTime, ev => this.spark(ev));
    }

    colour(role) {
        const { s, l } = TONES[role];
        return hsl(this.hue, s, l);
    }

    spark(ev) {
        const { cols, rows, floor, line } = this.grid;
        const colour = this.colour(ev.role);
        if (ev.drum) {
            const [from, to, density] = DRUM_ZONES[ev.drum] ?? DRUM_ZONES.hand;
            this.grid.fill(cols * from, cols * to, floor, rows, colour, density * Math.min(1, ev.vel));
            return;
        }
        const x = ((ev.midi - LOW) / (HIGH - LOW)) * cols;
        const half = Math.max(1, Math.round(TONES[ev.role].width * ev.vel)) / 2;
        this.grid.fill(x - half, x + half, line, line + 1, colour);
    }
}

const Radio = {
    instance: null,

    init(screenEl, args = { positional: [], named: {} }) {
        const sub = args.positional[0]?.toLowerCase();
        const config = { cellSize: 4, updateInterval: 40 };

        if (sub === 'id') {
            const id = new StationClock().locate().id;
            console.log(`Song ID: ${id}`);
            navigator.clipboard?.writeText(String(id)).catch(err => console.error(err));
        }
        const startId = /^-?\d+$/.test(sub ?? '') ? parseInt(sub, 10) : null;

        this.instance = new RadioProgram(screenEl, config, { startId });
        this.instance.init();
    },

    unload() {
        if (this.instance) { this.instance.unload(); this.instance = null; }
    },

    onResize() {
        if (this.instance) this.instance.onResize();
    },
};

export default Radio;
