import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVerovioSvg } from '../render/useVerovio';
import { useI18n } from '../i18n';

export interface MeasureRange {
  from: number;
  to: number;
}

interface Props {
  xml: string | null;
  /** noteId -> one or two colors (voice assignment view) */
  noteColors?: Map<string, string[]>;
  activeIds?: Set<string>;
  /** notes of the listener's own part, highlighted more strongly */
  mineIds?: Set<string>;
  range?: MeasureRange | null;
  /** measure under the playhead, for following when no note is active */
  follow?: boolean;
  onMeasureTap?: (measure: number) => void;
  /** mouse drag across measures (desktop) */
  onMeasureDrag?: (range: MeasureRange) => void;
  onNoteClick?: (noteId: string, anchor: { x: number; y: number }) => void;
  /** editor: selected note/rest and input cursor (both by model note id) */
  selectedId?: string | null;
  cursorId?: string | null;
  /** editor: proofreading state per measure index */
  measureMarks?: Map<number, 'checked' | 'flagged'>;
  /** lets the parent position overlays next to a note */
  apiRef?: React.MutableRefObject<ScoreApi | null>;
  className?: string;
}

export interface ScoreApi {
  rectOf(id: string): DOMRect | null;
  scrollToId(id: string): void;
}

const NOTE_SELECTOR = 'g.note, g.rest, g.mRest';

const isMeasureKey = (id: string) => /^m\d+$/.test(id);

const measureOf = (el: Element | null): number | null => {
  const box = el?.closest('[data-measure]');
  if (box) return Number(box.getAttribute('data-measure'));
  const g = el?.closest('g.measure');
  const m = g?.id.match(/^m(\d+)$/);
  return m ? Number(m[1]) : null;
};

