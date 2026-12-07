import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  deleteScore,
  getScore,
  hasUnpublishedChanges,
  publishScore,
  replaceOriginal,
  saveDraft,
  setShared,
  uploadPdf,
  downloadPdf,
  removePdf,
  type Proof,
  type ScoreRow,
  type StoredModel,
} from '../data/api';
import { parseMusicXml } from '../import/parseMusicXml';
import { EditError, parseDoc, serialize, type EditResult } from '../edit/ops';
import { NoteEditor, type ApplyResult } from '../components/NoteEditor';
import { PrintScore } from '../components/PrintScore';
import { download } from '../export/download';
import { exportMidi } from '../export/midi';
import { resolveScore } from '../model/voices';
import { semitoneShift } from '../render/transposeXml';
import { readScoreFile } from '../import/readScoreFile';
import { defaultSettings } from '../model/voices';
import type { ScoreSettings } from '../model/types';
import { prepareRenderXml } from '../render/prepare';
import { useI18n } from '../i18n';
import { LangToggle } from '../App';
import { CopyLink, shareUrl } from '../components/CopyLink';
import { VoiceAssignment } from '../components/VoiceAssignment';
import { KeyTempo } from '../components/KeyTempo';
import { Player } from '../components/Player';
import { importErrorMessage } from './UploadPage';

type Tab = 'edit' | 'voices' | 'key' | 'preview';

const HISTORY_LIMIT = 100;

