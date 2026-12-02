# Praise Team Practice & Score App — Project Spec

## 1. Overview

A lightweight web app for a church praise team (choir).

- **Leader (1 person, logged in)**: imports a score, fixes voice assignment, transposes, changes tempo, edits notes, and shares a link.
- **Team members (no login)**: open the shared link and practice. Each person can turn their own voice part up and the others down, slow the tempo, and loop a section.

The main purpose is helping beginners in each section (Soprano / Alto / Tenor / Bass) learn their own part by ear.

This is **not a full DAW**. It is a score viewer/editor with playback. No audio recording, no mixing effects.

### Where scores come from

The team normally shares **scanned PDFs**. Optical music recognition (OMR) on those scans is not accurate enough, especially for Korean lyrics. So the leader gets digital scores in one of three ways:

1. **Find an existing NWC or MusicXML file** for the song. This is the most accurate source.
2. **Run a scanned PDF through an external OMR tool** (e.g. Audiveris, free, AGPLv3) to get MusicXML. Upload it, then fix wrong notes and lyrics in the app by comparing against the original PDF.
3. **Enter the song by hand** in the app (short songs).

That makes **in-app correction** (note editing, lyrics editing, comparing side by side with the original PDF) the most important part of Phase 2.

## 2. Constraints

- **Web app only.** Nothing to install. Team members must be able to open everything from a single link on a phone, tablet, or PC.
- **Input:** mouse + computer keyboard only. No MIDI keyboard support needed.
- **Audio:** a simple piano-like soundfont is enough. No reverb, delay, or other effects.
- **Licensing:** free / open-source libraries only.
- **Cost:** about $0. Use static hosting plus a free-tier database. Do all heavy work (rendering, transposition, playback) in the browser.
- **Language:** the UI can be Korean. Lyrics are Korean and must render correctly.

## 3. Tech Stack

| Area               | Choice                                                                      | Notes                                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language           | TypeScript                                                                  |                                                                                                                                                                                   |
| Build              | Vite                                                                        |                                                                                                                                                                                   |
| Notation rendering | **Verovio** (npm `verovio`, WASM, LGPL-3.0)                                 | Renders MusicXML to SVG and has built-in transposition (`transpose` option: intervals like `"-M2"` or a target tonic like `"g"`, `"bf"`). Tested with v6.4.1 on the fixture file. |
| Playback           | Web Audio API + a piano soundfont sampler (e.g. `smplr`; check its license) |                                                                                                                                                                                   |
| Hosting            | Cloudflare Pages or GitHub Pages                                            | Static only.                                                                                                                                                                      |
| Storage / auth     | Supabase free tier (or similar)                                             | Score storage, share links, and login for the leader only.                                                                                                                        |

**Why not Rust:** the heavy part of this app is notation engraving, and Verovio (C++ compiled to WASM) already handles it. Rust/WASM only pays off for real-time audio DSP, which this app doesn't need.

## 4. Architecture

```
Import (MusicXML) ──► Normalize ──► Internal Score Model ──┬──► MusicXML/MEI ──► Verovio ──► SVG
                                                         │
                                                         └──► Playback Scheduler (Web Audio)
```

- **Internal score model** is the single source of truth. Structure: `parts → voices → note events`. Each note event has an id, measure number, onset (ticks), duration (ticks), pitch, tie info, and lyric.
- **Voices are the unit of mixing.** Each voice gets its own volume, mute, and solo.
- **Drive playback from the internal model, not from Verovio's MIDI output.** Two reasons:
  1. The mixer needs control at the voice level.
  2. When a source measure has bad durations, Verovio stretches that measure for **all** parts. That adds unwanted silences to the vocal parts (see §6).
- **Cursor sync:** map model note ids to the SVG elements Verovio renders (use Verovio `xml:id`s or its timemap) to highlight the current notes and auto-scroll.

## 5. Import Normalization Rules

Run these rules on every import, then show the result in the Voice Assignment screen.

