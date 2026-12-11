import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { VoiceInstrument } from '../../playback/instruments';
import { estimateLatency, playCalibrationBeeps } from '../../sing/calibrate';
import { loadDevice, saveDevice } from '../../sing/device';
import type { MicFrame } from '../../sing/mic';
import { compareToTarget, noteName } from '../../sing/notes';
import { hzToMidi } from '../../sing/pitch';
import { nextRoundStart, SCALE_SPAN, type VoiceRange } from '../../sing/ranges';
import { buildScaleRound, judgeRound, mostOffDegree, ROUND_BEATS, SOLFEGE, type BeatFrame, type MostOff, type ScaleNote, type ScaleNoteResult } from '../../sing/scale';
import { isVoiced, PRACTICE_COLORS, type Frame } from '../../sing/scoring';
import type { PracticeAudio } from './usePracticeAudio';

const COUNT_IN = 4;
const SCHEDULE_AHEAD_S = 0.4;
/** wait this long after a round ends (plus the delay setting) before judging it */
const SETTLE_S = 0.15;

interface Round {
  n: number;
  start: number;
  notes: ScaleNote[];
  /** AudioContext time the guide plays (listen-first), or null */
  listenT0: number | null;
  /** AudioContext time the sung round starts */
  singT0: number;
  frames: BeatFrame[];
}

interface Props {
  audio: PracticeAudio;
  range: VoiceRange;
  strictOctave: boolean;
}

