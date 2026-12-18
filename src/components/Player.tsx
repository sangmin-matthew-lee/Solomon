import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { StoredModel } from '../data/api';
import { useI18n } from '../i18n';
import { resolveScore } from '../model/voices';
import { PlaybackEngine, type EngineState, type MixerChannel } from '../playback/engine';
import { playOrder } from '../playback/form';
import type { DivisiMode } from '../playback/timeline';
import { prepareRenderXml } from '../render/prepare';
import { semitoneShift } from '../render/transposeXml';
import { keyName } from '../model/pitch';
import { personalTranspose } from '../model/personalKey';
import { ScoreView, type MeasureRange } from './ScoreView';
import { PrintScore } from './PrintScore';
import { SingAlong } from './SingAlong';

const KEYS = Array.from({ length: 15 }, (_, i) => i - 7);


interface Prefs {
  mixer: Record<string, MixerChannel>;
  divisi: Record<string, DivisiMode>;
  tempoPct: number;
  loop: MeasureRange | null;
  myPart: string | null;
  metronome: boolean;
  countIn: boolean;
  /** "listen in another key": target opening key in fifths, null = leader's key */
  myKey: number | null;
  /** sound of the S/A/T/B voices */
  vocalSound: 'choir' | 'piano';
}

const PRESET_LOW = 0.3;
const DEFAULT_PREFS: Prefs = { mixer: {}, divisi: {}, tempoPct: 100, loop: null, myPart: null, metronome: false, countIn: false, myKey: null, vocalSound: 'choir' };