1. **Voice separation**, highest priority first:
   1. Separate parts or staves → one voice each.
   2. `<voice>` numbers within a staff → one voice each.
   3. Chords within a single voice that holds two vocal parts → top note to the upper part, bottom note to the lower part.
   4. Where only one note is written (a unison) → assign it to **both** parts.
   5. The leader can override any assignment by hand (Phase 1 UI).
2. **NWC split-stem chord fix.** Files converted from NoteWorthy Composer can contain "chords" whose notes have different durations (stem-up and stem-down notes of different lengths). Interpret them as follows:
   - All notes in the chord group start at the current cursor.
   - The cursor advances by the **shortest** duration in the group.
   - Longer notes keep sounding past the cursor.
   - Then check that every measure's length matches its time signature, and log a warning for any that don't.
3. **Divisi.** A chord inside a part that is already a single vocal voice (e.g. Alto splitting into two notes) plays both notes by default. A per-voice option lets the user choose "upper only" or "lower only".
4. **Trailing empty measures.** Drop them when they exist in only one part.
5. **Ignore source instrument names and MIDI programs.** NWC exports often contain nonsense values such as Recorder, Piccolo, or Contrabass for vocal parts. Use a unified sound.
6. **Verovio import warnings** for unsupported `heavy-light` barlines and unterminated slurs are acceptable. Don't block on them.

## 6. Test Fixture

File: `그 사랑 내 생명` (Mark Patterson), exported by `nwc2musicxml`, MusicXML 4.0.
**Copyrighted material. Keep it out of any public repo** (e.g. put it in a `.gitignore`d `fixtures/private/` folder).

Known facts about the file:

- 6 parts: `Sop`, `Alt`, `Ten`, `Bas.` (vocal, one staff each) and `R.H.`, `L.H.` (piano).
- 4/4 time, quarter note = 90, `divisions = 16`.
- A major (3 sharps), changing to C major (0 sharps) at measure 53. There is a heavy-light barline there.
- 71 measures. `Sop` has one extra empty measure, 72.
- Korean lyrics (verse 1) in all 4 vocal parts, about 249 syllables per part.
- Unison passages: Soprano and Alto share notes in places, and so do Tenor and Bass.
- Divisi chords: Alto in m24, m50 and m66; Soprano in m60. All four vocal parts split in the final chords, m70–71.
- **`R.H.` has 15 overlong measures** caused by split-stem chords: m6, 14, 24, 25, 26, 32, 36, 40, 50, 51, 54, 55, 62, 66, 67. In total they run 9.5 beats too long. If Verovio's MIDI output is played as-is, the vocal parts get silent gaps in these measures.

Acceptance checks for this fixture:

- [ ] After normalization, every measure in every part is exactly 64 ticks long (4 quarters × 16 divisions).
- [ ] The total length is 284 beats (71 × 4). The un-normalized Verovio MIDI gives 293.5 beats, which is wrong.
- [ ] The mixer shows 4 vocal voices plus piano, each with volume, mute, and solo.
- [ ] Transposing down a major second (`-M2`) gives G major, with B♭ major from measure 53. All parts shift by −2 semitones.
- [ ] Korean lyrics render under all 4 vocal staves.

## 7. Phase 1 — Practice Player + Core Leader Tools

Goal: the leader uploads a score, fixes voices, transposes, and shares a link. Team members open the link and practice their own part.

### Player (team members, no login)

- Open the shared link with no login and no install. The layout must work on phones, tablets, and desktops.
- Render the score with Verovio.
- Playback with a moving cursor and auto-scroll.
- **Per-voice mixer:** a volume slider, mute, and solo for each **voice** (not each staff). Two parts sharing one staff still get separate controls.
- **"My part" preset buttons** (S / A / T / B): set the chosen voice to 100% and the others to about 30%.
- **Tempo slider** from 50% to 120%, showing the resulting BPM next to the original tempo.
- **Loop a section:** drag across measures to select a range, then loop it.
- Show lyrics, and chord symbols when the file has them.
- Divisi option per voice: both notes, upper only, or lower only.

