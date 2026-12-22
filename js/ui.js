// The page: draws what the instrument is doing and passes clicks back to it.

import { PARAMS, SOUNDS } from './engine.js';
import { ZONES, zoneOf, findKey } from './reharm.js';
import { TONIC_NAMES, MINOR_TONIC_NAMES, keyName } from './theory.js';
import { STYLES, STYLE_NAMES } from './patterns.js';
import { TUNES } from './tunes.js';
import { targetLabel, controlLabel, defaultMap } from './midi.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const LOW = 48; const HIGH = 84; // the 37 keys, C3 to C6
const BLACK = new Set([1, 3, 6, 8, 10]);

// "Am7♭5/C" with everything after the root letter raised, as on a lead sheet.
function writeChord(node, symbol) {
  const m = /^([A-G][♭♯]?m?)(.*?)(\/[A-G][♭♯]?)?$/.exec(symbol);
  // Flats and sharps come from another font, so they get their own spacing.
  const put = (to, text) => to.append(...text.split(/([♭♯])/).filter(Boolean).map((t) => (/[♭♯]/.test(t) ? el('span', { className: t === '♭' ? 'flat' : 'sharp', textContent: t }) : t)));
  node.replaceChildren();
  put(node, m[1]);
  if (m[2]) { const sup = el('sup'); put(sup, m[2]); node.append(sup); }
  if (m[3]) put(node, m[3]);
  return node;
}