function loadPrefs(key: string): Prefs {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

interface Props {
  model: StoredModel;
  xml: string;
  /** localStorage key for this listener's settings (per song) */
  storageKey: string;
  header?: ReactNode;
}

export function Player({ model, xml, storageKey, header }: Props) {
  const { t } = useI18n();
  const { score, settings } = model;
  const rs = useMemo(() => resolveScore(score, settings), [score, settings]);
  const order = useMemo(() => playOrder(score.measures), [score]);
  // callers remount the player (key) when the song changes, so prefs load once
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(storageKey));
  const transpose = useMemo(() => personalTranspose(score.originalKeyFifths, settings.transpose, prefs.myKey), [score.originalKeyFifths, settings.transpose, prefs.myKey]);
  const renderXml = useMemo(() => prepareRenderXml(xml, score, { tempo: settings.tempo, transpose }), [xml, score, settings.tempo, transpose]);
  const [printing, setPrinting] = useState(false);
  useEffect(() => localStorage.setItem(storageKey, JSON.stringify(prefs)), [storageKey, prefs]);
  const update = (p: Partial<Prefs>) => setPrefs((old) => ({ ...old, ...p }));

  const [engine] = useState(() => new PlaybackEngine());
  const [state, setState] = useState<EngineState>({ playing: false, loading: false, pos: 0, measure: 0, activeIds: new Set() });
  const [soundError, setSoundError] = useState(false);
  useEffect(() => engine.subscribe(setState), [engine]);
  useEffect(() => () => engine.dispose(), [engine]);

  const bpm = (settings.tempo * prefs.tempoPct) / 100;
  const semitones = semitoneShift(score.originalKeyFifths, transpose);
  useEffect(() => {
    engine.setSemitones(semitones);
    engine.setScore(rs, order);
  }, [engine, rs, order, semitones]);
  useEffect(() => engine.setVocalSound(prefs.vocalSound), [engine, prefs.vocalSound]);
  useEffect(() => engine.setMetronome(prefs.metronome), [engine, prefs.metronome]);
  useEffect(() => engine.setCountIn(prefs.countIn), [engine, prefs.countIn]);
  // Sing Along lowers the singer's own part while the mic is on; not saved in prefs
  const [own, setOwn] = useState<{ id: string; volume: number } | null>(null);
  const setOwnVoice = useCallback((id: string | null) => setOwn((o) => (id === null ? null : o?.id === id ? o : { id, volume: PRESET_LOW })), []);
  const mixer = useMemo(() => {
    if (!own) return prefs.mixer;
    const c = prefs.mixer[own.id] ?? { volume: 1, mute: false, solo: false };
    return { ...prefs.mixer, [own.id]: { ...c, volume: own.volume } };
  }, [prefs.mixer, own]);
  useEffect(() => engine.setMixer(mixer), [engine, mixer, rs]);
  const [singOpen, setSingOpen] = useState(false);
  const [view, setView] = useState<'score' | 'lane'>('score');
  const [seekNonce, setSeekNonce] = useState(0);
  useEffect(() => engine.setDivisi(prefs.divisi), [engine, prefs.divisi, rs]);
  useEffect(() => engine.setTempo(bpm), [engine, bpm]);
  useEffect(() => engine.setLoop(prefs.loop), [engine, prefs.loop, rs]);

  const mineIds = useMemo(() => {
    if (!prefs.myPart) return undefined;
    const v = rs.voices.find((x) => x.label === prefs.myPart);
    if (!v) return undefined;
    return new Set([...rs.assignment].filter(([, ids]) => ids.includes(v.id)).map(([id]) => id));
  }, [prefs.myPart, rs]);

  // voices that have chords of their own (divisi possible)
  const divisiVoices = useMemo(() => {
    const seen = new Map<string, number>();
    const out = new Set<string>();
    const vocal = new Set(rs.voices.filter((v) => v.kind === 'vocal').map((v) => v.id));
    for (const n of score.notes) {
      if (!n.chordId || n.chordSize < 2) continue;
      for (const v of rs.assignment.get(n.id) ?? []) {
        const k = `${n.chordId}|${v}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
        if (seen.get(k)! >= 2 && vocal.has(v)) out.add(v);
      }
    }
    return out;
  }, [score, rs]);

  const channel = (id: string): MixerChannel => mixer[id] ?? { volume: 1, mute: false, solo: false };
  const setChannel = (id: string, c: Partial<MixerChannel>) => {
    // while singing, the own part's volume slider moves the temporary level, not the saved one
    if (own?.id === id && c.volume !== undefined) {
      setOwn({ id, volume: c.volume });
      c = { ...c };
      delete c.volume;
      if (!Object.keys(c).length) return;
    }
    const saved = prefs.mixer[id] ?? { volume: 1, mute: false, solo: false };
    update({ mixer: { ...prefs.mixer, [id]: { ...saved, ...c } }, myPart: c.volume !== undefined ? null : prefs.myPart });
  };

  const applyPreset = (label: string | null) => {
    const mixer: Record<string, MixerChannel> = {};
    const target = label ? rs.voices.find((v) => v.label === label) : undefined;
    for (const v of rs.voices) mixer[v.id] = { volume: !target || v.id === target.id ? 1 : PRESET_LOW, mute: false, solo: false };
    update({ mixer, myPart: target ? label : null });
  };

  // loop selection on touch: tap start, tap end
  const [loopPick, setLoopPick] = useState<null | { stage: 'start' } | { stage: 'end'; from: number }>(null);
  const onMeasureTap = (m: number) => {
    if (loopPick?.stage === 'start') return setLoopPick({ stage: 'end', from: m });
    if (loopPick?.stage === 'end') {
      update({ loop: { from: Math.min(loopPick.from, m), to: Math.max(loopPick.from, m) } });
      return setLoopPick(null);
    }
    // seek: the next time this measure is played from the current position, else its first time
    const after = order.findIndex((x, i) => x === m && i >= state.pos);
    const pos = after >= 0 ? after : order.indexOf(m);
    if (pos >= 0) {
      engine.seek(pos);
      setSeekNonce((n) => n + 1);
    }
  };

  /** jump back n measures in play order (keeps playing if playing; a new Sing Along run starts) */
  const back = (n: number) => {
    engine.seek(Math.max(0, state.pos - n));
    setSeekNonce((x) => x + 1);
  };

  const toStart = () => {
    engine.stop();
    engine.seek(0);
    setSeekNonce((n) => n + 1);
  };

  const togglePlay = async () => {
    if (engine.isPlaying) return engine.pause();
    try {
      setSoundError(false);
      await engine.play();
    } catch (e) {
      console.error(e);
      setSoundError(true);
    }
  };

  const presets = (['S', 'A', 'T', 'B'] as const).filter((l) => rs.voices.some((v) => v.label === l));
  const [mixerOpen, setMixerOpen] = useState(false);
  const label = (m: number) => score.measures[m]?.label ?? String(m + 1);

  return (
    <div className="player">
      <div className="player-bar">
        {header}
        <div className="transport">
          <button className="primary big" onClick={togglePlay} aria-label={state.playing ? t('player.pause') : t('player.play')}>
            {state.playing ? '❚❚' : '▶'}
          </button>
          <button
            onClick={toStart}
            aria-label={t('player.toStart')}
            title={t('player.toStart')}
          >
            ⏮
          </button>
          <span className="measure-no">{t('player.measure', { n: label(state.measure) })}</span>
          {state.loading && <span className="muted">{t('player.loadingSound')}</span>}
          {soundError && <span className="error">{t('player.soundError')}</span>}
        </div>

        <div className="tempo">
          <label>
            {t('player.tempo')} {prefs.tempoPct}%
            <input type="range" min={50} max={120} step={5} value={prefs.tempoPct} onChange={(e) => update({ tempoPct: Number(e.target.value) })} />
          </label>
          <span className="muted">
            ♩={Math.round(bpm)} ({t('player.original')} {Math.round(settings.tempo)})
          </span>
        </div>

        <div className="extras">
          <span className="inline-group" role="group" aria-label={t('player.vocalSound')}>
            {t('player.vocalSound')}
            {(['choir', 'piano'] as const).map((v) => (
              <button key={v} className={prefs.vocalSound === v ? 'selected' : ''} aria-pressed={prefs.vocalSound === v} onClick={() => update({ vocalSound: v })}>
                {t(v === 'choir' ? 'player.sound.choir' : 'player.sound.piano')}
              </button>
            ))}
          </span>
          <label className="inline">
            <input type="checkbox" checked={prefs.metronome} onChange={(e) => update({ metronome: e.target.checked })} /> {t('player.metronome')}
          </label>
          <label className="inline">
            <input type="checkbox" checked={prefs.countIn} onChange={(e) => update({ countIn: e.target.checked })} /> {t('player.countIn')}
          </label>
          <label className="inline">
            {t('player.myKey')}
            <select value={prefs.myKey ?? ''} onChange={(e) => update({ myKey: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">
                {t('player.myKey.off')} ({keyName(settings.transpose?.targetFifths ?? score.originalKeyFifths)})
              </option>
              {KEYS.map((f) => (
                <option key={f} value={f}>
                  {keyName(f)} / {keyName(f, 'minor')}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => setPrinting(true)}>🖨 {t('print.button')}</button>
          <button className={singOpen ? 'selected' : ''} aria-pressed={singOpen} onClick={() => setSingOpen((o) => !o)}>
            🎤 {t('sing.button')}
          </button>
        </div>

        <div className="presets" role="group" aria-label={t('player.myPart')}>
          <span className="muted">{t('player.myPart')}</span>
          {presets.map((l) => (
            <button
              key={l}
              className={`part-chip${prefs.myPart === l ? ' selected' : ''}`}
              aria-pressed={prefs.myPart === l}
              onClick={() => applyPreset(l)}
              style={{ '--part': rs.voices.find((v) => v.label === l)?.color } as CSSProperties}
            >
              {l}
            </button>
          ))}
          <button className={!prefs.myPart ? 'selected' : ''} onClick={() => applyPreset(null)}>
            {t('player.allParts')}
          </button>
          <button onClick={() => setMixerOpen((o) => !o)} aria-expanded={mixerOpen}>
            {t('player.mixer')} {mixerOpen ? '▴' : '▾'}
          </button>
        </div>

        <div className="loop">
          {prefs.loop ? (
            <>
              <span className="loop-label">🔁 {t('player.loop.range', { from: label(prefs.loop.from), to: label(prefs.loop.to) })}</span>
              <button onClick={() => update({ loop: null })}>{t('player.loop.clear')}</button>
            </>
          ) : loopPick ? (
            <>
              <span className="loop-label">{loopPick.stage === 'start' ? t('player.loop.pickStart') : t('player.loop.pickEnd')}</span>
              <button onClick={() => setLoopPick(null)}>{t('common.cancel')}</button>
            </>
          ) : (
            <>
              <button onClick={() => setLoopPick({ stage: 'start' })}>🔁 {t('player.loop')}</button>
              <span className="muted hide-touch">{t('player.loop.hintDesktop')}</span>
            </>
          )}
        </div>

        {mixerOpen && (
          <div className="mixer">
            {rs.voices.map((v) => {
              const c = channel(v.id);
              return (
                <div className="channel" key={v.id}>
                  <span className="swatch" style={{ background: v.color }} />
                  <span className="channel-name">{v.label}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(c.volume * 100)}
                    aria-label={`${v.label} volume`}
                    onChange={(e) => setChannel(v.id, { volume: Number(e.target.value) / 100 })}
                  />
                  <button className={c.mute ? 'selected' : ''} onClick={() => setChannel(v.id, { mute: !c.mute })} title={t('player.mute')}>
                    M
                  </button>
                  <button className={c.solo ? 'selected' : ''} onClick={() => setChannel(v.id, { solo: !c.solo })} title={t('player.solo')}>
                    S
                  </button>
                  {divisiVoices.has(v.id) && (
                    <select
                      value={prefs.divisi[v.id] ?? 'both'}
                      aria-label={t('player.divisi')}
                      onChange={(e) => update({ divisi: { ...prefs.divisi, [v.id]: e.target.value as DivisiMode } })}
                    >
                      <option value="both">{t('player.divisi.both')}</option>
                      <option value="upper">{t('player.divisi.upper')}</option>
                      <option value="lower">{t('player.divisi.lower')}</option>
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {printing && <PrintScore xml={renderXml} title={score.title} onDone={() => setPrinting(false)} />}
      {singOpen && (
        <SingAlong
          engine={engine}
          xml={renderXml}
          onTogglePlay={togglePlay}
          onToStart={toStart}
          onBack={back}
          rs={rs}
          order={order}
          divisi={prefs.divisi}
          semitones={semitones}
          loop={prefs.loop}
          playing={state.playing}
          seekNonce={seekNonce}
          defaultPart={prefs.myPart}
          view={view}
          setView={setView}
          setOwnVoice={setOwnVoice}
          idleTick={engine.timeline?.posStart[state.pos] ?? 0}
          onClose={() => setSingOpen(false)}
        />
      )}
      <ScoreView
        xml={renderXml}
        activeIds={state.activeIds}
        mineIds={mineIds}
        follow={state.playing}
        range={loopPick?.stage === 'end' ? { from: loopPick.from, to: loopPick.from } : prefs.loop}
        onMeasureTap={onMeasureTap}
        onMeasureDrag={(r) => {
          setLoopPick(null);
          update({ loop: r });
        }}
      />
    </div>
  );
}
