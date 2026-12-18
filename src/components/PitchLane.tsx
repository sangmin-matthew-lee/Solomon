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

// own palette for the dark stage
const PENDING = 'rgba(226, 238, 255, 0.85)';
const UNSCORED = 'rgba(226, 238, 255, 0.35)';
const TRAIL = '#f2c14e'; // gold, as --gold in index.css
const WINDOW_S = 6;
const PLAYHEAD_AT = 0.3;
const BURST_MS = 450;
const MAX_PARTICLES = 80;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  color: string;
  r: number;
}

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
 * Pitch lane on the dark Sing Along stage: the part's notes as bars (time → x, pitch → y),
 * judged bars glowing in their judgment colour, the playhead, the singer's live pitch as a line,
 * and a small burst of circles on PERFECT/GREAT. Drawn on a canvas every animation frame.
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
    let particles: Particle[] = [];
    let seenJudged = runRef.current?.judgedCount ?? 0;
    let seenRun = runRef.current;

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
      const pad = 8;
      const step = (h - 2 * pad) / (hi - lo + 1);
      const y = (midi: number) => h - pad - (midi - lo + 0.5) * step;
      const headX = x(head);

      // faint semitone grid, C lines a little stronger
      for (let m = lo; m <= hi; m++) {
        g.fillStyle = m % 12 === 0 ? 'rgba(255,255,255,0.09)' : m % 2 ? 'rgba(255,255,255,0.03)' : 'transparent';
        g.fillRect(0, y(m) - step / 2, w, step);
      }

      // note bars; judged ones glow in their judgment colour
      const run = runRef.current;
      const results = new Map<number, Judgment | null | undefined>();
      for (const n of run?.notes ?? []) results.set(n.start, n.result ? n.result.judgment : undefined);
      const barH = Math.max(6, Math.min(step * 0.8, 18));
      for (const t of targets) {
        const x0 = x(t.start);
        const x1 = x(t.start + t.duration);
        if (x1 < 0 || x0 > w) continue;
        const r = results.get(t.start);
        const color = r ? JUDGMENT_COLORS[r] : r === null ? UNSCORED : PENDING;
        g.shadowColor = r ? color : 'transparent';
        g.shadowBlur = r ? 14 : 0;
        g.fillStyle = color;
        for (const m of t.midis) {
          g.beginPath();
          g.roundRect(x0 + 1, y(m) - barH / 2, Math.max(3, x1 - x0 - 2), barH, barH / 2);
          g.fill();
        }
      }
      g.shadowBlur = 0;

      // the singer's pitch, folded next to the target sounding then unless octaves are strict
      const trail = trailRef.current ?? [];
      let ti = 0;
      g.strokeStyle = TRAIL;
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.shadowColor = TRAIL;
      g.shadowBlur = 8;
      g.beginPath();
      let pen = false;
      let lastTick = -Infinity;
      let tipY: number | null = null;
      for (const p of trail) {
        if (p.tick < left || p.tick > head) {
          pen = false;
          continue;
        }
        if (!p.midi || p.tick - lastTick > tps * 0.15) pen = false;
        lastTick = p.tick;
        if (!p.midi) {
          tipY = null;
          continue;
        }
        while (ti < targets.length - 1 && targets[ti].start + targets[ti].duration <= p.tick) ti++;
        const ref = targets[ti]?.midis[0] ?? (lo + hi) / 2;
        const m = strictOctave ? p.midi : p.midi + 12 * Math.round((ref - p.midi) / 12);
        const py = Math.min(h - 2, Math.max(2, y(m)));
        if (pen) g.lineTo(x(p.tick), py);
        else g.moveTo(x(p.tick), py);
        pen = true;
        tipY = py;
      }
      g.stroke();
      g.shadowBlur = 0;

      // playhead with the current pitch dot
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.fillRect(headX - 1, 0, 2, h);
      if (tipY !== null && head - lastTick < tps * 0.2) {
        g.fillStyle = TRAIL;
        g.beginPath();
        g.arc(headX, tipY, 6, 0, Math.PI * 2);
        g.fill();
      }

      // burst on PERFECT / GREAT
      const t = performance.now();
      if (run !== seenRun) {
        seenRun = run;
        seenJudged = run?.judgedCount ?? 0;
      }
      if (run && run.judgedCount > seenJudged) {
        seenJudged = run.judgedCount;
        const last = run.lastJudged;
        const j = last?.result?.judgment;
        if (last && (j === 'PERFECT' || j === 'GREAT')) {
          const by = y(last.midis[0]);
          const count = j === 'PERFECT' ? 12 : 8;
          for (let i = 0; i < count; i++) {
            const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
            const v = 0.08 + Math.random() * 0.08;
            particles.push({ x: headX, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: t, color: JUDGMENT_COLORS[j], r: 2 + Math.random() * 3 });
          }
          if (particles.length > MAX_PARTICLES) particles = particles.slice(-MAX_PARTICLES);
        }
      }
      particles = particles.filter((p) => t - p.born < BURST_MS);
      for (const p of particles) {
        const age = t - p.born;
        g.globalAlpha = 1 - age / BURST_MS;
        g.fillStyle = p.color;
        g.beginPath();
        g.arc(p.x + p.vx * age, p.y + p.vy * age, p.r, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine, targets, runRef, trailRef, strictOctave]);

  return <canvas ref={canvasRef} className="pitch-lane" aria-hidden="true" />;
}
