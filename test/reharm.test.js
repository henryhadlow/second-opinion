import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNES } from '../js/tunes.js';
import { palette, FAMILIES, TYPES, makeChord, reviveChord, mod } from '../js/theory.js';
import { fit, rank, another, runnersUp, planPhrase, difference, segments, changePoints, explain, findKey, findTempo, chordAt, PACES } from '../js/reharm.js';
import { voiceChord, bassNote, room } from '../js/voicing.js';

const C = { tonic: 0, minor: false };
const Am = { tonic: 9, minor: true };
const KNOB = [0, 0.25, 0.5, 0.75, 1];
const plans = (x, n = 6) => TUNES.flatMap((t) => Array.from({ length: n }, (_, seed) => ({ t, plan: planPhrase(t.phrase, { key: t.key, x, seed }) })));

test('every chord in the palette can be built, saved and revived', () => {
  for (const key of [C, Am]) {
    const ids = palette(key.minor).map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const e of palette(key.minor)) for (const [type] of FAMILIES[e.fam]) {
      assert.ok(TYPES[type], type);
      const c = makeChord(e, type, key);
      assert.equal(reviveChord(c.uid, key).symbol, c.symbol);
    }
  }
  assert.equal(reviveChord('nonsense:maj', C), null);
});

test('fit: chord tones suit, avoid notes clash', () => {
  assert.ok(fit(0, 'maj', 4) < 0.5);
  assert.ok(fit(0, 'maj', 5) > 2.5, 'F over C major');
  assert.ok(fit(0, 'maj7', 0) > fit(0, '6', 0) + 1, 'the root over a major seventh');
  assert.ok(fit(7, '7', 0) > 2.5, 'C over G7');
  assert.ok(fit(7, '7sus4', 0) < 0.6, 'C over G7sus4');
});

test('hymn book keeps to plain chords in the key', () => {
  const ok = new Set(['I', 'IV', 'V', 'I⁶', 'V⁶', 'vi', 'ii', 'i', 'iv', 'i⁶', '♭VI', '♭III', '♭VII']);
  let main = 0; let all = 0;
  for (const { plan } of plans(0)) for (const s of plan) {
    assert.ok(ok.has(s.chord.id), s.chord.id);
    assert.ok(['maj', 'm', '7'].includes(s.chord.type), s.chord.symbol);
    all += s.dur;
    if (['T', 'S', 'D'].includes(s.chord.fn) && [0, 5, 7].includes(s.chord.entry.r)) main += s.dur;
  }
  assert.ok(main / all > 0.65, `I, IV and V are most of it (${(main / all).toFixed(2)})`);
});

test('the knob changes the harmony, not only the extensions', () => {
  const outside = (x) => {
    let n = 0; let all = 0;
    for (const { plan } of plans(x)) for (const s of plan) { all += s.dur; if ('ABX'.includes(s.chord.fn)) n += s.dur; }
    return n / all;
  };
  const shares = KNOB.map(outside);
  assert.equal(shares[0], 0);
  assert.ok(shares[2] > 0.1 && shares[4] > shares[1] + 0.2, shares.map((v) => v.toFixed(2)).join(' '));
  const ids = new Set(plans(1).flatMap(({ plan }) => plan.map((s) => s.chord.id)));
  assert.ok(ids.has('♭II7') || ids.has('♭VI7') || ids.has('♯IV7'), 'tritone substitutes turn up');
});

test('planned chords fit the tune at every setting', () => {
  for (const x of KNOB) for (const pace of PACES) for (const t of TUNES) {
    const plan = planPhrase(t.phrase, { key: t.key, x, pace, seed: 5 });
    let bad = 0; let all = 0;
    for (const s of plan) for (const n of s.notes) {
      all += n.w;
      if (fit(s.chord.root, s.chord.type, n.pc, x) >= 2) bad += n.w;
    }
    assert.ok(bad / all < (pace === 'slow' ? 0.25 : 0.12), `${t.name} at ${x}, ${pace}: ${(bad / all).toFixed(2)} clashes`);
  }
});

test('every phrase ends with a cadence onto the home chord', () => {
  for (const x of KNOB) {
    let proper = 0; let all = 0;
    for (const { t, plan } of plans(x)) {
      const last = t.phrase.notes.filter((n) => n.beat < t.phrase.length - t.phrase.pickup - 0.05).pop();
      const i = plan.findIndex((s) => s.beat <= last.beat + 0.01 && last.beat < s.beat + s.dur - 0.01);
      assert.equal(plan[i].chord.entry.r, 0, `${t.name} at ${x} lands on ${plan[i].chord.symbol}`);
      assert.equal(plan[i].chord.fn, 'T');
      all++;
      if (plan[i - 1].chord.entry.to === 0) proper++;
    }
    assert.ok(proper / all > 0.7, `${proper} of ${all} by a dominant or its stand-in, at ${x}`);
  }
});

test('a plan covers the tune with no gaps and no repeats', () => {
  for (const { t, plan } of plans(0.6)) {
    let at = 0;
    plan.forEach((s, i) => {
      assert.equal(s.beat, at);
      at += s.dur;
      if (i) assert.notEqual(plan[i - 1].chord.id, s.chord.id);
    });
    assert.equal(at, t.phrase.length);
  }
});

