import type { Score, ScoreSettings } from '../model/types';
import { setDocumentTempo, transposeDocument } from './transposeXml';

/** Apply leader settings (transpose, tempo) to the stored render XML before handing it to Verovio. */
export function prepareRenderXml(renderXml: string, score: Score, settings: Pick<ScoreSettings, 'tempo' | 'transpose'>): string {
  const doc = new DOMParser().parseFromString(renderXml, 'application/xml');
  if (settings.transpose && settings.transpose.targetFifths !== score.originalKeyFifths) {
    transposeDocument(doc, score.originalKeyFifths, settings.transpose);
  }
  setDocumentTempo(doc, settings.tempo);
  return new XMLSerializer().serializeToString(doc);
}
