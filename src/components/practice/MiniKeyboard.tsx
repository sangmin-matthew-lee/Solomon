import { useEffect, useRef } from 'react';
import { noteName } from '../../sing/notes';

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (m: number) => BLACK.has(((m % 12) + 12) % 12);
const WHITE_W = 34;

interface Props {
  low: number;
  high: number;
  target: number | null;
  /** nearest semitone being sung, marked live */
  heard?: number | null;
  /** keys sung successfully (Vocal Range) */
  achieved?: ReadonlySet<number>;
  /** fill colour per achieved key (octave colours on the result) */
  colorOf?: (midi: number) => string | undefined;
  /** comfortable range, drawn as an outline */
  comfortable?: { low: number; high: number } | null;
  /** without it the keyboard is display-only */
  onPick?: (midi: number) => void;
}

/** Small on-screen keyboard over the voice range; scrolls sideways on phones. */
export function MiniKeyboard({ low, high, target, heard, achieved, colorOf, comfortable, onPick }: Props) {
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

  const cls = (m: number) =>
    `key ${isBlack(m) ? 'black' : 'white'}${m === target ? ' target' : ''}${m === heard ? ' heard' : ''}${achieved?.has(m) ? ' achieved' : ''}${
      comfortable && m >= comfortable.low && m <= comfortable.high ? ' comfortable' : ''
    }`;
  const style = (m: number, left: number, width: number) => {
    const c = achieved?.has(m) && m !== target ? colorOf?.(m) : undefined;
    return c ? { left, width, background: c } : { left, width };
  };
  const Key = onPick ? 'button' : 'span';
  const props = (m: number) =>
    onPick ? { onClick: () => onPick(m), 'aria-label': noteName(m), 'aria-pressed': m === target } : { role: 'img' as const, 'aria-label': noteName(m) + (achieved?.has(m) ? ' ✓' : '') };
  const label = (m: number) => m % 12 === 0 || m === target || (achieved?.has(m) && (m === Math.min(...achieved) || m === Math.max(...achieved)));
  return (
    <div className="mini-keyboard" ref={scroller}>
      <div className="keys" style={{ width: whites.length * WHITE_W }}>
        {whites.map((m, i) => (
          <Key key={m} className={cls(m)} style={style(m, i * WHITE_W, WHITE_W)} {...props(m)}>
            {label(m) && <span className="key-label">{noteName(m)}</span>}
          </Key>
        ))}
        {whites.map((m, i) => (m + 1 <= to && isBlack(m + 1) ? <Key key={m + 1} className={cls(m + 1)} style={style(m + 1, (i + 1) * WHITE_W - 11, 22)} {...props(m + 1)} /> : null))}
      </div>
    </div>
  );
}