test('playing the same tune again reharmonises it', () => {
  for (const x of KNOB) for (const t of TUNES) {
    const history = [];
    for (let i = 0; i < 6; i++) {
      const plan = planPhrase(t.phrase, { key: t.key, x, seed: i, history });
      if (history.length) assert.ok(difference(plan, history.at(-1)) > 0.12, `${t.name} at ${x}, pass ${i}`);
      history.push(plan);
    }
  }
  const t = TUNES[0];
  const again = () => planPhrase(t.phrase, { key: t.key, x: 0.6, seed: 9 }).map((s) => s.chord.uid).join();
  assert.equal(again(), again(), 'the same seed gives the same version');
});

test('"No, try another" keeps finding new chords that fit, for every note', () => {
  for (const key of [C, Am]) for (const x of [0, 0.5, 1]) for (let pc = 0; pc < 12; pc++) {
    const ctx = { key, x, notes: [{ pc, w: 1 }], prev: null, seed: 3 };
    let chord = rank(ctx)[0].chord;
    const seen = new Set([chord.symbol]);
    const tried = new Set();
    for (let i = 0; i < 8; i++) {
      const next = another({ ...ctx, seed: i }, chord, tried);
      assert.ok(!seen.has(next.symbol), `${next.symbol} came up twice for ${pc} at ${x}`);
      assert.ok(fit(next.root, next.type, pc, x) < 1.6, `${next.symbol} under ${pc}`);
      seen.add(next.symbol);
      chord = next;
    }
    for (let i = 0; i < 80; i++) { // and it never sticks, however long you go on
      const next = another({ ...ctx, seed: i }, chord, tried);
      assert.notEqual(next.symbol, chord.symbol);
      chord = next;
    }
  }
});

test('runners-up are different from the chord and from each other', () => {
  for (const x of KNOB) {
    const ctx = { key: C, x, notes: [{ pc: 4, w: 1 }], seed: 2 };
    const first = rank(ctx)[0].chord;
    const up = runnersUp(ctx, first);
    assert.equal(up.length, 4);
    assert.equal(new Set([first, ...up].map((c) => c.symbol)).size, 5);
  }
});

test('segments follow the bar, and pickups fall at the end', () => {
  assert.deepEqual(changePoints(3, 'medium'), [0, 2]);
  const grace = TUNES[0].phrase;
  const segs = segments(grace, 'medium');
  assert.equal(segs.length, 32);
  assert.ok(segs.at(-1).notes.some((n) => n.note === 62), 'the pickup D');
  assert.equal(segs[0].notes[0].note, 67);
});

test('reasons are short and mention the note', () => {
  const chord = rank({ key: C, x: 0.5, notes: [{ pc: 4, w: 1 }], seed: 1 })[0].chord;
  const why = explain(chord, { note: 64 });
  assert.match(why, /^Your E is its /);
  assert.ok(why.length < 110, why);
});

test('the key can be worked out from the tune', () => {
  for (const t of TUNES) {
    const { length, pickup } = t.phrase;
    for (let up = 0; up < 12; up++) {
      const notes = t.phrase.notes.filter((n) => n.beat < length - pickup - 0.05).map((n) => ({ ...n, note: n.note + up }));
      const k = findKey(notes);
      assert.deepEqual([k.tonic, k.minor], [(t.key.tonic + up) % 12, t.key.minor], `${t.name} up ${up}`);
    }
  }
  assert.equal(findKey([{ note: 60, dur: 1 }]), null);
});

test('the tempo can be taken from the playing', () => {
  for (const bpm of [70, 96, 120]) {
    let t = 3;
    const onsets = [1, 1, 0.5, 0.5, 1, 2, 1, 1, 0.5, 0.5, 2, 1].map((b, i) => { const at = t; t += (b * 60) / bpm + (i % 2 ? 0.012 : -0.012); return at; });
    assert.ok(Math.abs(findTempo(onsets, 88) - bpm) <= 3, `${findTempo(onsets, 88)} for ${bpm}`);
  }
  assert.equal(findTempo([0, 1], 88), 88);
});

test('voicings stay under the tune, move smoothly and keep the third', () => {
  let moved = 0; let count = 0;
  for (const x of KNOB) for (const { plan } of plans(x, 2)) {
    let prev = [];
    for (const s of plan) {
      const melody = s.notes.length ? Math.min(...s.notes.map((n) => n.note)) : null;
      const v = voiceChord(s.chord, { prev, melody });
      assert.ok(v.length >= 2, `${s.chord.symbol} under ${melody}`);
      if (melody >= 57) assert.ok(v.at(-1) < melody - 1, `${v} under ${melody}`);
      const third = s.chord.intervals.find((i) => i >= 3 && i <= 5);
      assert.ok(v.some((n) => mod(n - s.chord.root, 12) === third), `${s.chord.symbol} has its third`);
      if (prev.length) { moved += v.reduce((a, n) => a + Math.min(...prev.map((p) => Math.abs(p - n))), 0) / v.length; count++; }
      prev = v;
    }
  }
  assert.ok(moved / count < 2.6, `average move ${(moved / count).toFixed(2)} semitones`);
});

test('a very low tune gets its chords above it, and the bass stays low', () => {
  const chord = rank({ key: C, x: 0.5, notes: [{ pc: 0, w: 1 }], seed: 1 })[0].chord;
  assert.ok(voiceChord(chord, { melody: 48 })[0] > 50);
  assert.ok(room(72)[1] < 72);
  for (let pc = 0; pc < 12; pc++) for (const prev of [null, 30, 42]) {
    const b = bassNote(pc, prev);
    assert.ok(b >= 28 && b <= 43 && b % 12 === pc);
  }
  assert.equal(chordAt([], 0), null);
});
