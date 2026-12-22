# Second Opinion

A browser instrument that harmonises whatever you play. You lead with a tune,
one note at a time, and it finds the chords. One knob runs from hymn book to
late-night jazz, and a pad says "no, try another". Play the same tune twice and
it comes back with different harmony.

It works with a USB MIDI keyboard (it is laid out for the Arturia MiniLab 37),
the computer keyboard, the mouse or a touch screen.

It is [Notia](https://github.com/henryhadlow/notia) in reverse: there you
choose the chords, here you choose the tune.

## Run it

There is no build step and nothing to install.

```bash
python3 -m http.server 8101
```

Then open <http://localhost:8101> in Chrome, Edge or Firefox. Opening
`index.html` straight from disk does not work, because browsers will not load
JavaScript modules that way. MIDI needs `https://` or `localhost`.

```bash
npm test
```

runs the tests (Node 20 or later, no dependencies).

## How to play

**Press "hear Amazing Grace"** for an example, then turn the knob while it plays.

**Just play.** Choose the key the tune is in, or tick *Work it out from what I
play*. The first note gets a chord at once. After that:

- chords move on the strong beats, and passing notes are left to pass
- a note that does not fit, if you lean on it, brings the chord to meet it
- a long note over a bar line may have the chord change underneath it
- when you stop, the chord rings for a bar and then lets go

The beat starts with your first note, at the tempo shown. With the brushes off
it leans towards your timing. With them on, you follow it.

**Turn the knob.** It changes which chords are used, not only how they are
decorated:

| Setting | What it reaches for |
|---|---|
| Hymn book | I, IV and V, with ii, vi and smooth bass lines |
| Parlour songs | Secondary dominants: signposts such as A7 on the way to D |
| Show tunes | Chords borrowed from the minor key, diminished passing chords, sixths and sevenths |
| Supper club | ii–V chains, back-door dominants, ninths, tritone substitutes |
| Late-night jazz | Substitutes for most things, altered dominants, sideways jumps |

**Disagree.** *No, try another* swaps the chord you are hearing for a different
one that still fits the note. Keep pressing: it goes through the chords within
the knob's reach, then further afield, before it repeats itself. The smaller
chords on the chart are the runners-up, and you can click them. The line under
the chord says why it was picked.

**Record a tune.** Press *Record a tune*, play, and press *Finish* as the last
bar ends. Now that it knows the whole phrase, it plans a route through it and
brings it home with a proper cadence. Then:

- *New version* harmonises it again. *New chords every time round* does that on
  each pass.
- ‹ and › go back and forward through the versions.
- *Keep this version* puts one on the shelf (up to eight).
- Clicking a chord on the strip changes just that one. *No, try another* does
  the same for the chord that is sounding, and the loop remembers it.
- You can play along over the top.

With the brushes off, the tempo is taken from your playing. If the bars come
out wrong, change **Time** or **Pickup** and they are drawn again. *Pickup* is
for tunes that start before the first full bar, like Amazing Grace.

The tune, versions you kept and settings are saved in the browser.

### Computer keyboard

| Keys | Do |
|---|---|
| A W S E D F T G Y H U J K O L P ; ' | An octave and a half of notes |
| Z, X | Move them down or up an octave |
| Space | No, try another |
| 1 to 4 | Pick a runner-up |
| [ and ] | Turn the knob down or up |
| R | Record, then finish |
| Q | Play or stop the loop |
| N | New version |
| Enter | Keep this version |
| ← → | Previous or next version |
| Shift | Hold, like a piano pedal |
| Esc | Stop everything |

## MiniLab 37

Press **Connect a keyboard** and allow MIDI when the browser asks.

| Control | Sends (assumed) | Does |
|---|---|---|
| Keys | Notes 36 to 72, channel 1 | The tune, sounding C3 to C6 |
| Pitch strip | Pitch bend | Bends the tune |
| Mod strip | CC 1 | Vibrato on the tune |
| Knob 1 | CC 74 | **Adventurousness** |
| Knob 2 | CC 71 | How often chords change |
| Knobs 3, 4 | CC 76, 77 | Warmth, room |
| Knobs 5, 6 | CC 93, 18 | Tune sound, chord sound |
| Knobs 7, 8 | CC 19, 16 | Pickup, tempo |
| Faders 1 to 4 | CC 82, 83, 85, 17 | Tune, chords, bass, brushes |
| Pedal | CC 64 | Hold |

| Pads, bank A (notes 36 to 43, channel 10) | Pads, bank B (notes 44 to 51) |
|---|---|
| 1 **No, try another** | 9 Runner-up 1 |
| 2 New version | 10 Runner-up 2 |
| 3 Keep this version | 11 Runner-up 3 |
| 4 Record, then finish | 12 Runner-up 4 |
| 5 Play or stop | 13 Previous version |
| 6 New chords every time round | 14 Next version |
| 7 Next accompaniment | 15 Tap tempo |
| 8 Brushes | 16 All notes off |

**None of these assignments has been tried on a real MiniLab 37.** They are the
factory settings of the MiniLab 3, which the 37 is reported to share. If
something is off, open **MiniLab and MIDI** on the page:

- *Notes an octave out*: press **Find my lowest key**, then the lowest key.
- *A knob or pad does nothing, or the wrong thing*: choose what it should do,
  press **Learn**, then move it. The browser remembers.
- *Pads play notes*: they are sending on the same channel as the keys. Teach
  each one as above.

**MIDI out.** Choose a synth or DAW under *Send the notes to*. The tune goes out
on channel 1, chords on 2, bass on 3 and brushes on 10. The built-in sound keeps
playing; turn its volume down if you don't want both.

## How it works

**The palette** (`js/theory.js`) is a list of 36 chords in major and 28 in
minor, counted from the home note. Each has a job (home, away, tension,
signpost, borrowed or outsider), a place on the knob where it starts to turn up,
and often somewhere it wants to go.

**The scoring** (`js/reharm.js`) gives every chord a cost made of:

- *fit*: whether your note is a chord tone, a colour or a clash. Notes that
  would grind a semitone above a chord tone count heavily against it.
- *reach*: how far the chord is from the knob, either too daring or too plain.
- *move*: how well it follows the last chord. Signposts that arrive, falling
  fifths, and semitone slides are cheap. Tension that goes nowhere is dear.
- *memory*: chords already given at this turn of the tune are marked down, which
  is why a repeat comes out different.

Live, it takes the cheapest chord for the note. For a recorded phrase it weighs
every route through the tune at once (the Viterbi algorithm), with the last
stretch required to land on home, or on the dominant if the tune stops on a
question, and with a reward for approaching it by a cadence.

**The voicing** (`js/voicing.js`) tries every close and open arrangement of the
chord that stays below the tune and picks the one that moves least. Bigger
chords leave the root to the bass. If the tune goes very low, the chords go
above it instead.

**The key** is found by comparing the notes with Krumhansl and Kessler's key
profiles, with extra weight on where the tune ends.

| File | What it holds |
|---|---|
| `js/theory.js` | Notes, chord types, the palette |
| `js/reharm.js` | Choosing chords, planning phrases, reasons, key and tempo finding |
| `js/voicing.js` | Voice leading and bass |
| `js/patterns.js` | Accompaniment patterns |
| `js/tunes.js` | Starter tunes |
| `js/engine.js` | The instrument: live playing, looper, versions, timing |
| `js/audio.js` | The built-in synth |
| `js/midi.js` | MIDI in, out and Learn |
| `js/ui.js`, `js/main.js` | The page and the computer keyboard |

The music and the instrument run without a browser, so `test/` covers both.

## Limits

- It listens to one tune line. If you play chords, it harmonises the newest note.
- It assumes one key for the whole tune.
- Safari, and any browser on an iPhone or iPad, has no Web MIDI. Touch works.

The starter tunes are traditional or long out of copyright.
