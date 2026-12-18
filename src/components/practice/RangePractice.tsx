import { useState } from 'react';
import { useI18n } from '../../i18n';
import { defaultMarks, type Mark } from '../../sing/comfort';
import { START_NOTES, type StepRecord } from '../../sing/range';
import type { PartLabel } from '../../sing/ranges';
import { buildResult, clearRange, loadRange, saveRange, type RangeResult } from '../../sing/rangeStore';
import { RangeMeasure } from './RangeMeasure';
import { RangeResultView } from './RangeResultView';
import type { PracticeAudio } from './usePracticeAudio';

interface Props {
  audio: PracticeAudio;
  part: PartLabel;
}

/** Vocal Range (음역 측정): measure → result (saved on this device) → optional falsetto pass. */
export function RangePractice({ audio, part }: Props) {
  const { t } = useI18n();
  const [result, setResult] = useState<RangeResult | null>(() => loadRange());
  const [view, setView] = useState<'measure' | 'result' | 'falsetto'>(() => (result ? 'result' : 'measure'));

  const keep = (r: RangeResult) => {
    setResult(r);
    saveRange(r);
    setView('result');
  };
  const chestDone = (steps: StepRecord[]) => keep(buildResult(steps, defaultMarks(steps), part));
  const falsettoDone = (steps: StepRecord[]) => {
    if (!result) return;
    keep(buildResult([...result.steps.filter((s) => s.voice === 'chest'), ...steps], result.marks, result.part, result.measuredAt));
  };
  const mark = (midi: number, m: Mark) => {
    if (result) keep(buildResult(result.steps, { ...result.marks, [midi]: m }, result.part, result.measuredAt));
  };
  const remove = () => {
    if (!confirm(t('practice.range.deleteConfirm'))) return;
    clearRange();
    setResult(null);
    setView('measure');
  };

  if (view === 'result' && result)
    return <RangeResultView result={result} onMark={mark} onAgain={() => setView('measure')} onDelete={remove} onFalsetto={() => setView('falsetto')} />;
  if (view === 'falsetto' && result)
    return <RangeMeasure key="falsetto" audio={audio} voice="falsetto" start={(result.high ?? START_NOTES[part]) + 1} onDone={falsettoDone} onCancel={() => setView('result')} />;
  return <RangeMeasure key={`chest-${part}`} audio={audio} voice="chest" start={START_NOTES[part]} onDone={chestDone} onCancel={result ? () => setView('result') : undefined} />;
}
