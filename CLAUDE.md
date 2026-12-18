# Solomon

Praise-team practice and score app. Spec: `PLAN.md`. Phases 1 and 2 are implemented; hosted deploy is held until the user says so.

## Commands

- `npm run dev`: Vite dev server (needs `.env.local`, see `.env.example`)
- `npm test`: Vitest unit tests (fixture tests skip when `fixtures/private/` is missing)
- `npm run typecheck`, `npm run lint`, `npm run build`
- `npx supabase start`: local Supabase (needs Docker). `npx supabase db reset` re-applies `supabase/migrations/`.
- Create a leader (sign-up is disabled): `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/create-leader.mjs email password "Team name"`

## Architecture

- `src/import/parseMusicXml.ts`: MusicXML → internal model (`src/model/types.ts`). Injects deterministic ids
  (`n{part}_{k}` on notes, `m{index}` on first-part measures) into the XML that Verovio renders, so SVG ↔ model link by id.
  Applies §5 rules: split-stem chords advance by the shortest duration, trailing empty one-part measures dropped, measure-length warnings.
- `src/model/voices.ts`: `resolveScore(score, settings)` builds mixer voices and note→voice assignment (rules 1.1–1.5); leader overrides live in `ScoreSettings`.
- `src/render/transposeXml.ts`: transposition is done on the MusicXML DOM (not Verovio's `transpose`) so later key areas can be re-spelled; accidentals are recomputed.
- `src/playback/`: `form.ts` unrolls repeats/voltas/D.C./D.S.; `timeline.ts` builds note events from the model (never Verovio MIDI); `engine.ts` schedules into one instrument + GainNode per voice (`instruments.ts`: piano = public-domain Splendid Grand Piano via shared SampleLoader; choir = FluidR3_GM `choir_aahs` soundfont with our own loop points for notes > 2.6 s).
- `src/render/verovio.worker.ts`: Verovio WASM in a worker, one tall page (continuous scroll). Score XML is untrusted (any leader can write it via the API): the worker renders only `score-partwise` with `inputFrom: 'musicxml'` (`scoreGuard.ts`), every SVG is DOMPurify-sanitized before insertion (`safeSvg.ts`), and `public/_headers` sets a CSP for Cloudflare Pages (update `connect-src` when adding a CDN).
- `src/edit/`: DOM edits on the draft MusicXML (`ops.ts` notes/durations as per-voice event streams, `lyrics.ts`, `harmony.ts`, `newSong.ts`); the model is re-parsed after each edit, undo = stack of XML strings.
- `src/import/nwc/`: `.nwc`/`.nwctxt` → NWCTXT (`nwcFile.ts`, UTF-8 then EUC-KR; older binary 1.30–2.05 via `vendor/` = nwc-viewer `lib/nwc2xml`, GPL-2.0, local changes in `vendor/README.md`) → MusicXML (`nwc2musicxml.ts`, MIT port). Regression tests use `fixtures/nwc2musicxml/` (MIT, committed).
- `src/sing/`: Sing Along (karaoke-style pitch practice). Pure: `scoring.ts` (thresholds/points constants, `scoreNote`), `targets.ts` (one voice's notes from the timeline, verse = repeat pass), `run.ts` (`SingRun`: judge behind the playhead, total, combo), `calibrate.ts`. Audio: `pitch.ts` (pitchy McLeod, MIT) in `pitch.worklet.ts` on the engine's AudioContext (`mic.ts`, browser voice processing off); the engine's `tickAt`/`clockLog` map mic frames to song ticks. UI: `components/SingAlong.tsx`, `SingStage.tsx` (stage + karaoke lines, `sing/lyricLines.ts`), `PitchLane.tsx` (canvas). Nothing is recorded or uploaded. Manual checks: `e2e/MANUAL-sing-along.md`.
- Pitch Practice (`/practice`, public, linked from the team page and shared player): `pages/PracticePage.tsx` + `components/practice/` (SingleNote, ScalePractice, NoteStaff own SVG, MiniKeyboard, PitchMeter, `usePracticeAudio` = own AudioContext + choir + mic). Pure: `sing/notes.ts` (names/octaves/cents), `hold.ts` (pass = ±50 c for 1 s), `scale.ts` (1-2-3-4-5-4-3-2-1, judge, most-off degree), `ranges.ts` (S/A/T/B presets), `device.ts` (shared per-device latency/octave). Vocal Range tab (`RangePractice` → `RangeMeasure` / `RangeResultView`, `OctaveKeyboard`, `RangeStaff`): pure `sing/range.ts` (`RangeSession` state machine, `StepMeter` hold + metrics, `rangeFromSteps`), `comfort.ts` (thresholds, comfortable run), `clefWindow.ts` (readable window per clef), `octaveStack.ts` (octave layers + colour-blind-safe colours), `rangeStore.ts` (`RangeResult` object, localStorage). Manual checks: `e2e/MANUAL-pitch-practice.md`.
- `src/export/`: MIDI (one track per voice, repeats unrolled), downloads; PDF = `components/PrintScore.tsx` (Verovio A4 pages + browser print dialog).
- Data: Supabase. `scores` holds `draft`/`draft_xml` and `published`/`published_xml`; team members read only via the `get_shared_score` / `get_team` RPCs.

## Decisions (agreed with the user)

- React + Vite, npm, Korean/English UI toggle (Korean default), Cloudflare Pages, public repo.
- Leaders: email+password, several leaders each owning their own scores; no sign-up.
- Draft + explicit Publish; share link per song (stable across edits and re-imports), plus a per-leader team page listing published+shared songs. Unshare shows "not available". Hard delete.
- Stored: original upload (Storage `originals/`), model JSON, and render XML.
- Playback follows repeats/voltas/D.C./D.S.; only the first tempo is used (others warned). All lyric verses rendered.
- One merged "Piano" channel for accompaniment; "my part" preset = chosen voice 100 %, all others incl. piano 30 %.
- Member mixer/tempo/loop/divisi saved in localStorage per song. Divisi is the member's choice (default both), playback only.
- Loop: mouse drag on desktop, tap-start/tap-end on touch; loops cover every repeat pass inside the range.
- Transpose is a stored setting: target opening key (spelling chosen by key), nearest direction by default with up/down override; later key areas re-spelled to the simplest key.
- Re-import keeps title, tempo, transpose and link; per-note assignments reset.

## Phase 2 decisions (agreed with the user)

- Note delete → rest; duration change overwrites following notes inside the measure, refused past the barline; MuseScore number keys; select mode + input mode.
- Editing always in the original key. Lyric copy in order, skipping tie continuations, warns on mismatch; any verse. Original PDF is leader-only.
- Proof checklist: a checked measure edited later stays checked but is flagged.
- New song: SATB = four staves; or melody + chords. Chord symbols play as block chords ("Chords" channel) only when there is no accompaniment.
- Exports use the current key/tempo; MIDI one track per voice; PDF via print dialog.
- Player: metronome toggle; count-in (one measure) only on Play; "listen in another key" changes sound and notation, saved per device; explicit Save draft kept.
- Older binary .nwc (1.30–2.05, e.g. 1.70) are converted in the browser with vendored nwc-viewer code; the import adds a "Converted from NoteWorthy Composer x.xx" warning. Only versions it can't read ask for a re-save. Solomon is therefore GPL-2.0.
- Main page: per-song "Posted" switch (on = publish the saved draft if it has unpublished changes + share; off = stop sharing), "Publish changes" when posted but behind the draft, and checkboxes for deleting several scores at once (one confirm).
- S/A/T/B sound: member chooses Choir ("aah", default) or Piano per device; Piano/Chords channels always piano.
- Drifted lyrics (source files that store lyrics as a stream): leader tools = shift syllables one note earlier/later from a note to the end of the part (Alt+←/→), copy lyrics by beat position, and "possibly misaligned" measure hints vs the first lyric staff.

- Sing Along: toggle score view / pitch lane; judgment per note from the median signed cents after an onset grace of min(100 ms, 30 %) (PERFECT ≤25, GREAT ≤50, GOOD ≤100, NORMAL ≤200, else BAD; notes with < 80 ms left are not scored; silence = BAD); total = equal-weight average of note points; combo = GOOD or better; octaves folded unless "Exact octave". Divisi follows the player's setting ("both": closer line). Own part at 30 % while the mic is on (not saved). Seek/loop change start a new run, tempo keeps it; a card after each loop pass, a result screen at the song end; nothing saved except per-device delay and octave mode. Calibration: sing "ta" on 4 beeps + slider. Vocal voices only; tie chain = one note. Pitch view = full-screen dark stage (own design, nothing copied from commercial karaoke): HUD (score with 2 decimals, current judgment + row, combo), lane with glow/burst on PERFECT/GREAT, 2 karaoke lines (phrases end after a held syllable ≥2 beats or at a rest, ≤12 syllables; up to 2 phrases / 14 syllables per line with a space between; Hangul joined inside a phrase, since old NWC hyphens don't mark words; colour fill per syllable). Leader override per syllable in the editor's Lyrics mode (노래방 줄: auto / new line here / keep on previous line), stored in `settings.karaokeBreaks` by note id (reset on re-import). Score view keeps a fixed top bar with score/judgment/combo.
- Pitch Practice: single note = note name + octave, choir reference, pass by holding ±50 cents for 1 s; levels 아주 정확 ≤25 / 좋음 ≤50 / 괜찮음 ≤100 / 벗어남; octave ignored (heard note shown in the target's octave, no octave message) unless "옥타브까지 정확히". Scale = movable 도, 1 beat each, last 2 beats, count-in, guide while singing (or "먼저 듣고 따라하기"), optional semitone rise per round until 솔 leaves the range; summary per round and per session, nothing saved except part, delay and octave mode.
- Vocal Range (음역 측정): start S G3 / A E3 / T B2 / B E2 (changeable); an easy first note goes down first until a miss, then rises a semitone per step from start + 1; pass = ±50 cents for 0.7 s, strict octave; miss = 8 s or skip; end = "더 이상 못 올라가요" or 3 misses in a row after the first pass; range = lowest/highest passed chest note (gaps listed); optional falsetto pass upward from the chest high, reported separately. Result: one-octave keyboard with stacked numbered octave layers (Okabe-Ito) + full-keyboard toggle; treble A3–C6 / bass C2–E4 staves clamped (staff hidden when nothing fits), sharps; comfortable range (estimate) = longest run of ≥3 passed notes marked 편했음 (prefilled: std ≤20 c, lock ≤1.5 s, rms CV ≤0.35). Last result saved on the device only; no voice type or key suggestions yet.
- Visual design "stained glass SATB": colour means a part (ruby S #b0263f, amber A #a35f07, emerald T #18794e, sapphire B #1e5aa8; `PART_COLORS` in `model/voices.ts` = `--part-*` in `index.css`), everything else stone/ink (`--accent` ink for primary/selected), violet `--light` for playback/selection on the score, gold `--gold` for the note to sing (practice target, Sing Along sung syllables/voice line). Four-part glass strip under page headers and on top of the player/editor bars; S/A/T/B buttons are `.part-chip` (filled when selected). Type: Pretendard Variable (OFL), self-hosted dynamic subsets via the `pretendard` npm package. Sing Along stage keeps its layout, colours aligned.

## Rules

- The test fixture is copyrighted: keep it in gitignored `fixtures/private/` and never commit score files (`*.musicxml`, `*.mxl`, `*.pdf`, `*.nwc`). Only exception: the MIT-licensed converter regression files in `fixtures/nwc2musicxml/`.

- Even in auto mode is on, before planning or implementing the functionalities, ask the user about every decision that cannot be inferred from the repository, including edge cases where the right behavior could go either way. Never guess or assume requirements, constraints, or design directions.
- When interviewing the user or presenting multiple implementation options, briefly list the pros and cons of each option, and explicitly show your recommendation along with the reason for that recommendation.
- Do not modify any code or start implementation until the user confirms and answers your questions.

## Git & Push Rules

- Regardless of the mode, never push to the `main` branch without explicit user confirmation. Always ask for confirmation before pushing.
- Never add any AI assistant or tool (e.g., Gemini, Claude, Codex) as a co-author or contributor in commit messages or pull requests (e.g., do not include `Co-authored-by` trailers).
