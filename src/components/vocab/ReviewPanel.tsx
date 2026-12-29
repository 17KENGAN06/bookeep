import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { nextReviewIn, reviewQueue } from '@/components/vocab/games/Review';
import { useInDays } from '@/components/vocab/Ladder';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';

/** Today's 3 → 7 → 30 review of one part of the vocabulary (book words, or plan words). */
export function ReviewPanel({ cards, to, note, title, compact }: { cards: VocabCard[]; to: string; note?: string; title?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const inDays = useInDays();
  const due = useMemo(() => reviewQueue(cards).length, [cards]);
  const nextIn = useMemo(() => nextReviewIn(cards), [cards]);
  return (
    <div className={cn('lux-panel flex flex-col gap-4 rounded-card sm:flex-row sm:items-center', compact ? 'p-4' : 'p-5')}>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold tracking-[0.18em] text-muted uppercase">{title ?? t('vocab.review.today')}</p>
        <p className="mt-1 flex items-baseline gap-3">
          <span className={cn('font-display font-semibold tracking-tight text-ink tabular-nums', compact ? 'text-3xl' : 'text-4xl')}>{due}</span>
          <span className="text-sm text-muted">
            {due
              ? t('vocab.review.waiting', { count: due })
              : nextIn !== null && cards.length
                ? `${t('vocab.review.nothingDetail')} ${t('vocab.review.nextIn', { when: inDays(Math.max(1, nextIn)) })}`
                : t('vocab.review.allDone')}
          </span>
        </p>
        {note ? <p className="mt-2 text-xs leading-relaxed text-faint">{note}</p> : null}
      </div>
      <Link
        to={to}
        className="btn btn-primary shrink-0"
        aria-disabled={!due}
        onClick={(event) => !due && event.preventDefault()}
        style={!due ? { opacity: 0.5, pointerEvents: 'none' } : undefined}
      >
        <Repeat className="h-4 w-4" aria-hidden />
        {t('vocab.review.start')}
      </Link>
    </div>
  );
}

