// The instrument: hears the tune, asks for chords, keeps time, records and
// loops. It hands notes to "sinks" (the built-in synth, MIDI out) and knows
// nothing about the page or Web Audio, so it runs under node for tests.

import { mod, clamp, reviveChord, noteName } from './theory.js';
import { rank, runnersUp, another, planPhrase, segmentContext, explain, findKey, findTempo, changePoints, fit, PACES } from './reharm.js';
import { voiceChord, bassNote } from './voicing.js';
import { STYLES, patternAt } from './patterns.js';

export const PARTS = ['tune', 'chords', 'bass', 'brushes'];
export const SOUNDS = {
  tune: ['clarinet', 'flute', 'horn', 'piano'],
  chords: ['felt piano', 'electric piano', 'chapel organ', 'strings'],
  bass: ['upright', 'pedals'],
};
export const TIMES = { '4/4': 4, '3/4': 3 };

const float = (min, max, label) => ({ type: 'float', min, max, label });
const int = (min, max, label) => ({ type: 'int', min, max, label });
const bool = (label) => ({ type: 'bool', label });
const pick = (options, label) => ({ type: 'enum', options, label });

// Every setting, by path. The page, saved state and MIDI Learn all use this.
export const PARAMS = {
  adventure: float(0, 1, 'Adventurousness'),
  tonic: int(0, 11, 'Home key'),
  minor: bool('Minor key'),
  autoKey: bool('Work the key out'),
  tempo: int(45, 190, 'Tempo'),
  time: pick(Object.keys(TIMES), 'Time'),
  pickup: float(0, 3, 'Pickup beats'),
  pace: pick(PACES, 'How often chords change'),
  style: pick(STYLES, 'Accompaniment'),
  eachPass: bool('New chords every time round'),
  brushesOn: bool('Brushes'),
  'tune.vol': float(0, 1, 'Tune level'),
  'chords.vol': float(0, 1, 'Chord level'),
  'bass.vol': float(0, 1, 'Bass level'),
  'brushes.vol': float(0, 1, 'Brushes level'),
  'tune.sound': pick(SOUNDS.tune, 'Tune sound'),
  'chords.sound': pick(SOUNDS.chords, 'Chord sound'),
  'bass.sound': pick(SOUNDS.bass, 'Bass sound'),
  warmth: float(0, 1, 'Warmth'),
  room: float(0, 1, 'Room'),
  volume: float(0, 1, 'Volume'),
};

export function defaultState() {
  return {
    adventure: 0.45, tonic: 0, minor: false, autoKey: false,
    tempo: 88, time: '4/4', pickup: 0, pace: 'medium', style: 'held', eachPass: false, brushesOn: false,
    tune: { vol: 0.8, sound: 'clarinet' },
    chords: { vol: 0.66, sound: 'felt piano' },
    bass: { vol: 0.7, sound: 'upright' },
    brushes: { vol: 0.5 },
    warmth: 0.5, room: 0.35, volume: 0.8,
  };
}

export const ACTIONS = {
  another: 'No, try another',
  fresh: 'New version',
  keep: 'Keep this version',
  record: 'Record',
  play: 'Play or stop',
  back: 'Previous version',
  forward: 'Next version',
  tap: 'Tap tempo',
  hold: 'Hold (pedal)',
  panic: 'All notes off',
  up0: 'Runner-up 1', up1: 'Runner-up 2', up2: 'Runner-up 3', up3: 'Runner-up 4',
};

const LOOKAHEAD = 0.08; // seconds scheduled ahead of the clock
const MAX_KEPT = 8;
const MAX_VERSIONS = 24;

export class Instrument {
  // clock: { now() } in seconds, on the timeline the sinks understand.
  constructor(clock, { seed = Date.now() } = {}) {
    this.clock = clock;
    this.state = defaultState();
    this.sinks = [];
    this.listeners = new Map();
    this.seed = seed >>> 0;

    this.t0 = 0; // clock time of beat zero
    this.step = 0; // next accompaniment step, in half beats
    this.taps = [];

    this.down = new Map(); // tune key held -> { note, at, beat }
    this.pedal = false;
    this.pedalled = new Set(); // notes let go while the pedal was down
    this.lastHeard = -Infinity; // when the tune last made a sound

    this.chord = null; // what is sounding
    this.chordInfo = null; // { ctx, prev, next, note, beat, seg }
    this.why = '';
    this.others = [];
    this.tried = new Set();
    this.voicing = [];
    this.sounding = { chords: new Map(), bass: new Map() }; // note -> start time
    this.bassAt = null; // last bass note, for smooth lines
    this.attackBeat = -Infinity;
    this.pending = null; // { note, beat }: a doubtful note, waiting to see if it is leant on

    this.heard = []; // the last few tune notes, for finding the key
    this.memory = new Map(); // turn of the tune -> Map(chord id -> times given)
    this.trail = [];

    this.mode = 'idle'; // idle | armed | rec | play
    this.take = null; // the recording in progress
    this.phrase = null;
    this.phraseKey = null; // the key the stored tune is harmonised in
    this.versions = [];
    this.at = -1;
    this.kept = [];
    this.origin = 0;
    this.cursor = 0;
    this.stale = false; // settings moved, so plan again
    this.replanAt = 0; // on this beat
  }

  // ---- plumbing ------------------------------------------------------------

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  emit(event, ...args) {
    for (const fn of this.listeners.get(event) || []) fn(...args);
  }

