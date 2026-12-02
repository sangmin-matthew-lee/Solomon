import { useMemo, useState } from 'react';
import type { NoteEvent, ResolvedScore, ScoreSettings, Voice } from '../model/types';
import { defaultPartsPerStaff, defaultRole, resolveScore } from '../model/voices';
import type { StoredModel } from '../data/api';
import { useI18n } from '../i18n';
import { ScoreView, type MeasureRange } from './ScoreView';

interface Props {
  model: StoredModel;
  xml: string;
  onChange: (settings: ScoreSettings) => void;
}

type BulkAction = 'split' | 'upper' | 'lower' | 'both';

/** Explicit top/bottom split for one staff over a range (§5 rules 1.3/1.4, applied by hand). */
export function splitAssignments(notes: NoteEvent[], up: string, lo: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const byOnset = new Map<number, NoteEvent[]>();
  for (const n of notes) {
    if (!byOnset.has(n.onset)) byOnset.set(n.onset, []);
    byOnset.get(n.onset)!.push(n);
  }
  for (const group of byOnset.values()) {
    if (group.length === 1) {
      out[group[0].id] = [up, lo];
      continue;
    }
    const sorted = [...group].sort((a, b) => b.midi - a.midi);
    sorted.forEach((n, i) => (out[n.id] = [i === 0 ? up : lo]));
  }
  return out;
}

