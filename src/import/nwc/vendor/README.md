# Vendored: nwc-viewer `lib/nwc2xml`

Source: https://github.com/zz85/nwc-viewer (commit `fa7d8f9c9cc1363dc30b188092d5643836cc6d0f`), GPL-2.0.
Reads binary NoteWorthy Composer files (1.30–2.75) and writes NWC 2.75 text, which
`../nwc2musicxml.ts` converts to MusicXML.

Local changes:
- `parser.js`: removed the Node/Bun `zlib` lookup (top-level `await`) and the body of `decompress()`;
  Solomon inflates `[NWZ]` files itself before calling `parseNWC`.
- Header comment and `// @ts-nocheck` on each file; `.d.ts` files for the two entry points.
- `reader.js`: `setEncodingHint` / `sawUnambiguousKorean`. Strings are decoded one at a time, so a
  Korean syllable whose EUC-KR bytes are both >= 0xC0 (이, 하, 지) passed as Western ("ÀÌ");
  `nwcFile.ts` re-parses with an `euc-kr` hint when the file has unambiguous Korean text.