  addSink(sink) { this.sinks.push(sink); }

  noteOn(part, note, vel, time) { for (const s of this.sinks) s.noteOn(part, note, vel, time); }
  noteOff(part, note, time) { for (const s of this.sinks) s.noteOff(part, note, time); }

  // A note whose end is booked at the same moment as its start, so it cannot hang.
  hit(part, note, vel, time, seconds) {
    this.noteOn(part, note, vel, time);
    this.noteOff(part, note, time + Math.max(0.04, seconds));
  }

  get(path) { return path.split('.').reduce((o, k) => o[k], this.state); }

  set(path, value) {
    const meta = PARAMS[path];
    if (!meta) return;
    if (meta.type === 'int' || meta.type === 'float') {
      value = clamp(Number(value), meta.min, meta.max);
      if (Number.isNaN(value)) return;
      if (meta.type === 'int') value = Math.round(value);
      if (path === 'pickup') value = Math.round(value * 2) / 2;
    } else if (meta.type === 'bool') value = !!value;
    else if (!meta.options.includes(value)) return;
    if (this.get(path) === value) return;

    const now = this.clock.now();
    const beat = this.beatAt(now);
    const keys = path.split('.');
    const leaf = keys.pop();
    keys.reduce((o, k) => o[k], this.state)[leaf] = value;

    if (path === 'tempo') this.t0 = now - beat * this.spb();
    else if (path === 'style') this.restyle(now);
    else if (path === 'tonic' || path === 'minor') this.keyMoved();
    else if (path === 'pace' || path === 'adventure') { this.stale = true; this.replanAt = Math.floor(beat) + 1; }
    else if (path === 'time' || path === 'pickup') {
      this.memory.clear();
      const loose = this.phrase?.raw && !this.adopting && (this.mode === 'idle' || this.mode === 'play');
      if (loose) this.rebar();
      else if (this.mode === 'play' && !this.adopting && path === 'time') this.stop();
    }
    if (path === 'adventure') this.knobMoved();
    for (const s of this.sinks) s.param?.(path, value, this.state);
    this.emit('change', path, value);
  }

  setNormalized(path, x) {
    const meta = PARAMS[path];
    if (!meta) return;
    x = clamp(x, 0, 1);
    if (meta.type === 'bool') this.set(path, x >= 0.5);
    else if (meta.type === 'enum') this.set(path, meta.options[Math.min(meta.options.length - 1, Math.floor(x * meta.options.length))]);
    else this.set(path, meta.min + x * (meta.max - meta.min));
  }

  cycle(path) {
    const meta = PARAMS[path];
    if (meta?.type === 'bool') this.set(path, !this.get(path));
    else if (meta?.type === 'enum') this.set(path, meta.options[(meta.options.indexOf(this.get(path)) + 1) % meta.options.length]);
  }

  loadState(saved) {
    for (const path of Object.keys(PARAMS)) {
      let v;
      try { v = path.split('.').reduce((o, k) => o[k], saved); } catch { continue; }
      if (v !== undefined && v !== null) this.set(path, v);
    }
  }

  action(name, on = true) {
    const up = /^up(\d)$/.exec(name);
    if (name === 'hold') return this.setPedal(on);
    if (!on) return undefined;
    if (name === 'another') return this.tryAnother();
    if (name === 'fresh') return this.newVersion();
    if (name === 'keep') return this.keep();
    if (name === 'record') return this.record();
    if (name === 'play') return this.togglePlay();
    if (name === 'back') return this.goVersion(this.at - 1);
    if (name === 'forward') return this.goVersion(this.at + 1);
    if (name === 'tap') return this.tap();
    if (name === 'panic') return this.panic();
    if (up) return this.choose(this.others[+up[1]]);
    return undefined;
  }

  // ---- time ------------------------------------------------------------------

  spb() { return 60 / this.state.tempo; }
  bar() { return TIMES[this.state.time]; }
  beatAt(time) { return (time - this.t0) / this.spb(); }
  timeAt(beat) { return this.t0 + beat * this.spb(); }
  key() { return { tonic: this.state.tonic, minor: this.state.minor }; }

  restart(time, beat = 0) {
    this.t0 = time - beat * this.spb();
    this.step = Math.ceil(beat * 2 - 1e-6);
    this.attackBeat = -Infinity;
  }

  tap() {
    const now = this.clock.now();
    this.taps = this.taps.filter((t) => now - t < 2.5);
    this.taps.push(now);
    if (this.taps.length >= 2) this.set('tempo', (60 * (this.taps.length - 1)) / (now - this.taps[0]));
  }

  // ---- the tune ----------------------------------------------------------------

  tuneOn(id, note, vel = 0.75) {
    if (this.down.has(id)) return;
    const t = this.clock.now();
    this.pedalled.delete(note);
    // Two fingers on one note (or the pedal) must not leave a stray voice.
    if ([...this.down.values()].some((d) => d.note === note)) this.noteOff('tune', note, t);
    this.noteOn('tune', note, vel, t);

    if (this.mode !== 'play') {
      const asleep = !this.chord && t - this.lastHeard > 0.6;
      if (this.mode === 'armed') this.beginTake(t);
      else if (asleep && this.mode === 'idle') { this.restart(t, -this.state.pickup); this.trail = []; }
      else if (!this.state.brushesOn && this.mode === 'idle') this.follow(t);
    }
    const beat = this.beatAt(t);
    this.down.set(id, { note, at: t, beat, vel });
    this.lastHeard = t;
    this.emit('tune', note, true);

    if (this.mode === 'play') return; // playing along: the plan has the chords in hand
    this.heard.push({ note, at: t, dur: 0.4 });
    if (this.heard.length > 32) this.heard.shift();
    if (this.state.autoKey) this.listenForKey();
    this.consider(note, beat, t);
    if (this.mode === 'idle' || this.mode === 'rec') this.tick();
  }

