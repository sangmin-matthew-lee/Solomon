/// <reference lib="webworker" />
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';

export interface RenderRequest {
  id: number;
  xml: string;
  /** available width in CSS pixels */
  width: number;
  scale: number;
}
export type RenderResponse = { id: number; svg: string } | { id: number; error: string };

const ready = createVerovioModule().then((m) => new VerovioToolkit(m));
let lastXml = '';

self.onmessage = async (e: MessageEvent<RenderRequest>) => {
  const { id, xml, width, scale } = e.data;
  try {
    const tk = await ready;
    tk.setOptions({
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
