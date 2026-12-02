import { unzipSync, strFromU8 } from 'fflate';
import { ImportError, parseMusicXml, type ParseResult } from './parseMusicXml';

/** Error codes shown to the leader through i18n (`import.error.<code>`). */
export type ImportErrorCode = 'musescore' | 'nwc' | 'unsupported' | 'mxl-broken' | 'xml-parse' | 'timewise' | 'not-musicxml' | 'no-parts';

export function fileKind(name: string): 'xml' | 'mxl' | 'musescore' | 'nwc' | 'other' {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'xml' || ext === 'musicxml') return 'xml';
  if (ext === 'mxl') return 'mxl';
  if (ext === 'mscz' || ext === 'mscx') return 'musescore';
  if (ext === 'nwc' || ext === 'nwctxt') return 'nwc';
  return 'other';
}

/** Extract the root MusicXML document from a compressed .mxl archive. */
export function unzipMxl(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ImportError('mxl-broken');
  }
  const container = files['META-INF/container.xml'];
  let rootPath: string | undefined;
  if (container) {
    const doc = new DOMParser().parseFromString(strFromU8(container), 'application/xml');
    rootPath = doc.getElementsByTagName('rootfile')[0]?.getAttribute('full-path') ?? undefined;
  }
  rootPath ??= Object.keys(files).find((f) => !f.startsWith('META-INF/') && /\.(xml|musicxml)$/i.test(f));
  if (!rootPath || !files[rootPath]) throw new ImportError('mxl-broken');
  return strFromU8(files[rootPath]);
}

export async function readScoreFile(file: File): Promise<ParseResult> {
  const kind = fileKind(file.name);
  if (kind === 'musescore') throw new ImportError('musescore');
  if (kind === 'nwc') throw new ImportError('nwc');
  if (kind === 'other') throw new ImportError('unsupported');
  const xml = kind === 'mxl' ? unzipMxl(new Uint8Array(await file.arrayBuffer())) : await file.text();
  return parseMusicXml(xml);
}
