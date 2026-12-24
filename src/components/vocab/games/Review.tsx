import { useMemo, useState } from 'react';
import { CalendarClock, Eye, Gem } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, SpeakButton, backOf, useKeys, type GameProps } from '@/components/vocab/kit';
import { StageTrack, stepsLine, useInDays } from '@/components/vocab/Ladder';
import { vocabActions } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { daysUntil, dueTime, isDue, LONG_TERM, outcome, type Grade } from '@/utils/srs';
import { cn } from '@/utils/cn';

/** Words due today (or overdue), the longest-waiting first. */
export function reviewQueue(cards: VocabCard[], now = Date.now()) {
  return cards.filter((card) => isDue(card, now)).sort((a, b) => dueTime(a) - dueTime(b));
}

/** Days until the soonest word comes back, or null when every word is in long-term memory. */
export function nextReviewIn(cards: VocabCard[], now = Date.now()) {
  let best: number | null = null;
  for (const card of cards) {
    const days = daysUntil(card, now);
    if (days !== null && (best === null || days < best)) best = days;
  }
  return best;
}

const GRADES: Array<{ grade: Grade; key: 'again' | 'hard' | 'good' }> = [
  { grade: 1, key: 'again' },
  { grade: 2, key: 'hard' },
  { grade: 3, key: 'good' },
];

/** Today's review: recall the word, check, and say how well you knew it. It moves along 3 → 7 → 30 days. */
export function Review({ cards, direction }: GameProps) {
  const { t } = useTranslation();
  const inDays = useInDays();
  const [queue, setQueue] = useState<VocabCard[]>(() => reviewQueue(cards));
  // A forgotten word comes back once more at the end; that second answer is practice only.
  const [retry, setRetry] = useState<string[]>([]);
  const [steps, setSteps] = useState({ up: 0, long: 0, again: 0, reset: 0 });
  const total = useMemo(() => queue.length, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const card = queue[0];

  const answer = (grade: Grade) => {
    if (!card) return;
    const second = retry.includes(card.id);
    setShown(false);
    if (!second) {
      const landing = outcome(card, grade);
      const updated = vocabActions.review(card, grade);
      setSteps((value) =>
        grade === 1
          ? { ...value, reset: value.reset + 1 }
          : grade === 2
            ? { ...value, again: value.again + 1 }
            : { ...value, up: value.up + 1, long: value.long + (landing.stage === LONG_TERM ? 1 : 0) },
      );
      if (grade === 1) {
        setRetry((list) => [...list, card.id]);
        setQueue(([, ...rest]) => [...rest, updated]);
        return;
      }
    }
    setDoneIds((list) => (list.includes(card.id) ? list : [...list, card.id]));
    setQueue(([, ...rest]) => rest);
  };

  useKeys(
    (event) => {
      if (!shown && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        setShown(true);
      } else if (shown && ['1', '2', '3'].includes(event.key)) answer(Number(event.key) as Grade);
      else if (shown && event.key === ' ') {
        event.preventDefault();
        answer(3);
      }
    },
    Boolean(card),
  );

  if (!card) {
    const next = nextReviewIn(vocabActions.currentCards().filter((item) => cards.some((c) => c.id === item.id)));
    const when = next === null ? t('vocab.review.nextNone') : t('vocab.review.nextIn', { when: inDays(Math.max(1, next)) });
    return (
      <GameResult
        steps={false}
        title={total ? t('vocab.review.done') : t('vocab.review.nothing')}
        score={total ? String(total) : undefined}
        detail={
          total ? (
            <>
              <span className="block">{stepsLine(t('vocab.review.tallySteps', steps), steps)}</span>
              <span className="mt-1 block text-faint">{when}</span>
            </>
          ) : (
            `${t('vocab.review.nothingDetail')} ${when}`
          )
        }
        onRestart={() => {
          const next = reviewQueue(vocabActions.currentCards().filter((item) => cards.some((c) => c.id === item.id)));
          setQueue(next);
          setDoneIds([]);
          setRetry([]);
          setSteps({ up: 0, long: 0, again: 0, reset: 0 });
        }}
      />
    );
  }

  const front = direction === 'term' ? card.term : backOf(card);
  const back = direction === 'term' ? backOf(card) : card.term;

  return (
    <div className="space-y-5">
      <GameProgress value={doneIds.length} total={total} />
      <div className="vocab-review-card">
        <div className="flex items-start justify-between gap-3">
          <StageTrack card={card} />
          <SpeakButton text={card.term} />
        </div>
        <p className={cn('vocab-face-text mt-4', direction !== 'term' && 'vocab-face-text--def')} lang={direction === 'term' ? 'en' : undefined}>
          {front}
        </p>
        {shown ? (
          <div className="mt-5 animate-rise border-t border-line pt-5">
            <p className={cn('vocab-face-text', direction === 'term' && 'vocab-face-text--def')} lang={direction === 'term' ? undefined : 'en'}>
              {back}
            </p>
            {card.explanation && card.explanation !== back ? (
              <p className="mt-3 text-sm leading-relaxed text-muted" lang="en">
                {card.explanation}
              </p>
            ) : null}
            {card.example ? (
              <p className="mt-3 text-sm leading-relaxed text-ink/80" lang="en">
                {card.example}
              </p>
            ) : null}
            {card.context ? (
              <p className="mt-3 text-xs leading-relaxed text-faint italic" lang="en">
                “{card.context}”
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {shown ? (
        <div className="grid grid-cols-3 gap-2">
          {GRADES.map(({ grade, key }) => {
            const next = outcome(card, grade);
            const hint = retry.includes(card.id)
              ? null
              : grade === 1
                ? t('vocab.review.nextAgain', { when: inDays(next.days ?? 3) })
                : grade === 2
                  ? t('vocab.review.nextHard')
                  : next.stage === LONG_TERM
                    ? t('vocab.review.nextLong')
                    : t('vocab.review.nextGood', { when: inDays(next.days ?? 0) });
            return (
              <button key={grade} type="button" className={cn('vocab-grade', `is-${key}`)} onClick={() => answer(grade)}>
                <span className="font-semibold">{t(`vocab.review.${key}`)}</span>
                {hint ? (
                  <span className="inline-flex items-center gap-1 text-xs opacity-75">
                    {grade === 3 && next.stage === LONG_TERM ? <Gem className="h-3 w-3" aria-hidden /> : null}
                    {hint}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex justify-center">
          <button type="button" className="btn btn-primary min-w-48" onClick={() => setShown(true)}>
            <Eye className="h-4 w-4" aria-hidden />
            {t('vocab.review.show')}
          </button>
        </div>
      )}
      <p className="flex items-center justify-center gap-2 text-center text-xs text-faint">
        <CalendarClock className="h-3.5 w-3.5" aria-hidden />
        {shown ? t('vocab.review.gradeHint') : t('vocab.review.recallHint')}
      </p>
    </div>
  );
}
