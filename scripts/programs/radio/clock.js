/**
 * The broadcast clock.
 *
 * Time is cut into equal slots; slot n plays song n. Anyone who tunes in
 * computes the same (song id, position) from the wall clock, so everybody
 * hears the same thing at the same moment without any server.
 */

export const EPOCH = 1773593949000;
export const SLOT_SECONDS = 120;

export class StationClock {
    /** startId: replay that song from now on instead of following the broadcast. */
    constructor(startId = null) {
        this.offset = 0; // ms to add to the local clock
        this.origin = startId === null ? EPOCH : Date.now() - startId * SLOT_SECONDS * 1000;
        this.pinned = startId !== null;
    }

    now() {
        return Date.now() + this.offset;
    }

    /** Which song is on air at `ms`, and how many seconds into it. */
    locate(ms = this.now()) {
        const seconds = (ms - this.origin) / 1000;
        const id = Math.floor(seconds / SLOT_SECONDS);
        return { id, position: seconds - id * SLOT_SECONDS };
    }

    /**
     * Correct a badly set local clock using the web server's Date header.
     * The header has 1 s resolution, so only clearly wrong clocks are corrected.
     */
    async sync(timeoutMs = 2000) {
        if (this.pinned || typeof fetch !== 'function' || typeof location === 'undefined') return;
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), timeoutMs);
        try {
            const sent = Date.now();
            const res = await fetch(location.href, { method: 'HEAD', cache: 'no-store', signal: abort.signal });
            const received = Date.now();
            const header = res.headers.get('date');
            if (!header) return;
            const server = Date.parse(header) + 500;
            const offset = server - (sent + received) / 2;
            if (Math.abs(offset) > 1500) this.offset = offset;
        } catch {
            // Offline or blocked: trust the local clock.
        } finally {
            clearTimeout(timer);
        }
    }
}
