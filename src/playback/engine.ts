import type { ResolvedScore } from '../model/types';
import { loopSlice } from './form';
import { createVoiceInstrument, VELOCITY, type VoiceInstrument, type VoiceSound } from './instruments';
import { beatLength, buildTimeline, posAt, type Beat, type DivisiMode, type PlayNote, type Timeline } from './timeline';

export interface MixerChannel {
  volume: number; // 0..1
  mute: boolean;
  solo: boolean;
}

export interface EngineState {
  playing: boolean;
  loading: boolean;
  /** play-order position and written measure under the playhead */
  pos: number;
  measure: number;
  activeIds: Set<string>;
}

const LOOKAHEAD_S = 0.25;
const TICK_MS = 25;

interface Segment {
  tick: number; // unrolled tick where the segment starts
  time: number; // AudioContext time at that tick
}

/** Timing history for mapping AudioContext times back to song ticks (Sing Along mic frames). */
export interface ClockEntry {
  tick: number;
  time: number;
  /** ticks per second from this entry on */
  tps: number;
  /** start: play/seek/tempo/loop restart; wrap: a loop pass begins again; stop: silent from here */
  kind: 'start' | 'wrap' | 'stop';
  /** increasing id, so readers can tell which entries they have seen */
  seq: number;
}
const CLOCK_HISTORY = 200;

/**
 * Schedules model notes into per-voice samplers. Each voice has its own GainNode so volume,
 * mute and solo act per voice (the mixing unit), not per staff.
 */
export class PlaybackEngine {
  private ctx: AudioContext | null = null;
  private gains = new Map<string, GainNode>();
  private instruments = new Map<string, VoiceInstrument>();
  private rs: ResolvedScore | null = null;
  private order: number[] = [];
  private tl: Timeline | null = null;
  private divisi: Record<string, DivisiMode> = {};
  private mixer: Record<string, MixerChannel> = {};
  private bpm = 100;
  private loop: { from: number; to: number } | null = null;

  private playing = false;
  private segment: Segment = { tick: 0, time: 0 };
  private nextIndex = 0; // index into tl.notes
  private timer: ReturnType<typeof setInterval> | null = null;
  private raf = 0;
  private handles: { stop: (t?: number) => void; endTime: number }[] = [];
  private prevSegment: Segment | null = null;
  private pausedTick = 0;
  private listeners = new Set<(s: EngineState) => void>();
  private loading = false;
  private vocalSound: VoiceSound = 'choir';
  /** sound each loaded instrument was made with */
  private loadedSound = new Map<string, VoiceSound>();
  private metronome = false;
  private countIn = false;
  private nextBeat = 0; // index into tl.beats
  private clickGain: GainNode | null = null;

