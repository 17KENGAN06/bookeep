import { useMemo, useState } from 'react';
import { CalendarClock, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, SpeakButton, backOf, useKeys, type GameProps } from '@/components/vocab/kit';
import { vocabActions } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { intervalParts, isDue, nextInterval, type Grade } from '@/utils/srs';
import { cn } from '@/utils/cn';

/** New words brought into a review session at most, so a big import is spread over days. */
export const NEW_PER_SESSION = 20;

/** Due words first (oldest first), then a few new ones. */
export function reviewQueue(cards: VocabCard[], now = Date.now()) {
  const seen = cards.filter((card) => card.last_reviewed_at && isDue(card, now));
  seen.sort((a, b) => a.due_at.localeCompare(b.due_at));
  const fresh = cards.filter((card) => !card.last_reviewed_at).slice(0, NEW_PER_SESSION);
  return [...seen, ...fresh];
}

export function useIntervalLabel() {
  const { t } = useTranslation();
  return (days: number) => {
    const { value, unit } = intervalParts(days);
    return t(`vocab.units.${unit}`, { count: value });
  };
}

const GRADES: Array<{ grade: Grade; key: string }> = [
  { grade: 1, key: 'again' },
  { grade: 2, key: 'hard' },
  { grade: 3, key: 'good' },
  { grade: 4, key: 'easy' },
];

/** Spaced repetition: recall the word, check, and say how well you knew it. */
export function Review({ cards, direction }: GameProps) {
  const { t } = useTranslation();
  const label = useIntervalLabel();
  const [queue, setQueue] = useState<VocabCard[]>(() => reviewQueue(cards));
  const total = useMemo(() => queue.length, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const [tally, setTally] = useState({ again: 0, hard: 0, good: 0, easy: 0 });
  const card = queue[0];

  const answer = (grade: Grade) => {
    if (!card) return;
    const updated = vocabActions.review(card, grade);
    const key = GRADES.find((item) => item.grade === grade)!.key as keyof typeof tally;
    setTally((value) => ({ ...value, [key]: value[key] + 1 }));
    setShown(false);
    if (grade === 1) {
      // Comes back at the end of this session.
      setQueue(([, ...rest]) => [...rest, updated]);
    } else {
      setDoneIds((list) => (list.includes(card.id) ? list : [...list, card.id]));
      setQueue(([, ...rest]) => rest);
    }
  };

  useKeys(
    (event) => {
      if (!shown && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        setShown(true);
      } else if (shown && ['1', '2', '3', '4'].includes(event.key)) answer(Number(event.key) as Grade);
      else if (shown && event.key === ' ') {
        event.preventDefault();
        answer(3);
      }
    },
    Boolean(card),
  );

  if (!card) {
    return (
      <GameResult
        title={total ? t('vocab.review.done') : t('vocab.review.nothing')}
        score={total ? String(total) : undefined}
        detail={
          total
            ? t('vocab.review.tally', tally)
            : t('vocab.review.nothingDetail')
        }
        onRestart={() => {
          const next = reviewQueue(vocabActions.currentCards().filter((item) => cards.some((c) => c.id === item.id)));
          setQueue(next);
          setDoneIds([]);
          setTally({ again: 0, hard: 0, good: 0, easy: 0 });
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
          <span className={cn('pill', !card.last_reviewed_at && 'pill-accent')}>
            {card.last_reviewed_at ? t('vocab.status.learning') : t('vocab.status.new')}
          </span>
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
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {GRADES.map(({ grade, key }) => (
            <button key={grade} type="button" className={cn('vocab-grade', `is-${key}`)} onClick={() => answer(grade)}>
              <span className="font-semibold">{t(`vocab.review.${key}`)}</span>
              <span className="text-xs opacity-75">{label(nextInterval(card, grade))}</span>
            </button>
          ))}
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
