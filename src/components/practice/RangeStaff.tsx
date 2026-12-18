import { useI18n } from '../../i18n';
import { clampToClef, type Clef } from '../../sing/clefWindow';
import { noteName } from '../../sing/notes';
import { BOTTOM_LINE, HALF, ledgerSteps, spell } from './staffGeometry';

const BASE_Y = 100; // bottom line
const LABEL_Y = 146;

interface Props {
  low: number;
  high: number;
  comfortable: { low: number; high: number } | null;
}

/** The range on a treble and a bass staff, each clamped to what beginners can read there. */
export function RangeStaff({ low, high, comfortable }: Props) {
  const clefs: Clef[] = ['treble', 'bass'];
  return (
    <div className="range-staves">
      {clefs.map((clef) => (
        <ClefStaff key={clef} clef={clef} low={low} high={high} comfortable={comfortable} />
      ))}
    </div>
  );
}

function ClefStaff({ clef, low, high, comfortable }: Props & { clef: Clef }) {
  const { t } = useI18n();
  const span = clampToClef(low, high, clef);
  if (!span) return null;
  const comfy = comfortable ? clampToClef(comfortable.low, comfortable.high, clef) : null;
  const bottom = BOTTOM_LINE[clef];
  const y = (step: number) => BASE_Y - (step - bottom) * HALF;
  const treble = clef === 'treble';

  const notes: { midi: number; x: number; kind: 'range' | 'comfy' }[] = [{ midi: span.low, x: 84, kind: 'range' }];
  if (span.high !== span.low) notes.push({ midi: span.high, x: 140, kind: 'range' });
  if (comfy) {
    notes.push({ midi: comfy.low, x: 214, kind: 'comfy' });
    if (comfy.high !== comfy.low) notes.push({ midi: comfy.high, x: 266, kind: 'comfy' });
  }

  return (
    <figure className="range-staff">
      <svg viewBox="0 18 300 140" role="img" aria-label={t(`practice.range.staff.${clef}`, { low: noteName(span.low), high: noteName(span.high) })}>
        {[0, 1, 2, 3, 4].map((i) => (
          <line key={i} x1={4} x2={296} y1={BASE_Y - i * 2 * HALF} y2={BASE_Y - i * 2 * HALF} className="staff-line" />
        ))}
        <text className="clef" x={8} y={treble ? BASE_Y + 9 : BASE_Y - 15} fontSize={treble ? 50 : 34}>
          {treble ? '\u{1D11E}' : '\u{1D122}'}
        </text>
        {comfy && (
          <text x={240} y={30} textAnchor="middle" className="comfy-label">
            {t('practice.range.comfyShort')}
          </text>
        )}
        <text x={112} y={30} textAnchor="middle" className="range-label">
          {t('practice.range.rangeShort')}
        </text>
        {notes.map((n) => {
          const { step, sharp } = spell(n.midi);
          const hy = y(step);
          return (
            <g key={`${n.kind}${n.x}`} className={`whole ${n.kind}`}>
              {ledgerSteps(step, bottom).map((s) => (
                <line key={s} x1={n.x - 13} x2={n.x + 13} y1={y(s)} y2={y(s)} className="staff-line" />
              ))}
              {sharp && (
                <text x={n.x - 24} y={hy + 5} className="acc">
                  ♯
                </text>
              )}
              {n.kind === 'range' ? (
                <>
                  <ellipse cx={n.x} cy={hy} rx={8} ry={5.2} className="whole-outer" />
                  <ellipse cx={n.x} cy={hy} rx={3.6} ry={2.4} transform={`rotate(-50 ${n.x} ${hy})`} className="whole-inner" />
                </>
              ) : (
                <ellipse cx={n.x} cy={hy} rx={7.5} ry={5} className="comfy-head" />
              )}
              <text x={n.x} y={LABEL_Y} textAnchor="middle" className="note-label">
                {noteName(n.midi)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="small">
        <strong>{t(`practice.clef.${clef}`)}</strong> {t('practice.range.shows', { low: noteName(span.low), high: noteName(span.high) })}
        {span.cutLow && <span className="muted"> · {t('practice.range.cutLow')}</span>}
        {span.cutHigh && <span className="muted"> · {t('practice.range.cutHigh')}</span>}
      </figcaption>
    </figure>
  );
}
