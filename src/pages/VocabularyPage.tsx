import { useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BookOpen, CalendarRange, ChevronDown, Library, Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { PageHero } from '@/components/scene/PageHero';
import { MonthPlans } from '@/components/vocab/MonthPlan';
import { NotReady } from '@/components/vocab/NotReady';
import { reviewQueue } from '@/components/vocab/games/Review';
import { ReviewLadder } from '@/components/vocab/Ladder';
import { ReviewPanel } from '@/components/vocab/ReviewPanel';
import { ReviewWords } from '@/components/vocab/ReviewWords';
import { WordsByDay } from '@/components/vocab/WordsByDay';
import { splitCards, useVocab } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { cardStatus } from '@/utils/srs';
import { cn } from '@/utils/cn';

export function countStatuses(cards: VocabCard[]) {
  const counts = { new: 0, learning: 0, mastered: 0 };
  for (const card of cards) counts[cardStatus(card)] += 1;
  return counts;
}

export function VocabularyPage() {
  const { t } = useTranslation();
  const vocab = useVocab();
  const [params, setParams] = useSearchParams();
  const [showOther, setShowOther] = useState(false);
  // Three separate parts: words from books, their review, and word plans (with their own review).
  const tab = params.get('tab') === 'review' ? 'review' : params.get('tab') === 'plan' ? 'plan' : 'words';
  const openDay = params.get('day');
  const parts = useMemo(() => splitCards(vocab), [vocab.cards, vocab.sets, vocab.plans]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = useMemo(() => reviewQueue(parts.book).length, [parts.book]);
  const planDue = useMemo(() => reviewQueue(parts.plan).length, [parts.plan]);

  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to="/login?next=/vocabulary" replace />;

  return (
    <>
      <DocumentTitle title={t('vocab.title')} noindex />
      <PageHero scene="library" eyebrow={t('vocab.eyebrow')} title={t('vocab.title')} lead={t('vocab.lead')} />

      <Container>
        {vocab.status === 'loading' || vocab.status === 'idle' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-card" />
            ))}
          </div>
        ) : vocab.status === 'not_ready' ? (
          <NotReady />
        ) : vocab.status === 'error' ? (
          <ErrorState onRetry={vocab.reload} />
        ) : (
          <>
            <div className="vocab-tabs" role="tablist" aria-label={t('vocab.title')}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'words'}
                className={cn('vocab-tab', tab === 'words' && 'is-active')}
                onClick={() => setParams({}, { replace: true })}
              >
                <Library className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.words')}
                <span className="opacity-60 tabular-nums">{parts.book.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'review'}
                className={cn('vocab-tab', tab === 'review' && 'is-active')}
                onClick={() => setParams({ tab: 'review' }, { replace: true })}
              >
                <Repeat className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.review')}
                {due ? <span className="vocab-tab-badge tabular-nums">{due}</span> : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'plan'}
                className={cn('vocab-tab', tab === 'plan' && 'is-active')}
                onClick={() => setParams({ tab: 'plan' }, { replace: true })}
              >
                <CalendarRange className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.plan')}
                {planDue ? <span className="vocab-tab-badge tabular-nums">{planDue}</span> : null}
              </button>
            </div>

            {tab === 'plan' ? (
              <MonthPlans />
            ) : tab === 'review' ? (
              <>
                <div className="mt-6">
                  <ReviewPanel cards={parts.book} to="/vocabulary/review" note={t('vocab.split.reviewNote')} />
                </div>
                {parts.book.length ? <ReviewLadder cards={parts.book} className="mt-8" /> : null}
                {parts.book.length ? <ReviewWords cards={parts.book} /> : null}
              </>
            ) : (
              <>
                {parts.book.length ? (
                  <WordsByDay cards={parts.book} openDay={openDay} lead={t('vocab.split.wordsLead')} />
                ) : (
                  <EmptyState
                    className="mt-6"
                    icon={<BookOpen />}
                    title={t('vocab.empty.title')}
                    description={t('vocab.split.empty')}
                    action={
                      <Link to="/books" className="btn btn-primary">
                        {t('vocab.empty.cta')}
                      </Link>
                    }
                  />
                )}

                {parts.other.length ? (
                  <section className="mt-10">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-card border border-dashed border-line px-5 py-4 text-left"
                      aria-expanded={showOther}
                      onClick={() => setShowOther((value) => !value)}
                    >
                      <span>
                        <span className="block font-semibold text-ink">{t('vocab.split.otherTitle', { count: parts.other.length })}</span>
                        <span className="block text-sm text-muted">{t('vocab.split.otherText')}</span>
                      </span>
                      <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', showOther && 'rotate-180')} aria-hidden />
                    </button>
                    {showOther ? <WordsByDay cards={parts.other} noGames /> : null}
                  </section>
                ) : null}
              </>
            )}

            {tab !== 'plan' ? (
              <div className="mt-10 rounded-card border border-dashed border-line px-5 py-4 text-sm leading-relaxed text-muted">{t('vocab.split.tip')}</div>
            ) : null}
          </>
        )}
      </Container>
    </>
  );
}
