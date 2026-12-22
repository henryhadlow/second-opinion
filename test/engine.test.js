import test from 'node:test';
import assert from 'node:assert/strict';
import { Instrument, PARAMS, ACTIONS } from '../js/engine.js';
import { Midi, PADS, defaultMap, LOWEST } from '../js/midi.js';
import { TUNES } from '../js/tunes.js';
import { STYLES } from '../js/patterns.js';
import { fit, difference } from '../js/reharm.js';

// Books notes the way the synth does, and can say what is sounding when.
class Tape {
  constructor() { this.notes = []; }
  noteOn(part, note, vel, time) { this.notes.push({ part, note, vel, on: time, off: Infinity }); }
  noteOff(part, note, time) {
    const n = this.notes.find((x) => x.part === part && x.note === note && x.off === Infinity);
    if (n) { assert.ok(time >= n.on, `${part} ${note} ends before it starts`); n.off = time; }
  }
  cancel(parts, time) { for (const n of this.notes) if (parts.includes(n.part)) { if (n.on > time) n.off = n.on; else n.off = Math.min(n.off, time); } }
  allOff() { this.cancel(['tune', 'chords', 'bass', 'brushes'], this.now()); }
  at(t, part) { return this.notes.filter((n) => n.on <= t && n.off > t && (!part || n.part === part)); }
}

function rig(state = {}, seed = 1) {
  const clock = { t: 10, now() { return this.t; } };
  const inst = new Instrument(clock, { seed });
  const tape = new Tape();
  tape.now = () => clock.t;
  inst.addSink(tape);
  for (const [k, v] of Object.entries({ tempo: 120, ...state })) inst.set(k, v);
  const chords = [];
  inst.on('chord', (c) => c && chords.push({ c, t: clock.t }));
  const run = (seconds) => { for (const end = clock.t + seconds; clock.t < end - 1e-9;) { clock.t += 0.02; inst.tick(); } };
  const play = (note, seconds, gap = 0.02) => { inst.tuneOn('k', note); run(seconds - gap); inst.tuneOff('k'); run(gap); };
  return { clock, inst, tape, chords, run, play };
}
const silent = ({ tape, clock }, wait = 8) => tape.at(clock.t + wait).map((n) => `${n.part} ${n.note}`);

test('a chord sounds the instant the first note is played', () => {
  for (const style of STYLES) {
    const r = rig({ style });
    r.inst.tuneOn('k', 72);
    assert.equal(r.tape.at(r.clock.t, 'tune').length, 1);
    assert.ok(r.tape.at(r.clock.t + 0.03, 'chords').length >= 2, style);
    assert.equal(r.tape.at(r.clock.t, 'bass').length, 1, style);
    assert.ok(r.inst.why && r.inst.others.length === 4);
  }
});

test('chords stay put for passing notes and move at the change points', () => {
  const r = rig({ adventure: 0, pace: 'medium' });
  for (const n of [72, 74, 76, 74]) r.play(n, 0.25); // four quavers inside two beats
  assert.equal(r.chords.length, 1);
  r.play(74, 0.5); // beat three: D does not fit C
  assert.equal(r.chords.length, 2);
  assert.ok(fit(r.chords[1].c.root, r.chords[1].c.type, 2) < 1.2);
});

test('a wrong-sounding note that is leant on brings the chord to it', () => {
  const r = rig({ adventure: 0.2 });
  r.play(76, 0.5);
  r.inst.tuneOn('k', 77);
  assert.equal(r.chords.length, 1, 'not straight away');
  r.run(0.45);
  assert.equal(r.chords.length, 2);
  assert.ok(fit(r.chords[1].c.root, r.chords[1].c.type, 5) < 1.2);
});

test('the same tune played live twice gets different chords', () => {
  for (const adventure of [0.3, 0.6, 0.9]) {
    const r = rig({ adventure });
    const once = () => { const from = r.chords.length; for (const n of [67, 72, 76, 74, 72, 69, 67]) r.play(n, 1); r.run(4); return r.chords.slice(from).map((x) => x.c.symbol).join(' '); };
    assert.notEqual(once(), once());
  }
});

