// Runs inside the Verovio worker too, so it must not import anything DOM-bound.

/** Name of the document's root element (prolog, comments and DOCTYPE skipped), without parsing. */
export function rootElementName(xml: string): string | null {
  const body = xml.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/gi, '');
  return /<([A-Za-z_][\w.:-]*)/.exec(body)?.[1] ?? null;
}

/** Only MusicXML partwise scores are rendered; anything else (MEI, Humdrum …) could carry raw SVG. */
export const isPartwiseMusicXml = (xml: string) => rootElementName(xml) === 'score-partwise';
