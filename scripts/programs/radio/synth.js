/**
 * Turns patch and kit descriptions (sounds.js) into Web Audio nodes.
 * One call per note; nodes free themselves when the note ends.
 */
import { midiToFreq } from './theory.js';

/** The longest a rendered plucked string lasts (s), the fade at its end (s), and how many are kept. */
const STRING_SECONDS = 4;
const STRING_FADE = 0.3;
const STRING_CACHE = 64;

/** Octaves a filter opens (and doublings of FM depth) per unit of velocity. */
const VELOCITY_TONE = 1.5;

/**
 * How much brighter a note is for how hard it is played: a factor on filter
 * cutoffs and FM depth, 1 at a typical velocity. Accents, loud sections and
 * the players' dynamics change the tone as well as the level.
 */
const brightness = vel => Math.pow(2, VELOCITY_TONE * (vel - 0.75));

export class Synth {
    constructor(ctx) {
        this.ctx = ctx;
        this.waves = new Map();
        this.strings = new Map();
        this.noise = this.makeNoise(2);
    }

    makeNoise(seconds) {
        const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * seconds), this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        return buffer;
    }

    /** A synthetic reverb impulse: decaying noise, darker over time when `damp` is high. */
    impulse(seconds, damp) {
        const rate = this.ctx.sampleRate;
        const length = Math.floor(rate * seconds);
        const buffer = this.ctx.createBuffer(2, length, rate);
        for (let c = 0; c < 2; c++) {
            const data = buffer.getChannelData(c);
            let smooth = 0;
            for (let i = 0; i < length; i++) {
                const x = i / length;
                const k = damp * x * 0.97; // one-pole lowpass that closes as the tail decays
                smooth = smooth * k + (Math.random() * 2 - 1) * (1 - k);
                data[i] = smooth * Math.pow(1 - x, 3);
            }
        }
        return buffer;
    }

    setWave(osc, wave) {
        if (typeof wave === 'string') { osc.type = wave; return; }
        const key = JSON.stringify(wave);
        if (!this.waves.has(key)) {
            const n = 48;
            const real = new Float32Array(n);
            const imag = new Float32Array(n);
            for (let k = 1; k < n; k++) {
                if (wave.pulse) {
                    real[k] = Math.sin(2 * Math.PI * k * wave.pulse) / (Math.PI * k);
                    imag[k] = (1 - Math.cos(2 * Math.PI * k * wave.pulse)) / (Math.PI * k);
                } else {
                    imag[k] = wave.harmonics[k - 1] ?? 0;
                }
            }
            this.waves.set(key, this.ctx.createPeriodicWave(real, imag));
        }
        osc.setPeriodicWave(this.waves.get(key));
    }

    /**
     * A plucked string (Karplus-Strong): a burst of noise circulating in a
     * delay line one period long, averaged with its neighbour on every pass,
     * so the tone darkens as it fades. ring: seconds to fade by 60 dB (the
     * averaging shortens high strings further). Rendered once per pitch with
     * a whole number of samples per pass; returns the buffer and the playback
     * rate that tunes it to `freq`.
     */
    string({ pick, ring }, freq) {
        const key = `${pick}:${ring}:${freq.toFixed(2)}`;
        if (!this.strings.has(key)) {
            if (this.strings.size >= STRING_CACHE) this.strings.clear();
            const rate = this.ctx.sampleRate;
            const period = Math.max(2, Math.round(rate / freq - 0.5)); // averaging adds half a sample
            const buffer = this.ctx.createBuffer(1, Math.floor(rate * Math.min(ring, STRING_SECONDS)), rate);
            const y = buffer.getChannelData(0);
            // The pluck: one period of noise, lowpassed by `pick`, centred and normalised.
            const burst = y.subarray(0, period);
            let smooth = 0;
            for (let i = 0; i < period; i++) burst[i] = smooth += pick * (Math.random() * 2 - 1 - smooth);
            const mean = burst.reduce((a, b) => a + b) / period;
            const peak = Math.max(1e-6, ...burst.map(v => Math.abs(v - mean)));
            for (let i = 0; i < period; i++) burst[i] = (burst[i] - mean) / peak;
            const keep = Math.pow(10, -3 / (ring * freq)); // per pass
            for (let i = period; i < y.length; i++) y[i] = keep * 0.5 * (y[i - period] + (y[i - period - 1] ?? 0));
            const fade = Math.floor(rate * STRING_FADE);
            for (let i = 0; i < fade; i++) y[y.length - 1 - i] *= i / fade;
            this.strings.set(key, { buffer, rate: (freq * (period + 0.5)) / rate });
        }
        return this.strings.get(key);
    }

    /** A sound source for one oscillator of a patch: { src, pitch (its pitch param), scale (param value per Hz) }. */
    source(wave, freq) {
        if (wave.string) {
            const src = this.ctx.createBufferSource();
            const { buffer, rate } = this.string(wave.string, freq);
            src.buffer = buffer;
            return { src, pitch: src.playbackRate, scale: rate / freq };
        }
        const src = this.ctx.createOscillator();
        this.setWave(src, wave);
        return { src, pitch: src.frequency, scale: 1 };
    }

    /** Play one note of `patch` into `out`. slideFrom: MIDI pitch to glide from. */
    note(patch, out, t, dur, midi, vel, slideFrom) {
        const ctx = this.ctx;
        const f = midiToFreq(midi);
        const { a, d, s, r } = patch.env;
        const attack = Math.max(0.001, Math.min(a, dur * 0.8));
        const end = t + Math.max(dur, attack + 0.01);
        const stop = end + r * 1.3 + 0.05;
        const peak = vel * patch.level;
        const sources = [];

        // Amplitude ADSR.
        const amp = ctx.createGain();
        const sustain = peak * s;
        const tau = Math.max(d / 3, 0.001);
        amp.gain.setValueAtTime(0, t);
        amp.gain.linearRampToValueAtTime(peak, t + attack);
        amp.gain.setTargetAtTime(sustain, t + attack, tau);
        amp.gain.setValueAtTime(sustain + (peak - sustain) * Math.exp(-(end - t - attack) / tau), end);
        amp.gain.setTargetAtTime(0, end, Math.max(r / 4, 0.005));

        let head = amp;
        if (patch.filter) {
            const flt = patch.filter;
            const filter = ctx.createBiquadFilter();
            filter.type = flt.type;
            filter.Q.value = flt.q;
            const cutoff = Math.min(18000, Math.max(40, (flt.base + f * flt.track) * brightness(vel)));
            filter.frequency.setValueAtTime(Math.min(18000, cutoff * Math.pow(2, flt.env)), t);
            filter.frequency.setTargetAtTime(cutoff, t, Math.max(flt.decay / 3, 0.001));
            filter.connect(amp);
            head = filter;
        }

        // Formants: parallel resonances between the sources and the filter; harder notes sound the upper ones more.
        let entry = head;
        if (patch.formants) {
            entry = ctx.createGain();
            const { from, to, glide } = patch.formants;
            from.forEach(([freq, gain, bw], k) => {
                const band = ctx.createBiquadFilter();
                band.type = 'bandpass';
                band.Q.value = freq / bw;
                band.frequency.setValueAtTime(freq, t);
                if (glide) band.frequency.linearRampToValueAtTime(to[k][0], t + glide);
                const g = ctx.createGain();
                g.gain.value = gain * (k ? brightness(vel) : 1);
                entry.connect(band).connect(g).connect(head);
            });
        }

        let out2 = out;
        const owned = [amp]; // nodes this note created and may disconnect (never the shared bus)
        if (patch.tremolo) {
            const trem = ctx.createGain();
            trem.gain.value = 1 - patch.tremolo.depth / 2;
            const lfo = ctx.createOscillator();
            const depth = ctx.createGain();
            lfo.frequency.value = patch.tremolo.rate;
            depth.gain.value = patch.tremolo.depth / 2;
            lfo.connect(depth).connect(trem.gain);
            trem.connect(out);
            out2 = trem;
            owned.push(trem);
            sources.push(lfo);
        }
        amp.connect(out2);

        let fmGain = null;
        if (patch.fm) {
            const mod = ctx.createOscillator();
            mod.frequency.value = f * patch.fm.ratio;
            fmGain = ctx.createGain();
            const depth = f * patch.fm.index * brightness(vel);
            fmGain.gain.setValueAtTime(depth, t);
            fmGain.gain.setTargetAtTime(depth * patch.fm.sustain, t, Math.max(patch.fm.decay / 3, 0.001));
            mod.connect(fmGain);
            sources.push(mod);
        }

        let vibGain = null;
        if (patch.vibrato && dur > patch.vibrato.delay) {
            const lfo = ctx.createOscillator();
            lfo.frequency.value = patch.vibrato.rate;
            vibGain = ctx.createGain();
            vibGain.gain.setValueAtTime(0, t);
            vibGain.gain.linearRampToValueAtTime(patch.vibrato.depth, t + patch.vibrato.delay + 0.2);
            lfo.connect(vibGain);
            sources.push(lfo);
        }

        for (const o of patch.osc) {
            const mult = Math.pow(2, o.octave ?? 0);
            const { src, pitch, scale } = this.source(o.wave, f * mult);
            const hz = freq => freq * mult * scale;
            if (slideFrom !== undefined && patch.glide) {
                pitch.setValueAtTime(hz(midiToFreq(slideFrom)), t);
                pitch.exponentialRampToValueAtTime(hz(f), t + patch.glide);
            } else {
                pitch.setValueAtTime(hz(f), t);
            }
            src.detune.value = o.detune ?? 0;
            if (fmGain && !o.wave.string) fmGain.connect(src.frequency);
            if (vibGain) vibGain.connect(src.detune);
            const g = ctx.createGain();
            g.gain.value = o.gain ?? 1;
            src.connect(g).connect(entry);
            sources.push(src);
        }

        if (patch.noise) {
            const noise = ctx.createBufferSource();
            noise.buffer = this.noise;
            noise.loop = true;
            const g = ctx.createGain();
            g.gain.value = patch.noise;
            noise.connect(g).connect(entry);
            sources.push(noise);
        }

        this.run(sources, t, stop, owned);
    }

    /**
     * Start `sources` at t and stop them at `stop` (noise from a random point
     * of the looping noise buffer); when the last of them has ended, disconnect
     * the `tail` nodes. A plucked string ends by itself when its buffer does.
     */
    run(sources, t, stop, tail) {
        const end = src => (src.buffer && !src.loop ? Math.min(stop, t + src.buffer.duration) : stop);
        sources.forEach(src => {
            if (src.buffer === this.noise) src.start(t, Math.random() * this.noise.duration); else src.start(t);
            src.stop(stop);
        });
        sources.reduce((a, b) => (end(b) > end(a) ? b : a)).onended = () => tail.forEach(n => n.disconnect());
    }

    /** A percussive envelope on a fresh gain node. */
    hitGain(t, peak, decay, attack = 0.001) {
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + attack);
        g.gain.setTargetAtTime(0, t + attack, Math.max(decay / 4, 0.002));
        return g;
    }

    noiseHit(out, t, peak, decay, filterType, freq, q = 0.7, attack = 0.001) {
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.value = freq;
        filter.Q.value = q;
        const g = this.hitGain(t, peak, decay, attack);
        src.connect(filter).connect(g).connect(out);
        this.run([src], t, t + decay * 1.5 + 0.05, [g]);
    }

    toneHit(out, t, peak, decay, wave, f0, f1, bend) {
        const ctx = this.ctx;
        const osc = ctx.createOscillator();
        osc.type = wave;
        osc.frequency.setValueAtTime(f0, t);
        if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + bend);
        const g = this.hitGain(t, peak, decay);
        osc.connect(g).connect(out);
        this.run([osc], t, t + decay * 1.5 + 0.05, [g]);
    }

    /** Square waves at inharmonic frequencies through one filter: cowbells, metallic hats. */
    metalHit(out, t, peak, decay, freqs, filterType, freq) {
        const ctx = this.ctx;
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.value = freq;
        const oscs = freqs.map(f => {
            const o = ctx.createOscillator();
            o.type = 'square';
            o.frequency.value = f;
            o.connect(filter);
            return o;
        });
        const g = this.hitGain(t, peak, decay);
        filter.connect(g).connect(out);
        this.run(oscs, t, t + decay * 1.5 + 0.05, [g]);
    }

    drum(kit, name, out, t, vel) {
        const k = kit;
        switch (name) {
            case 'kick':
                this.toneHit(out, t, vel * 1.1, k.kick.decay, k.kick.wave, k.kick.f0, k.kick.f1, k.kick.bend);
                if (k.kick.click) this.noiseHit(out, t, vel * k.kick.click, 0.012, 'highpass', 2000);
                break;
            case 'snare':
                this.toneHit(out, t, vel * k.snare.toneMix, k.snare.toneDecay, 'triangle', k.snare.tone * 1.3, k.snare.tone, 0.02);
                this.noiseHit(out, t, vel * 0.6, k.snare.noiseDecay, 'bandpass', k.snare.color * brightness(vel), 0.8);
                break;
            case 'clap':
                [0, 0.011, 0.022].forEach((dt, i) => this.noiseHit(out, t + dt, vel * 0.5, i === 2 ? 0.18 : 0.012, 'bandpass', 1200, 1.2));
                break;
            case 'rim':
                this.toneHit(out, t, vel * 0.4, 0.03, 'triangle', 1700, 1700, 0);
                this.noiseHit(out, t, vel * 0.2, 0.02, 'bandpass', 3000, 2);
                break;
            case 'hat': case 'open': {
                const decay = name === 'hat' ? k.hat.closed : k.hat.open;
                const cutoff = name === 'hat' ? k.hat.cutoff : k.hat.cutoff * 0.9;
                if (k.hat.metal) this.metalHit(out, t, vel * 0.4, decay, k.hat.metal, 'highpass', cutoff);
                else this.noiseHit(out, t, vel * (name === 'hat' ? 0.3 : 0.25), decay, 'highpass', cutoff);
                break;
            }
            case 'crash':
                this.noiseHit(out, t, vel * 0.3, k.crash.decay, 'highpass', k.crash.cutoff);
                break;
            case 'tomLow': case 'tomMid': case 'tomHigh': {
                const f = k.tom * { tomLow: 1, tomMid: 1.33, tomHigh: 1.78 }[name];
                this.toneHit(out, t, vel * 0.8, 0.3, 'sine', f * 1.6, f, 0.05);
                break;
            }
            case 'conga': case 'congaLow': case 'bongo': {
                const f = name === 'bongo' ? k.perc.bongo : k.perc.conga * (name === 'congaLow' ? 0.72 : 1);
                this.toneHit(out, t, vel * 0.7, 0.2, 'sine', f * 1.15, f, 0.02);
                break;
            }
            case 'clave':
                this.toneHit(out, t, vel * 0.35, 0.05, 'sine', k.perc.clave, k.perc.clave, 0);
                break;
            case 'cowbell':
                this.metalHit(out, t, vel * 0.18, 0.3, [1, 1.48].map(m => k.perc.cowbell * m), 'bandpass', k.perc.cowbell * 2);
                break;
            case 'shaker':
                this.noiseHit(out, t, vel * 0.15, 0.06, 'highpass', 6000, 0.7, 0.01);
                break;
        }
    }
}