  tuneOff(id) {
    const d = this.down.get(id);
    if (!d) return;
    const t = this.clock.now();
    this.down.delete(id);
    this.lastHeard = t;
    const h = this.heard.findLast((x) => x.note === d.note);
    if (h) h.dur = clamp((t - h.at) / this.spb(), 0.2, 4);
    this.tape(d, t);
    if (this.pedal) this.pedalled.add(d.note);
    else if (![...this.down.values()].some((x) => x.note === d.note)) this.noteOff('tune', d.note, t);
    this.emit('tune', d.note, false);
  }

  setPedal(on) {
    if (this.pedal === !!on) return;
    this.pedal = !!on;
    if (!on) {
      const t = this.clock.now();
      const still = new Set([...this.down.values()].map((d) => d.note));
      for (const n of this.pedalled) if (!still.has(n)) this.noteOff('tune', n, t);
      this.pedalled.clear();
      this.lastHeard = t;
    }
    this.emit('pedal', this.pedal);
  }

  releaseAll() {
    for (const id of [...this.down.keys()]) this.tuneOff(id);
    this.setPedal(false);
  }

  // Playing freely, with no brushes to follow: let the beat lean towards the player.
  follow(t) {
    const beat = this.beatAt(t);
    const off = beat - Math.round(beat);
    if (Math.abs(off) < 0.24) this.t0 += off * this.spb() * 0.35;
  }

  // ---- chords, as you play -------------------------------------------------------

  // How far this moment is from the nearest place a chord may change, and which.
  changeSpot(beat) {
    const bar = this.bar();
    let best = { off: Infinity };
    for (const p of changePoints(bar, this.state.pace)) {
      for (const base of [Math.floor(beat / bar) * bar, Math.ceil(beat / bar) * bar]) {
        const off = beat - (base + p);
        if (Math.abs(off) < Math.abs(best.off)) best = { off, at: base + p, strong: p === 0 };
      }
    }
    return best;
  }

  // A tune note has arrived. Does it want a new chord?
  consider(note, beat, t) {
    this.pending = null;
    const x = this.state.adventure;
    if (!this.chord) return this.decide(note, beat, t);
    const spot = this.changeSpot(beat);
    const onSpot = Math.abs(spot.off) < 0.22 && beat - this.chordInfo.beat > 0.6;
    const clash = fit(this.chord.root, this.chord.type, mod(note, 12), x) >= 1.5;
    if (onSpot) return this.decide(note, beat, t);
    this.duck(note, t);
    if (!clash) return undefined;
    // Off the beat, a clashing note is probably passing through. Give it a
    // moment: if it is leant on, the chord moves to meet it.
    const settled = beat - this.chordInfo.beat;
    const onBeat = Math.abs(beat - Math.round(beat)) < 0.15;
    if (settled >= (onBeat ? 1.8 : 3.2)) return this.decide(note, beat, t);
    this.pending = { note, beat: beat + (onBeat ? 0.4 : 0.6) };
    return undefined;
  }

  decide(note, beat, t, { hold = false } = {}) {
    const x = this.state.adventure;
    const prev = this.chord;
    const notes = [{ pc: mod(note, 12), w: 1 }];
    // The same turn of the tune gets a different answer next time.
    this.trail = [...this.trail, mod(note, 12)].slice(-3);
    const turn = this.trail.join(',');
    if (!this.memory.has(turn)) this.memory.set(turn, new Map());
    const used = this.memory.get(turn);
    const ctx = { key: this.key(), x, notes, prev, seed: this.nextSeed() };
    let ranked = rank({ ...ctx, used });
    if (hold) ranked = ranked.filter((o) => o.fit < 1.6);
    const choice = ranked[0]?.chord;
    if (!choice) return;
    used.set(choice.id, (used.get(choice.id) || 0) + 1);
    this.tried.clear();
    this.setChord(choice, t, { ctx, prev, note, beat });
  }

  nextSeed() {
    this.seed = (this.seed + 0x9e3779b9) >>> 0;
    return this.seed;
  }

  // If the tune dips into the chord, move the chord out of its way.
  duck(note, t) {
    if (this.state.style !== 'held' || !this.chord || !this.voicing.length) return;
    const top = this.voicing[this.voicing.length - 1];
    if (note >= this.voicing[0] - 1 && note <= top + 1) {
      this.voicing = voiceChord(this.chord, { prev: this.voicing, melody: note });
      this.sustain('chords', this.voicing, 0.5, t, false);
      this.emit('voicing');
    }
  }

