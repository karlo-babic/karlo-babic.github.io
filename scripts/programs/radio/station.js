/**
 * The station: follows the broadcast clock and keeps the right song playing
 * at the right position. It pre-mounts the next song so the change-over is
 * sample-accurate, and re-syncs if the audio clock drifts from the wall clock
 * (sleeping laptop, throttled tab).
 */
import { StationClock, SLOT_SECONDS } from './clock.js';
import { compose } from './compose.js';
import { Player } from './player.js';

const TOLERANCE = 0.25; // seconds of drift before re-syncing

export class Station {
    constructor(ctx, { startId = null } = {}) {
        this.ctx = ctx;
        this.clock = new StationClock(startId);
        this.player = new Player(ctx);
        this.decks = [];
        this.cache = new Map();
        this.timer = null;
        this.running = false;
        this.onSong = null; // called with each song as it goes on air
        this.announced = null;
    }

    song(id) {
        if (!this.cache.has(id)) {
            this.cache.set(id, compose(id));
            if (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value);
        }
        return this.cache.get(id);
    }

    async start() {
        if (this.running) return;
        this.running = true;
        await this.clock.sync();
        if (!this.running) return;
        this.tick();
        this.timer = setInterval(() => this.tick(), 50);
    }

    stop() {
        this.running = false;
        clearInterval(this.timer);
        this.decks.forEach(d => this.player.unmount(d));
        this.decks = [];
    }

    /** The song on air and the position in it, by the audio clock. */
    nowPlaying() {
        const now = this.ctx.currentTime;
        const deck = this.decks.find(d => now >= d.start && now < d.start + SLOT_SECONDS);
        return deck ? { song: deck.song, position: now - deck.start } : null;
    }

    /** Hand every note and hit heard up to audio time `time` to `fn` (for visualisers). */
    drain(time, fn) {
        this.player.drain(time, fn);
    }

    tick() {
        const now = this.ctx.currentTime;
        const { id, position } = this.clock.locate();
        const start = now - position;

        let deck = this.decks.find(d => d.song.id === id);
        if (!deck || Math.abs(deck.start - start) > TOLERANCE) {
            this.decks.forEach(d => this.player.unmount(d, now));
            deck = this.player.mount(this.song(id), start, now);
            this.decks = [deck];
        }

        const hidden = typeof document !== 'undefined' && document.hidden;
        const horizon = now + (hidden ? 1.5 : 0.25); // background tabs tick about once a second

        const nextStart = deck.start + SLOT_SECONDS;
        if (horizon > nextStart - 1 && !this.decks.some(d => d.song.id === id + 1)) {
            this.decks.push(this.player.mount(this.song(id + 1), nextStart, now));
        }
        for (const d of this.decks) this.player.schedule(d, now, horizon);

        // Retire decks that have gone silent.
        this.decks = this.decks.filter(d => {
            const done = now > d.start + d.song.ringOut;
            if (done) this.player.unmount(d, now);
            return !done;
        });

        const onAir = this.nowPlaying();
        if (onAir && onAir.song !== this.announced) {
            this.announced = onAir.song;
            this.onSong?.(onAir.song);
        }
    }
}
