import { useMemo } from 'react';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PracticeCorrection } from '@/services/practice';
import { wordDiff } from '@/utils/wordDiff';

/** Feedback under a learner message: the fix with changes marked, why, and a more natural way to say it. */
export function CorrectionCard({ original, correction }: { original: string; correction: PracticeCorrection }) {
  const { t } = useTranslation();
  const parts = useMemo(
    () => (correction.ok ? [] : wordDiff(original, correction.corrected)),
    [original, correction.ok, correction.corrected],
  );

  if (correction.ok) {
    return (
      <div className="practice-feedback practice-feedback--ok">
        <p className="flex items-center gap-2 font-semibold text-accent">
          <Check className="h-4 w-4" aria-hidden />
          {t('practice.correction.perfect')}
        </p>
        {correction.note ? <p className="mt-1 text-muted">{correction.note}</p> : null}
        {correction.natural ? (
          <p className="practice-natural mt-2">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
            <span>
              <span className="practice-label">{t('practice.correction.natural')}</span> {correction.natural}
            </span>
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="practice-feedback">
      <p className="practice-label">{t('practice.correction.corrected')}</p>
      <p className="practice-diff mt-1">
        {parts.map((part, index) =>
          part.type === 'same' ? (
            <span key={index}>{part.text}</span>
          ) : part.type === 'removed' ? (
            <del key={index}>{part.text}</del>
          ) : (
            <ins key={index}>{part.text}</ins>
          ),
        )}
      </p>

      {correction.mistakes.length ? (
        <ul className="mt-3 space-y-1.5">
          {correction.mistakes.map((mistake, index) => (
            <li key={index} className="practice-mistake">
              <span className="practice-mistake-pair">
                <span className="practice-wrong">{mistake.wrong}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-faint" aria-hidden />
                <span className="practice-right">{mistake.right}</span>
              </span>
              {mistake.why ? <span className="text-muted">{mistake.why}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {correction.natural ? (
        <p className="practice-natural mt-3">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
          <span>
            <span className="practice-label">{t('practice.correction.natural')}</span> {correction.natural}
          </span>
        </p>
      ) : null}
      {correction.note ? <p className="mt-2 text-muted">{correction.note}</p> : null}
    </div>
  );
}