  // Put a chord under the tune, now or at a booked time.
  setChord(chord, t, info) {
    const beat = info.beat ?? this.beatAt(t);
    this.chord = chord;
    this.chordInfo = { ...info, beat };
    this.pending = null;
    this.why = explain(chord, { note: info.note ?? null, prev: info.prev, next: info.next, cadence: info.cadence });
    this.others = runnersUp(info.ctx, chord, 4);
    this.voicing = voiceChord(chord, { prev: this.voicing, melody: this.melodyFor(info) });
    this.attack(t, beat, info.vel ?? 0.7);
    this.emit('chord', chord);
  }

  // The lowest note of the tune the chord has to stay clear of.
  melodyFor(info) {
    const live = [...this.down.values()].map((d) => d.note);
    const planned = info.seg ? info.seg.notes.map((n) => n.note) : [];
    if (info.note !== null && info.note !== undefined && !info.seg) live.push(info.note);
    const all = [...live, ...planned];
    if (!all.length) return null;
    const floor = Math.min(...all);
    // One dip below the chords does not send them upstairs; the bulk of the tune decides.
    return floor < 57 && Math.max(...all) >= 60 ? Math.max(57, floor) : floor;
  }

  bassFor(pc) {
    this.bassAt = bassNote(pc, this.bassAt);
    return this.bassAt;
  }

  // The sound of a chord arriving.
  attack(t, beat, vel) {
    const style = this.state.style;
    const low = this.bassFor(this.chord.bass);
    this.attackBeat = beat;
    if (style === 'held') {
      this.sustain('chords', this.voicing, vel * 0.8, t, true);
      this.sustain('bass', [low], vel, t, true);
      return;
    }
    if (this.mode === 'play') this.letGo(t); else this.hush(t);
    const spb = this.spb();
    const left = this.beatsLeft(beat);
    this.hit('bass', low, vel, t, Math.min(left, style === 'jazz' ? 0.92 : 1.9) * spb);
    if (style === 'ballad') {
      this.voicing.slice(0, 2).forEach((n, i) => this.hit('chords', n, vel * (0.7 - i * 0.1), t + i * 0.02, Math.min(left, 1.5) * spb));
    } else {
      const len = Math.min(left, style === 'hymn' ? 0.95 : 0.8) * spb;
      for (const n of this.voicing) this.hit('chords', n, vel * 0.8, t, len);
    }
  }

  beatsLeft(beat) {
    const seg = this.chordInfo?.seg;
    if (!seg || this.mode !== 'play') return 2;
    const end = this.origin + seg.beat + seg.dur + Math.floor((beat - this.origin - seg.beat + 0.01) / this.phrase.length) * this.phrase.length;
    return Math.max(0.2, end - beat);
  }

  // Make a part hold exactly these notes. Shared notes ring on unless the
  // chord is being struck again.
  sustain(part, notes, vel, t, strike) {
    const now = this.sounding[part];
    const next = new Map();
    const want = new Set(notes);
    for (const [n, from] of now) {
      if (want.has(n) && !strike) next.set(n, from);
      else this.noteOff(part, n, Math.max(t, from + 0.02)); // never before it began
    }
    for (const n of want) {
      if (next.has(n)) continue;
      this.noteOn(part, n, vel, t);
      next.set(n, t);
    }
    this.sounding[part] = next;
  }

  // Stop chords and bass at once, along with anything booked but not yet begun.
  hush(t) {
    this.letGo(t);
    for (const s of this.sinks) s.cancel?.(['chords', 'bass'], t);
  }

  letGo(t) {
    this.sustain('chords', [], 0, t, false);
    this.sustain('bass', [], 0, t, false);
  }

  clearChord(t = this.clock.now()) {
    this.letGo(t);
    this.pending = null;
    if (!this.chord) return;
    this.chord = null;
    this.chordInfo = null;
    this.others = [];
    this.why = '';
    this.voicing = [];
    this.emit('chord', null);
  }

  restyle(now) {
    this.hush(now);
    if (this.chord && this.state.style === 'held') {
      this.sustain('chords', this.voicing, 0.55, now, false);
      this.sustain('bass', [this.bassFor(this.chord.bass)], 0.7, now, false);
    }
  }

  // ---- second opinions ---------------------------------------------------------

  tryAnother() {
    if (!this.chord) return;
    const { ctx } = this.chordInfo;
    const next = another({ ...ctx, x: this.state.adventure, key: this.chord.key, seed: this.nextSeed() }, this.chord, this.tried);
    this.swap(next);
  }

  // Put `chord` in place of the one that is sounding.
  choose(chord) {
    if (!chord || !this.chord) return;
    this.tried.add(chord.id).add(chord.uid);
    this.swap(chord);
  }

  swap(chord) {
    const t = this.clock.now();
    const info = this.chordInfo;
    this.hush(t);
    if (info.seg && this.versions[this.at]) {
      const plan = this.versions[this.at].plan;
      const i = plan.indexOf(info.seg);
      if (i >= 0) this.edit(i, chord);
    }
    this.setChord(chord, t, { ...info, beat: this.beatAt(t) });
  }

  // Change one chord of the current version. A kept copy is left as it was.
  edit(i, chord) {
    const v = this.versions[this.at];
    v.plan[i].chord = chord;
    v.edited = true;
    v.keptId = null;
    this.emit('versions');
  }

  // Another chord for one place in the plan, from the page.
  anotherAt(i) {
    const v = this.versions[this.at];
    const seg = v?.plan[i];
    if (!seg) return;
    if (this.chordInfo?.seg === seg && this.mode === 'play') return this.tryAnother();
    seg.tried ??= new Set();
    const ctx = segmentContext(v.plan, i, { key: v.key, x: this.state.adventure, seed: this.nextSeed() });
    this.edit(i, another(ctx, seg.chord, seg.tried));
    if (this.mode === 'idle') this.audition(v.plan[i]);
  }