test('"No, try another" swaps the sounding chord at once, again and again', () => {
  for (const style of STYLES) {
    const r = rig({ style });
    r.inst.tuneOn('k', 76);
    const seen = new Set([r.inst.chord.symbol]);
    for (let i = 0; i < 8; i++) {
      r.run(0.1);
      r.inst.action('another');
      assert.ok(!seen.has(r.inst.chord.symbol), r.inst.chord.symbol);
      seen.add(r.inst.chord.symbol);
      const pcs = r.inst.chord.pcs;
      const on = r.tape.at(r.clock.t + 0.03, 'chords');
      assert.ok(on.length >= 2 && on.every((n) => pcs.includes(n.note % 12)), `${style}: only the new chord sounds`);
    }
    r.inst.action('up1');
    r.inst.tuneOff('k');
    r.run(6);
    assert.deepEqual(silent(r), []);
  }
});

test('the accompaniment keeps clear of the tune', () => {
  const r = rig({ adventure: 0.7 });
  for (const n of [72, 67, 64, 62, 60, 65, 69]) {
    r.inst.tuneOn('k', n);
    r.run(0.4);
    for (const c of r.tape.at(r.clock.t, 'chords')) assert.ok(c.note < n - 1, `${c.note} under ${n}`);
    r.inst.tuneOff('k');
    r.run(0.1);
  }
});

test('live: everything stops after the tune does, in every style', () => {
  for (const style of STYLES) for (const time of ['4/4', '3/4']) {
    const r = rig({ style, time, brushesOn: true });
    for (const n of [67, 72, 76, 74, 72]) r.play(n, 0.7);
    r.run(3);
    assert.equal(r.inst.chord, null);
    assert.deepEqual(silent(r, 1), [], `${style} ${time}`);
  }
});

test('the pedal holds notes and lets them go', () => {
  const r = rig();
  r.inst.setPedal(true);
  r.inst.tuneOn('a', 72); r.run(0.2); r.inst.tuneOff('a');
  r.inst.tuneOn('a', 76); r.run(0.2); r.inst.tuneOff('a');
  assert.equal(r.tape.at(r.clock.t, 'tune').length, 2);
  r.inst.setPedal(false);
  assert.equal(r.tape.at(r.clock.t, 'tune').length, 0);
  r.run(4);
  assert.deepEqual(silent(r), []);
});

test('record, loop, reharmonise, keep and recall', () => {
  const r = rig({ adventure: 0.5, brushesOn: true });
  r.inst.record();
  assert.equal(r.inst.mode, 'armed');
  for (const n of [60, 62, 64, 65, 67, 65, 64, 62]) r.play(n, 0.5);
  r.play(60, 1.9);
  r.inst.record();
  assert.equal(r.inst.mode, 'play');
  assert.equal(r.inst.phrase.length, 12);
  assert.equal(r.inst.phrase.notes.length, 9);
  assert.ok(Math.abs(r.inst.phrase.notes[3].beat - 3) < 0.1);
  const first = r.inst.version;
  r.inst.keep();
  assert.equal(r.inst.kept.length, 1);
  r.run(1);
  r.inst.newVersion();
  assert.ok(difference(first.plan, r.inst.version.plan) > 0.1);
  r.inst.recall(r.inst.kept[0].id);
  assert.equal(difference(first.plan, r.inst.version.plan), 0);
  r.inst.stop();
  assert.deepEqual(silent(r, 0.01), []);
});

test('a loop recorded freely takes its tempo from the playing', () => {
  const r = rig({ tempo: 100 });
  r.inst.record();
  for (const n of [60, 60, 67, 67, 69, 69]) r.play(n, 0.5); // crotchets at 120
  r.play(67, 1);
  r.inst.record();
  assert.ok(Math.abs(r.inst.state.tempo - 120) <= 2, `${r.inst.state.tempo}`);
  assert.equal(r.inst.phrase.length, 8);
});

test('a pickup comes before the first bar and leads round again', () => {
  const r = rig({ time: '3/4', pickup: 1, brushesOn: true });
  r.inst.record();
  r.play(67, 0.5); r.play(72, 1); r.play(76, 0.5); r.play(74, 1); r.play(71, 0.5); r.play(72, 1);
  r.inst.record();
  assert.equal(r.inst.phrase.length, 9);
  assert.ok(Math.abs(r.inst.phrase.notes.at(-1).beat - 8) < 0.1, 'the pickup sits on the last beat');
  assert.equal(r.inst.phrase.notes.at(-1).note, 67);
});