export function VoiceAssignment({ model, xml, onChange }: Props) {
  const { t } = useI18n();
  const { score, settings } = model;
  const rs: ResolvedScore = useMemo(() => resolveScore(score, settings), [score, settings]);
  const noteById = useMemo(() => new Map(score.notes.map((n) => [n.id, n])), [score]);
  const voiceById = useMemo(() => new Map(rs.voices.map((v) => [v.id, v])), [rs]);

  const noteColors = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [id, vs] of rs.assignment) m.set(id, vs.map((v) => voiceById.get(v)?.color ?? '#000'));
    return m;
  }, [rs, voiceById]);

  const set = (patch: Partial<ScoreSettings>) => onChange({ ...settings, ...patch });

  // --- note picker ---
  const [picked, setPicked] = useState<{ noteId: string; x: number; y: number } | null>(null);
  const pickedNote = picked ? noteById.get(picked.noteId) : undefined;
  const staffVoices = (n: NoteEvent): Voice[] => rs.voices.filter((v) => v.partId === n.partId && v.staff === n.staff);
  const assign = (noteId: string, ids: string[] | null) => {
    const next = { ...settings.assignments };
    if (ids) next[noteId] = ids;
    else delete next[noteId];
    set({ assignments: next });
    setPicked(null);
  };

  // --- range + bulk ---
  const [rangeMode, setRangeMode] = useState<null | { from?: number }>(null);
  const [range, setRange] = useState<MeasureRange | null>(null);
  const twoPartStaves = useMemo(() => {
    const seen = new Map<string, { up: Voice; lo: Voice }>();
    for (const v of rs.voices) {
      if (v.position === 'single' || !v.partId) continue;
      const key = `${v.partId}|${v.staff}`;
      const e = seen.get(key) ?? ({} as { up: Voice; lo: Voice });
      if (v.position === 'upper') e.up = v;
      else e.lo = v;
      seen.set(key, e);
    }
    return [...seen.entries()];
  }, [rs]);
  const [bulkStaff, setBulkStaff] = useState<string>('');
  const [bulkAction, setBulkAction] = useState<BulkAction>('split');
  const staffKey = bulkStaff || twoPartStaves[0]?.[0] || '';

  const applyBulk = () => {
    if (!range) return;
    const entry = twoPartStaves.find(([k]) => k === staffKey);
    if (!entry) return;
    const [partId, staff] = staffKey.split('|');
    const { up, lo } = entry[1];
    const notes = score.notes.filter((n) => n.partId === partId && n.staff === Number(staff) && n.measure >= range.from && n.measure <= range.to);
    const next = { ...settings.assignments };
    const ids = { upper: [up.id], lower: [lo.id], both: [up.id, lo.id] };
    if (bulkAction === 'split') Object.assign(next, splitAssignments(notes, up.id, lo.id));
    else for (const n of notes) next[n.id] = ids[bulkAction];
    set({ assignments: next });
  };

  const onMeasureTap = (m: number) => {
    if (!rangeMode) return;
    if (rangeMode.from === undefined) {
      setRangeMode({ from: m });
      setRange({ from: m, to: m });
    } else {
      setRange({ from: Math.min(rangeMode.from, m), to: Math.max(rangeMode.from, m) });
      setRangeMode(null);
    }
  };

  const overrideCount = Object.keys(settings.assignments).length;
  const label = (m: number) => score.measures[m]?.label ?? String(m + 1);

  return (
    <div className="voice-assign">
      <section className="card">
        <h3>{t('voices.parts')}</h3>
        <table className="parts-table">
          <tbody>
            {score.parts.map((p) => {
              const role = settings.partRoles[p.id] ?? defaultRole(p);
              const pps = settings.partsPerStaff[p.id] ?? defaultPartsPerStaff(p, score.notes);
              const voices = rs.voices.filter((v) => v.partId === p.id);
              return (
                <tr key={p.id}>
                  <th>{p.name}</th>
                  <td>
                    <select aria-label={t('voices.role')} value={role} onChange={(e) => set({ partRoles: { ...settings.partRoles, [p.id]: e.target.value as 'vocal' | 'accomp' } })}>
                      <option value="vocal">{t('voices.role.vocal')}</option>
                      <option value="accomp">{t('voices.role.accomp')}</option>
                    </select>
                  </td>
                  <td>
                    {role === 'vocal' &&
                      pps.map((n, i) => (
                        <label key={i} className="inline">
                          {p.staves > 1 ? `${i + 1}: ` : ''}
                          {t('voices.staffParts')}{' '}
                          <select
                            value={n}
                            onChange={(e) => {
                              const next = [...pps];
                              next[i] = Number(e.target.value);
                              set({ partsPerStaff: { ...settings.partsPerStaff, [p.id]: next } });
                            }}
                          >
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                          </select>
                        </label>
                      ))}
                  </td>
                  <td>
                    {voices.map((v) => (
                      <label key={v.id} className="inline">
                        <span className="swatch" style={{ background: v.color }} />
                        <input
                          list="voice-labels"
                          size={6}
                          aria-label={t('voices.label')}
                          value={settings.voiceLabels[v.id] ?? v.label}
                          onChange={(e) => set({ voiceLabels: { ...settings.voiceLabels, [v.id]: e.target.value } })}
                        />
                      </label>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <datalist id="voice-labels">
          {['S', 'A', 'T', 'B'].map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
        <div className="legend">
          {rs.voices.map((v) => (
            <span key={v.id}>
              <span className="swatch" style={{ background: v.color }} /> {v.label}
            </span>
          ))}
        </div>
      </section>

      <section className="card toolbar">
        <span className="muted">{t('voices.clickHint')}</span>
        {twoPartStaves.length > 0 && (
          <>
            <button className={rangeMode ? 'selected' : ''} onClick={() => setRangeMode(rangeMode ? null : {})}>
              {t('voices.selectRange')}
            </button>
            {range && !rangeMode && (
              <>
                <span>{t('voices.rangeSelected', { from: label(range.from), to: label(range.to) })}</span>
                {twoPartStaves.length > 1 && (
                  <select aria-label={t('voices.bulk.staff')} value={staffKey} onChange={(e) => setBulkStaff(e.target.value)}>
                    {twoPartStaves.map(([k, { up, lo }]) => (
                      <option key={k} value={k}>
                        {up.label}/{lo.label}
                      </option>
                    ))}
                  </select>
                )}
                <select value={bulkAction} onChange={(e) => setBulkAction(e.target.value as BulkAction)}>
                  <option value="split">{t('voices.bulk.split')}</option>
                  <option value="upper">{t('voices.bulk.allUpper')}</option>
                  <option value="lower">{t('voices.bulk.allLower')}</option>
                  <option value="both">{t('voices.bulk.allBoth')}</option>
                </select>
                <button className="primary" onClick={applyBulk}>
                  {t('voices.bulk.apply')}
                </button>
              </>
            )}
          </>
        )}
        {overrideCount > 0 && (
          <>
            <span>{t('voices.overrides', { n: overrideCount })}</span>
            <button onClick={() => set({ assignments: {} })}>{t('voices.resetAll')}</button>
          </>
        )}
      </section>

      <ScoreView
        xml={xml}
        noteColors={noteColors}
        range={range}
        onMeasureTap={onMeasureTap}
        onMeasureDrag={twoPartStaves.length ? (r) => (setRange(r), setRangeMode(null)) : undefined}
        onNoteClick={rangeMode ? undefined : (noteId, at) => setPicked({ noteId, ...at })}
      />

      {picked && pickedNote && (
        <div className="popover-backdrop" onClick={() => setPicked(null)}>
          <div className="popover" style={{ left: Math.min(picked.x, window.innerWidth - 220), top: Math.min(picked.y + 8, window.innerHeight - 220) }} onClick={(e) => e.stopPropagation()}>
            <strong>{t('voices.noteFor')}</strong>
            {(() => {
              const vs = staffVoices(pickedNote);
              const current = rs.assignment.get(pickedNote.id) ?? [];
              if (!vs.length) return <p className="muted">{t('voices.role.accomp')}</p>;
              const options: { label: string; ids: string[] }[] = vs.map((v) => ({ label: v.label, ids: [v.id] }));
              if (vs.length === 2) options.push({ label: t('voices.both'), ids: vs.map((v) => v.id) });
              return (
                <>
                  {options.map((o) => (
                    <button key={o.label} className={o.ids.join() === current.join() ? 'selected' : ''} onClick={() => assign(pickedNote.id, o.ids)}>
                      {o.label}
                    </button>
                  ))}
                  {settings.assignments[pickedNote.id] && <button onClick={() => assign(pickedNote.id, null)}>{t('voices.auto')}</button>}
                  {vs.length === 1 && <p className="muted small">{t('voices.staffParts')}: 1</p>}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