  // Sound one stretch on its own while everything is stopped.
  audition(seg) {
    const t = this.clock.now();
    const notes = voiceChord(seg.chord, { melody: seg.notes.length ? Math.min(...seg.notes.map((n) => n.note)) : null });
    this.hit('bass', bassNote(seg.chord.bass), 0.7, t, 1.3);
    for (const n of notes) this.hit('chords', n, 0.55, t, 1.3);
    const top = seg.notes[0];
    if (top) this.hit('tune', top.note, 0.6, t, 1.1);
  }

  // Turning the knob while a note is held is a question in itself.
  knobMoved() {
    if (!this.chord || this.mode === 'play' || !this.down.size) return;
    if (Math.abs(this.state.adventure - (this.chordInfo.ctx.x ?? 0)) < 0.14) return;
    const d = [...this.down.values()].pop();
    const ctx = { ...this.chordInfo.ctx, x: this.state.adventure };
    const best = rank(ctx)[0]?.chord;
    this.chordInfo.ctx = ctx;
    if (best && best.symbol !== this.chord.symbol) {
      this.tried.clear();
      const t = this.clock.now();
      this.setChord(best, t, { ctx, prev: this.chordInfo.prev, note: d.note, beat: this.beatAt(t) });
    }
  }

  // ---- home key --------------------------------------------------------------------

  listenForKey() {
    const guess = findKey(this.heard, { ended: false });
    if (!guess || this.heard.length < 6 || guess.sure < 0.07) return;
    if (guess.tonic === this.state.tonic && guess.minor === this.state.minor) return;
    this.adopt(() => { this.set('tonic', guess.tonic); this.set('minor', guess.minor); });
  }

  // Set tonic and mode together, so a stored tune is only harmonised afresh once.
  setKey({ tonic, minor }) {
    this.adopt(() => { this.set('tonic', tonic); this.set('minor', minor); });
    this.keyMoved();
  }

  keyMoved() {
    this.memory.clear();
    this.stale = false;
    // The phrase stays as played; it is heard afresh in the new key.
    if (this.phrase && !this.adopting) {
      this.phraseKey = this.key();
      this.versions = [];
      this.at = -1;
      this.newVersion();
    }
  }

  // ---- recording -------------------------------------------------------------------

  record() {
    if (this.mode === 'rec') return this.finish();
    if (this.mode === 'armed') { this.mode = 'idle'; return this.emit('mode'); }
    if (this.mode === 'play') this.stop();
    this.clearChord();
    this.mode = 'armed';
    return this.emit('mode');
  }

  beginTake(t) {
    this.clearChord(t);
    this.restart(t, -this.state.pickup);
    this.trail = [];
    this.take = { notes: [], from: t };
    this.mode = 'rec';
    this.emit('mode');
  }

  tape(d, end) {
    if (this.mode !== 'rec' || d.taped || d.at < this.take.from - 1e-6) return;
    d.taped = true;
    this.take.notes.push({ note: d.note, at: d.at, end, beat: d.beat, vel: d.vel });
  }

  // Close the recording: round it to whole bars, plan it, and play it back.
  finish() {
    const now = this.clock.now();
    for (const d of this.down.values()) this.tape(d, now);
    const raw = this.take.notes.sort((a, b) => a.at - b.at);
    this.take = null;
    if (!raw.length) { this.mode = 'idle'; return this.emit('mode'); }
    const { pickup } = this.state;
    // Without the brushes there was no beat to follow, so take it from the playing.
    if (!this.state.brushesOn) {
      const tempo = findTempo(raw.map((n) => n.at), this.state.tempo);
      this.mode = 'idle';
      this.set('tempo', tempo);
    }
    const spb = this.spb();
    const first = raw[0].at;
    const notes = raw.map((n) => ({
      note: n.note, vel: n.vel,
      beat: this.state.brushesOn ? n.beat + pickup : (n.at - first) / spb,
      dur: Math.max(0.1, (n.end - n.at) / spb),
    }));
    const phrase = this.layOut(notes, (now - first) / spb);
    this.mode = 'idle';
    this.clearChord(now);
    if (this.state.autoKey) {
      const proper = phrase.notes.filter((n) => !pickup || n.beat < phrase.length - pickup - 0.05);
      const guess = findKey(proper);
      if (guess) this.adopt(() => { this.set('tonic', guess.tonic); this.set('minor', guess.minor); });
    }
    this.load(phrase);
    this.play();
    return undefined;
  }

  // Set a recording out in bars. `raw` counts beats from the first note and is
  // kept, so the bars can be drawn again if the time or pickup was wrong.
  layOut(raw, end) {
    const bar = this.bar();
    const { pickup } = this.state;
    const lastOnset = raw[raw.length - 1].beat - pickup;
    let cover = Math.floor((lastOnset + 0.15) / bar) + 1;
    if (pickup && lastOnset > cover * bar - pickup - 0.2) cover++; // room for the pickup to come round
    const length = Math.max(1, clamp(Math.round((end - pickup) / bar), cover, cover + 1)) * bar;
    const notes = raw.map((n) => {
      let beat = n.beat - pickup;
      let dur = Math.min(n.dur, length);
      if (pickup && beat >= 0) dur = Math.min(dur, Math.max(0.1, length - pickup - beat));
      beat = mod(beat, length);
      return { ...n, dur, beat: length - beat < 0.02 ? 0 : beat };
    }).sort((x, y) => x.beat - y.beat);
    return { notes, length, bar, pickup, raw, end };
  }

