// Ways for the accompaniment to move. Time is counted in half beats.
//   bass:  { step: 'root' | 'fifth' | 'walk' }
//   chord: { step: length in beats }   whole chord
//   roll:  { step: index }             one note of the chord at a time

export const STYLES = ['held', 'hymn', 'ballad', 'jazz'];
export const STYLE_NAMES = { held: 'Held', hymn: 'Hymn', ballad: 'Ballad', jazz: 'Swing' };

const FOUR = {
  hymn: [{ bass: { 0: 'root', 4: 'root' }, chord: { 0: 0.95, 2: 0.95, 4: 0.95, 6: 0.95 } }],
  ballad: [{ bass: { 0: 'root', 4: 'fifth' }, roll: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 1, 5: 2, 6: 3, 7: 2 } }],
  jazz: [
    { bass: { 0: 'root', 2: 'walk', 4: 'walk', 6: 'walk' }, chord: { 0: 0.9, 3: 0.4 } },
    { bass: { 0: 'root', 2: 'walk', 4: 'walk', 6: 'walk' }, chord: { 1: 0.4, 5: 0.9 } },
  ],
};
const THREE = {
  hymn: [{ bass: { 0: 'root' }, chord: { 0: 0.95, 2: 0.95, 4: 0.95 } }],
  ballad: [{ bass: { 0: 'root' }, roll: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 2, 5: 1 } }],
  jazz: [
    { bass: { 0: 'root', 2: 'walk', 4: 'walk' }, chord: { 0: 0.8, 3: 0.4 } },
    { bass: { 0: 'root', 4: 'walk' }, chord: { 3: 0.9 } },
  ],
};

export function patternAt(style, barBeats, barIndex) {
  const set = (barBeats === 3 ? THREE : FOUR)[style];
  return set ? set[((barIndex % set.length) + set.length) % set.length] : null;
}
