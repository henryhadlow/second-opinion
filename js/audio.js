// Built-in sound: a small Web Audio synth. Adapted from Notia's audio.js, with
// its own voices and a way to call off notes that are booked but not yet begun.

const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// oscs: partials. filter: low-pass whose opening decays. env: attack, decay,
// sustain, release. breath: a little noise at the start.
const VOICES = {
  tune: {
    clarinet: {
      oscs: [{ type: 'sine', gain: 0.8 }, { type: 'sine', ratio: 3, gain: 0.3 }, { type: 'sine', ratio: 5, gain: 0.1 }, { type: 'triangle', ratio: 1, gain: 0.25 }],
      filter: { cutoff: 1700, env: 900, decay: 0.25, q: 0.5 }, vibrato: 5,
      env: { a: 0.022, d: 0.5, s: 0.82, r: 0.14 }, breath: 0.05, gain: 0.4,
    },
    flute: {
      oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.22 }, { type: 'sine', ratio: 3, gain: 0.05 }],
      vibrato: 9, env: { a: 0.03, d: 0.4, s: 0.85, r: 0.16 }, breath: 0.12, gain: 0.46,
    },
    horn: {
      oscs: [{ type: 'sawtooth', gain: 0.45, detune: -3 }, { type: 'sawtooth', gain: 0.3, detune: 4 }, { type: 'sine', gain: 0.35 }],
      filter: { cutoff: 850, env: 1500, decay: 0.3, q: 0.8 }, vibrato: 6,
      env: { a: 0.03, d: 0.6, s: 0.8, r: 0.16 }, gain: 0.36,
    },
    piano: {
      oscs: [{ type: 'triangle', gain: 0.9 }, { type: 'sine', ratio: 2, gain: 0.3 }, { type: 'sine', ratio: 3.01, gain: 0.12 }, { type: 'sine', ratio: 4.02, gain: 0.05 }],
      filter: { cutoff: 1800, env: 3200, decay: 0.35, q: 0.3 },
      env: { a: 0.003, d: 2.6, s: 0, r: 0.2 }, gain: 0.55,
    },
  },
  chords: {
    'felt piano': {
      oscs: [{ type: 'triangle', gain: 0.9 }, { type: 'sine', ratio: 2.003, gain: 0.2 }, { type: 'sine', ratio: 3.01, gain: 0.05 }],
      filter: { cutoff: 900, env: 1300, decay: 0.4, q: 0.3 },
      env: { a: 0.006, d: 4.2, s: 0, r: 0.22 }, gain: 0.36,
    },
    'electric piano': {
      oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.08 }],
      fm: { ratio: 1, index: 0.9, decay: 0.7, sustain: 0.35 },
      env: { a: 0.006, d: 4.5, s: 0, r: 0.25 }, gain: 0.32,
    },
    'chapel organ': {
      oscs: [{ type: 'sine', gain: 0.9 }, { type: 'sine', ratio: 2, gain: 0.42 }, { type: 'sine', ratio: 3, gain: 0.12 }, { type: 'sine', ratio: 4, gain: 0.16, detune: 3 }],
      env: { a: 0.035, d: 0.2, s: 0.95, r: 0.16 }, gain: 0.15,
    },
    strings: {
      oscs: [{ type: 'sawtooth', detune: -11, gain: 0.4 }, { type: 'sawtooth', detune: 10, gain: 0.4 }, { type: 'sawtooth', detune: 1, gain: 0.25 }],
      filter: { cutoff: 1300, env: 0, decay: 1, q: 0.4 },
      env: { a: 0.11, d: 0.8, s: 0.9, r: 0.5 }, gain: 0.13,
    },
  },
  bass: {
    upright: {
      oscs: [{ type: 'sine', gain: 0.8 }, { type: 'triangle', gain: 0.5 }, { type: 'sawtooth', gain: 0.16 }],
      filter: { cutoff: 380, env: 900, decay: 0.14, q: 0.8 },
      env: { a: 0.007, d: 3.2, s: 0.12, r: 0.12 }, gain: 0.72,
    },
    pedals: {
      oscs: [{ type: 'sine', gain: 0.9 }, { type: 'sine', ratio: 2, gain: 0.35 }, { type: 'sine', ratio: 3, gain: 0.08 }],
      env: { a: 0.04, d: 0.3, s: 0.92, r: 0.18 }, gain: 0.5,
    },
  },
};
const PARTS = ['tune', 'chords', 'bass', 'brushes'];
const PAN = { tune: 0.06, chords: -0.14, bass: 0, brushes: 0.25 };
const MAX_VOICES = 56;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.all = new Set();
    this.sounds = { tune: 'clarinet', chords: 'felt piano', bass: 'upright' };
    this.warmth = 0.5;
    this.wobble = 0;
  }

  get running() { return this.ctx?.state === 'running'; }

  // Call from a click or key press.
  async start(state) {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.build();
      for (const p of PARTS) this.param(`${p}.vol`, state[p].vol);
      for (const p of Object.keys(VOICES)) this.param(`${p}.sound`, state[p].sound);
      for (const k of ['warmth', 'room', 'volume']) this.param(k, state[k]);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.running;
  }

  build() {
    const { ctx } = this;
    const gain = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    this.bendNode = ctx.createConstantSource();
    this.bendNode.offset.value = 0;
    this.bendNode.start();
    this.vib = ctx.createOscillator();
    this.vib.frequency.value = 5.2;
    this.vib.start();

    this.mix = gain(1);
    this.buses = {};
    for (const p of PARTS) {
      this.buses[p] = gain(0.7);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      if (pan.pan) pan.pan.value = PAN[p];
      this.buses[p].connect(pan).connect(this.mix);
    }
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.3;
    this.mix.connect(this.tone);

    this.send = gain(0.2);
    const pre = ctx.createDelay(0.1);
    pre.delayTime.value = 0.018;
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(2.4);
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.18;
    this.master = gain(0.8);
    this.tone.connect(this.limiter);
    this.tone.connect(this.send).connect(pre).connect(reverb).connect(this.limiter);
    this.limiter.connect(this.master).connect(ctx.destination);
    // Lets the page (and tests in the browser) see whether anything is sounding.
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 1024;
    this.master.connect(this.meter);

    const n = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  impulse(seconds) {
    const { ctx } = this;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        smooth += (Math.random() * 2 - 1 - smooth) * (0.6 - 0.5 * t);
        data[i] = smooth * (1 - t) ** 3 * Math.min(1, i / 300);
      }
    }
    return buffer;
  }

  param(path, value) {
    const [part, leaf] = path.split('.');
    if (leaf === 'sound') this.sounds[part] = value;
    if (path === 'warmth') this.warmth = value;
    if (!this.ctx) return;
    const glide = (p, v) => p.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    if (leaf === 'vol') glide(this.buses[part].gain, value * value * 1.5);
    else if (path === 'warmth') glide(this.tone.frequency, 16000 * 0.09 ** value);
    else if (path === 'room') glide(this.send.gain, value * value * 1.6);
    else if (path === 'volume') glide(this.master.gain, value * value * 1.3);
  }

  level() {
    if (!this.running) return 0;
    this.scope ??= new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(this.scope);
    return Math.sqrt(this.scope.reduce((s, v) => s + v * v, 0) / this.scope.length);
  }

  noteOn(part, note, vel, time) {
    if (!this.ctx) return;
    const t = Math.max(this.ctx.currentTime, time ?? 0);
    const v = part === 'brushes' ? this.brush(note, vel, t) : this.voice(part, note, vel, t);
    this.all.add(v);
    if (this.all.size > MAX_VOICES) {
      const old = [...this.all].find((q) => !q.released && q.part !== 'tune');
      old?.release(this.ctx.currentTime, 0.04);
    }
  }

  noteOff(part, note, time) {
    if (!this.ctx) return;
    for (const v of this.all) {
      if (v.part === part && v.note === note && !v.released) return v.release(Math.max(this.ctx.currentTime, time ?? 0));
    }
  }

  // Silence these parts: fade what is sounding, drop what has not begun.
  cancel(parts, time) {
    if (!this.ctx) return;
    const now = Math.max(this.ctx.currentTime, time ?? 0);
    for (const v of [...this.all]) {
      if (!parts.includes(v.part)) continue;
      if (v.start > now) v.kill();
      else if (!v.released || v.endsAt > now) v.release(now, null, true);
    }
  }

  allOff() { this.cancel(PARTS, 0); }

  bend(semitones) { if (this.ctx) this.bendNode.offset.setTargetAtTime(semitones * 100, this.ctx.currentTime, 0.012); }

  // The mod strip: more vibrato on the tune.
  modulate(x) { this.wobble = x; for (const v of this.all) v.wobble?.(x); }

  finish(voice, sources, vca, extra = []) {
    sources[0].onended = () => {
      vca.disconnect();
      for (const n of extra) { try { n(); } catch { /* already gone */ } }
      this.all.delete(voice);
    };
  }

  voice(part, note, vel, t) {
    const { ctx } = this;
    const p = VOICES[part][this.sounds[part]];
    const f0 = hz(note);
    const { a, d, s, r } = p.env;
    const level = p.gain * (0.3 + 0.7 * vel * vel);
    const vca = ctx.createGain();
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(level, t + a);
    vca.gain.setTargetAtTime(level * s, t + a, d / 3);
    let input = vca;
    if (p.filter) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = p.filter.q;
      const base = Math.min(16000, p.filter.cutoff * (1 + f0 / 800));
      lp.frequency.setValueAtTime(Math.min(18000, base + p.filter.env * (0.3 + 0.7 * vel)), t);
      lp.frequency.setTargetAtTime(base, t, p.filter.decay / 3);
      lp.connect(vca);
      input = lp;
    }
    const sources = [];
    const undo = [];
    const tune = part === 'tune';
    let depth = null;
    if (tune) {
      depth = ctx.createGain();
      depth.gain.setValueAtTime(this.wobble * 30, t);
      if (p.vibrato) depth.gain.setTargetAtTime(p.vibrato + this.wobble * 30, t + 0.25, 0.25);
      this.vib.connect(depth);
      undo.push(() => this.vib.disconnect(depth));
    }
    const wire = (osc) => {
      if (!tune) return;
      this.bendNode.connect(osc.detune);
      depth.connect(osc.detune);
      undo.push(() => this.bendNode.disconnect(osc.detune));
    };
    p.oscs.forEach((o, i) => {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.frequency.value = f0 * (o.ratio || 1);
      osc.detune.value = o.detune || 0;
      wire(osc);
      const amp = ctx.createGain();
      amp.gain.value = o.gain;
      osc.connect(amp).connect(input);
      osc.start(t);
      sources.push(osc);
      if (i === 0 && p.fm) {
        const m = ctx.createOscillator();
        m.frequency.value = f0 * p.fm.ratio;
        const index = ctx.createGain();
        const amount = p.fm.index * f0 * (0.4 + 0.6 * vel);
        index.gain.setValueAtTime(amount, t);
        index.gain.setTargetAtTime(amount * p.fm.sustain, t, p.fm.decay / 3);
        m.connect(index).connect(osc.frequency);
        m.start(t);
        sources.push(m);
      }
    });
    if (p.breath) {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(6000, f0 * 3);
      bp.Q.value = 1.2;
      const puff = ctx.createGain();
      puff.gain.setValueAtTime(p.breath, t);
      puff.gain.setTargetAtTime(p.breath * 0.15, t + 0.03, 0.05);
      n.connect(bp).connect(puff).connect(vca);
      n.start(t, Math.random() * 0.5);
      sources.push(n);
    }
    vca.connect(this.buses[part]);

    const voice = {
      part, note, start: t, released: false, endsAt: Infinity,
      wobble: depth ? (x) => depth.gain.setTargetAtTime((p.vibrato || 0) + x * 30, ctx.currentTime, 0.03) : null,
      release: (when, fast = null, again = false) => {
        if (voice.released && !again) return;
        const rel = fast ?? r;
        const at = Math.max(when, t + a + 0.002);
        if (voice.released) vca.gain.cancelScheduledValues(at); // bring a booked ending forward
        voice.released = true;
        voice.endsAt = at;
        vca.gain.setTargetAtTime(0, at, rel / 3);
        for (const src of sources) src.stop(at + rel * 2.5 + 0.03);
      },
      kill: () => {
        voice.released = true;
        vca.gain.cancelScheduledValues(0);
        vca.gain.value = 0;
        for (const src of sources) src.stop(0);
        vca.disconnect();
        this.all.delete(voice);
      },
    };
    this.finish(voice, sources, vca, undo);
    if (s === 0) for (const src of sources) src.stop(t + a + d * 2.4);
    return voice;
  }

  // Brushes: 36 a soft thump, 38 a swish, 42 a tick.
  brush(note, vel, t) {
    const { ctx } = this;
    const [freq, q, attack, decay, level] = note === 36 ? [220, 0.7, 0.004, 0.09, 0.7] : note === 38 ? [3400, 0.5, 0.03, 0.17, 0.34] : [6800, 0.8, 0.002, 0.05, 0.3];
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const vca = ctx.createGain();
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(level * vel, t + attack);
    vca.gain.setTargetAtTime(0, t + attack, decay / 2);
    src.connect(bp).connect(vca).connect(this.buses.brushes);
    src.start(t, Math.random() * 0.5, attack + decay * 4);
    const voice = {
      part: 'brushes', note, start: t, released: true, endsAt: t,
      release: () => {},
      kill: () => { src.stop(0); vca.disconnect(); this.all.delete(voice); },
    };
    this.finish(voice, [src], vca);
    return voice;
  }
}
