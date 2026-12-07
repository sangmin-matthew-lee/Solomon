import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ResolvedScore } from '../model/types';
import { useI18n } from '../i18n';
import type { PlaybackEngine } from '../playback/engine';
import { loopSlice } from '../playback/form';
import { buildTimeline, type DivisiMode } from '../playback/timeline';
import { CALIBRATION_BEEPS, CALIBRATION_GAP_S, estimateLatency } from '../sing/calibrate';
import { MicError, openMic, type Mic, type MicErrorCode, type MicFrame } from '../sing/mic';
import { hzToMidi } from '../sing/pitch';
import { SingRun, type RunSnapshot } from '../sing/run';
import { isVoiced, JUDGMENT_COLORS, JUDGMENTS, type Frame } from '../sing/scoring';
import { buildTargets } from '../sing/targets';
import { buildLyricLines, syllabicMap } from '../sing/lyricLines';
import type { TrailPoint } from './PitchLane';
import { SingStage } from './SingStage';
import type { MeasureRange } from './ScoreView';

const DEVICE_KEY = 'solomon.sing.device';
interface DeviceSettings {
  latencyMs: number;
  strictOctave: boolean;
}
function loadDevice(): DeviceSettings {
  try {
    return { latencyMs: 120, strictOctave: false, ...JSON.parse(localStorage.getItem(DEVICE_KEY) ?? '{}') };
  } catch {
    return { latencyMs: 120, strictOctave: false };
  }
}
/** wait this long after a note ends before judging it, for frames still in flight */
const SETTLE_S = 0.06;
const CARD_MS = 4000;

interface Props {
  engine: PlaybackEngine;
  /** the player's MusicXML (word breaks for the karaoke lines) */
  xml: string;
  onTogglePlay: () => void;
  onToStart: () => void;
  rs: ResolvedScore;
  order: number[];
  divisi: Record<string, DivisiMode>;
  semitones: number;
  loop: MeasureRange | null;
  playing: boolean;
  /** bumped by the player on every seek */
  seekNonce: number;
  /** label of the member's "my part" preset, used as the default part */
  defaultPart: string | null;
  view: 'score' | 'lane';
  setView: (v: 'score' | 'lane') => void;
  /** lower this voice to 30 % (null = restore) */
  setOwnVoice: (voiceId: string | null) => void;
  /** playhead tick when not playing */
  idleTick: number;
  onClose: () => void;
}

