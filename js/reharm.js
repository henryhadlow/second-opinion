// The second opinion itself: which chord goes under this note, or under this
// whole tune. Pure functions, no browser APIs. Lower cost is better throughout.

import { mod, clamp, palette, FAMILIES, TYPES, makeChord, noteName, keyName, MAJOR_SCALE, MINOR_SCALE } from './theory.js';

export const ZONES = ['Hymn book', 'Parlour songs', 'Show tunes', 'Supper club', 'Late-night jazz'];
export const zoneOf = (x) => Math.min(4, Math.floor(clamp(x, 0, 1) * 5));

// Small seeded generator, so a version can be planned again and come out the same.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- does this note sit on this chord? -------------------------------------

const DOMINANT = new Set(['7', '9', '13', '7b9', '7#9', '7b13', '7b9b13', '9#11', '13#11']);

// 0 is a perfect fit, about 1 is a gentle colour, 2.5 and up is a clash.
export function fit(root, type, pc, x = 0.5) {
  const iv = mod(pc - root, 12);
  const tones = TYPES[type].map((i) => i % 12);
  const below = mod(iv - 1, 12); // a chord tone here would grind against the tune
  if (tones.includes(iv)) {
    let cost;
    if (iv === 3 || iv === 4) cost = 0;
    else if (iv === 7 || iv === 0) cost = 0.05 + 0.35 * x; // solid, but dull late at night
    else if (iv === 10 || iv === 11) cost = 0.25 - 0.3 * x;
    else cost = 0.35 - 0.55 * x; // ninths, elevenths, thirteenths
    if (iv === 3 && tones.includes(4)) cost = 0.5 - 0.5 * x; // sharp ninth
    if (iv === 0 && tones.includes(11)) cost += 1.4; // tune on the root, major seventh rubbing under it
    else if (iv !== 0 && tones.includes(below)) cost += 0.6;
    return cost;
  }
  if (tones.includes(below)) return 3.4;
  if (tones.includes(mod(iv + 1, 12))) return DOMINANT.has(type) ? 2.6 : 2.2;
  // Not in the chord, but a whole tone clear of everything in it.
  if (iv === 2 || iv === 9) return 1.15 - 0.5 * x;
  if (iv === 6 && DOMINANT.has(type)) return 1.6 - 0.6 * x;
  return 1.7;
}

// notes: [{ pc, w }]. The average, plus extra for the worst note that matters.
export function fitNotes(root, type, notes, x) {
  if (!notes.length) return 0;
  let sum = 0; let total = 0; let worst = 0;
  const top = Math.max(...notes.map((n) => n.w));
  for (const n of notes) {
    const f = fit(root, type, n.pc, x);
    sum += f * n.w;
    total += n.w;
    if (n.w > top * 0.45) worst = Math.max(worst, f);
  }
  return sum / total + 0.45 * worst;
}

const typeCost = ([, lo, hi], x) => (x < lo ? 0.6 + (lo - x) * 8 : x > hi ? (x - hi) * 5 : 0);

// The best dress for this chord under these notes.
function bestType(entry, notes, x, key, jitter = () => 0, banned = null) {
  let best = null;
  const root = mod(key.tonic + entry.r, 12);
  for (const row of FAMILIES[entry.fam]) {
    if (banned?.has(`${entry.id}:${row[0]}`)) continue;
    const f = fitNotes(root, row[0], notes, x);
    const cost = 2.2 * f + typeCost(row, x) + jitter() * 0.35;
    if (!best || cost < best.cost) best = { type: row[0], cost, fit: f };
  }
  return best;
}

// How far the chord is from the knob: too daring, or too plain.
export function reachCost(entry, x) {
  if (entry.at > x) return (entry.at - x) * 7;
  const stale = Math.max(0, x - entry.at - 0.45) * 1.5;
  return stale - 0.6 * x * entry.at;
}
const REACH = 0.12; // chords this far beyond the knob may still turn up

// ---- does this chord follow that one? --------------------------------------

const JOB_MOVES = {
  T: { T: 0.25, S: -0.2, D: 0, A: -0.1, B: 0, X: 0.1 },
  S: { T: 0.1, S: 0.3, D: -0.6, A: -0.1, B: -0.1, X: -0.1 },
  D: { T: -0.8, S: 0.8, D: 0.4, A: 0.3, B: 0.6, X: 0.3 },
  A: { T: 0.3, S: 0.3, D: 0.3, A: 0.2, B: 0.6, X: 0.4 },
  B: { T: -0.2, S: 0.3, D: -0.4, A: 0.3, B: 0, X: 0 },
  X: { T: 0.2, S: 0.2, D: 0.2, A: 0.4, B: 0.4, X: 0.4 },
};

