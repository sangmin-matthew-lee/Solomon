import { useEffect, useRef, type RefObject } from 'react';
import type { PlaybackEngine } from '../playback/engine';
import type { SingRun } from '../sing/run';
import { JUDGMENT_COLORS, type Judgment } from '../sing/scoring';
import type { SingTarget } from '../sing/targets';

export interface TrailPoint {
  tick: number;
  /** fractional MIDI, 0 = unvoiced (breaks the line) */
  midi: number;
}

const PENDING = '#8a94a6';
const UNSCORED = '#c9ced8';
const WINDOW_S = 6;
const PLAYHEAD_AT = 0.3;

interface Props {
  engine: PlaybackEngine;
  targets: SingTarget[];
  runRef: RefObject<SingRun | null>;
  trailRef: RefObject<TrailPoint[]>;
  strictOctave: boolean;
  /** playhead tick when the engine is not playing */
  idleTick: number;
}

/**
 * Pitch lane: the chosen part's notes as bars (time → x, pitch → y), the playhead, and the
 * singer's live pitch as a line. Drawn on a canvas every animation frame.
 */
export function PitchLane({ engine, targets, runRef, trailRef, strictOctave, idleTick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const idle = useRef(idleTick);
  useEffect(() => {
    idle.current = idleTick;
  }, [idleTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const midis = targets.flatMap((t) => t.midis);
    const lo = (midis.length ? Math.min(...midis) : 60) - 2;
    const hi = (midis.length ? Math.max(...midis) : 72) + 2;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const g = canvas.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      const ctx = engine.isPlaying ? engine.getContext() : null;
      const now = ctx ? engine.tickAt(ctx.currentTime) : null;
      const head = now ?? idle.current;
      const tps = engine.tps;
      const span = WINDOW_S * tps;
      const left = head - span * PLAYHEAD_AT;
      const x = (tick: number) => ((tick - left) / span) * w;
      const lyricH = 18;
      const laneH = h - lyricH;
      const step = laneH / (hi - lo + 1);
      const y = (midi: number) => laneH - (midi - lo + 0.5) * step;

      // semitone grid, C lines stronger
      for (let m = lo; m <= hi; m++) {
        g.fillStyle = m % 12 === 0 ? 'rgba(0,0,0,0.10)' : m % 2 ? 'rgba(0,0,0,0.025)' : 'transparent';
        g.fillRect(0, y(m) - step / 2, w, step);
      }

      // target bars and lyrics
      const results = new Map<number, Judgment | null | undefined>();
      for (const n of runRef.current?.notes ?? []) results.set(n.start, n.result ? n.result.judgment : undefined);
      g.font = '13px system-ui, sans-serif';
      g.textBaseline = 'top';
      for (const t of targets) {
        const x0 = x(t.start);
        const x1 = x(t.start + t.duration);
        if (x1 < 0 || x0 > w) continue;
        const r = results.get(t.start);
        g.fillStyle = r ? JUDGMENT_COLORS[r] : r === null ? UNSCORED : PENDING;
        for (const m of t.midis) {
          g.beginPath();
          g.roundRect(x0 + 1, y(m) - step * 0.4, Math.max(2, x1 - x0 - 2), step * 0.8, 3);
          g.fill();
        }
        if (t.lyric) {
          g.fillStyle = '#333';
          g.fillText(t.lyric, x0 + 2, laneH + 2);
        }
      }

      // the singer's pitch, folded next to the target sounding then unless octaves are strict
      const trail = trailRef.current ?? [];
      let ti = 0;
      g.strokeStyle = '#1f5fd1';
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.beginPath();
      let pen = false;
      let lastTick = -Infinity;
      for (const p of trail) {
        if (p.tick < left || p.tick > head) {
          pen = false;
          continue;
        }
        if (!p.midi || p.tick - lastTick > tps * 0.15) pen = false;
        lastTick = p.tick;
        if (!p.midi) continue;
        while (ti < targets.length - 1 && targets[ti].start + targets[ti].duration <= p.tick) ti++;
        const ref = targets[ti]?.midis[0] ?? (lo + hi) / 2;
        const m = strictOctave ? p.midi : p.midi + 12 * Math.round((ref - p.midi) / 12);
        const py = Math.min(laneH - 2, Math.max(2, y(m)));
        if (pen) g.lineTo(x(p.tick), py);
        else g.moveTo(x(p.tick), py);
        pen = true;
      }
      g.stroke();

      // playhead
      g.fillStyle = 'rgba(214,69,65,0.85)';
      g.fillRect(x(head) - 1, 0, 2, laneH);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine, targets, runRef, trailRef, strictOctave]);

  return <canvas ref={canvasRef} className="pitch-lane" aria-hidden="true" />;
}