  // The time or pickup changed: draw a recorded tune's bars again.
  rebar() {
    const { raw, end } = this.phrase;
    const playing = this.mode === 'play';
    this.load(this.layOut(raw, end));
    if (playing) this.play();
  }

  adopt(fn) { this.adopting = true; try { fn(); } finally { this.adopting = false; } }

  // Take on a tune: a recording, a starter, or a saved one.
  load(phrase, { settings = null } = {}) {
    if (this.mode !== 'idle') this.stop();
    if (settings) this.adopt(() => { for (const [k, v] of Object.entries(settings)) this.set(k, v); });
    this.phrase = phrase;
    this.phraseKey = this.key();
    this.versions = [];
    this.at = -1;
    this.kept = [];
    this.newVersion();
    this.emit('phrase');
  }

  forget() {
    if (this.mode !== 'idle') this.stop();
    this.phrase = null;
    this.versions = [];
    this.kept = [];
    this.at = -1;
    this.emit('phrase');
    this.emit('versions');
  }

  // ---- versions -----------------------------------------------------------------------

  get version() { return this.versions[this.at] ?? null; }

  makePlan(seed, history) {
    return planPhrase(this.phrase, { key: this.phraseKey, x: this.state.adventure, pace: this.state.pace, seed, history });
  }

  newVersion() {
    if (!this.phrase) return this.tryAnother();
    const seed = this.nextSeed();
    const plan = this.makePlan(seed, this.versions.slice(-4).map((v) => v.plan));
    this.versions.push({ plan, seed, x: this.state.adventure, key: this.phraseKey, keptId: null });
    if (this.versions.length > MAX_VERSIONS) this.versions.shift();
    this.stale = false;
    return this.goVersion(this.versions.length - 1);
  }

  goVersion(i) {
    if (!this.versions[i]) return;
    this.at = i;
    this.phraseKey = this.version.key;
    if (this.mode === 'play') this.adopt(() => { this.set('tonic', this.phraseKey.tonic); this.set('minor', this.phraseKey.minor); });
    this.takeUp();
    this.emit('versions');
  }

  // The plan changed under a playing loop: move the sounding chord across now.
  takeUp() {
    if (this.mode !== 'play') return;
    const t = this.clock.now();
    const beat = Math.max(this.beatAt(t), this.cursor - 1e-3); // as far as has been booked
    const pos = mod(beat - this.origin, this.phrase.length);
    if (beat < this.origin) return;
    const { plan } = this.version;
    const seg = plan.findLast((s) => s.beat <= pos + 1e-6);
    if (!seg) return;
    const same = this.chord && seg.chord.symbol === this.chord.symbol;
    if (same) { this.chordInfo = this.infoFor(seg, this.chordInfo.beat); return; }
    this.hush(t);
    this.playSegment(seg, t, beat);
  }

  keep() {
    const v = this.version;
    if (!v || v.keptId) return;
    v.keptId = `k${this.nextSeed()}`;
    this.kept.push({
      id: v.keptId, x: v.x, key: v.key,
      plan: v.plan.map((s) => ({ beat: s.beat, dur: s.dur, notes: s.notes, chord: s.chord })),
    });
    if (this.kept.length > MAX_KEPT) this.kept.shift();
    this.set('eachPass', false); // you like this one, so stay on it
    this.emit('versions');
  }

  recall(id) {
    const k = this.kept.find((q) => q.id === id);
    if (!k) return;
    this.adopt(() => { this.set('tonic', k.key.tonic); this.set('minor', k.key.minor); this.set('adventure', k.x); this.set('eachPass', false); });
    this.phraseKey = k.key;
    this.stale = false;
    const found = this.versions.findIndex((v) => v.keptId === id);
    if (found >= 0) return this.goVersion(found);
    this.versions.push({ plan: k.plan.map((s) => ({ ...s })), seed: 0, x: k.x, key: k.key, keptId: id });
    return this.goVersion(this.versions.length - 1);
  }

  dropKept(id) {
    this.kept = this.kept.filter((k) => k.id !== id);
    for (const v of this.versions) if (v.keptId === id) v.keptId = null;
    this.emit('versions');
  }

  // For saving between visits.
  exportTune() {
    if (!this.phrase) return null;
    const pack = (plan) => plan.map((s) => [s.beat, s.dur, s.chord.uid]);
    return {
      phrase: this.phrase,
      now: this.version && { plan: pack(this.version.plan), key: this.version.key, x: this.version.x, keptId: this.version.keptId },
      kept: this.kept.map((k) => ({ id: k.id, x: k.x, key: k.key, plan: pack(k.plan) })),
    };
  }

