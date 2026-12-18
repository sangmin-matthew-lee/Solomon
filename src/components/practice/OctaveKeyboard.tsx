import { useI18n } from '../../i18n';
import { octaveColor } from '../../sing/octaveStack';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
/** black keys: pitch class and the white key they sit after */
const BLACK_KEYS = [
  { pc: 1, after: 0 },
  { pc: 3, after: 1 },
  { pc: 6, after: 3 },
  { pc: 8, after: 4 },
  { pc: 10, after: 5 },
];
const PC_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const W = 44;
const BW = 28;

// dark text on light fills, white on dark ones
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};

interface Props {
  /** octaves sung per pitch class 0 … 11 (from octaveLayers) */
  layers: number[][];
}

/**
 * One octave C–B. Every octave sung on a key is a stacked segment (lowest octave at the bottom)
 * in that octave's colour and labelled with the octave number, so colour is never the only cue.
 */
export function OctaveKeyboard({ layers }: Props) {
  const { t } = useI18n();
  const segs = (pc: number, x: number, w: number, top: number, bottom: number) => {
    const os = layers[pc];
    if (!os.length) return null;
    const h = (bottom - top) / os.length;
    return os.map((o, k) => {
      const y = bottom - (k + 1) * h;
      const c = octaveColor(o);
      return (
        <g key={o} className="octave-seg">
          <rect x={x + 3} y={y + 1} width={w - 6} height={h - 2} rx={3} fill={c} stroke="#222" strokeWidth={0.8} />
          <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" fontSize={Math.min(13, h - 2)} fill={light(c) ? '#111' : '#fff'} fontWeight={700}>
            {o}
          </text>
        </g>
      );
    });
  };
  const title = (pc: number) => `${PC_NAMES[pc]}: ${layers[pc].length ? layers[pc].map((o) => PC_NAMES[pc] + o).join(', ') : '—'}`;
  return (
    <svg className="octave-keyboard" viewBox="0 0 308 214" role="img" aria-label={t('practice.range.octaveKeys')}>
      {WHITE_PC.map((pc, i) => (
        <g key={pc}>
          <title>{title(pc)}</title>
          <rect x={i * W} y={0} width={W} height={190} fill="#fff" stroke="#999" />
          {segs(pc, i * W, W, 118, 188)}
          <text x={i * W + W / 2} y={207} textAnchor="middle" fontSize={13} className="octave-key-name">
            {LETTERS[i]}
          </text>
        </g>
      ))}
      {BLACK_KEYS.map(({ pc, after }) => {
        const x = (after + 1) * W - BW / 2;
        return (
          <g key={pc}>
            <title>{title(pc)}</title>
            <rect x={x} y={0} width={BW} height={112} fill="#222" rx={2} />
            {segs(pc, x, BW, 4, 108)}
          </g>
        );
      })}
    </svg>
  );
}

/** Colour ↔ octave legend for the octaves present. */
export function OctaveLegend({ octaves }: { octaves: number[] }) {
  const { t } = useI18n();
  return (
    <ul className="octave-legend">
      {octaves.map((o) => (
        <li key={o}>
          <span className="swatch" style={{ background: octaveColor(o) }}>
            {o}
          </span>
          {t('practice.range.octaveN', { n: o, from: `C${o}`, to: `B${o}` })}
        </li>
      ))}
    </ul>
  );
}