export function buildUI(inst, midi, audio, { onTune }) {
  // ---- settings that are plain controls ----------------------------------------
  const paint = {}; // path -> how to show its value

  const segment = (id, path, options, label = (o) => o) => {
    const box = $(id);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', PARAMS[path].label);
    const buttons = options.map((o) => el('button', { type: 'button', textContent: label(o), onclick: () => inst.set(path, o) }));
    box.replaceChildren(...buttons);
    paint[path] = (v) => buttons.forEach((b, i) => { b.classList.toggle('on', options[i] === v); b.setAttribute('aria-pressed', options[i] === v); });
  };
  segment('style', 'style', STYLES, (s) => STYLE_NAMES[s]);
  segment('pace', 'pace', ['slow', 'medium', 'quick'], (s) => ({ slow: 'Slowly', medium: 'Medium', quick: 'Often' })[s]);
  segment('time', 'time', ['4/4', '3/4']);

  for (const id of ['autoKey', 'eachPass', 'brushesOn']) {
    $(id).onchange = () => inst.set(id, $(id).checked);
    paint[id] = (v) => { $(id).checked = v; };
  }
  $('tempo').oninput = () => inst.set('tempo', $('tempo').value);
  paint.tempo = (v) => { $('tempo').value = v; $('tempoOut').textContent = v; };
  $('tap').onclick = () => inst.tap();
  $('pickup').append(...[0, 0.5, 1, 1.5, 2, 3].map((v) => new Option(v === 0 ? 'none' : v === 1 ? '1 beat' : `${v === 0.5 ? '½' : v === 1.5 ? '1½' : v} ${v < 1 ? 'beat' : 'beats'}`, v)));
  $('pickup').onchange = () => inst.set('pickup', $('pickup').value);
  paint.pickup = (v) => { $('pickup').value = v; };

  // Home key
  $('tonic').onchange = () => inst.set('tonic', $('tonic').value);
  const modes = [...$('modeSeg').children];
  modes.forEach((b) => { b.onclick = () => inst.set('minor', b.dataset.minor === 'true'); });
  paint.tonic = () => {
    const { tonic, minor } = inst.state;
    $('tonic').replaceChildren(...(minor ? MINOR_TONIC_NAMES : TONIC_NAMES).map((n, i) => new Option(n, i)));
    $('tonic').value = tonic;
    modes.forEach((b) => { const on = (b.dataset.minor === 'true') === minor; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    labelKeys();
    hintKey();
  };
  paint.minor = paint.tonic;

  // A nudge when the stored tune seems to be in another key.
  function hintKey() {
    const p = inst.phrase;
    let guess = null;
    if (p) guess = findKey(p.notes.filter((n) => !p.pickup || n.beat < p.length - p.pickup - 0.05));
    const off = guess && guess.sure > 0.08 && (guess.tonic !== inst.state.tonic || guess.minor !== inst.state.minor);
    $('keyHint').hidden = !off;
    if (off) {
      $('keyHint').textContent = `Sounds like ${keyName(guess)} to me. Use that?`;
      $('keyHint').onclick = () => inst.setKey(guess);
    }
  }

  // Mixer
  const slider = (path) => {
    const input = el('input', { type: 'range', min: 0, max: 1, step: 0.01, oninput: () => inst.set(path, input.value) });
    paint[path] = (v) => { input.value = v; };
    return el('label', { className: 'ctl' }, el('span', { textContent: PARAMS[path].label }), input);
  };
  const chooser = (part) => {
    const path = `${part}.sound`;
    const s = el('select', { onchange: () => inst.set(path, s.value) });
    s.append(...SOUNDS[part].map((n) => new Option(n)));
    paint[path] = (v) => { s.value = v; };
    return el('label', { className: 'ctl' }, el('span', { textContent: PARAMS[path].label }), s);
  };
  $('mixer').append(...['tune', 'chords', 'bass'].map(chooser),
    ...['tune.vol', 'chords.vol', 'bass.vol', 'brushes.vol', 'warmth', 'room', 'volume'].map(slider));

  // ---- the dial --------------------------------------------------------------------
  const dial = $('dial');
  const angle = (x) => -135 + 270 * x;
  const polar = (a, r) => [130 + r * Math.sin((a * Math.PI) / 180), 118 - r * Math.cos((a * Math.PI) / 180)];
  const arc = (a, b, r) => { const [x1, y1] = polar(a, r); const [x2, y2] = polar(b, r); return `M${x1} ${y1}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  const anchors = ['end', 'end', 'middle', 'start', 'start'];
  dial.innerHTML = `<svg viewBox="-18 0 296 208" aria-hidden="true">
    ${ZONES.map((z, i) => {
    const [x, y] = polar(angle((i + 0.5) / 5), 90);
    const words = z.split(/[ ](?=\w+$)/);
    return `<path d="${arc(angle(i / 5) + 2, angle((i + 1) / 5) - 2, 76)}" fill="none" stroke="#356459" stroke-width="6"/>
      <text x="${x}" y="${y + (i === 2 ? -4 : -4)}" text-anchor="${anchors[i]}">${i === 2 ? z : words.map((w, k) => `<tspan x="${x}" dy="${k * 15}">${w}</tspan>`).join('')}</text>`;
  }).join('')}
    <circle cx="130" cy="118" r="62" fill="#0a1d1a"/><circle cx="130" cy="118" r="55" fill="#d9e2d5"/>
    <g id="needle"><rect x="125" y="64" width="10" height="42" rx="2" fill="#e23b3b"/></g>
  </svg>`;
  const zonePaths = dial.querySelectorAll('path');
  const zoneTexts = dial.querySelectorAll('text');
  paint.adventure = (x) => {
    dial.querySelector('#needle').setAttribute('transform', `rotate(${angle(x)} 130 118)`);
    const z = zoneOf(x);
    zonePaths.forEach((p, i) => p.setAttribute('stroke', i === z ? '#ffd166' : i < z ? '#8fae9f' : '#356459'));
    zoneTexts.forEach((t, i) => t.classList.toggle('here', i === z));
    dial.setAttribute('aria-valuenow', Math.round(x * 100));
    dial.setAttribute('aria-valuetext', ZONES[z]);
  };
  // Point at a place on the ring, or drag up and down from the middle.
  let grab = null;
  const pointed = (e) => {
    const b = dial.querySelector('circle').getBoundingClientRect();
    const dx = e.clientX - (b.left + b.width / 2); const dy = e.clientY - (b.top + b.height / 2);
    const far = Math.hypot(dx, dy) > b.width * 0.5;
    const a = (Math.atan2(dx, -dy) * 180) / Math.PI;
    return { far, x: Math.max(0, Math.min(1, (a + 135) / 270)) };
  };
  dial.onpointerdown = (e) => {
    dial.setPointerCapture(e.pointerId);
    const p = pointed(e);
    grab = { ring: p.far, y: e.clientY, x: e.clientX, from: inst.state.adventure };
    if (p.far) inst.set('adventure', p.x);
  };
  dial.onpointermove = (e) => {
    if (!grab) return;
    if (grab.ring) inst.set('adventure', pointed(e).x);
    else inst.set('adventure', grab.from + (grab.y - e.clientY + (e.clientX - grab.x)) / 180);
  };
  dial.onpointerup = dial.onpointercancel = () => { grab = null; };
  dial.addEventListener('wheel', (e) => { e.preventDefault(); inst.set('adventure', inst.state.adventure - Math.sign(e.deltaY) * 0.02); }, { passive: false });
  dial.onkeydown = (e) => {
    const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault(); e.stopPropagation();
    inst.set('adventure', e.key === 'Home' ? 0 : e.key === 'End' ? 1 : inst.state.adventure + step);
  };

  // ---- the chart ---------------------------------------------------------------------
  const fitWidth = (node, room) => {
    node.style.transform = '';
    const w = node.scrollWidth;
    if (w > room) node.style.transform = `scale(${room / w})`;
  };
  const otherButtons = [0, 1, 2, 3].map((i) => el('button', { type: 'button', onclick: () => inst.choose(inst.others[i]) }));
  $('others').append(...otherButtons);
  function showChord(chord) {
    // The last reading stays up between phrases; the chart only starts blank.
    if (chord) {
      $('idle').hidden = true;
      $('reading').hidden = false;
      writeChord($('chord'), chord.symbol);
      $('roman').textContent = chord.roman;
      $('why').textContent = inst.why;
      fitWidth($('chord'), $('chart').clientWidth - 70);
      otherButtons.forEach((b, i) => {
        const o = inst.others[i];
        b.style.visibility = o ? '' : 'hidden';
        if (o) { writeChord(b, o.symbol); b.title = `${o.roman}: ${o.entry.idea}`; }
      });
    }
    $('reading').style.opacity = chord ? 1 : 0.45;
    $('another').disabled = !chord;
    otherButtons.forEach((b) => { b.disabled = !chord; });
    paintSegment();
  }

  // ---- the tune strip -------------------------------------------------------------------
  let lines = [];
  function drawStrip() {
    const p = inst.phrase;
    const strip = $('strip');
    lines = [];
    if (!p) { strip.replaceChildren(); return; }
    const bars = p.length / p.bar;
    const width = strip.clientWidth || 900;
    const perBar = width < 560 ? 145 : 140;
    let per = Math.max(1, Math.floor(width / perBar));
    if (per > 2) per = per >= 8 ? 8 : 4;
    per = Math.min(per, bars);
    const beats = per * p.bar;
    const lo = Math.min(...p.notes.map((n) => n.note)); const hi = Math.max(...p.notes.map((n) => n.note));
    const plan = inst.version?.plan ?? [];
    for (let from = 0; from < p.length; from += beats) {
      const line = el('div', { className: 'line' });
      const pct = (b) => `${(b / beats) * 100}%`;
      for (let b = p.bar; b < beats; b += p.bar) { const i = el('i'); i.style.left = pct(b); line.append(i); }
      for (const n of p.notes) {
        if (n.beat < from || n.beat >= from + beats) continue;
        const d = el('span', { className: 'dot' });
        d.style.left = pct(n.beat - from);
        d.style.width = `calc(${pct(Math.min(n.dur, from + beats - n.beat))} - 2px)`;
        d.style.top = `${25 - ((n.note - lo) / Math.max(1, hi - lo)) * 20}px`;
        line.append(d);
      }
      const segs = [];
      plan.forEach((s, i) => {
        const a = Math.max(s.beat, from); const z = Math.min(s.beat + s.dur, from + beats);
        if (z <= a) return;
        const b = el('button', { type: 'button', className: 'seg-chord', title: 'Try another chord here', onclick: () => inst.anotherAt(i) });
        writeChord(b, s.chord.symbol);
        b.setAttribute('aria-label', `${s.chord.symbol}. Try another chord here`);
        b.style.left = pct(a - from);
        b.style.width = pct(z - a);
        line.append(b);
        segs.push({ s, b });
      });
      const head = el('span', { className: 'head', hidden: true });
      line.append(head);
      lines.push({ from, to: from + beats, head, segs, beats });
    }
    strip.replaceChildren(...lines.map((l) => l.head.parentNode));
    // Long names in short spaces: shrink to fit.
    const tight = lines.flatMap((l) => l.segs.map(({ b }) => [b, b.scrollWidth, b.clientWidth]));
    for (const [b, need, have] of tight) if (need > have) b.style.fontSize = `${Math.max(10, Math.floor(17 * ((have - 8) / (need - 4))))}px`;
    paintSegment();
  }
  function paintSegment() {
    const now = inst.mode === 'play' ? inst.chordInfo?.seg : null;
    for (const l of lines) for (const { s, b } of l.segs) b.classList.toggle('on', s === now);
  }

  function paintVersions() {
    const n = inst.versions.length;
    $('count').textContent = n ? `${inst.at + 1} of ${n}` : '';
    $('back').disabled = inst.at <= 0;
    $('forward').disabled = inst.at >= n - 1;
    $('keep').disabled = !inst.version || !!inst.version.keptId;
    $('fresh').disabled = $('play').disabled = !inst.phrase;
    $('kept').replaceChildren(...inst.kept.map((k, i) => {
      const go = el('button', { type: 'button', textContent: `Kept ${i + 1}: ${ZONES[zoneOf(k.x)].toLowerCase()}`, onclick: () => { inst.recall(k.id); if (inst.mode !== 'play') inst.play(); } });
      go.classList.toggle('on', inst.version?.keptId === k.id);
      return el('span', {}, go, el('button', { type: 'button', textContent: '×', title: 'Let this one go', ariaLabel: `Let go of kept version ${i + 1}`, onclick: () => inst.dropKept(k.id) }));
    }));
    drawStrip();
  }

  function paintMode() {
    const m = inst.mode;
    $('record').textContent = m === 'rec' ? '■ Finish' : m === 'armed' ? '● Play when ready' : '● Record a tune';
    $('record').className = `rec ${m === 'rec' ? 'live' : m === 'armed' ? 'armed' : ''}`;
    $('play').textContent = m === 'play' ? '■ Stop' : '▶ Play';
    $('note').textContent = m === 'armed'
      ? (inst.state.pickup ? `Start whenever you like. Your first note is the pickup, ${inst.state.pickup} before the first full bar.` : 'Start whenever you like. Your first note is beat one.')
      : m === 'rec' ? `Recording in ${inst.state.time}. Press Finish as your last bar ends.`
        : inst.phrase?.raw ? 'Click any chord to change just that one. If the bars look wrong, change Time or Pickup below and they are drawn again.'
          : inst.phrase ? 'Click any chord to change just that one.' : 'Record a tune, or pick one from the list.';
    paintSegment();
  }

  $('tunes').append(new Option('Starter tunes', ''), ...TUNES.map((t, i) => new Option(t.name, i)));
  $('tunes').onchange = () => { const t = TUNES[$('tunes').value]; $('tunes').value = ''; if (t) { onTune(t); inst.play(); } };
  $('demo').onclick = () => { onTune(TUNES[0]); inst.play(); };
  for (const a of ['record', 'play', 'fresh', 'back', 'forward', 'keep', 'another']) $(a).onclick = () => inst.action(a);

  // ---- the keys -----------------------------------------------------------------------------
  const board = $('keyboard');
  const keyNodes = new Map();
  let first = LOW; let last = HIGH;
  let typed = 60; // the note under the A key
  const TYPED = 'awsedftgyhujkolp;\'';
  function drawKeys() {
    const narrow = window.innerWidth <= 640;
    if (narrow) { first = Math.max(LOW, Math.min(HIGH - 17, first === LOW && last === HIGH ? 60 : first)); last = first + 16; } else { first = LOW; last = HIGH; }
    $('octLabel').textContent = `C${Math.floor(first / 12) - 1} upwards`;
    keyNodes.clear();
    const whites = [];
    for (let n = first; n <= last; n++) if (!BLACK.has(n % 12)) whites.push(n);
    const w = 100 / whites.length;
    const nodes = [];
    for (let n = first; n <= last; n++) {
      const black = BLACK.has(n % 12);
      const i = whites.filter((k) => k < n).length;
      const k = el('div', { className: `key ${black ? 'black' : ''}` }, el('span'));
      k.dataset.note = n;
      k.style.left = `${black ? i * w - w * 0.3 : i * w}%`;
      k.style.width = `${black ? w * 0.6 : w}%`;
      nodes.push(k);
      keyNodes.set(n, k);
    }
    board.replaceChildren(...nodes);
    labelKeys();
  }
  function labelKeys() {
    const touch = matchMedia('(pointer: coarse)').matches;
    for (const [n, k] of keyNodes) {
      const i = n - typed;
      k.firstChild.textContent = !touch && i >= 0 && i < TYPED.length ? TYPED[i].toUpperCase() : n % 12 === 0 && (touch || i < 0 || i >= TYPED.length) ? `C${n / 12 - 1}` : '';
    }
  }
  const fingers = new Map(); // pointer -> note
  const under = (e) => { const n = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.note; return n === undefined ? null : Number(n); };
  const touchKey = (e, note) => {
    const was = fingers.get(e.pointerId);
    if (was === note) return;
    if (was !== undefined && was !== null) inst.tuneOff(`p${e.pointerId}`);
    fingers.set(e.pointerId, note);
    if (note !== null) {
      const b = keyNodes.get(note).getBoundingClientRect();
      inst.tuneOn(`p${e.pointerId}`, note, 0.5 + 0.45 * Math.min(1, (e.clientY - b.top) / b.height)); // lower down is louder
    }
  };
  board.onpointerdown = (e) => { e.preventDefault(); board.setPointerCapture(e.pointerId); touchKey(e, under(e)); };
  board.onpointermove = (e) => { if (fingers.has(e.pointerId)) touchKey(e, under(e)); };
  const lift = (e) => { if (fingers.has(e.pointerId)) { inst.tuneOff(`p${e.pointerId}`); fingers.delete(e.pointerId); } };
  board.onpointerup = board.onpointercancel = board.onlostpointercapture = lift;
  const shiftKeys = (d) => {
    for (const id of fingers.keys()) inst.tuneOff(`p${id}`);
    fingers.clear();
    first = Math.max(LOW, Math.min(HIGH - 24, first + d)); drawKeys();
  };
  $('octDown').onclick = () => shiftKeys(-12);
  $('octUp').onclick = () => shiftKeys(12);

  // ---- the running display -------------------------------------------------------------------
  let lit = []; // loop notes: { note, on, off } in clock time
  const liveNotes = new Map();
  inst.on('tune', (note, on) => liveNotes.set(note, Math.max(0, (liveNotes.get(note) || 0) + (on ? 1 : -1))));
  inst.on('loopNote', (note, t, dur) => lit.push({ note, on: t, off: t + dur }));
  function frame() {
    const now = inst.clock.now();
    lit = lit.filter((l) => l.off > now);
    if (inst.mode !== 'play') lit = [];
    const chord = inst.chord ? new Set(inst.voicing) : null;
    for (const [n, k] of keyNodes) {
      k.classList.toggle('tune', (liveNotes.get(n) || 0) > 0 || lit.some((l) => l.note === n && l.on <= now));
      k.classList.toggle('inchord', !!chord && chord.has(n));
    }
    const pos = inst.position();
    for (const l of lines) {
      const here = pos !== null && pos >= l.from && pos < l.to;
      l.head.hidden = !here;
      if (here) l.head.style.left = `${((pos - l.from) / l.beats) * 100}%`;
    }
    requestAnimationFrame(frame);
  }

  // ---- MIDI --------------------------------------------------------------------------------------
  const targets = [...new Set(Object.values(defaultMap()))];
  $('learnWhat').append(...targets.map((t) => new Option(targetLabel(t), t)));
  const connect = async () => {
    $('midiFold').open = true;
    $('midiStatus').textContent = 'Asking the browser…';
    const err = await midi.connect();
    if (err) $('midiStatus').textContent = err;
  };
  $('midiBtn').onclick = connect;
  $('connect').onclick = connect;
  $('lowest').onclick = () => midi.findLowest();
  $('midiReset').onclick = () => midi.reset();
  $('learn').onclick = () => midi.learn(midi.learning ? null : $('learnWhat').value);
  $('midiOut').onchange = () => midi.setOutput($('midiOut').value);
  function paintMidi() {
    const names = midi.inputs().map((p) => p.name);
    if (midi.access) $('midiStatus').textContent = midi.finding ? 'Press the lowest key on your keyboard.' : midi.learning ? `Now move the knob or hit the pad for “${targetLabel(midi.learning)}”.` : names.length ? `Listening to ${names.join(' and ')}.` : 'MIDI is on, but no keyboard is plugged in.';
    $('midiBtn').textContent = names.length ? names[0] : 'Connect a keyboard';
    $('midiBtn').classList.toggle('on', names.length > 0);
    $('learn').textContent = midi.learning ? 'Cancel' : 'Learn';
    $('learn').disabled = $('lowest').disabled = !midi.access;
    $('lowest').classList.toggle('on', midi.finding);
    $('midiOut').replaceChildren(new Option('nothing else', ''), ...midi.outputs().map((p) => new Option(p.name, p.id)));
    $('midiOut').value = midi.output ? midi.outputId : '';
    $('mapTable').replaceChildren(...Object.entries(midi.map).map(([c, t]) => el('tr', {}, el('th', { textContent: controlLabel(c) }), el('td', { textContent: targetLabel(t) }))));
  }
  midi.onChange = paintMidi;

  // ---- wiring ---------------------------------------------------------------------------------------
  inst.on('change', (path, v) => { paint[path]?.(v); });
  inst.on('chord', showChord);
  inst.on('mode', paintMode);
  inst.on('versions', paintVersions);
  inst.on('phrase', () => { paintVersions(); paintMode(); hintKey(); });
  let resizeTimer = 0;
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === width) return; // a phone's address bar, not a new layout
    width = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { drawKeys(); drawStrip(); }, 120);
  });
  drawKeys();
  for (const path of Object.keys(PARAMS)) paint[path]?.(inst.get(path));
  paintVersions();
  paintMode();
  paintMidi();
  $('another').disabled = true;
  requestAnimationFrame(frame);

  return {
    flash(id) { const b = $(id); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 140); },
    get typed() { return typed; },
    set typed(n) { typed = Math.max(LOW, Math.min(HIGH - 12, n)); labelKeys(); },
    typedKeys: TYPED,
  };
}