export function moveCost(prev, next, x) {
  if (!prev) return next.fn === 'T' && next.r === 0 ? -0.7 : next.fn === 'T' || next.fn === 'S' ? 0.2 : 0.7;
  if (prev === next || prev.id === next.id) return 0.9;
  let cost = JOB_MOVES[prev.fn][next.fn];
  if (prev.to !== null) {
    if (next.r === prev.to) cost = Math.min(cost, 0) - 1 - 0.3 * x; // it goes where it was pointing
    else if (next.to === prev.to) cost += 0.1; // same destination, new route
    else if (mod(next.r - prev.to, 12) === 9 && prev.fn === 'D') cost += 0.5; // the interrupted cadence
    else cost += 1 - 0.35 * x;
  }
  const step = mod(next.r - prev.r, 12);
  if (step === 5) cost -= 0.4; // falling fifths
  else if (step === 11) cost -= 0.45 * x; // sliding down a semitone
  else if (step === 0) cost += 0.5;
  else if (step === 6) cost += 0.4;
  // A ii chord that prepares its dominant.
  if (next.to !== null && mod(prev.r - next.to, 12) === 2 && (prev.fam === 'min' || prev.fam === 'hdim')) cost -= 0.5;
  // Smooth bass lines are half the charm of inversions.
  const bassStep = mod(next.r + next.bass - prev.r - prev.bass, 12);
  if (prev.bass || next.bass) cost += bassStep === 1 || bassStep === 2 || bassStep === 10 || bassStep === 11 ? -0.35 : 0.5;
  return cost;
}

// ---- one note at a time -----------------------------------------------------

