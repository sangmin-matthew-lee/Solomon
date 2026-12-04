// Score XML is writable by any leader through the API, so Verovio's SVG is sanitized before it reaches the DOM.
// The XML-side check is in scoreGuard.ts.
import DOMPurify from 'dompurify';

const purify = DOMPurify();
// Verovio draws every glyph with <use href="#glyph-id">; allow <use> but only for references inside the document
purify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.nodeName.toLowerCase() === 'use' && (data.attrName === 'href' || data.attrName === 'xlink:href') && !data.attrValue.startsWith('#')) {
    data.keepAttr = false;
  }
});

/** Strip scripts, event handlers and foreign content from Verovio's SVG before it goes into the DOM. */
export function sanitizeSvg(svg: string): string {
  return purify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
    ADD_ATTR: ['xlink:href'],
    FORBID_TAGS: ['foreignObject', 'script'],
  });
}