  subscribe(fn: (s: EngineState) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  setScore(rs: ResolvedScore, order: number[]) {
    const wasPlaying = this.playing;
    const tick = this.currentTick();
    this.rs = rs;
    this.order = order;
    this.rebuild();
    if (wasPlaying) this.restartAt(tick);
  }

  setDivisi(divisi: Record<string, DivisiMode>) {
    this.divisi = divisi;
    const tick = this.currentTick();
    this.rebuild();
    if (this.playing) this.restartAt(tick);
  }

  setMixer(mixer: Record<string, MixerChannel>) {
    this.mixer = mixer;
    this.applyGains();
  }

  setTempo(bpm: number) {
    if (bpm === this.bpm) return;
    const tick = this.currentTick();
    this.bpm = bpm;
    if (this.playing) this.restartAt(tick);
  }

  /** Loop written measures [from, to] (0-based, inclusive), or null to clear. */
  setLoop(loop: { from: number; to: number } | null) {
    this.loop = loop;
    if (this.playing) {
      const tick = this.currentTick();
      const r = this.loopRange();
      this.restartAt(r && (tick < r.start || tick >= r.end) ? r.start : tick);
    }
  }

  /** Choir or piano for the vocal voices (accompaniment and chords stay piano). */
  setVocalSound(sound: VoiceSound) {
    if (sound === this.vocalSound) return;
    this.vocalSound = sound;
    if (!this.ctx) return;
    const tick = this.currentTick();
    const wasPlaying = this.playing;
    this.ensureInstruments()
      .then(() => {
        if (wasPlaying && this.playing) this.restartAt(this.currentTick());
      })
      .catch((e) => console.error('voice load failed', e));
    if (wasPlaying) this.restartAt(tick);
  }

  private soundFor(voiceId: string): VoiceSound {
    const v = this.rs?.voices.find((x) => x.id === voiceId);
    return v?.kind === 'vocal' ? this.vocalSound : 'piano';
  }

  setMetronome(on: boolean) {
    if (on === this.metronome) return;
    this.metronome = on;
    if (this.playing && this.tl) this.nextBeat = firstFrom(this.tl.beats, this.currentTick());
  }

  /** One measure of clicks before playback starts (only when pressing Play). */
  setCountIn(on: boolean) {
    this.countIn = on;
  }

  get isPlaying() {
    return this.playing;
  }

  /** bumped by halt(): a play() still waiting for samples gives up if it changed */
  private startToken = 0;
  private starting = false;

  async play(fromPos?: number) {
    if (!this.tl || this.playing || this.starting) return;
    const token = ++this.startToken;
    this.starting = true;
    try {
      const ctx = this.getContext();
      // Safari can also report 'interrupted' (e.g. after a call or switching apps)
      if (ctx.state !== 'running') await ctx.resume();
      await this.ensureInstruments();
    } finally {
      this.starting = false;
    }
    if (token !== this.startToken || !this.tl || !this.ctx) return; // paused, stopped or disposed while loading
    let tick = fromPos !== undefined ? this.tl.posStart[fromPos] ?? 0 : this.pausedTick;
    const r = this.loopRange();
    if (r && (tick < r.start || tick >= r.end)) tick = r.start;
    if (tick >= this.tl.total) tick = 0;
    this.playing = true;
    this.restartAt(tick, this.countIn);
    this.timer = setInterval(() => this.schedule(), TICK_MS);
    const frame = () => {
      this.emit();
      if (this.playing) this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** The engine's AudioContext (created on first use). Sing Along attaches the mic to it so both share one clock. */
  getContext(): AudioContext {
    if (!this.ctx) {
      // iOS/iPadOS Safari mutes Web Audio in silent mode unless the page declares media playback (Safari 17+);
      // while Sing Along has the mic open it is 'play-and-record' instead, which must be kept.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session && session.type !== 'play-and-record') session.type = 'playback';
      this.ctx = new AudioContext();
    }
    return this.ctx;
  }

  get timeline(): Timeline | null {
    return this.tl;
  }

  /** Current ticks per second (tempo × resolution). */
  get tps(): number {
    return this.ticksPerSecond();
  }

  /** Recent timing entries, oldest first (read-only view). */
  get clockLog(): readonly ClockEntry[] {
    return this.clock;
  }

  /** Song tick that was sounding at AudioContext time `time`, or null when nothing was playing then. */
  tickAt(time: number): number | null {
    for (let i = this.clock.length - 1; i >= 0; i--) {
      const e = this.clock[i];
      if (e.time > time) continue;
      return e.kind === 'stop' ? null : e.tick + (time - e.time) * e.tps;
    }
    return null;
  }

  /** Playhead tick now (paused position when not playing). */
  get position(): number {
    return this.currentTick();
  }

  private clock: ClockEntry[] = [];
  private clockSeq = 0;
  private logClock(e: Omit<ClockEntry, 'seq'>) {
    this.clock.push({ ...e, seq: ++this.clockSeq });
    if (this.clock.length > CLOCK_HISTORY) this.clock.splice(0, this.clock.length - CLOCK_HISTORY);
  }

  pause() {
    if (!this.playing) return;
    this.pausedTick = this.currentTick();
    this.halt();
    this.emit();
  }

  stop() {
    this.halt();
    this.pausedTick = 0;
    this.emit();
  }

  /** Move the playhead to a play-order position (keeps playing if playing). */
  seek(pos: number) {
    if (!this.tl) return;
    const tick = this.tl.posStart[pos] ?? 0;
    if (this.playing) this.restartAt(tick);
    else {
      this.pausedTick = tick;
      this.emit();
    }
  }

  dispose() {
    this.halt();
    void this.ctx?.close();
    this.ctx = null;
    this.clickGain = null; // belonged to the closed context
    this.loadingPromise = null;
    this.instruments.clear();
    this.loadedSound.clear();
    this.gains.clear();
  }

  // ---------------------------------------------------------------------------

  private rebuild() {
    if (!this.rs) return;
    this.tl = buildTimeline(this.rs, this.order, this.divisi);
    if (this.ctx) this.ensureInstruments().catch((e) => console.error('piano load failed', e));
  }

  private ticksPerSecond() {
    const tpq = this.rs?.score.ticksPerQuarter ?? 1;
    return (this.bpm / 60) * tpq;
  }

  private loopRange(): { start: number; end: number } | null {
    if (!this.loop || !this.tl) return null;
    const s = loopSlice(this.order, this.loop.from, this.loop.to);
    if (!s) return null;
    const end = this.tl.posStart[s.end + 1] ?? this.tl.total;
    return { start: this.tl.posStart[s.start], end };
  }

  private currentTick(): number {
    if (!this.playing || !this.ctx) return this.pausedTick;
    const now = this.ctx.currentTime;
    // just after a loop wrap is scheduled, the old segment is still sounding
    const seg = now < this.segment.time && this.prevSegment ? this.prevSegment : this.segment;
    const tick = seg.tick + (now - seg.time) * this.ticksPerSecond();
    return Math.max(tick, seg.tick);
  }

  private loadingPromise: Promise<void> | null = null;

  /** Create a sampler + gain for every voice that lacks one; concurrent calls share one load. */
  private async ensureInstruments(): Promise<void> {
    while (this.loadingPromise) await this.loadingPromise;
    if (!this.ctx || !this.rs) return;
    const voices = this.rs.voices.filter((v) => !this.instruments.has(v.id) || this.loadedSound.get(v.id) !== this.soundFor(v.id));
    if (!voices.length) return;
    this.loadingPromise = this.loadVoices(voices.map((v) => v.id)).finally(() => (this.loadingPromise = null));
    return this.loadingPromise;
  }

  private async loadVoices(ids: string[]) {
    if (!this.ctx) return;
    const voices = ids.map((id) => ({ id }));
    this.loading = true;
    this.emit();
    try {
      for (const v of voices) {
        const sound = this.soundFor(v.id);
        if (this.instruments.has(v.id) && this.loadedSound.get(v.id) === sound) continue;
        let g = this.gains.get(v.id);
        if (!g) {
          g = this.ctx.createGain();
          g.connect(this.ctx.destination);
          this.gains.set(v.id, g);
        }
        const inst = await createVoiceInstrument(this.ctx, g, sound);
        this.instruments.get(v.id)?.stop();
        this.instruments.set(v.id, inst);
        this.loadedSound.set(v.id, sound);
      }
      this.applyGains();
    } finally {
      this.loading = false;
      this.emit();
    }
  }

  private applyGains() {
    if (!this.ctx || !this.rs) return;
    const anySolo = this.rs.voices.some((v) => this.mixer[v.id]?.solo);
    for (const v of this.rs.voices) {
      const ch = this.mixer[v.id] ?? { volume: 1, mute: false, solo: false };
      const audible = !ch.mute && (!anySolo || ch.solo);
      const gain = audible ? ch.volume : 0;
      this.gains.get(v.id)?.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
    }
  }

  private silence() {
    const now = this.ctx?.currentTime ?? 0;
    for (const h of this.handles) h.stop(now);
    this.handles = [];
  }

  private halt() {
    if (this.playing && this.ctx) this.logClock({ tick: this.currentTick(), time: this.ctx.currentTime, tps: this.ticksPerSecond(), kind: 'stop' });
    this.startToken++;
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    cancelAnimationFrame(this.raf);
    this.silence();
  }

  private restartAt(tick: number, countIn = false) {
    if (!this.ctx || !this.tl) return;
    this.silence();
    this.prevSegment = null;
    this.segment = { tick, time: this.ctx.currentTime + 0.05 };
    if (countIn) {
      // a full measure of the meter at the start position, then the music
      const m = this.rs!.score.measures[this.order[posAt(this.tl, tick)]];
      const tps = this.ticksPerSecond();
      const len = beatLength(m.beats, m.beatType, this.rs!.score.ticksPerQuarter);
      const full = (this.rs!.score.ticksPerQuarter * 4 * m.beats) / m.beatType;
      const n = Math.max(1, Math.round(full / len));
      for (let i = 0; i < n; i++) this.click(this.segment.time + (i * len) / tps, i === 0);
      this.segment.time += (n * len) / tps;
    }
    this.logClock({ tick, time: this.segment.time, tps: this.ticksPerSecond(), kind: 'start' });
    this.nextIndex = firstNoteFrom(this.tl.notes, tick);
    this.nextBeat = firstFrom(this.tl.beats, tick);
    // notes already sounding at `tick` (started before it) restart from here
    for (const n of this.tl.notes) {
      if (n.start < tick && n.start + n.duration > tick) this.startNote(n, tick, n.start + n.duration);
      if (n.start >= tick) break;
    }
    this.schedule();
  }

  private schedule() {
    if (!this.ctx || !this.tl || !this.playing) return;
    const tps = this.ticksPerSecond();
    const horizon = this.segment.tick + (this.ctx.currentTime + LOOKAHEAD_S - this.segment.time) * tps;
    const r = this.loopRange();
    const end = r ? r.end : this.tl.total;
    const notes = this.tl.notes;

    while (this.nextIndex < notes.length && notes[this.nextIndex].start < Math.min(horizon, end)) {
      const n = notes[this.nextIndex++];
      this.startNote(n, n.start, Math.min(n.start + n.duration, end));
    }

    if (this.metronome) {
      const beats = this.tl.beats;
      while (this.nextBeat < beats.length && beats[this.nextBeat].tick < Math.min(horizon, end)) {
        const b = beats[this.nextBeat++];
        this.click(this.segment.time + (b.tick - this.segment.tick) / tps, b.accent);
      }
    }

    if (horizon >= end) {
      const endTime = this.segment.time + (end - this.segment.tick) / tps;
      if (r) {
        // wrap the loop: new segment starts at loop start exactly when the loop ends
        this.prevSegment = this.segment;
        this.segment = { tick: r.start, time: endTime };
        this.logClock({ tick: r.start, time: endTime, tps, kind: 'wrap' });
        this.nextIndex = firstNoteFrom(notes, r.start);
        this.nextBeat = firstFrom(this.tl.beats, r.start);
      } else if (this.ctx.currentTime >= endTime) {
        this.stop();
      }
    }
    // drop finished handles
    const now = this.ctx.currentTime;
    this.handles = this.handles.filter((h) => h.endTime > now - 0.5);
  }

  private startNote(n: PlayNote, from: number, to: number) {
    const inst = this.instruments.get(n.voiceId);
    if (!inst || !this.ctx) return;
    const tps = this.ticksPerSecond();
    const time = this.segment.time + (from - this.segment.tick) / tps;
    const duration = Math.max(0.05, (to - from) / tps);
    const handle = inst.start({ note: n.midi + this.semitones, velocity: VELOCITY, time, duration });
    this.handles.push({ stop: handle, endTime: time + duration });
  }

  /** Short synthesized click; accented beats are higher and louder. */
  private click(time: number, accent: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.clickGain) {
      this.clickGain = ctx.createGain();
      this.clickGain.gain.value = 0.6;
      this.clickGain.connect(ctx.destination);
    }
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1320;
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(accent ? 1 : 0.6, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.06);
    osc.connect(env).connect(this.clickGain);
    osc.start(time);
    osc.stop(time + 0.07);
    this.handles.push({
      stop: (t?: number) => {
        try {
          osc.stop(t);
        } catch {
          // already stopped
        }
      },
      endTime: time + 0.07,
    });
  }

  /** Semitone shift applied at play time (the leader's transpose). */
  private semitones = 0;
  setSemitones(n: number) {
    this.semitones = n;
  }

  private emit() {
    if (!this.tl) return;
    const tick = this.currentTick();
    const pos = Math.min(posAt(this.tl, tick), this.order.length - 1);
    const active = new Set<string>();
    if (this.playing) {
      for (const n of this.tl.notes) {
        if (n.start > tick) break;
        if (n.start + n.duration > tick) {
          // pick the tied segment under the playhead
          if (n.ids.length === 1) active.add(n.ids[0]);
          else for (const id of n.ids) active.add(id);
        }
      }
    }
    const s: EngineState = { playing: this.playing, loading: this.loading, pos, measure: this.order[pos] ?? 0, activeIds: active };
    for (const l of this.listeners) l(s);
  }
}

function firstFrom(beats: Beat[], tick: number) {
  let lo = 0;
  let hi = beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid].tick < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function firstNoteFrom(notes: PlayNote[], tick: number) {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