### Leader (logged in)

- Log in (leader account only).
- Import MusicXML (`.xml`, `.musicxml`, `.mxl`).
  - For MuseScore files, the UI tells the leader to export to MusicXML from MuseScore first.
- Run the §5 normalization on import and show any warnings.
- **Voice Assignment screen:** color each note by its voice, and let the leader click a note to reassign it.
- **Transpose:** choose a target key and a sharp/flat spelling preference (e.g. C# vs Db). Chord symbols transpose along with the notes.
- Change the tempo for the whole song.
- **Save and share:** saving creates a share link that stays the same after later edits.

## 8. Phase 2 — Editing, New Songs, Extras

### Player

- Metronome and count-in, each with an on/off toggle.
- "Listen in another key": a personal transposition with a sharp/flat choice. It only affects that listener and is not saved to the score.
- Print / save as PDF.

### Leader

Build these in the order listed. The first three are needed to fix scores that came from OMR.

- **Note editing:**
  - Click a note to select it.
  - ↑ / ↓ moves the pitch by a semitone.
  - Letter keys C–B enter a pitch.
  - Number keys set the duration.
  - Delete a note, insert rests.
  - Undo / redo.
- **Enter and edit Korean lyrics:** click a note, type a syllable, and Space / Tab moves to the next note (like MuseScore lyric entry). Handle syllable hyphens and melisma (one syllable held over several notes). Copy lyrics from one voice to the others, since all four vocal parts usually share the same lyrics.
- **Compare with the original PDF:**
  - The leader can attach the original scanned PDF to a score. It is stored with the score and visible to the leader only by default.
  - Render the PDF in the browser with PDF.js (Apache-2.0).
  - Split view: the original PDF page on one side and the rendered, editable score on the other. Each side scrolls and zooms on its own, and the leader picks which PDF page to show.
  - Editing works in the split view, so the leader can fix notes and lyrics while looking at the original.
  - Measure checklist: the leader can mark measures as "checked" and see proofreading progress (e.g. 42 / 71 measures checked).
- **NWC import** (`.nwc` and `.nwctxt`), done entirely in the browser with no server. Convert NWC to MusicXML first, then run the normal MusicXML import and the §5 normalization, so the rest of the app only ever sees MusicXML.
  1. Read the file. If it starts with the 5 bytes `[NWZ]`, it is an NWC 2.75 binary file: skip 6 bytes and zlib-inflate the rest (`DecompressionStream('deflate')`). The result is a short binary header followed by plain NWCTXT text that starts at `!NoteWorthyComposer(2.75)`. Verified on the converter's sample files.
  2. A `.nwctxt` file is already that text.
  3. Decode the text as UTF-8. If that fails or shows replacement characters, try `euc-kr` (CP949), since older Korean NWC files may use it.
  4. Convert NWCTXT to MusicXML by porting `nwc2musicxml` (github.com/musescore/nwc2musicxml, **MIT license**, Java, about 6k lines) to TypeScript. Use its `TestFiles/` (`.nwc`/`.nwctxt` with expected `.xml`) as regression tests.
  5. If the file starts with something else (NWC versions before 2.75, which use an older binary format), show a clear message asking the leader to open it in NoteWorthy Composer 2.75 and save it again.
- **New song creation:** choose a voicing (SATB, or melody + chords), key, and time signature, then enter notes one at a time on a grid with the keyboard and mouse. No real-time recording or quantization.
- Enter and edit chord symbols.
- Export to MusicXML, MIDI, and PDF.

## 9. Out of Scope (for now)

- Import of `.nwc` files saved by NWC versions before 2.75 (older binary format).
- Real-time recording and quantization.
- Tempo changes within a song (per-section tempo).
- Audio effects such as reverb and delay.
- MIDI keyboard input.
- In-app OMR (converting scanned PDFs to notation). OMR tools such as Audiveris are desktop Java programs, so running one would need a server and break the ~$0 cost goal. They are also not accurate enough to skip manual correction. Use an external OMR tool and fix the result in the app.