test('new chords every time round, on the bar line', () => {
  const r = rig({ eachPass: true });
  const t = TUNES[1];
  r.inst.load(t.phrase, { settings: { ...t.key, tempo: 180, time: '4/4', style: 'held' } });
  r.inst.play();
  const plans = [r.inst.version.plan];
  for (let i = 0; i < 3; i++) { r.run((32 * 60) / 180); plans.push(r.inst.version.plan); }
  assert.equal(new Set(plans).size, 4);
  r.inst.keep();
  assert.equal(r.inst.state.eachPass, false, 'keeping one stays on it');
});

test('looping: only chord notes sound, tune notes all play, nothing hangs', () => {
  for (const t of TUNES) for (const style of STYLES) for (const adventure of [0, 0.6, 1]) {
    const r = rig();
    r.inst.load(t.phrase, { settings: { ...t.key, tempo: 170, time: t.phrase.bar === 3 ? '3/4' : '4/4', style, adventure, brushesOn: true } });
    r.inst.play();
    const loop = (t.phrase.length * 60) / 170;
    r.run(loop * 2 + 0.3);
    const tune = r.tape.notes.filter((n) => n.part === 'tune').length;
    assert.ok(tune >= t.phrase.notes.length * 2, `${t.name}: ${tune} notes`);
    assert.ok(r.tape.notes.filter((n) => n.part === 'chords').length > 10);
    r.inst.stop();
    assert.deepEqual(silent(r, 0.001), [], `${t.name} ${style}`);
  }
});

test('interrupting a loop at any moment leaves nothing hanging', () => {
  for (let i = 0; i < 120; i++) {
    const r = rig({ style: STYLES[i % 4], adventure: (i % 7) / 6 }, i);
    const t = TUNES[i % TUNES.length];
    r.inst.load(t.phrase, { settings: { ...t.key, tempo: 150, time: t.phrase.bar === 3 ? '3/4' : '4/4' } });
    r.inst.play();
    r.run(0.3 + i * 0.031);
    const what = ['another', 'fresh', 'up2', 'back', 'keep'][i % 5];
    r.inst.action(what);
    if (i % 3 === 0) r.inst.set('style', STYLES[(i + 1) % 4]);
    if (i % 3 === 1) r.inst.set('adventure', 0.9);
    r.run(0.9);
    r.inst.action('another');
    r.inst.tuneOn('x', 79);
    r.run(0.05);
    r.inst.panic();
    assert.deepEqual(silent(r, 0.001), [], `${what} at step ${i}`);
  }
});

test('changing one chord by hand is remembered, and a kept copy is left alone', () => {
  const r = rig();
  const t = TUNES[0];
  r.inst.load(t.phrase, { settings: { ...t.key, time: '3/4' } });
  r.inst.keep();
  const before = r.inst.kept[0].plan[2].chord.symbol;
  r.inst.anotherAt(2);
  assert.notEqual(r.inst.version.plan[2].chord.symbol, before);
  assert.equal(r.inst.kept[0].plan[2].chord.symbol, before);
  r.inst.play();
  r.run(1);
  const seg = r.inst.chordInfo.seg;
  r.inst.tryAnother();
  assert.equal(seg.chord, r.inst.chord, 'the pad edits the loop');
  r.inst.panic();
});

test('a tune can be saved and brought back', () => {
  const r = rig();
  const t = TUNES[2];
  r.inst.load(t.phrase, { settings: { ...t.key, time: '3/4', adventure: 0.8 } });
  r.inst.keep();
  const saved = JSON.parse(JSON.stringify(r.inst.exportTune()));
  const s = rig();
  s.inst.importTune(saved);
  const symbols = (i) => i.version.plan.map((p) => p.chord.symbol).join();
  assert.equal(symbols(s.inst), symbols(r.inst));
  assert.equal(s.inst.kept.length, 1);
  s.inst.play();
  assert.equal(s.inst.state.tonic, 9);
  s.inst.panic();
});