export function SingAlong({ engine, xml, onTogglePlay, onToStart, rs, order, divisi, semitones, loop, playing, seekNonce, defaultPart, view, setView, setOwnVoice, idleTick, onClose }: Props) {
  const { t } = useI18n();
  const vocal = useMemo(() => rs.voices.filter((v) => v.kind === 'vocal'), [rs]);
  const [partId, setPartId] = useState<string | undefined>(() => (vocal.find((v) => v.label === defaultPart) ?? vocal[0])?.id);
  const [device, setDevice] = useState(loadDevice);
  useEffect(() => localStorage.setItem(DEVICE_KEY, JSON.stringify(device)), [device]);
  const latency = useRef(device.latencyMs);
  useEffect(() => {
    latency.current = device.latencyMs;
  }, [device.latencyMs]);

  const [mic, setMic] = useState<'off' | 'starting' | 'on'>('off');
  const [micError, setMicError] = useState<MicErrorCode | null>(null);
  const micRef = useRef<Mic | null>(null);

  const tl = useMemo(() => buildTimeline(rs, order, divisi), [rs, order, divisi]);
  const targets = useMemo(() => (partId ? buildTargets(tl, rs, partId, semitones) : []), [tl, rs, partId, semitones]);
  const syllabic = useMemo(() => syllabicMap(new DOMParser().parseFromString(xml, 'application/xml')), [xml]);
  const breaks = rs.settings.karaokeBreaks;
  const lines = useMemo(() => buildLyricLines(targets, syllabic, rs.score.ticksPerQuarter, breaks), [targets, syllabic, rs.score.ticksPerQuarter, breaks]);
  const loopTicks = useMemo(() => {
    if (!loop) return null;
    const s = loopSlice(order, loop.from, loop.to);
    return s ? { start: tl.posStart[s.start], end: tl.posStart[s.end + 1] ?? tl.total } : null;
  }, [loop, order, tl]);
  const loopEnd = loopTicks?.end ?? Infinity;

  const runRef = useRef<SingRun | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const [snap, setSnap] = useState<RunSnapshot | null>(null);
  const [card, setCard] = useState<RunSnapshot | null>(null);
  const [final, setFinal] = useState<RunSnapshot | null>(null);
  const calibFrames = useRef<Frame[] | null>(null);
  const [calib, setCalib] = useState<'idle' | 'running' | 'failed' | number>('idle');

  const newRun = useCallback(
    (tick: number) => {
      // the engine jumps into a new loop range when the playhead is outside it
      const from = loopTicks && (tick < loopTicks.start || tick >= loopTicks.end) ? loopTicks.start : tick;
      runRef.current = new SingRun(targets, from, loopTicks?.end ?? Infinity, device.strictOctave);
      trailRef.current = [];
      setSnap(runRef.current.snapshot());
    },
    [targets, loopTicks, device.strictOctave],
  );

  // a new run when what is sung or scored changes, on seek and on loop change (tempo keeps the run)
  useEffect(() => {
    if (mic === 'on') newRun(engine.position);
  }, [mic, newRun, seekNonce, engine]);

  // own part at 30 % while the mic is on
  useEffect(() => {
    setOwnVoice(mic === 'on' && partId ? partId : null);
  }, [mic, partId, setOwnVoice]);
  useEffect(() => () => setOwnVoice(null), [setOwnVoice]);

  const onFrame = useCallback(
    (f: MicFrame) => {
      const midi = f.freq ? hzToMidi(f.freq) : 0;
      if (calibFrames.current) {
        calibFrames.current.push({ ms: f.time * 1000, midi, clarity: f.clarity, rms: f.rms });
        return;
      }
      const tick = engine.tickAt(f.time - latency.current / 1000);
      if (tick === null) return;
      runRef.current?.addFrame({ tick, midi, clarity: f.clarity, rms: f.rms });
      const voiced = isVoiced({ ms: 0, midi, clarity: f.clarity, rms: f.rms });
      const trail = trailRef.current;
      trail.push({ tick, midi: voiced ? midi : 0 });
      if (trail.length > 600) trail.splice(0, trail.length - 600);
    },
    [engine],
  );

  const startMic = async () => {
    setMicError(null);
    setMic('starting');
    try {
      micRef.current = await openMic(engine.getContext(), onFrame);
      setMic('on');
    } catch (e) {
      setMicError(e instanceof MicError ? e.code : 'unknown');
      setMic('off');
    }
  };
  const stopMic = useCallback(() => {
    micRef.current?.close();
    micRef.current = null;
    runRef.current = null;
    setMic('off');
  }, []);
  useEffect(() => () => micRef.current?.close(), []);

  // judge notes behind the playhead; a loop wrap closes the pass and starts the next run
  const lastSeq = useRef(0);
  useEffect(() => {
    if (mic !== 'on') return;
    lastSeq.current = engine.clockLog.at(-1)?.seq ?? 0;
    let raf = 0;
    let judged = -1;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!engine.isPlaying) return;
      const ctx = engine.getContext();
      const delay = latency.current / 1000 + SETTLE_S;
      for (const e of engine.clockLog) {
        if (e.seq <= lastSeq.current) continue;
        if (e.time + delay > ctx.currentTime) break;
        lastSeq.current = e.seq;
        if (e.kind === 'wrap' && runRef.current) {
          runRef.current.finish(engine.tps);
          const s = runRef.current.snapshot();
          if (s.judged) setCard(s);
          newRun(e.tick);
          judged = -1;
        }
      }
      const run = runRef.current;
      const tick = engine.tickAt(ctx.currentTime - delay);
      if (!run || tick === null) return;
      run.advance(tick, engine.tps);
      const s = run.snapshot();
      if (s.judged !== judged) {
        judged = s.judged;
        setSnap(s);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mic, engine, newRun]);

  // end of the song → result screen; Play after a finished run → a fresh run
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (wasPlaying.current === playing) return;
    wasPlaying.current = playing;
    if (mic !== 'on') return;
    if (!playing) {
      const last = engine.clockLog.at(-1);
      const run = runRef.current;
      if (run && last?.kind === 'stop' && loopEnd === Infinity && last.tick >= tl.total - 1) {
        run.finish(engine.tps);
        setFinal(run.snapshot());
        runRef.current = null;
      }
    } else if (!runRef.current || runRef.current.done) {
      newRun(engine.position);
    }
  }, [playing, mic, engine, loopEnd, tl.total, newRun]);

  useEffect(() => {
    if (!card) return;
    const id = setTimeout(() => setCard(null), CARD_MS);
    return () => clearTimeout(id);
  }, [card]);

  const calibrate = () => {
    if (mic !== 'on') return;
    if (engine.isPlaying) engine.pause();
    const ctx = engine.getContext();
    const t0 = ctx.currentTime + 0.8;
    const beeps: number[] = [];
    for (let i = 0; i < CALIBRATION_BEEPS; i++) {
      const at = t0 + i * CALIBRATION_GAP_S;
      beeps.push(at * 1000);
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.frequency.value = 880;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(0.5, at + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
      osc.connect(env).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.13);
    }
    calibFrames.current = [];
    setCalib('running');
    const endMs = (t0 + CALIBRATION_BEEPS * CALIBRATION_GAP_S + 0.2 - ctx.currentTime) * 1000;
    setTimeout(() => {
      const ms = estimateLatency(beeps, calibFrames.current ?? []);
      calibFrames.current = null;
      if (ms === null) setCalib('failed');
      else {
        setCalib(ms);
        setDevice((d) => ({ ...d, latencyMs: ms }));
      }
    }, endMs);
  };

  const close = () => {
    stopMic();
    setView('score');
    onClose();
  };

  const last = snap?.last?.result?.judgment;
  const exitStage = useCallback(() => setView('score'), [setView]);
  const overlays = (
    <>
      {card && (
        <div className="sing-card" role="status">
          <strong>{t('sing.loopResult')}</strong> <ResultLine s={card} />
        </div>
      )}
      {final && (
        <div className="sing-result" role="dialog" aria-modal="true" aria-label={t('sing.result')}>
          <div className="sing-result-box">
            <h2>{t('sing.result')}</h2>
            {final.judged ? (
              <>
                <p className="sing-total">{final.score?.toFixed(2)}</p>
                <ResultLine s={final} />
              </>
            ) : (
              <p>{t('sing.noneScored')}</p>
            )}
            <button className="primary" onClick={() => setFinal(null)}>
              {t('sing.close')}
            </button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="sing-along">
      <div className="sing-controls">
        <label className="inline">
          {t('sing.part')}
          <select value={partId ?? ''} onChange={(e) => setPartId(e.target.value)}>
            {vocal.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        {mic === 'on' ? (
          <button onClick={stopMic}>🎤 {t('sing.micOff')}</button>
        ) : (
          <button className="primary" onClick={startMic} disabled={mic === 'starting'}>
            🎤 {mic === 'starting' ? t('sing.micStarting') : t('sing.micOn')}
          </button>
        )}
        <button onClick={() => setView('lane')}>🎤 {t('sing.view.lane')}</button>
        <label className="inline">
          {t('sing.latency', { ms: device.latencyMs })}
          <input type="range" min={0} max={500} step={10} value={device.latencyMs} onChange={(e) => setDevice((d) => ({ ...d, latencyMs: Number(e.target.value) }))} />
        </label>
        <button onClick={calibrate} disabled={mic !== 'on' || calib === 'running'}>
          {t('sing.calibrate')}
        </button>
        <label className="inline">
          <input type="checkbox" checked={device.strictOctave} onChange={(e) => setDevice((d) => ({ ...d, strictOctave: e.target.checked }))} /> {t('sing.strictOctave')}
        </label>
        <button onClick={close}>{t('sing.close')}</button>
      </div>
      <p className="muted small">
        🔒 {t('sing.privacy')} 🎧 {t('sing.headphones')}
      </p>
      {micError && <p className="error">{t(`sing.err.${micError}`)}</p>}
      {calib === 'running' && <p className="notice">{t('sing.calibrating')}</p>}
      {calib === 'failed' && <p className="error">{t('sing.calibrateFailed')}</p>}
      {typeof calib === 'number' && <p className="muted">{t('sing.calibrated', { ms: calib })}</p>}

      {mic === 'on' && view === 'score' && (
        <div className="sing-topbar" aria-live="polite">
          <span>
            {t('sing.score')} <strong>{(snap?.score ?? 0).toFixed(2)}</strong>
          </span>
          <span key={snap?.judged} className="judgment" style={last ? { color: JUDGMENT_COLORS[last] } : undefined}>
            {last ?? '—'}
          </span>
          <span>
            {t('sing.combo')} <strong>{snap?.combo ?? 0}</strong>
          </span>
          <button onClick={() => setView('lane')}>{t('sing.view.lane')}</button>
        </div>
      )}

      {view === 'lane' ? (
        <SingStage
          engine={engine}
          targets={targets}
          lines={lines}
          runRef={runRef}
          trailRef={trailRef}
          strictOctave={device.strictOctave}
          idleTick={idleTick}
          snap={snap}
          playing={playing}
          micOn={mic === 'on'}
          onTogglePlay={onTogglePlay}
          onToStart={onToStart}
          onMic={mic === 'on' ? stopMic : startMic}
          onExit={exitStage}
        >
          {overlays}
        </SingStage>
      ) : (
        overlays
      )}
    </div>
  );
}

function ResultLine({ s }: { s: RunSnapshot }) {
  const { t } = useI18n();
  return (
    <span className="sing-counts">
      {s.score !== null && (
        <span>
          {t('sing.score')} <strong>{s.score}</strong>
        </span>
      )}
      {JUDGMENTS.map((j) => (
        <span key={j} style={{ color: JUDGMENT_COLORS[j] }}>
          {j} {s.counts[j]}
        </span>
      ))}
      <span>
        {t('sing.maxCombo')} {s.maxCombo}
      </span>
    </span>
  );
}
