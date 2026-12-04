// Read an NWC file (.nwc or .nwctxt) and return its NWCTXT text.
// .nwc 2.75 = "[NWZ]\0" + zlib( small binary header + NWCTXT ). Older .nwc versions (1.30–2.05)
// hold a binary object format, read by the vendored nwc-viewer parser and written out as NWCTXT.
import { parseNWC } from './vendor/parser.js';
import { writeNWCTxt } from './vendor/nwctxt-writer.js';

export class NwcError extends Error {
  code: 'nwc-old-version' | 'nwc-unknown';
  version: string | null;
  constructor(code: 'nwc-old-version' | 'nwc-unknown', version: string | null = null) {
    super(code);
    this.code = code;
    this.version = version;
  }
}

const NWZ = [0x5b, 0x4e, 0x57, 0x5a, 0x5d, 0x00]; // "[NWZ]\0"
const TEXT_MARK = '!NoteWorthyComposer';

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  });
  const stream = source.pipeThrough(new DecompressionStream('deflate') as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** UTF-8 first; older Korean files may be EUC-KR (CP949). */
export function decodeText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('�')) return utf8;
  try {
    const kr = new TextDecoder('euc-kr').decode(bytes);
    if (!kr.includes('�')) return kr;
  } catch {
    // decoder not available
  }
  return utf8;
}

function startsWith(bytes: Uint8Array, prefix: number[]) {
  return prefix.every((b, i) => bytes[i] === b);
}

/** Version "major.minor" from the binary header after "[NoteWorthy Composer]\0". */
function binaryVersion(bytes: Uint8Array): string | null {
  const latin = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const i = latin.indexOf('[NoteWorthy Composer]');
  if (i < 0) return null;
  let at = i + '[NoteWorthy Composer]'.length;
  while (at < bytes.length && bytes[at] === 0) at++; // variable zero padding before the version
  return `${bytes[at + 1]}.${String(bytes[at]).padStart(2, '0')}`;
}

export interface NwcText {
  text: string;
  /** set when the file was an older binary .nwc converted to text, e.g. "1.70" */
  convertedFrom: string | null;
}

export async function readNwc(bytes: Uint8Array): Promise<NwcText> {
  let body = bytes;
  if (startsWith(bytes, NWZ)) body = await inflate(bytes.subarray(6));
  const text = decodeText(body);
  const i = text.indexOf(TEXT_MARK);
  if (i >= 0) return { text: text.slice(i), convertedFrom: null };
  if (text.includes('[NoteWorthy ArtWare]') || text.includes('[NoteWorthy Composer]')) {
    const version = binaryVersion(body);
    let converted: string;
    try {
      converted = writeNWCTxt(parseNWC(body));
    } catch (e) {
      // versions the parser doesn't know (e.g. 1.20) → ask for a re-save; anything else is a broken file
      if (String(e).includes('Unsupported NWC version')) throw new NwcError('nwc-old-version', version);
      throw new NwcError('nwc-unknown', version);
    }
    const j = converted.indexOf(TEXT_MARK);
    if (j < 0) throw new NwcError('nwc-unknown', version);
    return { text: converted.slice(j), convertedFrom: version };
  }
  throw new NwcError('nwc-unknown');
}
