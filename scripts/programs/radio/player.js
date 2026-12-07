/**
 * Plays composed songs. Each song gets a Deck: its own mixer (part buses,
 * reverb, delay, tone filter, modulation, pumping, trim, fades) mounted at an
 * absolute audio-clock start time. Decks overlap only while one song's tail
 * rings into the next.
 */
import { Synth } from './synth.js';

export class Player {
    constructor(ctx) {
        this.ctx = ctx;
        this.synth = new Synth(ctx);
        this.heard = []; // { t, part, role, midi, drum, vel } for visualisers

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 8;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.25;
        this.volume = ctx.createGain();
        this.volume.gain.value = 0.85;
        comp.connect(this.volume).connect(ctx.destination);
        this.out = comp;
    }

    /** Mount `song` so that its time 0 is at audio time `start`; anything before `now` is skipped. */
    mount(song, start, now = this.ctx.currentTime) {
        const deck = { song, start, cursor: 0, mixer: this.buildMixer(song) };
        const position = now - start;
        while (deck.cursor < song.events.length && song.events[deck.cursor].t < position) {
            // Long notes already sounding when we tune in start part-way through.
            const ev = song.events[deck.cursor++];
            const left = ev.t + ev.d - position;
            if (!ev.drum && ev.d > 1 && left > 0.4) this.play(deck, { ...ev, d: left }, now + 0.02);
        }
        this.automate(deck, now);
        return deck;
    }

    unmount(deck, when = this.ctx.currentTime) {
        const g = deck.mixer.level.gain;
        g.cancelScheduledValues(when);
        g.setTargetAtTime(0, when, 0.05);
        setTimeout(() => {
            deck.mixer.sources.forEach(s => s.stop());
            deck.mixer.nodes.forEach(n => n.disconnect());
        }, Math.max(0, (when - this.ctx.currentTime) * 1000) + 500);
    }

    /** Schedule every event of the deck that starts before `horizon`. */
    schedule(deck, now, horizon) {
        const { song, start } = deck;
        while (deck.cursor < song.events.length && start + song.events[deck.cursor].t < horizon) {
            const ev = song.events[deck.cursor++];
            const t = start + ev.t;
            if (t >= now - 0.03) this.play(deck, ev, Math.max(t, now));
        }
    }

    play(deck, ev, t) {
        const part = deck.song.parts[ev.part];
        const bus = deck.mixer.buses[ev.part];
        if (ev.drum) this.synth.drum(deck.song.kit, ev.drum, bus, t, ev.vel);
        else this.synth.note(part.patch, bus, t, ev.d, ev.midi, ev.vel, ev.slide);
        if (ev.drum === 'kick' && deck.mixer.duck) this.pump(deck.mixer.duck.gain, deck.song.fx.pump, t);
        this.heard.push({ t, part: part.name, role: part.role, midi: ev.midi, drum: ev.drum, vel: ev.vel });
        if (this.heard.length > 4000) this.heard.splice(0, 2000);
    }

    /** Sidechain pumping: duck fast at a kick, then swell back. */
    pump(gain, { depth, release }, t) {
        gain.setTargetAtTime(1 - depth, t, 0.004);
        gain.setTargetAtTime(1, t + 0.02, release / 3);
    }

    /** Hand every heard event up to `time` to `fn`. */
    drain(time, fn) {
        let i = 0;
        while (i < this.heard.length && this.heard[i].t <= time) fn(this.heard[i++]);
        if (i) this.heard.splice(0, i);
    }

