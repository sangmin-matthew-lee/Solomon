import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { renderPages } from '../render/useVerovio';
import { useI18n } from '../i18n';

/**
 * Renders the score as A4 pages into a print-only layer and opens the browser's print dialog
 * ("Save as PDF" there). Korean lyrics use the system fonts, so they print correctly.
 */
export function PrintScore({ xml, title, onDone }: { xml: string; title: string; onDone: () => void }) {
  const { t } = useI18n();
  const [pages, setPages] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // callers pass inline callbacks; don't restart printing when it changes identity
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    renderPages(xml).then(setPages, (e) => setError(String(e)));
  }, [xml]);

  useEffect(() => {
    if (!pages) return;
    const prevTitle = document.title;
    document.title = title; // default PDF file name
    document.body.classList.add('printing');
    const done = () => {
      document.body.classList.remove('printing');
      document.title = prevTitle;
      doneRef.current();
    };
    window.addEventListener('afterprint', done, { once: true });
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('printing');
      document.title = prevTitle;
    };
  }, [pages, title]);

  return createPortal(
    <div className="print-root">
      {!pages && !error && <div className="print-status">{t('print.preparing')}</div>}
      {error && (
        <div className="print-status error">
          {error} <button onClick={onDone}>{t('common.close')}</button>
        </div>
      )}
      {pages?.map((svg, i) => <div key={i} className="print-page" dangerouslySetInnerHTML={{ __html: svg }} />)}
    </div>,
    document.body,
  );
}
