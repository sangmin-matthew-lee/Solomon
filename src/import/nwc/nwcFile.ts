// Read an NWC file (.nwc or .nwctxt) and return its NWCTXT text.
// .nwc 2.75 = "[NWZ]\0" + zlib( small binary header + NWCTXT ). Older .nwc versions (1.30–2.05)
// hold a binary object format, read by the vendored nwc-viewer parser and written out as NWCTXT.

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

/** Version word after "[NoteWorthy Composer]" + zero padding (same read as the vendored parser). */
function binaryVersion(bytes: Uint8Array): { code: number; label: string } | null {
  const latin = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const i = latin.indexOf('[NoteWorthy Composer]');
  if (i < 0) return null;
  let at = i + '[NoteWorthy Composer]'.length;
  while (at < bytes.length && bytes[at] === 0) at++;
  return { code: bytes[at] | (bytes[at + 1] << 8), label: `${bytes[at + 1]}.${String(bytes[at]).padStart(2, '0')}` };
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
    // the binary reader (~90 KB) is only needed for this rare path
    const [{ isValidVersion }, { parseNWC }, { writeNWCTxt }, { setEncodingHint, sawUnambiguousKorean }] = await Promise.all([
      import('./vendor/constants.js'),
      import('./vendor/parser.js'),
      import('./vendor/nwctxt-writer.js'),
      import('./vendor/reader.js'),
    ]);
    if (!version || !isValidVersion(version.code)) throw new NwcError('nwc-old-version', version?.label ?? null);
    try {
      setEncodingHint(null);
      let file = parseNWC(body);
      // a Korean file: parse again so short syllables like 이/하 aren't read as Western letters ("ÀÌ")
      if (sawUnambiguousKorean()) {
        setEncodingHint('euc-kr');
        file = parseNWC(body);
      }
      return { text: writeNWCTxt(file), convertedFrom: version.label };
    } catch {
      throw new NwcError('nwc-unknown', version.label);
    } finally {
      setEncodingHint(null);
    }
  }
  throw new NwcError('nwc-unknown');
}