export function ScoreView({ xml, noteColors, activeIds, mineIds, range, follow, onMeasureTap, onMeasureDrag, onNoteClick, selectedId, cursorId, measureMarks, apiRef, className }: Props) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { svg, error } = useVerovioSvg(xml, width);

  // track container width (debounced) so systems reflow on rotate/resize
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout>;
    let first = true;
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(timer);
      const w = Math.round(e.contentRect.width);
      // first measurement renders immediately; later resizes (rotation, window drag) are debounced
      timer = setTimeout(() => setWidth((old) => (Math.abs(old - w) > 8 ? w : old)), first ? 0 : 250);
      first = false;
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      clearTimeout(timer);
    };
  }, []);

  // id -> element of the current SVG; replaced (not mutated) on each render
  const [elements, setElements] = useState<Map<string, Element>>(() => new Map());
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !svg) return;
    host.innerHTML = svg;
    const map = new Map<string, Element>();
    host.querySelectorAll(NOTE_SELECTOR).forEach((el) => map.set(el.id, el));
    // transparent hit/highlight box per measure, in a layer *under* the whole system so a box
    // never covers notes of the neighbouring measure (bboxes overlap through ties/lyrics)
    host.querySelectorAll<SVGGElement>('g.measure').forEach((g) => {
      if (!isMeasureKey(g.id)) return;
      const b = g.getBBox();
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', String(b.x));
      r.setAttribute('y', String(b.y - 200));
      r.setAttribute('width', String(b.width));
      r.setAttribute('height', String(b.height + 400));
      r.setAttribute('class', 'measure-box');
      r.setAttribute('data-measure', g.id.slice(1));
      const layer = g.closest('g.system') ?? g;
      layer.insertBefore(r, layer.firstChild);
      map.set(g.id, r);
    });
    setElements(map);
  }, [svg]);

  // voice colors
  useLayoutEffect(() => {
    for (const [id, el] of elements) {
      if (!el.classList.contains('note')) continue;
      const c = noteColors?.get(id);
      const s = (el as SVGGElement).style;
      if (!c) {
        s.removeProperty('fill');
        s.removeProperty('color');
        s.removeProperty('stroke');
        continue;
      }
      s.fill = c[0];
      s.color = c[0];
      if (c[1]) {
        s.stroke = c[1];
        s.strokeWidth = '45';
      } else s.removeProperty('stroke');
    }
  }, [elements, noteColors]);

  // editor: selection, cursor, proofreading marks
  useLayoutEffect(() => {
    for (const [id, el] of elements) {
      if (isMeasureKey(id)) {
        const mark = measureMarks?.get(Number(id.slice(1)));
        el.classList.toggle('proof-checked', mark === 'checked');
        el.classList.toggle('proof-flagged', mark === 'flagged');
      } else {
        el.classList.toggle('selected', id === selectedId);
        el.classList.toggle('cursor', id === cursorId);
      }
    }
  }, [elements, selectedId, cursorId, measureMarks]);

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      rectOf: (id) => elements.get(id)?.getBoundingClientRect() ?? null,
      scrollToId: (id) => {
        const el = elements.get(id);
        if (el && scrollRef.current) scrollIntoViewIfNeeded(scrollRef.current, el.closest('g.system') ?? el);
      },
    };
  }, [apiRef, elements]);

  // range highlight
  useLayoutEffect(() => {
    for (const [id, el] of elements) {
      if (!isMeasureKey(id)) continue;
      const m = Number(id.slice(1));
      const inRange = !!range && m >= Math.min(range.from, range.to) && m <= Math.max(range.from, range.to);
      el.classList.toggle('in-range', inRange);
    }
  }, [elements, range]);

  // playback highlight + follow
  const prevActive = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = activeIds ?? new Set<string>();
    for (const id of prevActive.current) if (!next.has(id)) elements.get(id)?.classList.remove('playing', 'mine');
    let first: Element | null = null;
    for (const id of next) {
      const el = elements.get(id);
      if (!el) continue;
      el.classList.add('playing');
      el.classList.toggle('mine', !!mineIds?.has(id));
      first ??= el;
    }
    prevActive.current = new Set(next);
    if (follow && first) scrollIntoViewIfNeeded(scrollRef.current!, first.closest('g.system') ?? first);
  }, [activeIds, mineIds, elements, follow]);

  // pointer handling: click note / tap measure / drag range (mouse only)
  const drag = useRef<{ start: number; current: number; moved: boolean } | null>(null);
  const [dragRange, setDragRange] = useState<MeasureRange | null>(null);
  useLayoutEffect(() => {
    if (!dragRange) return;
    for (const [id, el] of elements) {
      if (!isMeasureKey(id)) continue;
      const m = Number(id.slice(1));
      el.classList.toggle('in-drag', m >= Math.min(dragRange.from, dragRange.to) && m <= Math.max(dragRange.from, dragRange.to));
    }
    return () => elements.forEach((el) => el.classList.remove('in-drag'));
  }, [dragRange, elements]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !onMeasureDrag) return;
    const m = measureOf(e.target as Element);
    if (m === null) return;
    drag.current = { start: m, current: m, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const m = measureOf(document.elementFromPoint(e.clientX, e.clientY));
    if (m === null || m === d.current) return;
    d.current = m;
    d.moved = true;
    setDragRange({ from: d.start, to: m });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setDragRange(null);
    if (d?.moved && onMeasureDrag) {
      onMeasureDrag({ from: Math.min(d.start, d.current), to: Math.max(d.start, d.current) });
      suppressClick.current = true;
    }
  };
  const suppressClick = useRef(false);
  const onClick = (e: React.MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const target = e.target as Element;
    // a click in the empty part of a note's box (between head and stem) still selects that note
    const note = target.closest(NOTE_SELECTOR) ?? (onNoteClick ? noteAtPoint(elements, e.clientX, e.clientY) : null);
    if (note && onNoteClick && note.id) {
      onNoteClick(note.id, { x: e.clientX, y: e.clientY });
      return;
    }
    const m = measureOf(target);
    if (m !== null) onMeasureTap?.(m);
  };

  return (
    <div ref={scrollRef} className={`score-scroll ${className ?? ''}`}>
      {!svg && !error && <div className="score-status">{t('player.rendering')}</div>}
      {error && <div className="score-status error">{error}</div>}
      <div
        ref={hostRef}
        className={`score-host ${onNoteClick ? 'notes-clickable' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setDragRange(null);
        }}
        onClick={onClick}
      />
    </div>
  );
}

function scrollIntoViewIfNeeded(container: HTMLElement, el: Element) {
  const c = container.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const margin = c.height * 0.15;
  if (r.top >= c.top + margin && r.bottom <= c.bottom - margin * 0.5) return;
  const top = container.scrollTop + (r.top - c.top) - c.height * 0.2;
  container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

/** Smallest note/rest whose on-screen box contains the point. */
function noteAtPoint(elements: Map<string, Element>, x: number, y: number): Element | null {
  let best: Element | null = null;
  let area = Infinity;
  for (const [id, el] of elements) {
    if (isMeasureKey(id)) continue;
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const a = r.width * r.height;
    if (a < area) {
      area = a;
      best = el;
    }
  }
  return best;
}