// Every chord on offer, best first.
//   ctx: { key, x, notes, prev (chord), next (chord), first, seed, used }
//     used  Map of chord id to how often it has lately been given for this
//           same turn of the tune; those are marked down so a repeat differs
//     wide  look at the whole palette, whatever the knob says
//     banned  Set of "id" or "id:type" not to offer
export function rank(ctx) {
  const { key, x, notes, prev = null, next = null, seed = 1, used = null, wide = false, banned = null } = ctx;
  const rand = rng(seed);
  const out = [];
  for (const entry of palette(key.minor)) {
    const r1 = rand();
    if (banned?.has(entry.id)) continue;
    if (!wide && entry.at > x + REACH) continue;
    const t = bestType(entry, notes, x, key, rand, banned);
    if (!t) continue;
    let cost = t.cost + (wide ? 0.35 : 1) * reachCost(entry, x) + moveCost(prev?.entry ?? null, entry, x);
    if (next) cost += 0.8 * moveCost(entry, next.entry, x);
    cost += r1 * (0.15 + 0.7 * x);
    if (used?.has(entry.id)) cost += used.get(entry.id) * (0.7 + 0.8 * x);
    out.push({ entry, type: t.type, fit: t.fit, cost, chord: makeChord(entry, t.type, key) });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

const FITS = 1.9; // a chord offered by hand has to sit at least this well

// Up to `count` other chords worth hearing, never the one that is sounding.
export function runnersUp(ctx, current, count = 4) {
  const seen = new Set([current?.symbol]);
  const roots = new Set([current?.root]);
  const out = [];
  // Real alternatives first: a different root each time, then anything else.
  for (const [wide, same] of [[false, false], [true, false], [true, true]]) {
    for (const o of rank({ ...ctx, wide, used: null })) {
      if (out.length >= count) return out;
      if (o.fit > FITS || seen.has(o.chord.symbol) || o.entry.id === current?.id) continue;
      if (!same && roots.has(o.chord.root)) continue;
      roots.add(o.chord.root);
      seen.add(o.chord.symbol);
      out.push(o.chord);
    }
  }
  return out;
}

// "No, try another". `tried` remembers what has been offered for this note and
// is added to here. New chords first, then chords from beyond the knob, then
// old ones in new clothes; only when all of those are spent does it start again.
export function another(ctx, current, tried) {
  const note = (c) => tried.add(c.id).add(c.uid).add(`=${c.symbol}`);
  note(current);
  const ids = new Set([...tried].filter((k) => !/[:=]/.test(k)));
  // "No" to a chord is mostly "no" to its root, so new dressing on it waits its turn.
  const pick = (opts) => rank({ ...ctx, used: null, ...opts })
    .filter((o) => o.fit <= FITS && o.chord.symbol !== current.symbol && !tried.has(`=${o.chord.symbol}`))
    .map((o) => ({ chord: o.chord, cost: o.cost + (o.chord.root === current.root ? 5 : 0) }))
    .sort((a, b) => a.cost - b.cost)[0]?.chord;
  let next = pick({ banned: ids }) ?? pick({ banned: ids, wide: true })
    ?? pick({ banned: new Set([...tried].filter((k) => k.includes(':'))), wide: true });
  if (!next) {
    tried.clear();
    note(current);
    next = pick({ banned: new Set([current.id]), wide: true }) ?? current;
  }
  note(next);
  return next;
}

// ---- a whole tune ------------------------------------------------------------

export const PACES = ['slow', 'medium', 'quick'];

// Where in the bar the chord may change.
export function changePoints(barBeats, pace) {
  if (pace === 'slow') return [0];
  if (pace === 'quick') return Array.from({ length: barBeats }, (_, i) => i);
  return [0, 2];
}

// Cut the tune into the stretches that each get one chord.
//   phrase: { notes: [{ note, beat, dur, vel }], length, bar, pickup }
// Pickup notes sit at the very end of the loop, before its next first beat.
export function segments(phrase, pace) {
  const { length, bar } = phrase;
  const points = changePoints(bar, pace);
  const out = [];
  for (let b = 0; b < length; b += bar) for (const p of points) out.push({ beat: b + p, dur: 0, notes: [], strong: p === 0, onset: false });
  out.forEach((s, i) => { s.dur = (out[i + 1]?.beat ?? length) - s.beat; });
  for (const n of phrase.notes) {
    // Judge the note by the nearest half beat or triplet, not by the finger.
    const start = snap(n.beat);
    for (const wrap of [0, length]) {
      for (const s of out) {
        const from = Math.max(start - wrap, s.beat);
        const to = Math.min(start - wrap + Math.max(0.25, n.dur), s.beat + s.dur);
        if (to - from < 0.12) continue;
        const at = from - s.beat;
        const lead = at < 0.1 ? 1.6 : Number.isInteger(+at.toFixed(2)) ? 1 : 0.55;
        const own = start - wrap >= s.beat - 0.01;
        s.notes.push({ pc: mod(n.note, 12), note: n.note, w: Math.min(2, to - from) * lead * (own ? 1 : 0.7) });
        if (own) s.onset = true;
      }
    }
  }
  return out;
}
const snap = (b) => {
  const half = Math.round(b * 4) / 4;
  const trip = Math.round(b * 3) / 3;
  return Math.abs(trip - b) + 0.04 < Math.abs(half - b) ? trip : half;
};

// Harmonise the whole phrase at once: every route through the chords is
// weighed, and the ending is made to land.
//   opts: { key, x, pace, seed, history: [plan, ...] }
// Returns [{ beat, dur, chord, notes }], one per stretch where the chord holds.
export function planPhrase(phrase, { key, x, pace = 'medium', seed = 1, history = [] }) {
  const segs = segments(phrase, pace);
  let plan = null;
  // Lean harder against what has been heard until something really is different.
  for (let push = 1; push < 9; push++) {
    plan = route(phrase, segs, { key, x, seed: seed + push * 7919, history, push });
    if (!history.length || difference(plan, history[history.length - 1]) >= 0.25) break;
  }
  return plan;
}

function route(phrase, segs, { key, x, seed, history, push }) {
  const rand = rng(seed);
  const entries = palette(key.minor).filter((e) => e.at <= x + REACH);
  const S = segs.length;
  const pickupFrom = phrase.pickup ? phrase.length - phrase.pickup - 0.05 : phrase.length;

  // The landing: where the last note of the tune proper falls.
  const proper = phrase.notes.filter((n) => n.beat < pickupFrom);
  const last = proper.reduce((a, b) => (!a || b.beat >= a.beat ? b : a), null);
  let goal = S - 1;
  if (last) for (let i = 0; i < S; i++) if (segs[i].beat <= snap(last.beat) + 0.01) goal = i;
  const lastDeg = last ? mod(last.note - key.tonic, 12) : 0;
  const open = lastDeg === 2 || lastDeg === 11 ; // stops on a question
  const goalRoot = open ? 7 : 0;

  const recent = history.slice(-4);
  const heard = (i) => {
    const m = new Map();
    recent.forEach((plan, age) => {
      const c = chordAt(plan, segs[i].beat);
      if (c) m.set(c.id, (m.get(c.id) || 0) + (age === recent.length - 1 ? 1 : 0.5));
    });
    return m;
  };

  const local = segs.map((s, i) => {
    const used = heard(i);
    return entries.map((entry) => {
      const t = bestType(entry, s.notes, x, key, rand);
      let cost = t.cost + reachCost(entry, x) + rand() * (0.2 + 0.65 * x);
      if (i !== goal) cost += (used.get(entry.id) || 0) * (0.3 + 0.35 * x) * push;
      if (i === goal) {
        const lands = entry.r === goalRoot && !entry.bass && (open ? entry.id === 'V' : entry.fn === 'T' && entry.r === 0);
        cost += lands ? -4 : 4;
        if (lands) cost -= reachCost(entry, x);
      }
      if (i > goal && !(s.onset && s.beat + s.dur > pickupFrom)) cost += entry.r === goalRoot ? -1 : 2.5; // let the ending ring
      if (i > goal && s.beat + s.dur > pickupFrom && s.onset && entry.to === 0) cost -= 1.3; // lead round again
      if (i === 0) cost += moveCost(null, entry, x) * (3.4 - 2.6 * x) + (entry.bass ? 1 : 0);
      // Each four-bar line likes to set off from home, less so late at night.
      else if (s.strong && s.beat % (4 * phrase.bar) === 0 && entry.fn === 'T' && !entry.bass) cost -= 0.7 - 0.3 * x;
      // Halfway through a longer tune, breathe on the dominant.
      if (phrase.length >= 8 * phrase.bar && Math.abs(s.beat + s.dur - phrase.length / 2) < 0.1 && entry.to === 0) cost -= 0.7;
      return { entry, type: t.type, fit: t.fit, cost };
    });
  });

  const weak = (phrase.bar === 3 ? 0.4 : 0.1) + 0.55 * (1 - x); // changing mid-bar takes a reason
  const hold = (i) => (segs[i].strong ? 0.45 + 0.75 * x : 0.1 + 0.5 * x);
  const cost = [local[0].map((c) => c.cost)];
  const back = [[]];
  for (let i = 1; i < S; i++) {
    cost.push([]); back.push([]);
    for (let j = 0; j < entries.length; j++) {
      let best = Infinity; let from = 0;
      for (let k = 0; k < entries.length; k++) {
        let c = cost[i - 1][k];
        if (j === k) c += i > goal ? -0.3 : hold(i) + (i === goal ? 1.6 : 0);
        else {
          c += moveCost(entries[k], entries[j], x) + (segs[i].strong ? 0 : weak);
          if (i === goal) c += approach(entries[k], entries[j], x);
        }
        if (c < best) { best = c; from = k; }
      }
      cost[i][j] = best + local[i][j].cost;
      back[i][j] = from;
    }
  }
  let j = cost[S - 1].indexOf(Math.min(...cost[S - 1]));
  const picks = [];
  for (let i = S - 1; i >= 0; i--) { picks[i] = local[i][j]; if (i) j = back[i][j]; }

  // Join up stretches that stayed on one chord, dressed to suit all their notes.
  const plan = [];
  picks.forEach((p, i) => {
    const s = segs[i];
    const top = plan[plan.length - 1];
    if (top && top.entry.id === p.entry.id) { top.dur += s.dur; top.notes.push(...s.notes); } else plan.push({ beat: s.beat, dur: s.dur, entry: p.entry, notes: [...s.notes] });
  });
  return plan.map(({ beat, dur, entry, notes }) => ({
    beat, dur, notes, chord: makeChord(entry, bestType(entry, notes, x, key, rand).type, key),
  }));
}

// Extra reward for a proper cadence into the last chord.
function approach(from, to, x) {
  if (to.r === 7) return from.to === 7 || from.fn === 'S' ? -1.2 : 0.4;
  if (from.to === 0 && from.fn === 'D') return -1.8 + 0.8 * x;
  if (from.to === 0) return -1.6; // tritone substitute, back door
  if (from.r === 5) return -0.3;
  return 1;
}

export function chordAt(plan, beat) {
  let hit = null;
  for (const s of plan) if (s.beat <= beat + 1e-6) hit = s.chord;
  return hit;
}

// The share of the tune (by time) that has a different chord under it.
export function difference(a, b) {
  const end = Math.max(...a.map((s) => s.beat + s.dur));
  let changed = 0;
  for (let t = 0; t < end; t += 0.5) if (chordAt(a, t)?.id !== chordAt(b, t)?.id) changed += 0.5;
  return changed / end;
}

// What a stretch of the plan needs to know to offer alternatives.
export function segmentContext(plan, i, { key, x, seed = 1 }) {
  return { key, x, seed, notes: plan[i].notes, prev: plan[i - 1]?.chord ?? null, next: plan[i + 1]?.chord ?? null };
}

// ---- why? ---------------------------------------------------------------------

const ROLES = ['root', 'flat ninth', 'ninth', 'third', 'third', 'fourth', 'sharp eleventh', 'fifth', 'flat thirteenth', 'thirteenth', 'seventh', 'seventh'];

export function roleOf(chord, pc) {
  const iv = mod(pc - chord.root, 12);
  const minorThird = chord.intervals.includes(3);
  if (iv === 3 && !minorThird) return 'sharp ninth';
  if (iv === 6 && minorThird) return 'flat fifth';
  if (iv === 9) return chord.type === 'dim7' ? 'top note' : chord.intervals.includes(10) ? 'thirteenth' : 'sixth';
  if (iv === 5 && minorThird) return 'eleventh';
  return ROLES[iv];
}

// A few plain words on why this chord is here.
export function explain(chord, { note = null, prev = null, next = null, cadence = false } = {}) {
  const { key, entry } = chord;
  const out = [];
  if (note !== null) out.push(`Your ${noteName(note, chord.flats)} is its ${roleOf(chord, note)}.`);
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  if (cadence && entry.r === 0) out.push('The tune has landed, so this is home.');
  else if (prev && prev.entry.to === entry.r && prev.id !== chord.id) out.push(`${prev.symbol} was leading here.`);
  else if (next && entry.to === next.entry.r) out.push(`${cap(entry.idea)}, and ${next.symbol} comes next.`);
  else out.push(`${cap(entry.idea)}.`);
  if (entry.id === 'I' || entry.id === 'i') if (out[out.length - 1] === 'Home.') out[out.length - 1] = `Home, in ${keyName(key)}.`;
  return out.join(' ');
}

// ---- which key is this in? ------------------------------------------------------

const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12; const mb = b.reduce((s, v) => s + v, 0) / 12;
  let top = 0; let da = 0; let db = 0;
  for (let i = 0; i < 12; i++) { top += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? top / Math.sqrt(da * db) : 0;
}

// Krumhansl and Kessler's key profiles, plus weight for where the tune ends
// and against notes outside the scale. notes: [{ note, dur }], in order.
// Returns { tonic, minor, sure } with sure the lead over the next best key.
export function findKey(notes, { ended = true } = {}) {
  if (notes.length < 4) return null;
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[mod(n.note, 12)] += clamp(n.dur, 0.2, 4);
  const total = hist.reduce((s, v) => s + v, 0);
  const lastPc = mod(notes[notes.length - 1].note, 12);
  const scores = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const profile = minor ? KK_MINOR : KK_MAJOR;
      let s = correlate(hist, hist.map((_, pc) => profile[mod(pc - tonic, 12)]));
      const scale = minor ? [...MINOR_SCALE, 11] : MAJOR_SCALE;
      hist.forEach((v, pc) => { if (!scale.includes(mod(pc - tonic, 12))) s -= (v / total) * 1.6; });
      if (ended && lastPc === tonic) s += 0.18;
      scores.push({ tonic, minor, s });
    }
  }
  scores.sort((a, b) => b.s - a.s);
  return { tonic: scores[0].tonic, minor: scores[0].minor, sure: scores[0].s - scores[1].s };
}

// ---- tempo from the playing ---------------------------------------------------

// The tempo that best puts these onsets (seconds) on a half-beat grid, not far
// from `near`. Used when a tune is recorded without the brushes to follow.
export function findTempo(onsets, near) {
  if (onsets.length < 5) return near;
  const gaps = onsets.slice(1).map((t, i) => t - onsets[i]).filter((g) => g > 0.08 && g < 4);
  if (gaps.length < 4) return near;
  let best = near; let bestCost = Infinity;
  for (let bpm = Math.max(45, near * 0.62); bpm <= Math.min(190, near * 1.6); bpm += 0.5) {
    let c = 0;
    for (const g of gaps) {
      const beats = (g * bpm) / 60;
      const half = Math.max(0.5, Math.round(beats * 2) / 2);
      c += Math.min(0.25, Math.abs(beats - half)) / 0.25 + (Number.isInteger(half) ? 0 : 0.12);
    }
    c = c / gaps.length + 0.25 * Math.abs(Math.log2(bpm / near));
    if (c < bestCost) { bestCost = c; best = bpm; }
  }
  return Math.round(best);
}
