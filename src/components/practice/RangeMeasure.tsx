import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { MicFrame } from '../../sing/mic';
import { noteName } from '../../sing/notes';
import { hzToMidi } from '../../sing/pitch';
import { MAX_MIDI, MIN_MIDI, RangeSession, StepMeter, type Phase, type StepRecord, type Voice } from '../../sing/range';
import { isVoiced } from '../../sing/scoring';
import { MiniKeyboard } from './MiniKeyboard';
import type { PracticeAudio } from './usePracticeAudio';

const REF_SECONDS = 1.2;
/** mic frames are ignored while the reference sounds (and shortly after), so it cannot pass itself */
const REF_TAIL_S = 0.25;

interface Props {
  audio: PracticeAudio;
  start: number;
  voice: Voice;
  onDone: (steps: StepRecord[]) => void;
  onCancel?: () => void;
}

/** One measuring pass: the target rises a semitone per step; hold the exact note 0.7 s to pass. */
export function RangeMeasure({ audio, start: initialStart, voice, onDone, onCancel }: Props) {
  const { t } = useI18n();
  const [start, setStart] = useState(initialStart);
  const [running, setRunning] = useState(false);
  const [target, setTarget] = useState(initialStart);
  const [phase, setPhase] = useState<Phase>('first');
  const [achieved, setAchieved] = useState<Set<number>>(() => new Set());
  const [progress, setProgress] = useState(0);
  const [heard, setHeard] = useState<number | null>(null);
  const [withRef, setWithRef] = useState(true);
  const session = useRef<RangeSession | null>(null);
  const meter = useRef(new StepMeter());
  const refUntil = useRef(0);
  const opts = useRef({ withRef, onDone });
  useEffect(() => {
    opts.current = { withRef, onDone };
  }, [withRef, onDone]);

  const playRef = async (midi: number) => {
    const ctx = audio.getCtx();
    const inst = await audio.getChoir();
    const at = ctx.currentTime + 0.03;
    refUntil.current = at + REF_SECONDS + REF_TAIL_S;
    meter.current.begin(refUntil.current * 1000);
    inst.start({ note: midi, velocity: 90, time: at, duration: REF_SECONDS });
  };

  const beginStep = (midi: number) => {
    setTarget(midi);
    setProgress(0);
    if (opts.current.withRef) void playRef(midi);
    else {
      refUntil.current = 0;
      meter.current.begin(audio.getCtx().currentTime * 1000);
    }
  };

  const next = () => {
    const s = session.current;
    if (!s) return;
    setPhase(s.phase);
    setAchieved(new Set(s.steps.filter((x) => x.outcome === 'pass').map((x) => x.midi)));
    if (s.done) {
      session.current = null;
      setRunning(false);
      opts.current.onDone(s.steps);
    } else beginStep(s.target);
  };

  const onFrame = (f: MicFrame) => {
    const s = session.current;
    if (!s || f.time < refUntil.current) return;
    const ms = f.time * 1000;
    const midi = f.freq ? hzToMidi(f.freq) : 0;
    const voiced = isVoiced({ ms, midi, clarity: f.clarity, rms: f.rms });
    // strict octave: cents from the exact target
    const st = meter.current.push(ms, voiced ? (midi - s.target) * 100 : null, f.rms);
    setHeard(voiced ? Math.round(midi) : null);
    setProgress(st.progress);
    if (st.passed && st.metrics) {
      s.pass(st.metrics);
      next();
    } else if (st.timedOut) {
      s.miss();
      next();
    }
  };
  const frameRef = useRef(onFrame);
  useEffect(() => {
    frameRef.current = onFrame;
  });
  useEffect(() => {
    if (!running) return;
    audio.subscribe((f) => frameRef.current(f));
    return () => audio.subscribe(null);
  }, [running, audio]);

  const begin = () => {
    if (audio.mic !== 'on') void audio.startMic();
    session.current = new RangeSession(start, voice);
    setPhase(session.current.phase);
    setAchieved(new Set());
    setRunning(true);
    beginStep(session.current.target);
  };
  const skip = () => {
    session.current?.miss('skip');
    next();
  };
  const stop = () => {
    session.current?.stop();
    next();
  };

  const low = Math.max(MIN_MIDI, Math.min(start, target) - 7);
  const high = Math.min(MAX_MIDI, Math.max(start + 24, target + 7));
  const banner = voice === 'chest' ? t('practice.range.chestVoice') : t('practice.range.falsettoVoice');

  if (!running)
    return (
      <section className="range-measure">
        <p className="range-banner">🗣️ {banner}</p>
        {voice === 'chest' && (
          <div className="target-row">
            <button onClick={() => setStart((m) => Math.max(MIN_MIDI, m - 1))} aria-label={t('practice.lower')}>
              ◀
            </button>
            <div className="target-name">
              <span className="muted small">{t('practice.range.startNote')}</span>
              <strong>{noteName(start)}</strong>
            </div>
            <button onClick={() => setStart((m) => Math.min(MAX_MIDI, m + 1))} aria-label={t('practice.higher')}>
              ▶
            </button>
          </div>
        )}
        {voice === 'chest' && <MiniKeyboard low={Math.max(MIN_MIDI, start - 12)} high={Math.min(MAX_MIDI, start + 24)} target={start} onPick={setStart} />}
        <p className="muted small">{t('practice.range.how')}</p>
        <div className="range-go">
          <label className="inline">
            <input type="checkbox" checked={withRef} onChange={(e) => setWithRef(e.target.checked)} /> {t('practice.range.withRef')}
          </label>
          <button className="primary big-play" onClick={begin} disabled={audio.loading || audio.mic === 'starting'}>
            {audio.loading ? t('practice.loading') : voice === 'chest' ? t('practice.range.start') : t('practice.range.startFalsetto')}
          </button>
          {onCancel && <button onClick={onCancel}>{t('practice.range.cancel')}</button>}
        </div>
      </section>
    );

  return (
    <section className="range-measure">
      <p className="range-banner">🗣️ {banner}</p>
      <div className="target-row">
        <div className="target-name" aria-live="polite">
          <span className="muted small">{t('practice.target')}</span>
          <strong>{noteName(target)}</strong>
        </div>
        <div className="range-status">
          <p className="heard">{heard !== null ? t('practice.heard', { note: noteName(heard) }) : t('practice.silent')}</p>
          {phase === 'down' && <p className="muted small">{t('practice.range.goingDown')}</p>}
          <div className="hold">
            <div className="hold-bar">
              <div style={{ width: `${progress * 100}%` }} />
            </div>
            <span className="muted small">{t('practice.range.hold')}</span>
          </div>
        </div>
      </div>
      <MiniKeyboard low={low} high={high} target={target} heard={heard} achieved={achieved} />
      <div className="range-go">
        <button onClick={() => void playRef(target)}>{t('practice.play')}</button>
        <button onClick={skip}>{t('practice.range.skip')}</button>
        <button className="primary" onClick={stop}>
          {t('practice.range.stop')}
        </button>
      </div>
      <p className="muted small">{t('practice.range.timeoutHint')}</p>
    </section>
  );
}
