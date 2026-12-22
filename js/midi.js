// Web MIDI: the controller in, one channel out per part, and a mapping that
// can be taught. Adapted from the MIDI code in Notia and Bum Notes.

import { PARAMS, ACTIONS } from './engine.js';

export const CHANNELS = { tune: 0, chords: 1, bass: 2, brushes: 9 }; // MIDI channels 1, 2, 3 and 10
const PAD_CHANNEL = 10;
const PAD_BASE = 36;
export const LOWEST = 48; // the lowest key plays C3

// Two banks of eight, in the order they sit on the keyboard.
export const PADS = [
  'another', 'fresh', 'keep', 'record', 'play', 'param:eachPass', 'param:style', 'param:brushesOn',
  'up0', 'up1', 'up2', 'up3', 'back', 'forward', 'tap', 'panic',
];

// Controls are "cc:<number>" or "note:<channel>:<number>".
// Targets are an action name or "param:<path>".
export function defaultMap() {
  const map = {
    'cc:1': 'vibrato', 'cc:64': 'hold', 'cc:7': 'param:volume',
    // Knobs 1 to 8, then faders 1 to 4, as the MiniLab 3's factory preset sends them.
    'cc:74': 'param:adventure', 'cc:71': 'param:pace', 'cc:76': 'param:warmth', 'cc:77': 'param:room',
    'cc:93': 'param:tune.sound', 'cc:18': 'param:chords.sound', 'cc:19': 'param:pickup', 'cc:16': 'param:tempo',
    'cc:82': 'param:tune.vol', 'cc:83': 'param:chords.vol', 'cc:85': 'param:bass.vol', 'cc:17': 'param:brushes.vol',
  };
  PADS.forEach((t, i) => { map[`note:${PAD_CHANNEL}:${PAD_BASE + i}`] = t; });
  return map;
}

export const targetLabel = (t) => (t === 'vibrato' ? 'Vibrato on the tune' : t.startsWith('param:') ? PARAMS[t.slice(6)]?.label : ACTIONS[t]) ?? t;
const CC_NAMES = {
  1: 'Mod strip', 64: 'Pedal', 74: 'Knob 1', 71: 'Knob 2', 76: 'Knob 3', 77: 'Knob 4', 93: 'Knob 5', 18: 'Knob 6', 19: 'Knob 7', 16: 'Knob 8',
  82: 'Fader 1', 83: 'Fader 2', 85: 'Fader 3', 17: 'Fader 4',
};
export const controlLabel = (c) => {
  const [kind, a, b] = c.split(':');
  if (kind === 'cc' && CC_NAMES[a]) return `${CC_NAMES[a]} (CC ${a})`;
  if (kind === 'note' && +a === PAD_CHANNEL && b >= PAD_BASE && b < PAD_BASE + 16) return `Pad ${b - PAD_BASE + 1}`;
  return kind === 'cc' ? `Control ${a}` : `Pad or key ${b}, channel ${a}`;
};

const STORE = 'second-opinion.midi.v1';

export class Midi {
  constructor(inst) {
    this.inst = inst;
    this.access = null;
    this.output = null;
    this.outputId = '';
    this.map = defaultMap();
    this.lowest = 36; // the note the lowest key sends; it plays C3
    this.learning = null;
    this.finding = false;
    this.downNotes = new Map(); // "channel:note" -> how to let it go
    this.booked = []; // notes sent out: { part, note, on, off }
    this.onChange = () => {};
    this.onActivity = () => {};
    this.onVibrato = () => {};
    this.load();
  }

