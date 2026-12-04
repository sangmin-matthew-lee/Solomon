import { useEffect, useRef, useState } from 'react';
import type { RenderRequest, RenderResponse } from './verovio.worker';
import { sanitizeSvg } from './safeSvg';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: RenderResponse) => void>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./verovio.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<RenderResponse>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  }
  return worker;
}

export function renderScore(xml: string, width: number, scale: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (r) => ('svg' in r ? resolve(sanitizeSvg(r.svg)) : reject(new Error('error' in r ? r.error : 'unexpected response'))));
    const req: RenderRequest = { id, xml, width, scale };
    getWorker().postMessage(req);
  });
}

/** A4 pages for printing / PDF. */
export function renderPages(xml: string, scale = 45): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (r) => ('pages' in r ? resolve(r.pages.map(sanitizeSvg)) : reject(new Error('error' in r ? r.error : 'unexpected response'))));
    const req: RenderRequest = { id, xml, width: 0, scale, mode: 'pages' };
    getWorker().postMessage(req);
  });
}

/** Render `xml` to one tall SVG sized for `width`; re-renders when either changes. */
export function useVerovioSvg(xml: string | null, width: number) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    if (!xml || width <= 0) return;
    const ticket = ++latest.current;
    const scale = width < 500 ? 30 : width < 900 ? 36 : 40;
    renderScore(xml, width, scale)
      .then((s) => {
        if (ticket === latest.current) {
          setSvg(s);
          setError(null);
        }
      })
      .catch((e) => ticket === latest.current && setError(String(e)));
  }, [xml, width]);
  return { svg, error };
}
