import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Pitch, Score } from '../model/types';
import type { Proof } from '../data/api';
import { useI18n, type MsgKey } from '../i18n';
import { prepareRenderXml } from '../render/prepare';
import {
  addChordNote,
  appendMeasure,
  cursorAtNote,
  deleteNote,
  divisionsFor,
  locate,
  parseDoc,
  removeLastMeasure,
  setDuration,
  setLetter,
  stepSemitone,
  toggleDot,
  toggleTie,
  writeAtCursor,
  type EditErrorCode,
  type EditResult,
} from '../edit/ops';
import { advanceQ, cursorNoteId, moveQ, toCursor, toQ, type QCursor } from '../edit/cursor';
import { chordHead, fixSyllabic, getLyric, lyricDrift, shiftLyrics, sungNotes, versesIn, writeLyric } from '../edit/lyrics';
import { chordAt, setChordAt } from '../edit/harmony';
import { ScoreView, type ScoreApi } from './ScoreView';
import { PdfPane } from './PdfPane';
import { LyricCopyDialog } from './LyricCopyDialog';

export type ApplyResult = { ok: true; result: EditResult } | { ok: false; code: EditErrorCode | 'error' };

interface Props {
  xml: string;
  score: Score;
  tempo: number;
  apply: (fn: (doc: Document) => EditResult) => ApplyResult;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  proof: Proof;
  onToggleProof: (measure: number) => void;
  pdf: { data: ArrayBuffer | null; busy: boolean; onUpload: (f: File) => void; onRemove: () => void };
  /** open in input mode at the first measure (new songs) */
  startInInput?: boolean;
  /** Sing Along karaoke line overrides (song setting), keyed by syllable note id */
  karaokeBreaks?: Record<string, 'break' | 'join'>;
  onKaraokeBreak?: (noteId: string, value: 'break' | 'join' | null) => void;
}

type Mode = 'select' | 'input' | 'lyrics' | 'chords';
const DURATION_KEYS: Record<string, number> = { '3': 0.25, '4': 0.5, '5': 1, '6': 2, '7': 4 };
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

