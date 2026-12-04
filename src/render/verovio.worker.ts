/// <reference lib="webworker" />
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { isPartwiseMusicXml } from './scoreGuard';

export interface RenderRequest {
  id: number;
  xml: string;
  /** available width in CSS pixels */
  width: number;
  scale: number;
  /** 'pages': A4 pages for printing instead of one tall page */
  mode?: 'scroll' | 'pages';
}
export type RenderResponse = { id: number; svg: string } | { id: number; pages: string[] } | { id: number; error: string };

const ready = createVerovioModule().then((m) => new VerovioToolkit(m));
let lastXml = '';

self.onmessage = async (e: MessageEvent<RenderRequest>) => {
  const { id, xml, width, scale, mode } = e.data;
  try {
    if (!isPartwiseMusicXml(xml)) throw new Error('not a MusicXML (score-partwise) document');
    const tk = await ready;
    if (mode === 'pages') {
      // A4 portrait in Verovio units (tenths of a millimetre)
      tk.setOptions({ inputFrom: 'musicxml', pageWidth: 2100, pageHeight: 2970, adjustPageHeight: false, breaks: 'auto', scale, footer: 'none', header: 'auto', svgViewBox: true, pageMarginTop: 80, pageMarginBottom: 80, pageMarginLeft: 80, pageMarginRight: 80 });
      tk.loadData(xml);
      lastXml = '';
      const pages: string[] = [];
      for (let p = 1; p <= tk.getPageCount(); p++) pages.push(tk.renderToSVG(p));
      const msg: RenderResponse = { id, pages };
      self.postMessage(msg);
      return;
    }
    tk.setOptions({
      inputFrom: 'musicxml', // never auto-detect: MEI can embed raw SVG
      // one tall page = continuous vertical scroll; systems reflow to the screen width
      pageWidth: Math.max(500, Math.round((width * 100) / scale)),
      pageHeight: 60000,
      adjustPageHeight: true,
      breaks: 'auto',
      scale,
      footer: 'none',
      pageMarginLeft: 20,
      pageMarginRight: 20,
      pageMarginTop: 20,
      svgViewBox: true,
    });
    if (xml !== lastXml) {
      tk.loadData(xml);
      lastXml = xml;
    } else {
      tk.redoLayout();
    }
    const msg: RenderResponse = { id, svg: tk.renderToSVG(1) };
    self.postMessage(msg);
  } catch (err) {
    const msg: RenderResponse = { id, error: String(err) };
    self.postMessage(msg);
  }
};
