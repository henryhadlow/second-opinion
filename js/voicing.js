// Turning chords into notes: smooth from one to the next, and clear of the tune.

import { mod } from './theory.js';

export const LOW = 45; // chords stay at or above A2, and leave the depths to the bass
export const HIGH = 67;

// Which notes a pianist would put down with a bass player there.
export function shell(chord) {
  let t = [...chord.intervals];
  if (t.length >= 4) t = t.filter((i) => i !== 0);
  if (t.length >= 4) t = t.filter((i) => i !== 7);
  if (t.length > 4) t = [...t.slice(0, 2), ...t.slice(-2)];
  return [...new Set(t.map((i) => mod(chord.root + i, 12)))];
}

// The stretch of keyboard the chord may use under (or, for a very low tune, over) the melody.
export function room(melody) {
  if (melody === null || melody === undefined) return [LOW, 64];
  if (melody < 57) return [melody + 3, melody + 19];
  return [LOW, Math.min(HIGH, melody - 2)];
}

function arrangements(pcs, lo, hi) {
  const out = [];
  for (let r = 0; r < pcs.length; r++) {
    for (let base = lo + mod(pcs[r] - lo, 12); base <= hi; base += 12) {
      const close = [base];
      for (let k = 1; k < pcs.length; k++) {
        const from = close[k - 1];
        close.push(from + (mod(pcs[(r + k) % pcs.length] - from, 12) || 12));
      }
      out.push(close);
      if (close.length >= 3) {
        const open = [...close];
        open[open.length - 2] -= 12; // drop the second voice from the top
        out.push(open.sort((a, b) => a - b));
      }
    }
  }
  return out.filter((v) => v[0] >= lo && v[v.length - 1] <= hi);
}

const nearest = (n, set) => Math.min(...set.map((m) => Math.abs(m - n)));

export function voiceChord(chord, { prev = [], melody = null } = {}) {
  const [lo, hi] = room(melody);
  let pcs = shell(chord).sort((a, b) => a - b);
  let options = arrangements(pcs, lo, hi);
  // Tight for space: let go of notes until it fits, keeping third and seventh to the last.
  while (!options.length && pcs.length > 1) {
    const guide = chord.intervals.filter((i) => [3, 4, 5, 10, 11].includes(i)).map((i) => mod(chord.root + i, 12));
    const spare = pcs.find((pc) => !guide.includes(pc)) ?? pcs[pcs.length - 1];
    pcs = pcs.filter((pc) => pc !== spare);
    options = arrangements(pcs, lo, hi);
  }
  if (!options.length) return [];
  const centre = melody !== null && melody < 57 ? (lo + hi) / 2 : Math.min(58, hi - 4);
  const score = (v) => {
    let s = Math.abs(v.reduce((a, b) => a + b, 0) / v.length - centre) * 0.4;
    if (prev.length) {
      for (const n of v) s += nearest(n, prev) * 0.8;
      for (const p of prev) s += nearest(p, v) * 0.5;
    }
    for (let i = 1; i < v.length; i++) {
      const gap = v[i] - v[i - 1];
      if (gap === 1) s += i === v.length - 1 ? 4 : 1.5;
      if (gap < 4 && v[i - 1] < 50) s += 3; // mud
      if (gap > 12) s += 3;
    }
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (v[j] - v[i] === 13) s += 3;
    return s;
  };
  return options.reduce((best, v) => (best && best.s <= score(v) ? best : { v, s: score(v) }), null).v;
}

// Bass: the octave of this note nearest the last one, between E1 and G2.
export function bassNote(pc, prev = null) {
  const lo = 28 + mod(pc - 28, 12);
  if (prev === null) return lo;
  const hi = lo + 12;
  return hi <= 43 && Math.abs(hi - prev) < Math.abs(lo - prev) ? hi : lo;
}
