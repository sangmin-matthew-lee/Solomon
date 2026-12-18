import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { PlaybackEngine } from '../playback/engine';
import type { LyricLine } from '../sing/lyricLines';
import type { RunSnapshot, SingRun } from '../sing/run';
import { JUDGMENT_COLORS, JUDGMENTS } from '../sing/scoring';
import type { SingTarget } from '../sing/targets';
import { PitchLane, type TrailPoint } from './PitchLane';

const SUNG = '#f2c14e'; // gold, as --gold in index.css

interface Props {
  engine: PlaybackEngine;
  targets: SingTarget[];
  lines: LyricLine[];
  runRef: RefObject<SingRun | null>;
  trailRef: RefObject<TrailPoint[]>;
  strictOctave: boolean;
  idleTick: number;
  snap: RunSnapshot | null;
  playing: boolean;
  micOn: boolean;
  onTogglePlay: () => void;
  onToStart: () => void;
  onBack: (n: number) => void;
  onMic: () => void;
  onExit: () => void;
  /** loop-pass card and end-of-song result, rendered over the stage */
  children?: ReactNode;
}

/** Full-screen karaoke-style stage for Sing Along (own design: system fonts, own palette and shapes). */
export function SingStage({ engine, targets, lines, runRef, trailRef, strictOctave, idleTick, snap, playing, micOn, onTogglePlay, onToStart, onBack, onMic, onExit, children }: Props) {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onExit]);

  const last = snap?.last?.result?.judgment ?? null;
  return (
    <div className="sing-stage" role="dialog" aria-modal="true" aria-label={t('sing.stage')}>
      <div className="stage-hud">
        <div className="stage-score">
          <span className="stage-label">SCORE</span>
          <span className="stage-score-value">{(snap?.score ?? 0).toFixed(2)}</span>
        </div>
        <div className="stage-judgments">
          <span key={snap?.judged} className="stage-current" style={last ? { color: JUDGMENT_COLORS[last], borderColor: JUDGMENT_COLORS[last] } : undefined}>
            {last ?? '—'}
          </span>
          <span className="stage-row">
            {JUDGMENTS.map((j) => (
              <span key={j} className={j === last ? 'lit' : ''} style={j === last ? { color: JUDGMENT_COLORS[j] } : undefined}>
                {j}
              </span>
            ))}
          </span>
        </div>
        <div className="stage-combo">
          <span className="stage-combo-value">{snap?.combo ?? 0}</span>
          <span className="stage-label">COMBO</span>
        </div>
      </div>

      <div className="stage-lane">
        <PitchLane engine={engine} targets={targets} runRef={runRef} trailRef={trailRef} strictOctave={strictOctave} idleTick={idleTick} />
      </div>

      <KaraokeLines engine={engine} lines={lines} runRef={runRef} idleTick={idleTick} />

      <div className="stage-controls">
        <button className="stage-btn" onClick={onToStart} aria-label={t('player.toStart')} title={t('player.toStart')}>
          ⏮
        </button>
        <button className="stage-btn" onClick={() => onBack(3)} aria-label={t('sing.back', { n: 3 })} title={t('sing.back', { n: 3 })}>
          « 3
        </button>
        <button className="stage-btn" onClick={() => onBack(1)} aria-label={t('sing.back', { n: 1 })} title={t('sing.back', { n: 1 })}>
          ‹ 1
        </button>
        <button className="stage-btn big" onClick={onTogglePlay} aria-label={playing ? t('player.pause') : t('player.play')}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className={`stage-btn ${micOn ? 'on' : ''}`} onClick={onMic}>
          🎤 {micOn ? t('sing.micOff') : t('sing.micOn')}
        </button>
        <button className="stage-btn" onClick={onExit}>
          {t('sing.view.score')}
        </button>
      </div>
      {children}
    </div>
  );
}

/**
 * Two karaoke lines: the current phrase on top, the next below. Each syllable fills with colour
 * while its note sounds; the fill is written straight to the DOM every frame (no re-render).
 */
function KaraokeLines({ engine, lines, runRef, idleTick }: { engine: PlaybackEngine; lines: LyricLine[]; runRef: RefObject<SingRun | null>; idleTick: number }) {
  const [index, setIndex] = useState(0);
  const spans = useRef(new Map<string, HTMLSpanElement>());
  const idle = useRef(idleTick);
  useEffect(() => {
    idle.current = idleTick;
  }, [idleTick]);

  useEffect(() => {
    let raf = 0;
    let shown = -1;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const ctx = engine.isPlaying ? engine.getContext() : null;
      const tick = (ctx ? engine.tickAt(ctx.currentTime) : null) ?? idle.current;
      // current line: the last one that has started (or the first, before the song starts)
      let i = 0;
      while (i + 1 < lines.length && lines[i + 1].start <= tick) i++;
      if (lines[i] && tick >= lines[i].end && lines[i + 1]) i++;
      if (i !== shown) {
        shown = i;
        setIndex(i);
      }
      const results = new Map<number, string>();
      for (const n of runRef.current?.notes ?? []) {
        const j = n.result?.judgment;
        if (j) results.set(n.start, JUDGMENT_COLORS[j]);
      }
      for (const [li, line] of [lines[i], lines[i + 1]].entries()) {
        if (!line) continue;
        line.parts.forEach((p, pi) => {
          const el = spans.current.get(`${i + li}:${pi}`);
          if (!el) return;
          const f = Math.max(0, Math.min(1, (tick - p.start) / Math.max(1, p.end - p.start)));
          el.style.setProperty('--fill', `${(f * 100).toFixed(1)}%`);
          el.style.setProperty('--sung', results.get(p.start) ?? SUNG);
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [engine, lines, runRef]);

  const render = (li: number, cls: string) => {
    const line = lines[li];
    return (
      <p className={`karaoke-line ${cls}`} key={li}>
        {line?.parts.map((p, pi) => (
          <span key={pi}>
            <span
              className="k-syl"
              ref={(el) => {
                const k = `${li}:${pi}`;
                if (el) spans.current.set(k, el);
                else spans.current.delete(k);
              }}
            >
              {p.text}
            </span>
            {p.sep}
          </span>
        )) ?? ' '}
      </p>
    );
  };
  return (
    <div className="karaoke" aria-live="off">
      {render(index, 'current')}
      {render(index + 1, 'next')}
    </div>
  );
}
