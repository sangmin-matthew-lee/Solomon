import { useI18n } from '../../i18n';
import { PRACTICE_COLORS, PRACTICE_THRESHOLDS, type PracticeLevel } from '../../sing/scoring';

const RANGE = 100; // cents shown each side

interface Props {
  /** cents from the target note name; null = nothing heard */
  cents: number | null;
  level: PracticeLevel | null;
}

/** Flat ↔ sharp needle, centred when on pitch, with coloured tolerance zones. */
export function PitchMeter({ cents, level }: Props) {
  const { t } = useI18n();
  const pos = (c: number) => 50 + (Math.max(-RANGE, Math.min(RANGE, c)) / RANGE) * 50;
  const zone = (c: number, color: string) => <div className="meter-zone" style={{ left: `${pos(-c)}%`, width: `${pos(c) - pos(-c)}%`, background: color }} />;
  return (
    <div className="pitch-meter" role="meter" aria-valuemin={-RANGE} aria-valuemax={RANGE} aria-valuenow={cents === null ? undefined : Math.round(cents)} aria-label={t('practice.meter')}>
      <div className="meter-track">
        {zone(PRACTICE_THRESHOLDS.okay, '#fbe7b8')}
        {zone(PRACTICE_THRESHOLDS.good, '#cfeccd')}
        {zone(PRACTICE_THRESHOLDS.excellent, '#9fd9a8')}
        <div className="meter-center" />
        {cents !== null && <div className="meter-needle" style={{ left: `${pos(cents)}%`, background: level ? PRACTICE_COLORS[level] : undefined }} />}
      </div>
      <div className="meter-scale">
        <span>♭ {t('practice.flat')}</span>
        <span>{cents === null ? '–' : `${cents > 0 ? '+' : ''}${Math.round(cents)}`}</span>
        <span>{t('practice.sharp')} ♯</span>
      </div>
    </div>
  );
}
