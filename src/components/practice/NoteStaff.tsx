import { useI18n } from '../../i18n';
import { octaveOf } from '../../sing/notes';
import type { VoiceRange } from '../../sing/ranges';

// letter index (C=0 … B=6) and sharp for each pitch class
const SPELL: [number, boolean][] = [[0, false], [0, true], [1, false], [1, true], [2, false], [3, false], [3, true], [4, false], [4, true], [5, false], [5, true], [6, false]];
const BOTTOM_LINE = { treble: 4 * 7 + 2, bass: 2 * 7 + 4 }; // E4, G2 as diatonic steps
const HALF = 5; // px per staff step
const BASE_Y = 80; // y of the bottom line

/** diatonic step (C0 = 0) and sharp of a written pitch */
function spell(midi: number): { step: number; sharp: boolean } {
  const [letter, sharp] = SPELL[((midi % 12) + 12) % 12];
  return { step: octaveOf(midi) * 7 + letter, sharp };
}

interface Props {
  target: number;
  /** nearest semitone of what is being sung, drawn as a hollow head */
  heard?: number | null;
  clef: VoiceRange['clef'];
}

/** One note on a small staff (own simple SVG), so beginners see which octave the note is in. */
export function NoteStaff({ target, heard, clef }: Props) {
  const { t } = useI18n();
  const treble = clef !== 'bass';
  // tenor: treble clef read an octave lower, so the written note is an octave higher
  const written = (m: number) => (clef === 'treble8vb' ? m + 12 : m);
  const bottom = treble ? BOTTOM_LINE.treble : BOTTOM_LINE.bass;
  const y = (step: number) => BASE_Y - (step - bottom) * HALF;

  const heads = [{ midi: target, x: 104, hollow: false }];
  if (heard != null && heard !== target) heads.push({ midi: heard, x: 136, hollow: true });
  const ledgers: { x: number; y: number }[] = [];
  let minY = 20;
  let maxY = 100;
  for (const h of heads) {
    const { step } = spell(written(h.midi));
    for (let s = bottom - 2; s >= step; s -= 2) ledgers.push({ x: h.x, y: y(s) });
    for (let s = bottom + 10; s <= step; s += 2) ledgers.push({ x: h.x, y: y(s) });
    minY = Math.min(minY, y(step) - 12);
    maxY = Math.max(maxY, y(step) + 12);
  }
  const clefLabel = t(clef === 'bass' ? 'practice.clef.bass' : clef === 'treble8vb' ? 'practice.clef.treble8vb' : 'practice.clef.treble');

  return (
    <figure className="note-staff">
      <svg viewBox={`0 ${minY} 170 ${maxY - minY}`} role="img" aria-label={clefLabel}>
        {[0, 1, 2, 3, 4].map((i) => (
          <line key={i} x1={4} x2={166} y1={BASE_Y - i * 2 * HALF} y2={BASE_Y - i * 2 * HALF} className="staff-line" />
        ))}
        <text className="clef" x={8} y={treble ? BASE_Y + 9 : BASE_Y - 15} fontSize={treble ? 50 : 34}>
          {treble ? '\u{1D11E}' : '\u{1D122}'}
        </text>
        {clef === 'treble8vb' && (
          <text x={19} y={BASE_Y + 22} fontSize={11} className="clef-8">
            8
          </text>
        )}
        {ledgers.map((l, i) => (
          <line key={`l${i}`} x1={l.x - 11} x2={l.x + 11} y1={l.y} y2={l.y} className="staff-line" />
        ))}
        {heads.map((h) => {
          const { step, sharp } = spell(written(h.midi));
          const hy = y(step);
          return (
            <g key={h.x} className={h.hollow ? 'head heard' : 'head target'}>
              {sharp && (
                <text x={h.x - 20} y={hy + 5} fontSize={15}>
                  ♯
                </text>
              )}
              <ellipse cx={h.x} cy={hy} rx={6.5} ry={4.6} transform={`rotate(-20 ${h.x} ${hy})`} />
            </g>
          );
        })}
      </svg>
      <figcaption className="muted small">{clefLabel}</figcaption>
    </figure>
  );
}