    buildMixer(song) {
        const ctx = this.ctx;
        const { fx } = song;
        const nodes = [];
        const sources = []; // oscillators that run for the whole deck
        const node = n => { nodes.push(n); return n; };

        const input = node(ctx.createGain());
        const tone = node(ctx.createBiquadFilter());
        tone.type = 'lowpass';
        tone.Q.value = 0.7;
        tone.frequency.value = fx.tone;
        const level = node(ctx.createGain());
        input.connect(tone);
        let last = tone;
        if (fx.drive || fx.crush) {
            const shaper = node(ctx.createWaveShaper());
            shaper.curve = shapeCurve(fx.drive, fx.crush);
            last.connect(shaper);
            last = shaper;
        }
        if (fx.modulation) last = this.modulate(last, fx.modulation, node, sources);
        const trim = node(ctx.createGain());
        trim.gain.value = fx.trim;
        last.connect(trim).connect(level).connect(this.out);

        const verb = node(ctx.createConvolver());
        verb.buffer = this.synth.impulse(fx.reverb.seconds, fx.reverb.damp);
        const verbReturn = node(ctx.createGain());
        verbReturn.gain.value = fx.reverb.mix;
        verb.connect(verbReturn).connect(tone);

        let delay = null;
        if (fx.delay) {
            delay = node(ctx.createDelay(2));
            delay.delayTime.value = fx.delay.time;
            const feedback = node(ctx.createGain());
            feedback.gain.value = fx.delay.feedback;
            const damp = node(ctx.createBiquadFilter());
            damp.type = 'lowpass';
            damp.frequency.value = fx.delay.tone;
            delay.connect(damp).connect(feedback).connect(delay);
            const ret = node(ctx.createGain());
            ret.gain.value = 0.5;
            damp.connect(ret).connect(tone);
        }

        // Everything but the percussion passes through the pump.
        const duck = fx.pump ? node(ctx.createGain()) : null;
        if (duck) duck.connect(input);

        const buses = song.parts.map(part => {
            const bus = node(ctx.createGain());
            bus.gain.value = part.gain;
            let head = bus;
            if (!part.def.lowEnd) {
                const hp = node(ctx.createBiquadFilter());
                hp.type = 'highpass';
                hp.frequency.value = part.role === 'rhythm' ? 200 : 120;
                head.connect(hp);
                head = hp;
            }
            if (part.sound === 'kit' && song.kit.tone < 20000) {
                const lp = node(ctx.createBiquadFilter());
                lp.type = 'lowpass';
                lp.frequency.value = song.kit.tone;
                head.connect(lp);
                head = lp;
            }
            const pan = node(ctx.createStereoPanner());
            pan.pan.value = part.pan;
            head.connect(pan).connect(duck && part.role !== 'rhythm' ? duck : input);
            const send = (target, amount) => {
                if (!target || !amount) return;
                const g = node(ctx.createGain());
                g.gain.value = amount;
                pan.connect(g).connect(target);
            };
            send(verb, part.sends.reverb);
            send(delay, part.sends.delay);
            return bus;
        });

        return { nodes, sources, buses, tone, level, duck };
    }

    /** A delay line swung by an LFO, mixed with the dry signal (chorus) or alone (wobble). Returns the output. */
    modulate(input, { depth, rate, mix }, node, sources) {
        const ctx = this.ctx;
        const delay = node(ctx.createDelay(0.05));
        delay.delayTime.value = depth + 0.005;
        const lfo = node(ctx.createOscillator());
        lfo.frequency.value = rate;
        const swing = node(ctx.createGain());
        swing.gain.value = depth;
        lfo.connect(swing).connect(delay.delayTime);
        lfo.start();
        sources.push(lfo);

        const out = node(ctx.createGain());
        const wet = node(ctx.createGain());
        wet.gain.value = mix;
        input.connect(delay).connect(wet).connect(out);
        if (mix < 1) {
            const dry = node(ctx.createGain());
            dry.gain.value = 1 - mix;
            input.connect(dry).connect(out);
        }
        return out;
    }

    /** Apply the song's automation curves from `now` onwards. */
    automate(deck, now) {
        const { start, song, mixer } = deck;
        const position = now - start;
        const apply = (param, points, exp) => {
            const value = valueAt(points, position, exp);
            param.cancelScheduledValues(now);
            param.setValueAtTime(value, now);
            for (const [t, v] of points) {
                if (t <= position) continue;
                if (exp) param.exponentialRampToValueAtTime(Math.max(v, 1e-4), start + t);
                else param.linearRampToValueAtTime(v, start + t);
            }
        };
        apply(mixer.tone.frequency, song.automation.tone, true);
        apply(mixer.level.gain, song.automation.gain, false);
    }
}

function valueAt(points, x, exp) {
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
        const [t1, v1] = points[i];
        if (x <= t1) {
            const [t0, v0] = points[i - 1];
            const k = t1 > t0 ? (x - t0) / (t1 - t0) : 1;
            return exp ? v0 * Math.pow(v1 / v0, k) : v0 + (v1 - v0) * k;
        }
    }
    return points[points.length - 1][1];
}

/** Soft saturation (drive) and/or bit reduction (crush). */
function shapeCurve(drive, bits) {
    const n = 4096;
    const curve = new Float32Array(n);
    const k = 1 + drive;
    const levels = bits ? Math.pow(2, bits - 1) : 0;
    for (let i = 0; i < n; i++) {
        let x = (i * 2) / n - 1;
        if (drive) x = Math.tanh(k * x) / Math.tanh(k);
        if (levels) x = Math.round(x * levels) / levels;
        curve[i] = x;
    }
    return curve;
}
