import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { newAudioContext } from '../../playback/audioContext';
import { createVoiceInstrument, type VoiceInstrument } from '../../playback/instruments';
import { MicError, openMic, type Mic, type MicErrorCode, type MicFrame } from '../../sing/mic';

/**
 * Audio for the practice page: one AudioContext (created on the first tap), the choir reference
 * voice, and the mic. Mic frames go to whichever practice mode subscribed.
 */
export function usePracticeAudio() {
  const ctxRef = useRef<AudioContext | null>(null);
  const choir = useRef<Promise<VoiceInstrument> | null>(null);
  const micRef = useRef<Mic | null>(null);
  const listener = useRef<((f: MicFrame) => void) | null>(null);
  const [mic, setMic] = useState<'off' | 'starting' | 'on'>('off');
  const [micError, setMicError] = useState<MicErrorCode | null>(null);
  const [loading, setLoading] = useState(false);

  const getCtx = useCallback(() => {
    if (!ctxRef.current) ctxRef.current = newAudioContext();
    // inside a tap: resume now (after an await the browser may no longer allow it)
    if (ctxRef.current.state !== 'running') void ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  /** the sustained choir "aah" used for reference notes */
  const getChoir = useCallback(() => {
    const ctx = getCtx();
    if (!choir.current) {
      const out = ctx.createGain();
      out.gain.value = 0.9;
      out.connect(ctx.destination);
      setLoading(true);
      choir.current = createVoiceInstrument(ctx, out, 'choir').finally(() => setLoading(false));
      choir.current.catch(() => (choir.current = null));
    }
    return choir.current;
  }, [getCtx]);

  const startMic = useCallback(async () => {
    setMicError(null);
    setMic('starting');
    try {
      micRef.current = await openMic(getCtx(), (f) => listener.current?.(f));
      setMic('on');
    } catch (e) {
      setMicError(e instanceof MicError ? e.code : 'unknown');
      setMic('off');
    }
  }, [getCtx]);

  const stopMic = useCallback(() => {
    micRef.current?.close();
    micRef.current = null;
    setMic('off');
  }, []);

  const subscribe = useCallback((fn: ((f: MicFrame) => void) | null) => {
    listener.current = fn;
  }, []);

  useEffect(
    () => () => {
      micRef.current?.close();
      void ctxRef.current?.close();
    },
    [],
  );

  return useMemo(() => ({ getCtx, getChoir, loading, mic, micError, startMic, stopMic, subscribe }), [getCtx, getChoir, loading, mic, micError, startMic, stopMic, subscribe]);
}

export type PracticeAudio = ReturnType<typeof usePracticeAudio>;
