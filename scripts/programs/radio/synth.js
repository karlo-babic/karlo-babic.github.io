/**
 * Turns patch and kit descriptions (sounds.js, kits.js) into Web Audio nodes.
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

    /** Play one note of `patch` into `out`. slideFrom: MIDI pitch to glide from, over `glide` seconds. */
    note(patch, out, t, dur, midi, vel, slideFrom, glide = patch.glide) {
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
            if (slideFrom !== undefined && glide) {
                pitch.setValueAtTime(hz(midiToFreq(slideFrom)), t);
                pitch.exponentialRampToValueAtTime(hz(f), t + glide);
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

    /** Play drum `name` of the kit (kits.js): each of its layers, louder and brighter for higher velocity. */
    drum(kit, name, out, t, vel) {
        for (const layer of kit.voices[name] ?? []) this.layer(layer, out, t + (layer.at ?? 0), vel);
    }

    /** One drum layer: a pitched sweep, filtered noise, or square waves at inharmonic pitches. */
    layer({ source, wave, from, to, bend, freqs, filter, decay, level, attack }, out, t, vel) {
        const ctx = this.ctx;
        const g = this.hitGain(t, vel * level, decay, attack);
        let head = g;
        if (filter) {
            const f = ctx.createBiquadFilter();
            f.type = filter.type;
            f.frequency.value = Math.min(18000, filter.freq * brightness(vel));
            f.Q.value = filter.q;
            f.connect(g);
            head = f;
        }
        let sources;
        if (source === 'noise') {
            const src = ctx.createBufferSource();
            src.buffer = this.noise;
            src.loop = true;
            sources = [src];
        } else {
            sources = (source === 'metal' ? freqs : [from]).map(freq => {
                const osc = ctx.createOscillator();
                osc.type = source === 'metal' ? 'square' : wave;
                osc.frequency.setValueAtTime(freq, t);
                if (source === 'tone' && to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + bend);
                return osc;
            });
        }
        sources.forEach(src => src.connect(head));
        g.connect(out);
        this.run(sources, t, t + decay * 1.5 + 0.05, [g]);
    }
}
