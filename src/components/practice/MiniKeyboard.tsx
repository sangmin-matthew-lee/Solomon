import { useEffect, useRef } from 'react';
import { noteName } from '../../sing/notes';

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (m: number) => BLACK.has(((m % 12) + 12) % 12);
const WHITE_W = 34;

interface Props {
  low: number;
  high: number;
  target: number;
  /** nearest semitone being sung, marked live */
  heard?: number | null;
  onPick: (midi: number) => void;
}

/** Small on-screen keyboard over the voice range; scrolls sideways on phones. */
export function MiniKeyboard({ low, high, target, heard, onPick }: Props) {
  const from = isBlack(low) ? low - 1 : low;
  const to = isBlack(high) ? high + 1 : high;
  const whites: number[] = [];
  for (let m = from; m <= to; m++) if (!isBlack(m)) whites.push(m);
  const scroller = useRef<HTMLDivElement>(null);

  // keep the target key in view
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('.key.target');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [target]);

  const cls = (m: number) => `key ${isBlack(m) ? 'black' : 'white'}${m === target ? ' target' : ''}${m === heard ? ' heard' : ''}`;
  return (
    <div className="mini-keyboard" ref={scroller}>
      <div className="keys" style={{ width: whites.length * WHITE_W }}>
        {whites.map((m, i) => (
          <button key={m} className={cls(m)} style={{ left: i * WHITE_W, width: WHITE_W }} onClick={() => onPick(m)} aria-label={noteName(m)} aria-pressed={m === target}>
            {(m % 12 === 0 || m === target) && <span className="key-label">{noteName(m)}</span>}
          </button>
        ))}
        {whites.map((m, i) =>
          m + 1 <= to && isBlack(m + 1) ? (
            <button key={m + 1} className={cls(m + 1)} style={{ left: (i + 1) * WHITE_W - 11, width: 22 }} onClick={() => onPick(m + 1)} aria-label={noteName(m + 1)} aria-pressed={m + 1 === target} />
          ) : null,
        )}
      </div>
    </div>
  );
}
