import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LangToggle } from '../App';
import { RangePractice } from '../components/practice/RangePractice';
import { ScalePractice } from '../components/practice/ScalePractice';
import { SingleNote } from '../components/practice/SingleNote';
import { usePracticeAudio } from '../components/practice/usePracticeAudio';
import { useI18n } from '../i18n';
import { loadDevice, saveDevice } from '../sing/device';
import { PART_COLORS } from '../model/voices';
import { RANGES, type PartLabel } from '../sing/ranges';

const PART_KEY = 'solomon.practice.part';
const PARTS: PartLabel[] = ['S', 'A', 'T', 'B'];

/** Pitch practice for members: no score, no login. Single note, 5-note scale and vocal range modes. */
export function PracticePage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  // only same-site paths as the way back
  const from = params.get('from');
  const back = from && from.startsWith('/') && !from.startsWith('//') ? from : null;
  const [part, setPart] = useState<PartLabel>(() => {
    const p = (params.get('part') ?? localStorage.getItem(PART_KEY) ?? 'S') as PartLabel;
    return PARTS.includes(p) ? p : 'S';
  });
  const [mode, setMode] = useState<'single' | 'scale' | 'range'>('single');
  const [strictOctave, setStrict] = useState(() => loadDevice().strictOctave);
  const audio = usePracticeAudio();
  const range = useMemo(() => RANGES[part], [part]);

  const pickPart = (p: PartLabel) => {
    setPart(p);
    localStorage.setItem(PART_KEY, p);
  };
  const toggleStrict = (on: boolean) => {
    setStrict(on);
    saveDevice({ ...loadDevice(), strictOctave: on });
  };

  return (
    <div className="page practice-page">
      <div className="title-row">
        <h1>{t('practice.title')}</h1>
        {back && <Link to={back}>{t('practice.back')}</Link>}
        <LangToggle />
      </div>

      <nav className="tabs" role="tablist">
        {(['single', 'scale', 'range'] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'selected' : ''} onClick={() => setMode(m)}>
            {t(`practice.mode.${m}`)}
          </button>
        ))}
      </nav>

      <div className="practice-bar">
        <span className="inline-group" role="group" aria-label={t('practice.part')}>
          {t('practice.part')}
          {PARTS.map((p) => (
            <button key={p} className={`part-chip${part === p ? ' selected' : ''}`} aria-pressed={part === p} onClick={() => pickPart(p)} style={{ '--part': PART_COLORS[p] } as CSSProperties}>
              {p}
            </button>
          ))}
        </span>
        {audio.mic === 'on' ? (
          <button onClick={audio.stopMic}>🎤 {t('sing.micOff')}</button>
        ) : (
          <button className="primary" onClick={audio.startMic} disabled={audio.mic === 'starting'}>
            🎤 {audio.mic === 'starting' ? t('sing.micStarting') : t('sing.micOn')}
          </button>
        )}
        {mode !== 'range' && (
          <label className="inline">
            <input type="checkbox" checked={strictOctave} onChange={(e) => toggleStrict(e.target.checked)} /> {t('sing.strictOctave')}
          </label>
        )}
      </div>
      <p className="muted small">
        🔒 {t('sing.privacy')} 🎧 {t('sing.headphones')}
      </p>
      {audio.micError && <p className="error">{t(`sing.err.${audio.micError}`)}</p>}

      {mode === 'single' && <SingleNote key={`${part}-${strictOctave}`} audio={audio} range={range} strictOctave={strictOctave} />}
      {mode === 'scale' && <ScalePractice key={part} audio={audio} range={range} strictOctave={strictOctave} />}
      {mode === 'range' && <RangePractice audio={audio} part={part} />}
    </div>
  );
}