  importTune(data) {
    const unpack = (plan, key) => plan.map(([beat, dur, uid]) => {
      const chord = reviveChord(uid, key);
      if (!chord) throw new Error(`unknown chord ${uid}`);
      const notes = this.phrase.notes.filter((n) => n.beat >= beat - 0.13 && n.beat < beat + dur - 0.13)
        .map((n) => ({ pc: mod(n.note, 12), note: n.note, w: Math.min(2, n.dur) }));
      return { beat, dur, chord, notes };
    });
    this.phrase = data.phrase;
    this.phraseKey = data.now?.key ?? this.key();
    this.kept = (data.kept || []).map((k) => ({ ...k, plan: unpack(k.plan, k.key) }));
    this.versions = data.now ? [{ ...data.now, seed: 0, plan: unpack(data.now.plan, data.now.key) }] : [];
    this.at = this.versions.length - 1;
    if (!this.versions.length) this.newVersion();
    this.stale = false;
    this.emit('phrase');
    this.emit('versions');
  }

  // ---- playing the loop ------------------------------------------------------------------

  togglePlay() { return this.mode === 'play' ? this.stop() : this.play(); }

  play() {
    if (!this.phrase || this.mode === 'play') return;
    if (this.mode !== 'idle') this.stop();
    if (!this.version) this.newVersion();
    this.adopt(() => {
      this.set('time', this.phrase.bar === 3 ? '3/4' : '4/4');
      this.set('pickup', this.phrase.pickup);
      this.set('tonic', this.phraseKey.tonic);
      this.set('minor', this.phraseKey.minor);
    });
    const now = this.clock.now();
    this.clearChord(now);
    this.restart(now + 0.06, -this.phrase.pickup);
    this.origin = 0;
    this.cursor = -this.phrase.pickup;
    this.pass = 0;
    this.mode = 'play';
    this.emit('mode');
    this.tick();
  }

  stop() {
    const was = this.mode;
    this.mode = 'idle';
    this.take = null;
    const now = this.clock.now();
    for (const s of this.sinks) s.cancel?.(PARTS, now);
    this.clearChord(now);
    this.lastHeard = now;
    if (was !== 'idle') this.emit('mode');
  }

  panic() {
    this.stop();
    this.releaseAll();
    this.sounding = { chords: new Map(), bass: new Map() };
    for (const s of this.sinks) s.allOff?.();
  }

  position() {
    if (this.mode !== 'play') return null;
    const beat = this.beatAt(this.clock.now()) - this.origin;
    return beat < 0 ? null : mod(beat, this.phrase.length);
  }

  infoFor(seg, beat) {
    const v = this.version;
    const { plan } = v;
    const i = plan.indexOf(seg);
    const lead = seg.notes.reduce((a, b) => (!a || b.w > a.w ? b : a), null);
    return {
      seg, beat, ctx: segmentContext(plan, i, { key: v.key, x: this.state.adventure, seed: v.seed + i }),
      prev: plan[i - 1]?.chord ?? null, next: plan[i + 1]?.chord ?? null, note: lead?.note ?? null,
      cadence: i > 0 && seg.chord.fn === 'T' && this.isLanding(seg),
    };
  }

  // Does the tune proper end in this stretch?
  isLanding(seg) {
    const end = this.phrase.length - (this.phrase.pickup ? this.phrase.pickup + 0.05 : 0);
    const last = this.phrase.notes.filter((n) => n.beat < end).pop();
    return !!last && last.beat >= seg.beat - 0.1 && last.beat < seg.beat + seg.dur - 0.1;
  }

  playSegment(seg, t, beat) {
    this.tried = seg.tried ??= new Set();
    this.setChord(seg.chord, t, this.infoFor(seg, beat));
  }

  // ---- scheduler ----------------------------------------------------------------------------

  // Call every 25 ms or so. Books everything due in the next LOOKAHEAD.
  tick() {
    const now = this.clock.now();
    const horizon = now + LOOKAHEAD;
    if (this.mode === 'play') {
      // The knob moved: think again on the very next beat.
      if (this.stale && this.beatAt(now) >= Math.max(this.origin, this.replanAt)) { this.replan(); this.takeUp(); }
      this.tickLoop(horizon);
    }
    else this.tickLive(now);
    this.tickSteps(now, horizon);
  }

  tickLoop(horizon) {
    const L = this.phrase.length;
    const to = this.beatAt(horizon);
    while (this.cursor < to) {
      // Take it a pass at a time, so a new version starts exactly on the bar line.
      const pass = Math.floor((this.cursor - this.origin) / L + 1e-9);
      const edge = this.origin + (pass + 1) * L;
      const end = Math.min(to, edge);
      if (pass > this.pass) {
        this.pass = pass;
        if (this.state.eachPass && this.phrase) this.freshPass();
        this.emit('pass', pass);
      }
      this.playSpan(this.cursor, end, this.origin + pass * L);
      this.cursor = end;
    }
  }

  freshPass() {
    const seed = this.nextSeed();
    const plan = this.makePlan(seed, this.versions.slice(-4).map((v) => v.plan));
    this.versions.push({ plan, seed, x: this.state.adventure, key: this.phraseKey, keptId: null });
    if (this.versions.length > MAX_VERSIONS) this.versions.shift();
    this.at = this.versions.length - 1;
    this.stale = false;
    this.emit('versions');
  }