export function ScalePractice({ audio, range, strictOctave }: Props) {
  const { t } = useI18n();
  const [start, setStart] = useState(Math.min(range.start, range.high - SCALE_SPAN));
  const [bpm, setBpm] = useState(80);
  const [rise, setRise] = useState(true);
  const [listenFirst, setListenFirst] = useState(false);
  const [device, setDevice] = useState(loadDevice);
  useEffect(() => saveDevice(device), [device]);

  const [running, setRunning] = useState(false);
  const [now, setNow] = useState<{ round: Round; phase: 'countIn' | 'listen' | 'sing'; index: number } | null>(null);
  const [liveCents, setLiveCents] = useState<number | null>(null);
  const [last, setLast] = useState<{ round: Round; results: ScaleNoteResult[] } | null>(null);
  const [session, setSession] = useState<ScaleNoteResult[][]>([]);
  const [top, setTop] = useState(false);
  const [calib, setCalib] = useState<'idle' | 'running' | 'failed' | number>('idle');
  const calibFrames = useRef<Frame[] | null>(null);

  const rounds = useRef<Round[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const nodes = useRef<OscillatorNode[]>([]);
  const inst = useRef<VoiceInstrument | null>(null);
  const settings = useRef({ bpm, rise, listenFirst, strictOctave, latency: device.latencyMs, range });
  useEffect(() => {
    settings.current = { bpm, rise, listenFirst, strictOctave, latency: device.latencyMs, range };
  }, [bpm, rise, listenFirst, strictOctave, device.latencyMs, range]);

  // mic frames → the round whose sung window they fall in
  useEffect(() => {
    audio.subscribe((f: MicFrame) => {
      const midi = f.freq ? hzToMidi(f.freq) : 0;
      if (calibFrames.current) {
        calibFrames.current.push({ ms: f.time * 1000, midi, clarity: f.clarity, rms: f.rms });
        return;
      }
      const s = settings.current;
      const time = f.time - s.latency / 1000;
      for (const r of rounds.current) {
        const beat = ((time - r.singT0) * s.bpm) / 60;
        if (beat < 0 || beat >= ROUND_BEATS) continue;
        r.frames.push({ beat, midi, clarity: f.clarity, rms: f.rms });
        const note = r.notes.find((n) => beat >= n.startBeat && beat < n.startBeat + n.beats);
        const voiced = isVoiced({ ms: 0, midi, clarity: f.clarity, rms: f.rms });
        setLiveCents(note && voiced ? compareToTarget(midi, note.midi, s.strictOctave).cents : null);
      }
    });
    return () => audio.subscribe(null);
  }, [audio]);

  const click = (ctx: AudioContext, at: number, accent: boolean) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1320;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(accent ? 0.5 : 0.3, at + 0.002);
    env.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    osc.connect(env).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.07);
    nodes.current.push(osc);
  };

  const stop = useCallback((reachedTop = false) => {
    for (const id of timers.current) clearTimeout(id);
    timers.current = [];
    inst.current?.stop();
    for (const o of nodes.current) {
      try {
        o.stop();
      } catch {
        // already stopped
      }
    }
    nodes.current = [];
    rounds.current = [];
    setRunning(false);
    setNow(null);
    setLiveCents(null);
    setTop(reachedTop);
  }, []);
  useEffect(() => () => stop(), [stop]);

  const later = (fn: () => void, atTime: number, ctx: AudioContext) => {
    timers.current.push(setTimeout(fn, Math.max(0, (atTime - ctx.currentTime) * 1000)));
  };

  /** schedule round `n` starting at AudioContext time `t0`; the next round and the judging follow by timers */
  const scheduleRound = (ctx: AudioContext, n: number, startMidi: number, t0: number) => {
    const s = settings.current;
    const beat = 60 / s.bpm;
    const notes = buildScaleRound(startMidi);
    const guide = (at: number) => {
      for (const note of notes) inst.current?.start({ note: note.midi, velocity: 90, time: at + note.startBeat * beat, duration: note.beats * beat * 0.95 });
    };
    let listenT0: number | null = null;
    let singT0 = t0;
    if (s.listenFirst) {
      listenT0 = t0;
      guide(t0);
      singT0 = t0 + ROUND_BEATS * beat;
      for (let b = 0; b < ROUND_BEATS - 1; b++) click(ctx, singT0 + b * beat, b === 0);
    } else guide(t0);
    const round: Round = { n, start: startMidi, notes, listenT0, singT0, frames: [] };
    rounds.current = [...rounds.current.slice(-1), round];
    const end = singT0 + ROUND_BEATS * beat;

    const next = s.rise ? nextRoundStart(startMidi, s.range) : startMidi;
    if (next !== null) later(() => scheduleRound(ctx, n + 1, next, end), end - SCHEDULE_AHEAD_S, ctx);
    later(
      () => {
        const results = judgeRound(notes, round.frames, s.bpm, settings.current.strictOctave);
        setLast({ round, results });
        setSession((all) => [...all, results]);
        if (next === null) stop(true);
      },
      end + s.latency / 1000 + SETTLE_S,
      ctx,
    );
  };

  const go = async () => {
    if (audio.mic !== 'on') return;
    const ctx = audio.getCtx();
    inst.current = await audio.getChoir();
    setSession([]);
    setLast(null);
    setTop(false);
    setRunning(true);
    const beat = 60 / settings.current.bpm;
    const t0 = ctx.currentTime + 0.3;
    for (let i = 0; i < COUNT_IN; i++) click(ctx, t0 + i * beat, i === 0);
    scheduleRound(ctx, 1, start, t0 + COUNT_IN * beat);
  };

  // highlight: which round, phase and note is sounding now
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let key = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const ctx = audio.getCtx();
      const time = ctx.currentTime;
      const beat = 60 / settings.current.bpm;
      const rs = rounds.current;
      let state: { round: Round; phase: 'countIn' | 'listen' | 'sing'; index: number } | null = null;
      for (const r of rs) {
        if (r.listenT0 !== null && time >= r.listenT0 && time < r.singT0) state = { round: r, phase: 'listen', index: indexAt(r.notes, (time - r.listenT0) / beat) };
        if (time >= r.singT0 && time < r.singT0 + ROUND_BEATS * beat) state = { round: r, phase: 'sing', index: indexAt(r.notes, (time - r.singT0) / beat) };
      }
      if (!state && rs[0] && time < (rs[0].listenT0 ?? rs[0].singT0)) state = { round: rs[0], phase: 'countIn', index: -1 };
      const k = state ? `${state.round.n}|${state.phase}|${state.index}` : '';
      if (k !== key) {
        key = k;
        if (state) setNow(state);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, audio]);

  const calibrate = () => {
    if (audio.mic !== 'on' || running) return;
    const { beepMs, endsInMs } = playCalibrationBeeps(audio.getCtx());
    calibFrames.current = [];
    setCalib('running');
    setTimeout(() => {
      const ms = estimateLatency(beepMs, calibFrames.current ?? []);
      calibFrames.current = null;
      if (ms === null) setCalib('failed');
      else {
        setCalib(ms);
        setDevice((d) => ({ ...d, latencyMs: ms }));
      }
    }, endsInMs);
  };

  const shown = now?.round ?? last?.round ?? { notes: buildScaleRound(start), n: 0 };
  const resultFor = last && last.round === shown ? last.results : null;
  const signed = (c: number) => `${c > 0 ? '+' : ''}${Math.round(c)}`;
  const maxStart = range.high - SCALE_SPAN;

  return (
    <section className="scale-practice">
      <div className="scale-settings">
        <label className="inline">
          {t('practice.start')}
          <button onClick={() => setStart((s) => Math.max(range.low, s - 1))} disabled={running || start <= range.low} aria-label={t('practice.lower')}>
            ◀
          </button>
          <strong className="start-name">{noteName(start)}</strong>
          <button onClick={() => setStart((s) => Math.min(maxStart, s + 1))} disabled={running || start >= maxStart} aria-label={t('practice.higher')}>
            ▶
          </button>
        </label>
        <label className="inline">
          {t('practice.bpm', { bpm })}
          <input type="range" min={50} max={140} step={5} value={bpm} disabled={running} onChange={(e) => setBpm(Number(e.target.value))} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={rise} disabled={running} onChange={(e) => setRise(e.target.checked)} /> {t('practice.rise')}
        </label>
        <label className="inline">
          <input type="checkbox" checked={listenFirst} disabled={running} onChange={(e) => setListenFirst(e.target.checked)} /> {t('practice.listenFirst')}
        </label>
        <label className="inline">
          {t('sing.latency', { ms: device.latencyMs })}
          <input type="range" min={0} max={500} step={10} value={device.latencyMs} disabled={running} onChange={(e) => setDevice((d) => ({ ...d, latencyMs: Number(e.target.value) }))} />
        </label>
        <button onClick={calibrate} disabled={audio.mic !== 'on' || running || calib === 'running'}>
          {t('sing.calibrate')}
        </button>
      </div>
      {calib === 'running' && <p className="notice">{t('sing.calibrating')}</p>}
      {calib === 'failed' && <p className="error">{t('sing.calibrateFailed')}</p>}
      {typeof calib === 'number' && <p className="muted">{t('sing.calibrated', { ms: calib })}</p>}

      <div className="scale-go">
        {running ? (
          <button className="primary" onClick={() => stop()}>
            {t('practice.stop')}
          </button>
        ) : (
          <button className="primary" onClick={go} disabled={audio.mic !== 'on' || audio.loading}>
            {audio.loading ? t('practice.loading') : t('practice.go')}
          </button>
        )}
        {audio.mic !== 'on' && <span className="muted">{t('practice.needMic')}</span>}
        {now && (
          <span className="phase">
            {shown.n > 0 && <strong>{t('practice.round', { n: shown.n })}</strong>}{' '}
            {now.phase === 'countIn' ? t('practice.countIn') : now.phase === 'listen' ? t('practice.listen') : t('practice.yourTurn')}
          </span>
        )}
      </div>

      <ol className="scale-notes">
        {shown.notes.map((n, i) => {
          const r = resultFor?.[i];
          const current = now?.index === i && now.round === shown;
          return (
            <li key={i} className={`${current ? 'current' : ''} ${n.beats > 1 ? 'long' : ''}`} style={r?.level ? { borderColor: PRACTICE_COLORS[r.level] } : undefined}>
              <span className="solfege">{n.solfege}</span>
              <span className="muted small">{noteName(n.midi)}</span>
              {current && now?.phase === 'sing' && liveCents !== null && <span className="live-dot" style={{ transform: `translateY(${Math.max(-1, Math.min(1, -liveCents / 100)) * 14}px)` }} />}
              {r && (
                <span className="cents" style={{ color: r.level ? PRACTICE_COLORS[r.level] : undefined }}>
                  {r.cents === null ? t('practice.notHeard') : signed(r.cents)}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {last && (
        <div className="round-summary" role="status">
          <strong>{t('practice.roundResult', { n: last.round.n })}</strong> <MostOffLine m={mostOffDegree(last.results)} />
          <ol className="round-cents">
            {last.results.map((r, i) => (
              <li key={i} style={{ color: r.level ? PRACTICE_COLORS[r.level] : undefined }}>
                <span className="solfege">{r.note.solfege}</span> {r.cents === null ? t('practice.notHeard') : signed(r.cents)}
              </li>
            ))}
          </ol>
        </div>
      )}
      {!running && session.length > 0 && <SessionSummary rounds={session} top={top} />}
    </section>
  );
}

function indexAt(notes: ScaleNote[], beat: number): number {
  return notes.findIndex((n) => beat >= n.startBeat && beat < n.startBeat + n.beats);
}

function MostOffLine({ m }: { m: MostOff | null }) {
  const { t, lang } = useI18n();
  if (!m) return <span>{t('practice.allGood')}</span>;
  const c = Math.round(m.cents);
  // Korean subject particle: 솔 ends in a consonant (솔이), the others don't (도가 레가 미가 파가)
  const s = lang === 'ko' ? m.solfege + (m.solfege === '솔' ? '이' : '가') : m.solfege;
  return <span>{m.direction === 'flat' ? t('practice.mostOff.flat', { s, cents: c }) : m.direction === 'sharp' ? t('practice.mostOff.sharp', { s, cents: c }) : t('practice.mostOff.unsteady', { s, cents: Math.abs(c) })}</span>;
}

function SessionSummary({ rounds, top }: { rounds: ScaleNoteResult[][]; top: boolean }) {
  const { t } = useI18n();
  const all = rounds.flat();
  const avg = (degree: number) => {
    const cs = all.filter((r) => r.note.degree === degree && r.cents !== null).map((r) => r.cents!);
    return cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : null;
  };
  return (
    <div className="session-summary">
      {top && <p>{t('practice.top')}</p>}
      <strong>{t('practice.session', { n: rounds.length })}</strong> <MostOffLine m={mostOffDegree(all)} />
      <ul className="degree-avgs">
        {[1, 2, 3, 4, 5].map((d) => {
          const a = avg(d);
          return (
            <li key={d}>
              <span className="solfege">{SOLFEGE[d]}</span>
              <span>{a === null ? '–' : `${a > 0 ? '+' : ''}${Math.round(a)}`}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
