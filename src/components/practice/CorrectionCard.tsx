import { useMemo } from 'react';
import { ArrowRight, Check, Languages, Sparkles, Shapes } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SaveToVocab } from '@/components/coach/SaveToVocab';
import { TranslateButton, TranslationText, useLineTranslation } from '@/components/coach/Translate';
import type { PracticeCorrection } from '@/services/practice';
import type { BookLanguage } from '@/types/book';
import { wordDiff } from '@/utils/wordDiff';

/**
 * Feedback under a learner message. The richer way to say it comes first (that is where they grow);
 * the fixes follow, compact, with small things like capitals folded into one line.
 */
export function CorrectionCard({
  original,
  correction,
  upperLevel,
  language,
  tipOnly,
  saveable,
}: {
  original: string;
  correction: PracticeCorrection;
  /** Level the suggestions are written at, shown as a badge (e.g. "B2"). */
  upperLevel?: string;
  language?: BookLanguage;
  /** Only the "say it better" part (tips from a voice call). */
  tipOnly?: boolean;
  /** "To vocabulary" buttons on the better version and the phrases. */
  saveable?: boolean;
}) {
  const { t } = useTranslation();
  const changed = !correction.ok && correction.corrected.trim() !== original.trim();
  const parts = useMemo(() => (changed ? wordDiff(original, correction.corrected) : []), [changed, original, correction.corrected]);
  const phrases = correction.phrases ?? [];
  const hasFixes = changed || correction.mistakes.length > 0 || Boolean(correction.minor);
  const betterLine = useLineTranslation(correction.natural, language ?? 'en');

  return (
    <div className="practice-feedback">
      {correction.natural ? (
        <div className="practice-better">
          <p className="practice-label flex items-center gap-1.5 !text-accent">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t('practice.correction.better')}
            {upperLevel ? <span className="pill pill-accent !min-h-[1.125rem] !min-w-0 !px-1.5 !text-[0.625rem]">{upperLevel}</span> : null}
          </p>
          <div className="mt-1.5 flex items-start gap-2">
            <p className="practice-better-text flex-1">{correction.natural}</p>
            <div className="-mr-1 -mt-1 flex shrink-0">
              {saveable ? <TranslateButton line={betterLine} /> : null}
            </div>
          </div>
          <TranslationText line={betterLine} />
          {saveable ? (
            <SaveToVocab
              term={correction.natural}
              definition={original}
              explanation={t('coach.youSaid')}
              language={language ?? 'en'}
              className="mt-2"
            />
          ) : null}
        </div>
      ) : null}

      {correction.words?.length ? (
        <div className={correction.natural ? 'mt-3' : undefined}>
          <p className="practice-label flex items-center gap-1.5">
            <Languages className="h-3.5 w-3.5" aria-hidden />
            {t('practice.correction.words')}
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {correction.words.map((item, index) => (
              <li key={index} className="practice-word">
                <span className="practice-mistake-pair">
                  <span className="text-muted">{item.native}</span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-faint" aria-hidden />
                  <span className="font-semibold text-ink">{item.word}</span>
                </span>
                {item.note ? <span className="text-faint">{item.note}</span> : null}
                {saveable ? <SaveToVocab term={item.word} definition={item.native} explanation={item.note} language={language ?? 'en'} compact /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {correction.structure ? (
        <div className={correction.natural || correction.words?.length ? 'mt-3' : undefined}>
          <p className="practice-label flex items-center gap-1.5">
            <Shapes className="h-3.5 w-3.5" aria-hidden />
            {t('practice.correction.structure')}
          </p>
          <div className="practice-structure">
            <div className="flex items-start gap-2">
              <p className="flex-1 font-semibold text-ink">{correction.structure.pattern}</p>
              {saveable ? (
                <SaveToVocab
                  term={correction.structure.pattern}
                  definition={correction.structure.meaning}
                  explanation={correction.structure.example}
                  language={language ?? 'en'}
                  compact
                />
              ) : null}
            </div>
            <p className="mt-1 text-ink/90">{correction.structure.example}</p>
            {correction.structure.meaning ? <p className="mt-0.5 text-[0.8125rem] text-muted">{correction.structure.meaning}</p> : null}
          </div>
        </div>
      ) : null}

      {phrases.length ? (
        <div className={correction.natural || correction.structure || correction.words?.length ? 'mt-3' : undefined}>
          <p className="practice-label">{t('practice.correction.phrases')}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {phrases.map((item, index) => (
              <li key={index} className="practice-phrase">
                <span className="font-semibold text-ink">{item.phrase}</span>
                {item.meaning ? <span className="text-muted">{item.meaning}</span> : null}
                {saveable ? <SaveToVocab term={item.phrase} definition={item.meaning} language={language ?? 'en'} compact /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tipOnly ? null : (
        <div className={correction.natural || phrases.length || correction.structure || correction.words?.length ? 'practice-fixes' : undefined}>
          {correction.ok || !hasFixes ? (
            <p className="flex items-center gap-2 font-semibold text-accent">
              <Check className="h-4 w-4" aria-hidden />
              {t('practice.correction.perfect')}
            </p>
          ) : (
            <>
              <p className="practice-label">{t('practice.correction.corrected')}</p>
              {changed ? (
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
              ) : null}
              {correction.mistakes.length ? (
                <ul className="mt-2 space-y-1">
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
              {correction.minor ? <p className="mt-1.5 text-[0.8125rem] text-faint">{correction.minor}</p> : null}
            </>
          )}
          {correction.note ? <p className="mt-2 text-muted">{correction.note}</p> : null}
        </div>
      )}
    </div>
  );
}