  playSpan(from, to, base) {
    const due = [];
    const inSpan = (b) => b >= from - 1e-9 && b < to - 1e-9;
    if (base >= this.origin) {
      for (const s of this.version.plan) if (inSpan(base + s.beat)) due.push([base + s.beat, 0, s]);
    }
    for (const n of this.phrase.notes) if (inSpan(base + n.beat)) due.push([base + n.beat, 1, n]);
    due.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [beat, kind, what] of due) {
      const t = this.timeAt(beat);
      if (kind === 0) this.playSegment(what, t, beat);
      else {
        this.hit('tune', what.note, what.vel, t, what.dur * this.spb());
        this.emit('loopNote', what.note, t, what.dur * this.spb());
      }
    }
  }

  replan() {
    this.stale = false;
    const v = this.version;
    const seed = v.seed || this.nextSeed();
    const history = this.versions.slice(Math.max(0, this.at - 4), this.at).map((q) => q.plan);
    const fresh = { plan: this.makePlan(seed, history), seed, x: this.state.adventure, key: this.phraseKey, keptId: null };
    // A version you kept, or changed by hand, is not written over.
    if (v.keptId || v.edited) { this.versions.push(fresh); this.at = this.versions.length - 1; } else this.versions[this.at] = fresh;
    this.emit('versions');
  }

  tickLive(now) {
    if (!this.chord) return;
    const beat = this.beatAt(now);
    if (this.pending && beat >= this.pending.beat) {
      const { note } = this.pending;
      this.pending = null;
      if ([...this.down.values()].some((d) => d.note === note)) return this.decide(note, beat, now);
    }
    if (this.down.size) {
      // A long note over a bar line: the chord may move beneath it.
      const spot = this.changeSpot(beat);
      const d = [...this.down.values()].pop();
      if (spot.strong && spot.off >= 0.03 && spot.off < 0.3 && this.chordInfo.beat < spot.at - 0.6 && beat - d.beat > 0.9
        && (this.state.adventure > 0.2 || this.chord.entry.to !== null)) this.decide(d.note, beat, now, { hold: true });
      return undefined;
    }
    // The tune has stopped: let the chord ring for a bar, then rest.
    if (!this.pedal && (now - this.lastHeard) / this.spb() > this.bar()) this.clearChord(now);
    return undefined;
  }

  tickSteps(now, horizon) {
    const spb = this.spb();
    const bar = this.bar();
    const { style } = this.state;
    for (;;) {
      const beat = this.step / 2;
      const swing = this.step % 2 !== 0 && style === 'jazz' ? 0.14 : 0;
      const t = this.timeAt(beat + swing);
      if (t >= horizon) break;
      this.step++;
      if (t < now - 0.05) continue;
      const inBar = mod(beat, bar);
      const awake = this.chord || this.mode === 'rec' || this.mode === 'play';
      if (this.state.brushesOn && awake) this.brush(inBar, t, style);
      if (style === 'held' || !this.chord) continue;
      if (this.mode === 'play' && beat < this.origin) continue;
      this.accompany(beat, inBar, t);
    }
  }

  brush(inBar, t, style) {
    if (Number.isInteger(inBar)) {
      const back = this.bar() === 4 ? inBar === 1 || inBar === 3 : inBar > 0;
      this.hit('brushes', back ? 38 : inBar === 0 ? 36 : 42, back ? 0.7 : 0.6, t, 0.1);
    } else if (style === 'jazz' && (inBar === 1.5 || inBar === 3.5)) this.hit('brushes', 42, 0.45, t, 0.05);
  }

  accompany(beat, inBar, t) {
    const bar = this.bar();
    const p = patternAt(this.state.style, bar, Math.floor(beat / bar));
    if (!p) return;
    // The chord has only just arrived and was struck then.
    if (beat - this.attackBeat < 0.3) return;
    const live = this.mode !== 'play';
    // Live, leave the places where the next tune note may bring a new chord.
    if (live && this.down.size && changePoints(bar, this.state.pace).includes(inBar)) return;
    const k = inBar * 2;
    const spb = this.spb();
    const left = this.beatsLeft(beat);
    if (p.bass && k in p.bass) this.hit('bass', this.bassStep(p.bass[k], beat, left), 0.62, t, Math.min(left, this.state.style === 'jazz' ? 0.92 : 1.9) * spb);
    if (p.chord && k in p.chord) for (const n of this.voicing) this.hit('chords', n, 0.48, t, Math.min(left, p.chord[k]) * spb);
    if (p.roll && k in p.roll && this.voicing.length) {
      const v = this.voicing;
      const i = p.roll[k];
      this.hit('chords', v[i < v.length ? i : Math.max(0, 2 * (v.length - 1) - i)], 0.4, t, Math.min(left, 1.4) * spb);
    }
  }

  bassStep(kind, beat, left) {
    const c = this.chord;
    if (kind === 'root') return this.bassFor(c.bass);
    const fifth = c.intervals.find((i) => i === 7 || i === 6) ?? 7;
    const third = c.intervals.find((i) => i === 3 || i === 4 || i === 5) ?? 4;
    if (kind === 'fifth') return this.bassFor(c.root + fifth);
    const next = this.chordInfo?.next;
    if (left <= 1.01 && next) {
      // Step into the next root from a semitone above or below.
      const target = bassNote(next.bass, this.bassAt);
      this.bassAt = this.bassAt > target ? target + 1 : target - 1;
      return this.bassAt;
    }
    const n = Math.round(beat - this.attackBeat);
    return this.bassFor(c.root + (n % 2 ? third : fifth));
  }

  // The scale-free name of a note, for the page.
  spell(note) { return noteName(note, this.chord?.flats ?? true); }
}