  get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s?.map) this.map = s.map;
      if (Number.isInteger(s?.lowest)) this.lowest = s.lowest;
      if (typeof s?.outputId === 'string') this.outputId = s.outputId;
    } catch { /* no storage: use the defaults */ }
  }

  save() {
    try { localStorage.setItem(STORE, JSON.stringify({ map: this.map, lowest: this.lowest, outputId: this.outputId })); } catch { /* fine without it */ }
  }

  // Call from a click. Resolves to an error message, or null.
  async connect() {
    if (!this.supported) return 'This browser has no MIDI. Use Chrome, Edge or Firefox on a computer.';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      return window.top !== window
        ? 'MIDI is blocked inside this preview. Open the page at its own address.'
        : `The browser refused MIDI (${err.name}). Allow it in the site settings, then try again.`;
    }
    this.access.onstatechange = () => this.bindPorts();
    this.bindPorts();
    return null;
  }

  bindPorts() {
    for (const input of this.access.inputs.values()) input.onmidimessage = (e) => this.receive(e.data);
    if (!this.inputs().length) this.releaseHeld(); // unplugged mid-note
    this.output = this.access.outputs.get(this.outputId) ?? null;
    this.onChange();
  }

  ports(kind) { return this.access ? [...this.access[kind].values()].filter((p) => p.state === 'connected') : []; }
  inputs() { return this.ports('inputs'); }
  outputs() { return this.ports('outputs'); }

  releaseHeld() {
    for (const release of this.downNotes.values()) release();
    this.downNotes.clear();
  }

  setOutput(id) {
    this.allOff();
    this.outputId = id || '';
    this.output = this.access?.outputs.get(this.outputId) ?? null;
    this.save();
    this.onChange();
  }

  reset() { this.map = defaultMap(); this.lowest = 36; this.learning = null; this.save(); this.onChange(); }
  learn(target) { this.learning = target; this.finding = false; this.onChange(); }
  findLowest() { this.finding = !this.finding; this.learning = null; this.onChange(); }

  bind(control) {
    for (const [k, t] of Object.entries(this.map)) if (t === this.learning) delete this.map[k];
    this.map[control] = this.learning;
    this.learning = null;
    this.save();
    this.onChange();
  }

  // ---- in ----------------------------------------------------------------

  receive(data) {
    const [status, d1, d2 = 0] = data;
    const kind = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    if (kind === 0x90 && d2 > 0) this.noteIn(ch, d1, d2 / 127);
    else if (kind === 0x80 || kind === 0x90) this.noteOut(ch, d1);
    else if (kind === 0xb0) this.ccIn(d1, d2 / 127);
    else if (kind === 0xe0) this.bendIn((((d2 << 7) | d1) - 8192) / 8192 * 2);
    else return;
    this.onActivity();
  }

  bendIn(semitones) { for (const s of this.inst.sinks) s.bend?.(semitones); }

  ccIn(cc, value) {
    const control = `cc:${cc}`;
    if (this.learning) return this.bind(control);
    const target = this.map[control];
    if (!target) return undefined;
    if (target === 'vibrato') return this.onVibrato(value);
    if (target.startsWith('param:')) return this.inst.setNormalized(target.slice(6), value);
    if (target === 'hold') return this.inst.action('hold', value >= 0.5);
    // A knob or button: act once as it passes the middle.
    this.high ??= {};
    const was = this.high[control];
    this.high[control] = value >= 0.5;
    if (value >= 0.5 && !was) this.inst.action(target);
    return undefined;
  }

  noteIn(ch, note, vel) {
    const id = `${ch}:${note}`;
    const control = `note:${id}`;
    if (this.learning) return this.bind(control);
    const target = this.map[control];
    if (target) {
      if (target.startsWith('param:')) this.inst.cycle(target.slice(6));
      else {
        this.inst.action(target, true);
        if (target === 'hold') this.downNotes.set(id, () => this.inst.action('hold', false));
      }
      return undefined;
    }
    if (ch === PAD_CHANNEL) return undefined;
    if (this.finding) {
      this.lowest = note;
      this.finding = false;
      this.save();
      this.onChange();
    }
    const out = note - this.lowest + LOWEST;
    if (out < 24 || out > 108) return undefined;
    this.downNotes.get(id)?.(); // the same key twice without a release
    this.inst.tuneOn(`midi${id}`, out, vel);
    this.downNotes.set(id, () => this.inst.tuneOff(`midi${id}`));
    return undefined;
  }

  noteOut(ch, note) {
    const id = `${ch}:${note}`;
    this.downNotes.get(id)?.();
    this.downNotes.delete(id);
  }

  // ---- out (this object is also a sink for the instrument) ------------------

  stamp(time) { return performance.now() + Math.max(0, (time ?? 0) - this.inst.clock.now()) * 1000; }

  noteOn(part, note, vel, time) {
    if (!this.output) return;
    const on = this.stamp(time);
    this.output.send([0x90 | CHANNELS[part], note, Math.max(1, Math.min(127, Math.round(vel * 127)))], on);
    const past = performance.now() - 50;
    this.booked = this.booked.filter((b) => b.off > past);
    this.booked.push({ part, note, on, off: Infinity });
  }

  noteOff(part, note, time) {
    if (!this.output) return;
    const b = this.booked.find((q) => q.part === part && q.note === note && q.off === Infinity);
    if (!b) return;
    b.off = Math.max(this.stamp(time), b.on + 1);
    this.output.send([0x80 | CHANNELS[part], note, 0], b.off);
  }

  // A message already booked cannot be called back, so end each note straight
  // away, or the moment it begins.
  cancel(parts) {
    if (!this.output) return;
    const now = performance.now();
    for (const b of this.booked) {
      if (!parts.includes(b.part) || b.off <= now) continue;
      b.off = Math.max(now, b.on + 1);
      this.output.send([0x80 | CHANNELS[b.part], b.note, 0], b.off);
    }
  }

  bend(semitones) {
    if (!this.output) return;
    const v = Math.max(0, Math.min(16383, Math.round(8192 + (semitones / 2) * 8191)));
    this.output.send([0xe0 | CHANNELS.tune, v & 0x7f, v >> 7]);
  }

  allOff() {
    if (!this.output) return;
    this.cancel(Object.keys(CHANNELS));
    for (const ch of Object.values(CHANNELS)) for (const when of [0, 200]) this.output.send([0xb0 | ch, 123, 0], performance.now() + when);
  }
}