export function NoteEditor({ xml, score, tempo, apply, undo, redo, canUndo, canRedo, proof, onToggleProof, pdf, startInInput, karaokeBreaks, onKaraokeBreak }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>(startInInput ? 'input' : 'select');
  const [selected, setSelected] = useState<string | null>(null);
  const [cursor, setCursor] = useState<QCursor | null>(startInInput ? { part: 0, measure: 0, staff: '1', voice: '1', q: 0 } : null);
  const [durKey, setDurKey] = useState('5');
  const [dotted, setDotted] = useState(false);
  const [verse, setVerse] = useState(1);
  const [extraVerses, setExtraVerses] = useState(0);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [showPdf, setShowPdf] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [overlay, setOverlay] = useState<{ kind: 'lyric' | 'chord'; noteId: string; value: string } | null>(null);
  const apiRef = useRef<ScoreApi | null>(null);

  // the editor always shows the original key (proofreading against the original PDF)
  const renderXml = useMemo(() => prepareRenderXml(xml, score, { tempo, transpose: null }), [xml, score, tempo]);
  const doc = useMemo(() => parseDoc(xml), [xml]);
  const cursorId = useMemo(() => (mode === 'input' && cursor ? safe(() => cursorNoteId(doc, cursor)) : null), [mode, cursor, doc]);
  const verses = useMemo(() => {
    const v = versesIn(doc);
    for (let i = 0; i < extraVerses; i++) v.push(v[v.length - 1] + 1);
    return v;
  }, [doc, extraVerses]);
  const measureMarks = useMemo(() => {
    if (!showProof) return undefined;
    const m = new Map<number, 'checked' | 'flagged'>();
    for (const i of proof.checked) m.set(i, proof.flagged.includes(i) ? 'flagged' : 'checked');
    return m;
  }, [proof, showProof]);

  const quarters = DURATION_KEYS[durKey] * (dotted ? 1.5 : 1);

  const run = (fn: (doc: Document) => EditResult): EditResult | null => {
    const r = apply(fn);
    if (!r.ok) {
      setMessage({ error: true, text: r.code === 'error' ? t('common.error') : t(`edit.error.${r.code}` as MsgKey) });
      return null;
    }
    setMessage(null);
    if (r.result.select) setSelected(r.result.select);
    return r.result;
  };

  // --- actions ---------------------------------------------------------------
  // Shift+letter in input mode adds to the last *note* written (not a rest written after it)
  const lastNote = useRef<string | null>(null);
  const writeNote = (step: Pitch['step'] | null) => {
    if (!cursor) return;
    const c = cursor;
    const res = run((d) => {
      const dur = divisionsFor(d, c.part, c.measure, quarters);
      return writeAtCursor(d, toCursor(d, c), step, dur);
    });
    // measure lengths/count don't change by writing a note, so the pre-edit doc is fine here
    if (res) {
      setCursor(advanceQ(doc, c, quarters));
      if (step !== null && res.select) lastNote.current = res.select;
    }
  };

  const setDurationOfSelected = (key: string, dot = false) => {
    if (!selected) return;
    const q = DURATION_KEYS[key] * (dot ? 1.5 : 1);
    const id = selected;
    run((d) => {
      const l = locate(d, id);
      const part = Array.from(d.documentElement.children).filter((c) => c.tagName === 'part').indexOf(l.part);
      return setDuration(d, id, divisionsFor(d, part, l.measureIndex, q));
    });
  };

  const startInput = () => {
    let c: QCursor | null = null;
    if (selected) c = safe(() => toQ(doc, cursorAtNote(doc, selected)));
    c ??= { part: 0, measure: 0, staff: '1', voice: '1', q: 0 };
    setCursor(c);
    setMode('input');
  };

  const selectNeighbour = (dir: 1 | -1) => {
    if (!selected) return;
    const c = safe(() => toQ(doc, cursorAtNote(doc, selected)));
    if (!c) return;
    const next = moveQ(doc, c, dir);
    const id = cursorNoteId(doc, next);
    if (id) {
      setSelected(id);
      apiRef.current?.scrollToId(id);
    }
  };

  // --- lyric alignment -------------------------------------------------------------
  const shift = (dir: 'later' | 'earlier') => {
    const id = overlay?.kind === 'lyric' ? overlay.noteId : selected;
    if (!id) return setMessage({ error: true, text: t('edit.shift.pick') });
    setOverlay(null);
    let dropped: string | null = null;
    const r = run((d) => {
      const x = shiftLyrics(d, score, id, verse, dir);
      dropped = x.dropped;
      return { touched: x.touched, select: id };
    });
    if (r && dropped && dir === 'later') setMessage({ error: true, text: t('edit.shift.dropped', { text: dropped }) });
  };
  const drift = useMemo(() => lyricDrift(score, verse), [score, verse]);
  const staffName = (partId: string, staff: number) => {
    const p = score.parts.find((x) => x.id === partId);
    return p ? (p.staves > 1 ? `${p.name} ${staff}` : p.name) : partId;
  };

  // --- lyrics / chords overlay ----------------------------------------------------
  const lineFor = (noteId: string) => {
    const n = score.notes.find((x) => x.id === noteId);
    return n ? sungNotes(score, doc, n.partId, n.staff, n.srcVoice) : [];
  };
  // an upper chord tone stands for its chord: lyrics and chord symbols live on the first written note
  const headOf = (noteId: string) => safe(() => chordHead(locate(doc, noteId).note).getAttribute('id')) ?? noteId;
  const openLyric = (clickedId: string) => {
    const noteId = headOf(clickedId);
    const note = safe(() => locate(doc, noteId).note);
    if (!note) return;
    setSelected(noteId);
    setOverlay({ kind: 'lyric', noteId, value: getLyric(note, verse)?.text ?? '' });
    apiRef.current?.scrollToId(noteId);
  };
  const commitLyric = (value: string, action: 'next' | 'hyphen' | 'extend' | 'prev' | 'close') => {
    if (!overlay) return;
    const id = overlay.noteId;
    const line = lineFor(id);
    const text = value.trim();
    const current = safe(() => getLyric(locate(doc, id).note, verse));
    // moving on without retyping keeps an existing hyphen/extender
    const keep = current && current.text === text && action !== 'hyphen' && action !== 'extend';
    const want = {
      text,
      hyphenAfter: action === 'hyphen' || (!!keep && current!.hyphenAfter),
      extend: action === 'extend' || (!!keep && current!.extend),
    };
    const empty = !want.text && !want.extend;
    const changed = current ? empty || current.text !== want.text || current.hyphenAfter !== want.hyphenAfter || current.extend !== want.extend : !empty;
    if (changed) {
      run((d) => {
        const l = locate(d, id);
        writeLyric(l.note, verse, empty ? null : want);
        fixSyllabic(d, line, verse);
        return { touched: [l.measureIndex], select: id };
      });
    }
    if (action === 'close') return setOverlay(null);
    const i = line.indexOf(id);
    const nextId = i < 0 ? undefined : line[i + (action === 'prev' ? -1 : 1)]; // not on the line (e.g. tie continuation): stop
    if (!nextId) return setOverlay(null);
    setTimeout(() => openLyricFresh(nextId), 0);
  };
  // the next note's syllable is untouched by the edit just made, so the current doc is fine
  const openLyricFresh = (noteId: string) => {
    const note = safe(() => locate(doc, noteId).note);
    setSelected(noteId);
    setOverlay({ kind: 'lyric', noteId, value: note ? getLyric(note, verse)?.text ?? '' : '' });
    apiRef.current?.scrollToId(noteId);
  };
  const openChord = (clickedId: string) => {
    const noteId = headOf(clickedId);
    setSelected(noteId);
    setOverlay({ kind: 'chord', noteId, value: safe(() => chordAt(doc, noteId)) ?? '' });
  };
  const commitChord = (value: string, move: 0 | 1) => {
    if (!overlay) return;
    const id = overlay.noteId;
    const before = safe(() => chordAt(doc, id)) ?? '';
    if (value.trim() !== before) {
      const ok = run((d) => setChordAt(d, id, value));
      if (!ok) return;
    }
    if (!move) return setOverlay(null);
    const line = lineFor(id);
    const i = line.indexOf(id);
    const nextId = i < 0 ? undefined : line[i + 1];
    if (!nextId) return setOverlay(null);
    setTimeout(() => {
      setSelected(nextId);
      setOverlay({ kind: 'chord', noteId: nextId, value: safe(() => chordAt(doc, nextId)) ?? '' });
      apiRef.current?.scrollToId(nextId);
    }, 0);
  };

  // overlay position follows the note (re-render, scroll)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!overlay) return;
    let raf = 0;
    const place = () => {
      const r = apiRef.current?.rectOf(overlay.noteId);
      if (r) setPos({ left: Math.max(4, Math.min(window.innerWidth - 130, r.left - 20)), top: Math.min(window.innerHeight - 40, r.bottom + (overlay.kind === 'lyric' ? 20 : -70)) });
      else raf = requestAnimationFrame(place);
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [overlay, renderXml]);

  // --- keyboard --------------------------------------------------------------------
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, select, textarea, [contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      return redo();
    }
    if (mode === 'lyrics' && e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      return shift(e.key === 'ArrowRight' ? 'later' : 'earlier');
    }
    if (mod || e.altKey) return;
    const upper = e.key.length === 1 ? e.key.toUpperCase() : e.key;

    if (mode === 'input') {
      if (e.key === 'Escape') return setMode('select');
      if (LETTERS.includes(upper) && !e.shiftKey) return void (e.preventDefault(), writeNote(upper as Pitch['step']));
      if (LETTERS.includes(upper) && e.shiftKey && (lastNote.current ?? selected)) {
        const target = (lastNote.current ?? selected)!;
        return void run((d) => addChordNote(d, target, upper as Pitch['step']));
      }
      if (e.key === '0') return writeNote(null);
      if (DURATION_KEYS[e.key]) return setDurKey(e.key);
      if (e.key === '.') return setDotted((x) => !x);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (cursor) setCursor(moveQ(doc, cursor, e.key === 'ArrowRight' ? 1 : -1));
        return;
      }
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && selected) {
        e.preventDefault();
        return void run((d) => stepSemitone(d, selected, e.key === 'ArrowUp' ? 1 : -1));
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selected) return void run((d) => deleteNote(d, selected));
      if (upper === 'T' && selected) return void run((d) => toggleTie(d, selected));
      return;
    }

    if (mode === 'select') {
      if (upper === 'N') return startInput();
      if (!selected) return;
      if (e.key === 'Escape') return setSelected(null);
      if (LETTERS.includes(upper)) {
        e.preventDefault();
        return void run((d) => (e.shiftKey ? addChordNote(d, selected, upper as Pitch['step']) : setLetter(d, selected, upper as Pitch['step'])));
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        return void run((d) => stepSemitone(d, selected, e.key === 'ArrowUp' ? 1 : -1));
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        return selectNeighbour(e.key === 'ArrowRight' ? 1 : -1);
      }
      if (DURATION_KEYS[e.key]) {
        setDurKey(e.key);
        return setDurationOfSelected(e.key);
      }
      if (e.key === '.') return void run((d) => toggleDot(d, selected));
      if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '0') return void run((d) => deleteNote(d, selected));
      if (upper === 'T') return void run((d) => toggleTie(d, selected));
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const onNoteClick = (id: string) => {
    if (mode === 'lyrics') return openLyric(id);
    if (mode === 'chords') return openChord(id);
    if (mode === 'input') {
      const c = safe(() => toQ(doc, cursorAtNote(doc, id)));
      if (c) setCursor(c);
    }
    setSelected(id);
  };

  const help = t(`edit.help.${mode}` as MsgKey);
  const staves = score.parts.flatMap((p, pi) => Array.from({ length: p.staves }, (_, s) => ({ pi, staff: String(s + 1), name: p.staves > 1 ? `${p.name} ${s + 1}` : p.name })));

  const editor = (
    <div className="note-editor">
      <div className="edit-toolbar" role="toolbar">
        <span className="group">
          {(['select', 'input', 'lyrics', 'chords'] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'selected' : ''} onClick={() => (m === 'input' ? startInput() : (setMode(m), setOverlay(null)))}>
              {t(`edit.mode.${m}` as MsgKey)}
            </button>
          ))}
        </span>
        <span className="group">
          <button onClick={undo} disabled={!canUndo} title="Ctrl/⌘+Z">
            ↶ {t('edit.undo')}
          </button>
          <button onClick={redo} disabled={!canRedo} title="Ctrl/⌘+Shift+Z">
            ↷ {t('edit.redo')}
          </button>
        </span>
        {(mode === 'select' || mode === 'input') && (
          <>
            <span className="group" role="group" aria-label="duration">
              {Object.keys(DURATION_KEYS).map((k) => (
                <button
                  key={k}
                  className={durKey === k ? 'selected' : ''}
                  title={`${t(`edit.duration.${k}` as MsgKey)} (${k})`}
                  onClick={() => {
                    setDurKey(k);
                    if (mode === 'select') setDurationOfSelected(k, false);
                  }}
                >
                  {t(`edit.duration.${k}` as MsgKey)}
                </button>
              ))}
              <button className={dotted && mode === 'input' ? 'selected' : ''} onClick={() => (mode === 'input' ? setDotted((x) => !x) : selected && run((d) => toggleDot(d, selected)))}>
                {t('edit.dot')}
              </button>
            </span>
            <span className="group">
              <button onClick={() => (mode === 'input' ? writeNote(null) : selected && run((d) => deleteNote(d, selected)))}>{t('edit.rest')}</button>
              <button onClick={() => selected && run((d) => toggleTie(d, selected))} disabled={!selected}>
                {t('edit.tie')}
              </button>
              <button onClick={() => run(appendMeasure)}>{t('edit.addMeasure')}</button>
              <button onClick={() => run(removeLastMeasure)}>{t('edit.removeMeasure')}</button>
            </span>
          </>
        )}
        {mode === 'input' && cursor && (
          <span className="group">
            <label className="inline">
              {t('edit.inputVoice')}
              <select
                value={`${cursor.part}|${cursor.staff}`}
                onChange={(e) => {
                  const [pi, staff] = e.target.value.split('|');
                  setCursor({ part: Number(pi), staff, voice: cursor.voice, measure: cursor.measure, q: 0 });
                }}
              >
                {staves.map((s) => (
                  <option key={`${s.pi}|${s.staff}`} value={`${s.pi}|${s.staff}`}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select value={cursor.voice} onChange={(e) => setCursor({ ...cursor, voice: e.target.value })} aria-label="voice">
                {['1', '2'].map((v) => (
                  <option key={v} value={v}>
                    {t('edit.voiceNo', { n: v })}
                  </option>
                ))}
              </select>
            </label>
          </span>
        )}
        {mode === 'lyrics' && (
          <span className="group">
            <select value={verse} onChange={(e) => setVerse(Number(e.target.value))} aria-label="verse">
              {verses.map((v) => (
                <option key={v} value={v}>
                  {t('edit.verse', { n: v })}
                </option>
              ))}
            </select>
            <button onClick={() => (setExtraVerses((x) => x + 1), setVerse(verses[verses.length - 1] + 1))}>{t('edit.addVerse')}</button>
            <button onClick={() => setCopyOpen(true)}>{t('edit.copyLyrics')}</button>
            <button onClick={() => shift('earlier')} title={t('edit.shift.earlierHint')}>
              ← {t('edit.shift.earlier')}
            </button>
            <button onClick={() => shift('later')} title={t('edit.shift.laterHint')}>
              {t('edit.shift.later')} →
            </button>
            {onKaraokeBreak && selected && (
              <label className="inline" title={t('edit.karaoke.hint')}>
                🎤 {t('edit.karaoke')}
                <select
                  value={karaokeBreaks?.[selected] ?? ''}
                  onChange={(e) => onKaraokeBreak(selected, (e.target.value || null) as 'break' | 'join' | null)}
                >
                  <option value="">{t('edit.karaoke.auto')}</option>
                  <option value="break">{t('edit.karaoke.break')}</option>
                  <option value="join">{t('edit.karaoke.join')}</option>
                </select>
              </label>
            )}
          </span>
        )}
        <span className="group">
          <button className={showProof ? 'selected' : ''} onClick={() => setShowProof((x) => !x)}>
            ✓ {t('edit.proofread')}
          </button>
          <button className={showPdf ? 'selected' : ''} onClick={() => setShowPdf((x) => !x)}>
            📄 {t('edit.pdf')}
          </button>
        </span>
      </div>
      {showProof && (
        <div className="proof-panel" aria-label={t('edit.proofread')}>
          <strong>
            {t('proof.progress', { done: proof.checked.length, total: score.measures.length })}
            {proof.flagged.length ? ` · ${t('proof.flagged', { n: proof.flagged.length })}` : ''}
          </strong>
          {score.measures.map((m) => {
            const checked = proof.checked.includes(m.index);
            const flagged = proof.flagged.includes(m.index);
            return (
              <button key={m.index} className={flagged ? 'flagged' : checked ? 'checked' : ''} onClick={() => onToggleProof(m.index)} title={t('proof.hint')}>
                {m.label}
              </button>
            );
          })}
        </div>
      )}
      {showProof && drift.reference && drift.staves.some((x) => x.measures.length) && (
        <div className="drift-panel" aria-label={t('proof.drift')}>
          <strong title={t('proof.driftHint', { ref: staffName(drift.reference.partId, drift.reference.staff) })}>
            {t('proof.drift', { ref: staffName(drift.reference.partId, drift.reference.staff) })}
          </strong>
          {drift.staves
            .filter((x) => x.measures.length)
            .map((x) => (
              <span key={`${x.partId}|${x.staff}`} className="drift-row">
                {staffName(x.partId, x.staff)}:
                {x.measures.slice(0, 8).map((mi) => (
                  <button key={mi} onClick={() => apiRef.current?.scrollToId(`m${mi}`)}>
                    {score.measures[mi]?.label ?? mi + 1}
                  </button>
                ))}
                {x.measures.length > 8 ? ` +${x.measures.length - 8}` : ''}
              </span>
            ))}
        </div>
      )}
      <div className="edit-status">
        {message ? <span className={message.error ? 'error' : ''}>{message.text}</span> : <span>{help}</span>}
        {' · '}
        <span>{t('edit.originalKeyNote')}</span>
      </div>
      <ScoreView xml={renderXml} selectedId={selected} cursorId={cursorId} measureMarks={measureMarks} apiRef={apiRef} onNoteClick={onNoteClick} />
      {overlay && pos && (
        <input
          className="overlay-input"
          style={pos}
          autoFocus
          aria-label={overlay.kind === 'lyric' ? t('edit.mode.lyrics') : t('edit.mode.chords')}
          value={overlay.value}
          onChange={(e) => setOverlay({ ...overlay, value: e.target.value })}
          onKeyDown={(e) => {
            const input = e.currentTarget;
            // read the value after the IME has committed any Hangul being composed
            const later = (fn: (v: string) => void) => {
              e.preventDefault();
              setTimeout(() => fn(input.value), 0);
            };
            if (overlay.kind === 'chord') {
              if (e.key === 'Enter') return later((v) => commitChord(v, 0));
              if (e.key === 'Tab') return later((v) => commitChord(v, 1));
              if (e.key === 'Escape') return setOverlay(null);
              return;
            }
            if (e.code === 'Space' || (e.key === 'Tab' && !e.shiftKey)) return later((v) => commitLyric(v, 'next'));
            if (e.key === 'Tab' && e.shiftKey) return later((v) => commitLyric(v, 'prev'));
            if (e.key === '-') return later((v) => commitLyric(v, 'hyphen'));
            if (e.key === '_') return later((v) => commitLyric(v, 'extend'));
            if (e.key === 'Enter') return later((v) => commitLyric(v, 'close'));
            if (e.key === 'Escape') return setOverlay(null);
          }}
        />
      )}
      {copyOpen && <LyricCopyDialog score={score} doc={doc} verse={verse} apply={run} onClose={() => setCopyOpen(false)} />}
    </div>
  );

  if (!showPdf) return editor;
  return (
    <div className="split">
      <PdfPane data={pdf.data} busy={pdf.busy} onUpload={pdf.onUpload} onRemove={pdf.onRemove} />
      {editor}
    </div>
  );
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