test('the key follows the tune when asked', () => {
  const r = rig({ autoKey: true });
  for (const n of [67, 69, 71, 74, 71, 69, 67, 66, 67, 71, 74, 79]) r.play(n, 0.5);
  assert.deepEqual([r.inst.state.tonic, r.inst.state.minor], [7, false]);
});

test('turning the knob during a loop is heard within a beat', () => {
  const r = rig();
  const t = TUNES[1];
  r.inst.load(t.phrase, { settings: { ...t.key, tempo: 120, time: '4/4', pickup: 0, adventure: 0 } });
  r.inst.play();
  r.run(2.2);
  const plan = r.inst.version.plan;
  r.inst.set('adventure', 1);
  r.run(0.55);
  assert.notEqual(r.inst.version.plan, plan);
  assert.ok(r.inst.version.plan.includes(r.inst.chordInfo.seg));
  r.inst.panic();
});

test('a recording made in the wrong time can be barred again', () => {
  const r = rig({ time: '3/4', pickup: 1, brushesOn: true });
  r.inst.record();
  for (const n of [60, 62, 64, 65, 67, 65, 64, 62]) r.play(n, 0.5);
  r.inst.record();
  r.inst.set('time', '4/4');
  r.inst.set('pickup', 0);
  assert.equal(r.inst.phrase.length, 8);
  assert.equal(r.inst.phrase.bar, 4);
  assert.deepEqual(r.inst.phrase.notes.map((n) => Math.round(n.beat)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(r.inst.mode, 'play');
  assert.deepEqual([r.inst.state.time, r.inst.state.pickup], ['4/4', 0]);
  r.inst.panic();
  assert.deepEqual(silent(r, 0.001), []);
});

// ---- controller -------------------------------------------------------------

test('the MiniLab map points at things that exist', () => {
  for (const t of Object.values(defaultMap())) {
    if (t.startsWith('param:')) assert.ok(PARAMS[t.slice(6)], t);
    else assert.ok(t === 'vibrato' || ACTIONS[t], t);
  }
  assert.equal(PADS.length, 16);
});

test('keys, pads and knobs arrive from MIDI', () => {
  const r = rig();
  const m = new Midi(r.inst);
  m.receive([0x90, 36 + 24, 100]);
  assert.equal(r.tape.at(r.clock.t, 'tune')[0].note, LOWEST + 24);
  const was = r.inst.chord.symbol;
  m.receive([0x99, 36, 100]); m.receive([0x89, 36, 0]);
  assert.notEqual(r.inst.chord.symbol, was);
  m.receive([0xb0, 74, 127]);
  assert.equal(r.inst.state.adventure, 1);
  m.receive([0x90, 60, 0]); // note-on with no velocity is a note-off
  assert.equal(r.tape.at(r.clock.t, 'tune').length, 0);
  m.learn('fresh');
  m.receive([0x99, 47, 100]);
  assert.equal(m.map['note:10:47'], 'fresh');
  assert.ok(!Object.entries(m.map).some(([k, t]) => t === 'fresh' && k !== 'note:10:47'));
  m.findLowest();
  m.receive([0x90, 41, 90]);
  assert.ok(r.tape.at(r.clock.t, 'tune').some((n) => n.note === LOWEST));
});

test('MIDI out: every note sent is ended, even when called off before it starts', () => {
  const r = rig();
  const m = new Midi(r.inst);
  const sent = [];
  m.output = { send: (d, t) => sent.push({ d: [...d], t }) };
  r.inst.addSink(m);
  const t = TUNES[0];
  r.inst.load(t.phrase, { settings: { ...t.key, time: '3/4', style: 'jazz' } });
  r.inst.play();
  r.run(3.3);
  r.inst.action('another');
  r.run(0.7);
  r.inst.stop();
  const ons = sent.filter((s) => (s.d[0] & 0xf0) === 0x90);
  assert.ok(ons.length > 10);
  for (const on of ons) {
    assert.ok(sent.some((s) => s.d[0] === on.d[0] - 0x10 && s.d[1] === on.d[1] && s.t > on.t), `note ${on.d[1]} ends`);
  }
});
