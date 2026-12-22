import { Instrument } from './engine.js';
import { AudioEngine } from './audio.js';
import { Midi } from './midi.js';
import { buildUI } from './ui.js';
import { TUNES } from './tunes.js';

const STORE = 'second-opinion.v1';

const audio = new AudioEngine();
// One timeline for everything: the audio clock once there is one.
const clock = { now: () => (audio.ctx ? audio.ctx.currentTime : performance.now() / 1000) };
const inst = new Instrument(clock);
const midi = new Midi(inst);
inst.addSink(audio);
inst.addSink(midi);
midi.onVibrato = (x) => audio.modulate(x);

const loadTune = (t) => inst.load(structuredClone(t.phrase), {
  settings: { tonic: t.key.tonic, minor: t.key.minor, tempo: t.tempo, time: t.phrase.bar === 3 ? '3/4' : '4/4', pickup: t.phrase.pickup, style: t.style },
});

let restored = false;
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (saved) {
    inst.loadState(saved.state);
    if (saved.tune) { inst.importTune(saved.tune); restored = true; }
  }
} catch { /* nothing usable saved: start fresh */ }
if (!restored) loadTune(TUNES[0]);

let saveTimer = 0;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ state: inst.state, tune: inst.exportTune() })); } catch { /* fine without it */ }
  }, 500);
};
for (const e of ['change', 'versions', 'phrase']) inst.on(e, save);

// Browsers only allow sound after a click or key press, so the first one
// anywhere on the page switches the synth on.
function wake() {
  if (audio.running) return;
  const fresh = !audio.ctx;
  audio.start(inst.state).catch(() => {});
  if (fresh) { inst.restart(clock.now()); inst.lastHeard = -Infinity; }
}
window.addEventListener('pointerdown', wake, true);
window.addEventListener('pointerup', wake, true); // some phones only count the release
window.addEventListener('keydown', wake, true);

const ui = buildUI(inst, midi, audio, { onTune: loadTune });

// A worker keeps time when the tab is in the background, where ordinary
// timers are slowed to once a second.
try {
  const src = 'setInterval(() => postMessage(0), 25);';
  new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))).onmessage = () => inst.tick();
} catch {
  setInterval(() => inst.tick(), 25);
}

// ---- computer keyboard ----------------------------------------------------------

const NOTE_CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'];
const ACTION_CODES = {
  Space: 'another', KeyN: 'fresh', Enter: 'keep', KeyR: 'record', KeyQ: 'play',
  ArrowLeft: 'back', ArrowRight: 'forward', Digit1: 'up0', Digit2: 'up1', Digit3: 'up2', Digit4: 'up3', Escape: 'panic',
};
let tabbing = false; // moving about with Tab: leave Space and Enter to the focused control
window.addEventListener('pointerdown', () => { tabbing = false; }, true);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { tabbing = true; return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.tagName === 'SELECT' || (tabbing && (e.code === 'Space' || e.code === 'Enter'))) return;
  if (t.type === 'range' && e.code.startsWith('Arrow')) return;
  if (e.code.startsWith('Shift')) return void inst.setPedal(true);
  const i = NOTE_CODES.indexOf(e.code);
  const action = ACTION_CODES[e.code];
  if (i >= 0 || action) e.preventDefault();
  if (e.repeat) return;
  if (i >= 0) inst.tuneOn(e.code, ui.typed + i, 0.75);
  else if (action) {
    if (action === 'another' || action === 'keep') ui.flash(action);
    inst.action(action);
  } else if (e.code === 'KeyZ') ui.typed -= 12;
  else if (e.code === 'KeyX') ui.typed += 12;
  else if (e.code === 'BracketLeft') inst.set('adventure', inst.state.adventure - 0.1);
  else if (e.code === 'BracketRight') inst.set('adventure', inst.state.adventure + 0.1);
});
window.addEventListener('keyup', (e) => {
  if (e.code.startsWith('Shift')) inst.setPedal(false);
  else if (NOTE_CODES.includes(e.code)) inst.tuneOff(e.code);
  // A button that was clicked keeps focus; stop Space from pressing it again.
  if (e.code === 'Space' && !tabbing && e.target.tagName === 'BUTTON') e.preventDefault();
});

// Nothing should be left ringing if the window loses focus mid-note.
window.addEventListener('blur', () => inst.releaseAll());
document.addEventListener('visibilitychange', () => { if (document.hidden) inst.releaseAll(); });

// Handy from the browser console.
window.secondOpinion = { inst, audio, midi };
