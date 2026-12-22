// Notes, chord types and the palette of chords the instrument can choose from.
// Pure data and functions, no browser APIs. Chord names and the note-naming
// rules started life in Notia's harmony.js.

export const mod = (n, m) => ((n % m) + m) % m;
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const TONIC_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const MINOR_TONIC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

const FLAT_MAJOR = new Set([1, 3, 5, 8, 10]);
const FLAT_MINOR = new Set([0, 2, 3, 5, 7, 10]);
export const prefersFlats = (key) => (key.minor ? FLAT_MINOR : FLAT_MAJOR).has(key.tonic);
export const noteName = (pc, flats = true) => (flats ? FLAT_NAMES : SHARP_NAMES)[mod(pc, 12)];
export const keyName = (key) => `${(key.minor ? MINOR_TONIC_NAMES : TONIC_NAMES)[key.tonic]} ${key.minor ? 'minor' : 'major'}`;

export const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
export const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

// Semitones above the root, in stacking order.
export const TYPES = {
  'maj': [0, 4, 7],
  '6': [0, 4, 7, 9],
  'add9': [0, 4, 7, 14],
  '6/9': [0, 4, 7, 9, 14],
  'maj7': [0, 4, 7, 11],
  'maj9': [0, 4, 7, 11, 14],
  'maj7#11': [0, 4, 7, 11, 18],
  'maj9#11': [0, 4, 7, 11, 14, 18],
  'm': [0, 3, 7],
  'm6': [0, 3, 7, 9],
  'm6/9': [0, 3, 7, 9, 14],
  'm(maj7)': [0, 3, 7, 11],
  'm7': [0, 3, 7, 10],
  'm9': [0, 3, 7, 10, 14],
  'm11': [0, 3, 7, 10, 14, 17],
  'm7b5': [0, 3, 6, 10],
  'm11b5': [0, 3, 6, 10, 17],
  'dim7': [0, 3, 6, 9],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '13': [0, 4, 7, 10, 14, 21],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '7b13': [0, 4, 10, 20],
  '7b9b13': [0, 4, 10, 13, 20],
  '9#11': [0, 4, 7, 10, 14, 18],
  '13#11': [0, 4, 10, 14, 18, 21],
  'sus4': [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  '9sus4': [0, 5, 7, 10, 14],
  '13sus4': [0, 5, 7, 10, 14, 21],
};
const TYPE_LABELS = { 'maj': '', 'dim7': '°7' };
export const typeLabel = (t) => TYPE_LABELS[t] ?? t.replace(/b/g, '♭').replace(/#/g, '♯');

// Which types a chord family can wear, and over what stretch of the
// adventurousness knob (0 to 1) each feels at home.
export const FAMILIES = {
  maj: [['maj', 0, 0.42], ['add9', 0.3, 0.6], ['6', 0.38, 0.75], ['maj7', 0.42, 0.9], ['6/9', 0.55, 1], ['maj9', 0.6, 1], ['maj9#11', 0.88, 1]],
  lyd: [['maj', 0, 0.42], ['add9', 0.3, 0.6], ['6', 0.38, 0.75], ['maj7', 0.42, 0.9], ['maj9', 0.55, 1], ['maj7#11', 0.68, 1], ['maj9#11', 0.8, 1]],
  min: [['m', 0, 0.42], ['m7', 0.3, 0.9], ['m9', 0.55, 1], ['m11', 0.7, 1]],
  minT: [['m', 0, 0.45], ['m7', 0.35, 0.85], ['m6', 0.45, 0.9], ['m9', 0.55, 1], ['m6/9', 0.65, 1], ['m(maj7)', 0.75, 1]],
  min6: [['m', 0, 0.45], ['m6', 0.38, 0.9], ['m7', 0.4, 0.8], ['m6/9', 0.6, 1], ['m(maj7)', 0.8, 1]],
  dom: [['maj', 0, 0.2], ['7', 0, 0.6], ['9', 0.45, 0.9], ['13', 0.6, 1], ['7b9', 0.6, 1], ['7b13', 0.72, 1], ['7#9', 0.78, 1], ['7b9b13', 0.8, 1]],
  domMin: [['maj', 0, 0.2], ['7', 0, 0.65], ['7b9', 0.45, 1], ['7b13', 0.6, 1], ['7#9', 0.7, 1], ['7b9b13', 0.75, 1]],
  domLyd: [['7', 0.2, 0.7], ['9', 0.5, 0.95], ['9#11', 0.65, 1], ['13#11', 0.75, 1]],
  sus: [['sus4', 0, 0.45], ['7sus4', 0.35, 0.75], ['9sus4', 0.55, 1], ['13sus4', 0.7, 1]],
  hdim: [['m7b5', 0, 1], ['m11b5', 0.7, 1]],
  dim: [['dim7', 0, 1]],
  triad: [['maj', 0, 1]],
  minTriad: [['m', 0, 1]],
};

// The palette. Every chord is counted from the home note:
//   r    root          fam  family of types (above)
//   n    roman numeral fn   job: T home, S away, D tension, A signpost
//                           (secondary dominant), B borrowed, X outsider
//   at   how adventurous the knob must be before it turns up unprompted
//   to   where it wants to go   bass  bass note above the root, for inversions
//   idea a few plain words about it
const e = (id, r, fam, fn, at, idea, extra = {}) => ({ id, n: extra.n ?? id, r, fam, fn, at, idea, to: null, bass: 0, ...extra });

const MAJOR = [
  e('I', 0, 'maj', 'T', 0, 'home'),
  e('IV', 5, 'lyd', 'S', 0, 'a step away from home'),
  e('V', 7, 'dom', 'D', 0, 'wants to go home', { to: 0 }),
  e('I⁶', 0, 'triad', 'T', 0.08, 'home, with its third in the bass', { bass: 4 }),
  e('V⁶', 7, 'triad', 'D', 0.1, 'leans up into home from just below', { bass: 4, to: 0 }),
  e('vi', 9, 'min', 'T', 0.06, 'home’s sadder relation'),
  e('ii', 2, 'min', 'S', 0.08, 'sets up the dominant'),
  e('IV⁶', 5, 'triad', 'S', 0.16, 'away from home, on a smooth bass', { bass: 4 }),
  e('Vsus', 7, 'sus', 'D', 0.2, 'the dominant with its third held back', { to: 0 }),
  e('iii', 4, 'min', 'T', 0.2, 'a paler shade of home'),
  e('V/V', 2, 'dom', 'A', 0.26, 'a signpost to the dominant', { to: 7 }),
  e('V/vi', 4, 'domMin', 'A', 0.28, 'a signpost to the relative minor', { to: 9 }),
  e('V/IV', 0, 'dom', 'A', 0.3, 'home, turned into a signpost', { to: 5 }),
  e('V/ii', 9, 'domMin', 'A', 0.32, 'a signpost to the ii chord', { to: 2 }),
  e('V/iii', 11, 'domMin', 'A', 0.4, 'a signpost to the iii chord', { to: 4 }),
  e('iv', 5, 'min6', 'B', 0.38, 'borrowed from the minor key'),
  e('♭VII', 10, 'lyd', 'B', 0.4, 'borrowed from the minor key'),
  e('♭VI', 8, 'lyd', 'B', 0.44, 'borrowed from the minor key'),
  e('♭III', 3, 'lyd', 'B', 0.48, 'borrowed from the minor key'),
  e('♯iv°', 6, 'dim', 'X', 0.4, 'a passing chord that climbs to the dominant', { to: 7 }),
  e('♯i°', 1, 'dim', 'X', 0.44, 'a passing chord that climbs to the ii', { to: 2 }),
  e('♭VII7', 10, 'domLyd', 'B', 0.54, 'the back door: slips home from below', { to: 0 }),
  e('iiø', 2, 'hdim', 'B', 0.52, 'the ii chord, borrowed from the minor', { to: 7 }),
  e('v', 7, 'min', 'B', 0.58, 'starts a detour towards IV', { to: 0 }),
  e('viiø', 11, 'hdim', 'D', 0.56, 'starts a detour towards vi', { to: 4 }),
  e('♯ivø', 6, 'hdim', 'X', 0.62, 'a dark step on the way down', { to: 11 }),
  e('♭II7', 1, 'domLyd', 'X', 0.66, 'stands in for the dominant and slides down a semitone', { to: 0 }),
  e('♭VI7', 8, 'domLyd', 'X', 0.68, 'slides down a semitone to the dominant', { to: 7 }),
  e('♭III7', 3, 'domLyd', 'X', 0.72, 'slides down a semitone to the ii', { to: 2 }),
  e('♯IV7', 6, 'domLyd', 'X', 0.76, 'slides down a semitone to IV', { to: 5 }),
  e('IV7', 5, 'domLyd', 'S', 0.5, 'IV with a touch of the blues'),
  e('♭II', 1, 'lyd', 'X', 0.74, 'floats a semitone above home', { to: 0 }),
  e('i', 0, 'minT', 'B', 0.78, 'home with the lights off'),
  e('III', 4, 'maj', 'X', 0.86, 'a sideways jump by thirds'),
  e('VI', 9, 'maj', 'X', 0.88, 'a sideways jump by thirds'),
  e('♯v', 8, 'min', 'X', 0.9, 'from right outside the key'),
];

const MINOR = [
  e('i', 0, 'minT', 'T', 0, 'home'),
  e('iv', 5, 'min', 'S', 0, 'a step away from home'),
  e('V', 7, 'domMin', 'D', 0, 'wants to go home', { to: 0 }),
  e('i⁶', 0, 'minTriad', 'T', 0.08, 'home, with its third in the bass', { bass: 3 }),
  e('♭VI', 8, 'lyd', 'S', 0.06, 'a warm step away'),
  e('♭III', 3, 'maj', 'T', 0.08, 'home’s brighter relation'),
  e('♭VII', 10, 'dom', 'D', 0.1, 'opens towards the relative major', { to: 3 }),
  e('v', 7, 'min', 'D', 0.14, 'the dominant, gently'),
  e('V⁶', 7, 'triad', 'D', 0.14, 'leans up into home from just below', { bass: 4, to: 0 }),
  e('iiø', 2, 'hdim', 'S', 0.24, 'sets up the dominant', { to: 7 }),
  e('IV', 5, 'dom', 'B', 0.24, 'borrowed from the major key'),
  e('Vsus', 7, 'sus', 'D', 0.24, 'the dominant with its third held back', { to: 0 }),
  e('V/iv', 0, 'domMin', 'A', 0.3, 'home, turned into a signpost', { to: 5 }),
  e('V/V', 2, 'dom', 'A', 0.32, 'a signpost to the dominant', { to: 7 }),
  e('V/♭VI', 3, 'dom', 'A', 0.38, 'a signpost to ♭VI', { to: 8 }),
  e('♭II', 1, 'lyd', 'B', 0.4, 'the Neapolitan, dark and grand', { to: 7 }),
  e('vii°', 11, 'dim', 'D', 0.34, 'tense, and one step below home', { to: 0 }),
  e('♯iv°', 6, 'dim', 'X', 0.44, 'a passing chord that climbs to the dominant', { to: 7 }),
  e('ii', 2, 'min', 'B', 0.46, 'borrowed from the dorian mode', { to: 7 }),
  e('♭vii', 10, 'min', 'B', 0.58, 'starts a detour towards ♭VI', { to: 3 }),
  e('viø', 9, 'hdim', 'X', 0.6, 'a dark step on the way down', { to: 2 }),
  e('♭II7', 1, 'domLyd', 'X', 0.64, 'stands in for the dominant and slides down a semitone', { to: 0 }),
  e('♭VI7', 8, 'domLyd', 'X', 0.6, 'slides down a semitone to the dominant', { to: 7 }),
  e('♯IV7', 6, 'domLyd', 'X', 0.74, 'slides down a semitone to iv', { to: 5 }),
  e('I', 0, 'maj', 'B', 0.7, 'home with the lights on'),
  e('III', 4, 'min', 'X', 0.86, 'from right outside the key', { n: 'iii' }),
  e('VI', 9, 'maj', 'X', 0.88, 'a sideways jump by thirds'),
  e('VII', 11, 'maj', 'X', 0.9, 'from right outside the key'),
];

export const palette = (minor) => (minor ? MINOR : MAJOR);

export function makeChord(entry, type, key) {
  const root = mod(key.tonic + entry.r, 12);
  const flats = entry.n.includes('♭') ? true : entry.n.includes('♯') ? false : prefersFlats(key);
  const rootName = noteName(root, flats);
  const intervals = TYPES[type];
  const bass = mod(root + entry.bass, 12);
  return {
    id: entry.id, uid: `${entry.id}:${type}`, entry, type, root, bass, intervals, flats,
    pcs: intervals.map((i) => mod(root + i, 12)),
    symbol: rootName + typeLabel(type) + (entry.bass ? `/${noteName(bass, flats)}` : ''),
    roman: entry.n, fn: entry.fn,
    key: { tonic: key.tonic, minor: !!key.minor },
  };
}

// Rebuild a chord from what gets saved.
export function reviveChord(uid, key) {
  const [id, type] = String(uid).split(':');
  const entry = palette(key.minor).find((x) => x.id === id);
  return entry && TYPES[type] ? makeChord(entry, type, key) : null;
}
