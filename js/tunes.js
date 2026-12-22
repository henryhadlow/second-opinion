// Starter tunes, all traditional or long out of copyright.
// Written as "note:beats", with r for a rest.

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function read(text) {
  const notes = [];
  let beat = 0;
  for (const word of text.trim().split(/\s+/)) {
    const [name, len] = word.split(':');
    const dur = Number(len);
    if (name !== 'r') {
      const m = /^([A-G])([#b]?)(\d)$/.exec(name);
      const note = NAMES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
      notes.push({ note, beat, dur: dur * 0.94, vel: 0.75 });
    }
    beat += dur;
  }
  return { notes, beats: beat };
}

function tune(name, key, tempo, bar, pickup, style, text) {
  const { notes, beats } = read(text);
  const length = Math.ceil(beats / bar) * bar;
  // The pickup goes to the end of the loop, so it leads round again.
  for (const n of notes) n.beat = (n.beat - pickup + length) % length;
  notes.sort((a, b) => a.beat - b.beat);
  return { name, key, tempo, style, phrase: { notes, length, bar, pickup } };
}

export const TUNES = [
  tune('Amazing Grace', { tonic: 7, minor: false }, 88, 3, 1, 'ballad', `
    D4:1 G4:2 B4:0.5 G4:0.5 B4:2 A4:1 G4:2 E4:1 D4:2
    D4:1 G4:2 B4:0.5 G4:0.5 B4:2 A4:1 D5:5
    B4:1 D5:2 B4:0.5 G4:0.5 B4:2 A4:1 G4:2 E4:1 D4:2
    D4:1 G4:2 B4:0.5 G4:0.5 B4:2 A4:1 G4:5`),
  tune('Ode to Joy', { tonic: 2, minor: false }, 104, 4, 0, 'hymn', `
    F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 F#4:1.5 E4:0.5 E4:2
    F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 E4:1.5 D4:0.5 D4:2`),
  tune('Greensleeves', { tonic: 9, minor: true }, 116, 3, 1, 'ballad', `
    A4:1 C5:2 D5:1 E5:1.5 F5:0.5 E5:1 D5:2 B4:1 G4:1.5 A4:0.5 B4:1
    C5:2 A4:1 A4:1.5 G#4:0.5 A4:1 B4:2 G#4:1 E4:2
    A4:1 C5:2 D5:1 E5:1.5 F5:0.5 E5:1 D5:2 B4:1 G4:1.5 A4:0.5 B4:1
    C5:1.5 B4:0.5 A4:1 G#4:1.5 F#4:0.5 G#4:1 A4:3 A4:2`),
  tune('Danny Boy', { tonic: 3, minor: false }, 72, 4, 1.5, 'jazz', `
    D4:0.5 Eb4:0.5 F4:0.5 G4:1.5 F4:0.5 G4:0.5 C5:0.5 Bb4:0.5 G4:0.5 F4:0.5 Eb4:0.5 C4:1.5 Eb4:0.5 G4:0.5 Ab4:0.5
    Bb4:1.5 C5:0.5 Bb4:0.5 G4:0.5 Eb4:0.5 G4:0.5 F4:2.5
    D4:0.5 Eb4:0.5 F4:0.5 G4:1.5 F4:0.5 G4:0.5 C5:0.5 Bb4:0.5 G4:0.5 F4:0.5 Eb4:0.5 C4:1.5 D4:0.5 Eb4:0.5 F4:0.5
    G4:1.5 Ab4:0.5 G4:0.5 F4:0.5 Eb4:0.5 F4:0.5 Eb4:2.5`),
];
