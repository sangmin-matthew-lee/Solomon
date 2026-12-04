import { describe, expect, it } from 'vitest';
import { isPartwiseMusicXml, rootElementName } from './scoreGuard';
import { sanitizeSvg } from './safeSvg';

describe('render guards', () => {
  it('accepts MusicXML partwise with prolog, comments and DOCTYPE', () => {
    const xml = `<?xml version="1.0"?>\n<!-- c --><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"/>`;
    expect(isPartwiseMusicXml(xml)).toBe(true);
  });
  it('rejects MEI and other formats', () => {
    const mei = `<?xml version="1.0"?><mei xmlns="http://www.music-encoding.org/ns/mei"><fig><svg><image href="x" onerror="alert(1)"/></svg></fig></mei>`;
    expect(rootElementName(mei)).toBe('mei');
    expect(isPartwiseMusicXml(mei)).toBe(false);
    expect(isPartwiseMusicXml('**kern\n4c')).toBe(false);
    expect(isPartwiseMusicXml('<!-- <score-partwise> --><mei/>')).toBe(false);
  });
  it('strips handlers, scripts and foreign content but keeps ids, classes and glyph refs', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><g id="n0_1" class="note"><use xlink:href="#E0A4"/></g>
<image href="x" onerror="alert(1)"/><script>alert(2)</script><foreignObject><div>x</div></foreignObject><a href="javascript:alert(3)"><text>t</text></a></svg>`;
    const out = sanitizeSvg(svg);
    expect(out).not.toMatch(/onerror|<script|foreignObject|javascript:/i);
    expect(out).toContain('id="n0_1"');
    expect(out).toContain('class="note"');
    expect(out).toMatch(/href="#E0A4"/);
    expect(sanitizeSvg('<svg><use href="https://evil.example/x.svg#a"/></svg>')).not.toContain('evil');
  });
});
