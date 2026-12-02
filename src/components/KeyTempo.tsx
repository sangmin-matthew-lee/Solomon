import type { ScoreSettings } from '../model/types';
import type { StoredModel } from '../data/api';
import { keyName, nearestDirection } from '../model/pitch';
import { keyAreaInterval, keyAreas } from '../render/transposeXml';
import { useI18n } from '../i18n';

// every major key on the line of fifths, so the leader picks the spelling (C♯ vs D♭)
const KEYS = Array.from({ length: 15 }, (_, i) => i - 7);

interface Props {
  model: StoredModel;
  onChange: (settings: ScoreSettings) => void;
}

export function KeyTempo({ model, onChange }: Props) {
  const { t } = useI18n();
  const { score, settings } = model;
  const orig = score.originalKeyFifths;
  const tr = settings.transpose;
  const target = tr?.targetFifths ?? orig;
  const areas = keyAreas(score.measures);
  const label = (f: number) => `${keyName(f)} / ${keyName(f, 'minor')}`;

  const setTarget = (f: number) =>
    onChange({ ...settings, transpose: f === orig ? null : { targetFifths: f, direction: nearestDirection(orig, f) } });

  return (
    <div className="key-tempo stack">
      <section className="card stack">
        <div>
          {t('key.original')}: <strong>{label(orig)}</strong>
        </div>
        <label>
          {t('key.target')}{' '}
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {KEYS.map((f) => (
              <option key={f} value={f}>
                {label(f)}
              </option>
            ))}
          </select>
        </label>
        {tr && (
          <div role="radiogroup" aria-label={t('key.direction')} className="inline-group">
            {t('key.direction')}:
            {(['up', 'down'] as const).map((d) => (
              <label key={d} className="inline">
                <input type="radio" checked={tr.direction === d} onChange={() => onChange({ ...settings, transpose: { ...tr, direction: d } })} />
                {d === 'up' ? t('key.up') : t('key.down')}
              </label>
            ))}
            <button onClick={() => setTarget(orig)}>{t('key.reset')}</button>
          </div>
        )}
        {tr && (
          <div>
            {t('key.areas')}:
            <ul>
              {areas.map((a) => (
                <li key={a.measureLabel}>
                  m{a.measureLabel}: {t('key.preview', { from: keyName(a.fifths), to: keyName(a.fifths + keyAreaInterval(orig, a.fifths, tr).fifths) })}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section className="card stack">
        <label>
          {t('key.tempo')}{' '}
          <input
            type="number"
            min={30}
            max={240}
            key={settings.tempo}
            defaultValue={settings.tempo}
            onBlur={(e) => {
              const v = Math.round(Number(e.target.value));
              if (v >= 30 && v <= 240) onChange({ ...settings, tempo: v });
              else e.target.value = String(settings.tempo);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <span className="muted">{t('key.tempoSource', { bpm: score.sourceTempo })}</span>
      </section>
    </div>
  );
}