export function EditorPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [row, setRow] = useState<ScoreRow | null>(null);
  const [model, setModel] = useState<StoredModel | null>(null);
  const [xml, setXml] = useState<string>('');
  const [title, setTitle] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(params.get('new') === '1' ? 'voices' : 'edit');
  const [xmlDirty, setXmlDirty] = useState(false);
  const [proof, setProof] = useState<Proof>({ checked: [], flagged: [] });
  const [history, setHistory] = useState<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  // newest xml for apply() calls made before React re-renders (e.g. two keys in a row)
  const xmlRef = useRef('');
  xmlRef.current = xml;
  const [showWarnings, setShowWarnings] = useState(params.get('new') === '1');

  const load = async () => {
    const r = await getScore(id);
    setRow(r);
    // re-derive the model from the XML so it always matches it (ids are kept)
    const fresh = parseMusicXml(r.draft_xml);
    const t0 = r.draft.score.title || r.title;
    // import-time warnings (e.g. a dropped trailing measure) can't be re-derived from the cleaned XML
    const seen = new Set(fresh.score.warnings.map((w) => w.message));
    const warnings = [...(r.draft.score.warnings ?? []).filter((w) => w.code !== 'measure-length' && !seen.has(w.message)), ...fresh.score.warnings];
    setModel({ score: { ...fresh.score, title: t0, warnings }, settings: r.draft.settings });
    setXml(fresh.renderXml);
    xmlRef.current = fresh.renderXml;
    setTitle(t0);
    setProof(r.proof ?? { checked: [], flagged: [] });
    setDirty(false);
    setXmlDirty(false);
    if (r.pdf_path) downloadPdf(r.pdf_path).then(setPdfData).catch(() => setPdfData(null));
    else setPdfData(null);
  };
  useEffect(() => {
    load().catch((e) => setError(String(e)));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const previewXml = useMemo(() => (model ? prepareRenderXml(xml, model.score, model.settings) : null), [model, xml]);

  if (error) return <div className="page error">{error}</div>;
  if (!row || !model) return <div className="page">{t('common.loading')}</div>;

  const onSettings = (settings: ScoreSettings) => {
    setModel({ ...model, settings });
    setDirty(true);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      await saveDraft(id, title, model, xmlDirty ? xml : undefined, proof);
      await load();
      setHistory({ past: [], future: [] });
    });

  const publish = () =>
    run(async () => {
      if (dirty) await saveDraft(id, title, model, xmlDirty ? xml : undefined, proof);
      await publishScore(id);
      await load();
    });

  const replaceFile = async (file: File | undefined) => {
    if (!file || !window.confirm(t('editor.replaceWarn'))) return;
    await run(async () => {
      try {
        const { score, renderXml } = await readScoreFile(file);
        // keep leader settings that still make sense; per-note assignments refer to old note ids
        const settings: ScoreSettings = { ...defaultSettings(score), tempo: model.settings.tempo, transpose: model.settings.transpose };
        const next = { score: { ...score, title }, settings };
        await replaceOriginal(id, next, renderXml, file);
        await load();
        setShowWarnings(true);
      } catch (e) {
        throw new Error(importErrorMessage(e, t));
      }
    });
  };

  const remove = () => {
    if (!window.confirm(t('editor.deleteConfirm', { title }))) return;
    void run(async () => {
      await deleteScore(id);
      navigate('/');
    });
  };

  /** Run an edit op on the current XML; updates model, history and proofreading flags. */
  const apply = (fn: (doc: Document) => EditResult): ApplyResult => {
    const before = xmlRef.current;
    const doc = parseDoc(before);
    let result: EditResult;
    try {
      result = fn(doc);
    } catch (e) {
      if (e instanceof EditError) return { ok: false, code: e.code };
      console.error(e);
      return { ok: false, code: 'error' };
    }
    const parsed = parseMusicXml(serialize(doc));
    xmlRef.current = parsed.renderXml;
    setXml(parsed.renderXml);
    setModel((m) => (m ? { ...m, score: { ...parsed.score, title } } : m));
    setHistory((h) => ({ past: [...h.past.slice(-HISTORY_LIMIT + 1), before], future: [] }));
    const count = parsed.score.measures.length;
    setProof((p) => ({
      checked: p.checked.filter((m) => m < count),
      flagged: [...new Set([...p.flagged, ...result.touched.filter((m) => p.checked.includes(m))])].filter((m) => m < count),
    }));
    setDirty(true);
    setXmlDirty(true);
    return { ok: true, result };
  };

  const restore = (to: string, from: string, dir: 'undo' | 'redo') => {
    const parsed = parseMusicXml(to);
    xmlRef.current = parsed.renderXml;
    setXml(parsed.renderXml);
    setModel((m) => (m ? { ...m, score: { ...parsed.score, title } } : m));
    setHistory((h) => (dir === 'undo' ? { past: h.past.slice(0, -1), future: [from, ...h.future] } : { past: [...h.past, from], future: h.future.slice(1) }));
    setDirty(true);
    setXmlDirty(true);
  };
  const undo = () => history.past.length && restore(history.past[history.past.length - 1], xmlRef.current, 'undo');
  const redo = () => history.future.length && restore(history.future[0], xmlRef.current, 'redo');

  const toggleProof = (m: number) => {
    setProof((p) =>
      p.checked.includes(m) ? { checked: p.checked.filter((x) => x !== m), flagged: p.flagged.filter((x) => x !== m) } : { checked: [...p.checked, m].sort((a, b) => a - b), flagged: p.flagged },
    );
    setDirty(true);
  };

  const pdfProps = {
    data: pdfData,
    busy: pdfBusy,
    onUpload: (f: File) => {
      setPdfBusy(true);
      uploadPdf(id, f)
        .then(() => f.arrayBuffer())
        .then(setPdfData)
        .catch((e) => setError(String(e)))
        .finally(() => setPdfBusy(false));
    },
    onRemove: () => {
      if (!row.pdf_path && !pdfData) return;
      getScore(id)
        .then((r) => (r.pdf_path ? removePdf(id, r.pdf_path) : undefined))
        .then(() => setPdfData(null))
        .catch((e) => setError(String(e)));
    },
  };

  // exports use the current key and tempo (leader settings)
  const exportAs = (kind: 'musicxml' | 'midi' | 'pdf') => {
    const name = title || 'score';
    if (kind === 'pdf') return setPrinting(true);
    if (kind === 'musicxml') return download(`${name}.musicxml`, previewXml ?? xml, 'application/vnd.recordare.musicxml+xml');
    const rs = resolveScore({ ...model.score, title: name }, model.settings);
    download(`${name}.mid`, exportMidi(rs, model.settings.tempo, semitoneShift(model.score.originalKeyFifths, model.settings.transpose)) as BlobPart, 'audio/midi');
  };

  const pending = hasUnpublishedChanges(row) || dirty;
  const warnings = model.score.warnings;

  return (
    <div className="editor">
      <header className="editor-bar">
        <div className="title-row">
          <Link to="/" onClick={(e) => dirty && !window.confirm(t('editor.leaveUnsaved')) && e.preventDefault()}>
            ← Solomon
          </Link>
          <input
            className="title-input"
            aria-label={t('editor.title')}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
          />
          <LangToggle />
        </div>
        <div className="actions">
          <button onClick={save} disabled={busy || !dirty}>
            {t('editor.save')}
          </button>
          <span className="muted">{dirty ? t('editor.unsaved') : t('editor.saved')}</span>
          <button className="primary" onClick={publish} disabled={busy || !pending} title={t('editor.publishHint')}>
            {t('editor.publish')}
          </button>
          <span className="muted">
            {row.published_at ? t('editor.published', { time: new Date(row.published_at).toLocaleString() }) : t('editor.notPublished')}
            {row.published_at && pending ? ` · ${t('editor.pendingChanges')}` : ''}
          </span>
        </div>
        <div className="actions">
          <span>{t('editor.shareLink')}:</span>
          <CopyLink url={shareUrl(row.share_slug)} />
          <button onClick={() => run(async () => (await setShared(id, !row.is_shared), await load()))} disabled={busy}>
            {row.is_shared ? t('editor.unshare') : t('editor.reshare')}
          </button>
          {!row.is_shared && <span className="badge">{t('home.status.unshared')}</span>}
          <label className="button">
            {t('editor.replaceFile')}
            <input type="file" hidden accept=".xml,.musicxml,.mxl,.mscz,.mscx,.nwc,.nwctxt" onChange={(e) => replaceFile(e.target.files?.[0])} />
          </label>
          <label className="inline" title={t('export.hint')}>
            {t('export.title')}
            <select value="" onChange={(e) => e.target.value && exportAs(e.target.value as 'musicxml' | 'midi' | 'pdf')}>
              <option value="">…</option>
              <option value="musicxml">{t('export.musicxml')}</option>
              <option value="midi">{t('export.midi')}</option>
              <option value="pdf">{t('export.pdf')}</option>
            </select>
          </label>
          <button className="danger" onClick={remove} disabled={busy}>
            {t('editor.delete')}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {warnings.length > 0 && (
          <details open={showWarnings} className="warnings" onToggle={(e) => setShowWarnings((e.target as HTMLDetailsElement).open)}>
            <summary>{t('editor.warnings', { n: warnings.length })}</summary>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w.message}</li>
              ))}
            </ul>
          </details>
        )}
        <nav className="tabs" role="tablist">
          {(['edit', 'voices', 'key', 'preview'] as Tab[]).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'selected' : ''} onClick={() => setTab(k)}>
              {t(`editor.tab.${k}`)}
            </button>
          ))}
        </nav>
      </header>

      {printing && previewXml && <PrintScore xml={previewXml} title={title} onDone={() => setPrinting(false)} />}
      <main className="editor-main">
        {tab === 'edit' && (
          <NoteEditor
            xml={xml}
            score={model.score}
            tempo={model.settings.tempo}
            apply={apply}
            undo={undo}
            redo={redo}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            proof={proof}
            onToggleProof={toggleProof}
            pdf={pdfProps}
            startInInput={params.get('input') === '1'}
            karaokeBreaks={model.settings.karaokeBreaks}
            onKaraokeBreak={(noteId, value) => {
              const next = { ...model.settings.karaokeBreaks };
              if (value) next[noteId] = value;
              else delete next[noteId];
              onSettings({ ...model.settings, karaokeBreaks: next });
            }}
          />
        )}
        {tab === 'voices' && previewXml && <VoiceAssignment model={model} xml={previewXml} onChange={onSettings} />}
        {tab === 'key' && <KeyTempo model={model} onChange={onSettings} />}
        {tab === 'preview' && <Player key={id} model={{ ...model, score: { ...model.score, title } }} xml={xml} storageKey={`solomon.prefs.draft.${id}`} />}
      </main>
    </div>
  );
}
