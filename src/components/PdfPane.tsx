import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useI18n } from '../i18n';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

interface Props {
  data: ArrayBuffer | null;
  busy?: boolean;
  onUpload: (file: File) => void;
  onRemove: () => void;
}

/** Original scanned PDF, rendered with PDF.js; its own page choice, zoom and scrolling. */
export function PdfPane({ data, busy, onUpload, onRemove }: Props) {
  const { t } = useI18n();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!data) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    // PDF.js takes ownership of the buffer, so give it a copy
    const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
    task.promise.then((d) => {
      if (cancelled) return;
      setDoc(d);
      setPage(1);
    });
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [data]);

  useEffect(() => {
    if (!doc || !canvasRef.current || !scrollRef.current) return;
    let cancelled = false;
    let render: { cancel(): void } | null = null;
    doc.getPage(page).then((p) => {
      if (cancelled || !canvasRef.current || !scrollRef.current) return;
      const base = p.getViewport({ scale: 1 });
      const fit = (scrollRef.current.clientWidth - 16) / base.width;
      const dpr = window.devicePixelRatio || 1;
      const vp = p.getViewport({ scale: fit * zoom * dpr });
      const canvas = canvasRef.current;
      canvas.width = vp.width;
      canvas.height = vp.height;
      canvas.style.width = `${vp.width / dpr}px`;
      canvas.style.height = `${vp.height / dpr}px`;
      const task = p.render({ canvas, viewport: vp });
      render = task;
      task.promise.catch(() => {});
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [doc, page, zoom]);

  return (
    <div className="pdf-pane">
      <div className="pdf-bar">
        <label className="button">
          {data ? t('pdf.replace') : t('pdf.upload')}
          <input type="file" accept="application/pdf,.pdf" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        </label>
        {doc && (
          <>
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="previous page">
              ◀
            </button>
            <select value={page} onChange={(e) => setPage(Number(e.target.value))} aria-label="page">
              {Array.from({ length: doc.numPages }, (_, i) => (
                <option key={i} value={i + 1}>
                  {t('pdf.page', { n: i + 1, total: doc.numPages })}
                </option>
              ))}
            </select>
            <button onClick={() => setPage((p) => Math.min(doc.numPages, p + 1))} disabled={page >= doc.numPages} aria-label="next page">
              ▶
            </button>
            <button onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="zoom out">
              −
            </button>
            <span className="muted">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="zoom in">
              +
            </button>
            <button className="danger" onClick={() => window.confirm(t('pdf.removeConfirm')) && onRemove()}>
              {t('pdf.remove')}
            </button>
          </>
        )}
      </div>
      <div className="pdf-scroll" ref={scrollRef}>
        {data ? <canvas ref={canvasRef} /> : <p className="muted" style={{ padding: '1rem' }}>{t('pdf.none')}</p>}
      </div>
    </div>
  );
}
