import { useState } from 'react';
import type { Score } from '../model/types';
import type { EditResult } from '../edit/ops';
import { copyLyrics, staves } from '../edit/lyrics';
import { useI18n } from '../i18n';

interface Props {
  score: Score;
  doc: Document;
  verse: number;
  apply: (fn: (doc: Document) => EditResult) => EditResult | null;
  onClose: () => void;
}

/** Copy one verse from a staff to other staves, in note order (tie continuations skipped). */
export function LyricCopyDialog({ score, doc, verse: initialVerse, apply, onClose }: Props) {
  const { t } = useI18n();
  const list = staves(doc, score);
  const key = (s: { partId: string; staff: number }) => `${s.partId}|${s.staff}`;
  const withLyrics = list.find((s) => score.notes.some((n) => n.partId === s.partId && n.staff === s.staff && n.lyrics.some(Boolean)));
  const [source, setSource] = useState(withLyrics ? key(withLyrics) : list[0] ? key(list[0]) : '');
  const [targets, setTargets] = useState<string[]>([]);
  const [verse, setVerse] = useState(initialVerse);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [byTiming, setByTiming] = useState(false);

  const measureIndex = (label: string) => score.measures.findIndex((m) => m.label === label.trim());

  const go = () => {
    const split = (k: string) => ({ partId: k.split('|')[0], staff: Number(k.split('|')[1]) });
    const range = from || to ? { from: from ? Math.max(0, measureIndex(from)) : 0, to: to ? measureIndex(to) : score.measures.length - 1 } : null;
    let mismatched: string[] = [];
    const ok = apply((d) => {
      const r = copyLyrics(d, score, split(source), targets.map(split), verse, range, byTiming);
      mismatched = r.mismatched;
      return { touched: r.touched };
    });
    if (ok) setResult(mismatched.length ? t('copy.mismatch', { list: mismatched.join(', ') }) : t('copy.done'));
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label={t('copy.title')} onClick={(e) => e.stopPropagation()}>
        <h3>{t('copy.title')}</h3>
        <label>
          {t('copy.source')}{' '}
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            {list.map((s) => (
              <option key={key(s)} value={key(s)}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>{t('copy.targets')}</legend>
          {list
            .filter((s) => key(s) !== source)
            .map((s) => (
              <label key={key(s)} className="inline">
                <input
                  type="checkbox"
                  checked={targets.includes(key(s))}
                  onChange={(e) => setTargets((ts) => (e.target.checked ? [...ts, key(s)] : ts.filter((x) => x !== key(s))))}
                />
                {s.name}
              </label>
            ))}
        </fieldset>
        <label>
          {t('copy.verse')}{' '}
          <input type="number" min={1} max={9} value={verse} onChange={(e) => setVerse(Number(e.target.value) || 1)} style={{ width: '4rem' }} />
        </label>
        <label>
          {t('copy.range')}{' '}
          <input value={from} onChange={(e) => setFrom(e.target.value)} size={4} aria-label="from" /> –{' '}
          <input value={to} onChange={(e) => setTo(e.target.value)} size={4} aria-label="to" />
        </label>
        <label className="inline" title={t('copy.byTimingHint')}>
          <input type="checkbox" checked={byTiming} onChange={(e) => setByTiming(e.target.checked)} /> {t('copy.byTiming')}
        </label>
        {result && <p className={result === t('copy.done') ? '' : 'error'}>{result}</p>}
        <div className="row">
          <button onClick={onClose}>{t('common.close')}</button>
          <button className="primary" onClick={go} disabled={!targets.length}>
            {t('copy.apply')}
          </button>
        </div>
      </div>
    </div>
  );
}
