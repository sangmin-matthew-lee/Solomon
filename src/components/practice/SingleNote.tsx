import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { HoldTracker, type HoldState } from '../../sing/hold';
import type { MicFrame } from '../../sing/mic';
import { analyzeHz, compareToTarget, noteName, octaveOf, type HeardNote, type TargetComparison } from '../../sing/notes';
import { hzToMidi } from '../../sing/pitch';
import type { VoiceRange } from '../../sing/ranges';
import { isVoiced, PRACTICE_COLORS } from '../../sing/scoring';
import { MiniKeyboard } from './MiniKeyboard';
import { NoteStaff } from './NoteStaff';
import { PitchMeter } from './PitchMeter';
import type { PracticeAudio } from './usePracticeAudio';

const REF_SECONDS = 1.8;
/** mic frames are ignored while the reference sounds (and shortly after), so it cannot pass itself */
const REF_TAIL_S = 0.25;

interface Props {
  audio: PracticeAudio;
  range: VoiceRange;
  strictOctave: boolean;
}

export function SingleNote({ audio, range, strictOctave }: Props) {
  const { t } = useI18n();
  const [target, setTarget] = useState(range.start);
  const [heard, setHeard] = useState<HeardNote | null>(null);
  const [cmp, setCmp] = useState<TargetComparison | null>(null);
  const [hold, setHold] = useState<HoldState>({ progress: 0, passed: false, avgCents: null });
  const tracker = useRef(new HoldTracker());
  const refUntil = useRef(0);
  const live = useRef({ target, strictOctave });
  useEffect(() => {
    live.current = { target, strictOctave };
  }, [target, strictOctave]);

  useEffect(() => {
    audio.subscribe((f: MicFrame) => {
      if (f.time < refUntil.current) return;
      const midi = f.freq ? hzToMidi(f.freq) : 0;
      const ms = f.time * 1000;
      if (!isVoiced({ ms, midi, clarity: f.clarity, rms: f.rms })) {
        setHeard(null);
        setCmp(null);
        setHold(tracker.current.push(ms, null));
        return;
      }
      const c = compareToTarget(midi, live.current.target, live.current.strictOctave);
      const h = analyzeHz(f.freq);
      // octave ignored unless "exact octave": the heard note is shown in the target's octave
      const shown = live.current.strictOctave ? h.midi : h.midi - 12 * c.octaveDiff;
      setHeard({ ...h, midi: shown, name: noteName(shown), octave: octaveOf(shown) });
      setCmp(c);
      setHold(tracker.current.push(ms, c.cents));
    });
    return () => audio.subscribe(null);
  }, [audio]);

  const play = async () => {
    const ctx = audio.getCtx();
    const inst = await audio.getChoir();
    const at = ctx.currentTime + 0.03;
    refUntil.current = at + REF_SECONDS + REF_TAIL_S;
    inst.start({ note: target, velocity: 90, time: at, duration: REF_SECONDS });
  };
  const again = () => {
    tracker.current.reset();
    setHold({ progress: 0, passed: false, avgCents: null });
  };
  const pick = (m: number) => {
    setTarget(Math.min(range.high, Math.max(range.low, m)));
    again();
  };
  const move = (d: number) => pick(target + d);
  const signed = (c: number) => `${c > 0 ? '+' : ''}${Math.round(c)}`;

  return (
    <section className="single-note">
      <div className="target-row">
        <button onClick={() => move(-1)} aria-label={t('practice.lower')} disabled={target <= range.low}>
          ◀
        </button>
        <div className="target-name" aria-label={t('practice.target')}>
          <span className="muted small">{t('practice.target')}</span>
          <strong>{noteName(target)}</strong>
        </div>
        <button onClick={() => move(1)} aria-label={t('practice.higher')} disabled={target >= range.high}>
          ▶
        </button>
        <NoteStaff target={target} heard={heard?.midi ?? null} clef={range.clef} />
      </div>
      <MiniKeyboard low={range.low} high={range.high} target={target} heard={heard?.midi ?? null} onPick={pick} />
      <button className="primary big-play" onClick={play} disabled={audio.loading}>
        {audio.loading ? t('practice.loading') : t('practice.play')}
      </button>

      {audio.mic === 'on' && (
        <div className="live-pitch" aria-live="polite">
          <p className="heard">{heard ? t('practice.heard', { note: heard.name }) : t('practice.silent')}</p>
          <PitchMeter cents={cmp?.cents ?? null} level={cmp?.level ?? null} />
          {cmp && (
            <p className="level" style={{ color: PRACTICE_COLORS[cmp.level] }}>
              {t(`practice.level.${cmp.level}`)}
              {strictOctave && cmp.octaveDiff !== 0 && (
                <span className="octave-note">
                  {' · '}
                  {t('practice.octaveNote', { n: Math.abs(cmp.octaveDiff) })}
                </span>
              )}
            </p>
          )}
          {hold.passed ? (
            <div className="passed" role="status">
              <strong>{t('practice.passed', { cents: signed(hold.avgCents ?? 0) })}</strong>
              <button onClick={again}>{t('practice.again')}</button>
            </div>
          ) : (
            <div className="hold">
              <div className="hold-bar">
                <div style={{ width: `${hold.progress * 100}%` }} />
              </div>
              <span className="muted small">{t('practice.hold')}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
