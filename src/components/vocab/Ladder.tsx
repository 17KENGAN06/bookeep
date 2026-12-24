import { useMemo } from 'react';
import { CalendarClock, Gem, Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { stepTally } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { daysUntil, forecast, isDue, ladderCounts, LONG_TERM, stageOf, STEPS } from '@/utils/srs';
import { cn } from '@/utils/cn';

const STAGES = [0, 1, 2, 3] as const;

/** The "Moved on: 2 · To long-term memory: 0 · …" line without the parts that are 0. */
export function stepsLine(text: string, steps: { up: number; long: number; again: number; reset: number }) {
  const parts = text.split(' · ');
  const values = [steps.up, steps.long, steps.again, steps.reset];
  if (parts.length !== values.length) return text;
  const kept = parts.filter((_, i) => values[i] > 0);
  return kept.length ? kept.join(' · ') : text;
}

/** What today's reviews did during a game, from any game's answers (see vocabActions.practice). */
export function StepSummary() {
  const { t } = useTranslation();
  const tally = stepTally.read();
  if (!tally.up && !tally.again) return null;
  const steps = { up: tally.up, long: tally.longTerm, again: tally.again, reset: tally.reset };
  return (
    <p className="step-summary">
      <Repeat className="h-4 w-4 shrink-0 text-accent" aria-hidden />
      <span>{stepsLine(t('vocab.review.tallySteps', steps), steps)}</span>
    </p>
  );
}

/** "in 3 days" in the site language. */
export function useInDays() {
  const { t } = useTranslation();
  return (days: number) => t('vocab.ladder.inDays', { count: days });
}

/**
 * The 3 → 7 → 30 days → long-term memory road: how many words are on each step,
 * how many are due today, and (optionally) what comes back over the next week.
 */
export function ReviewLadder({ cards, week = true, className }: { cards: VocabCard[]; week?: boolean; className?: string }) {
  const { t, i18n } = useTranslation();
  const counts = useMemo(() => ladderCounts(cards), [cards]);
  const days = useMemo(() => forecast(cards, 7), [cards]);
  const peak = Math.max(1, ...days);
  const weekday = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'en', { weekday: 'short' }), [i18n.resolvedLanguage]);
  const total = cards.length || 1;

  return (
    <section className={cn('ladder', className)} aria-labelledby="ladder-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <h2 id="ladder-title" className="font-display text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            {t('vocab.ladder.title')}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{t('vocab.ladder.lead')}</p>
        </div>
      </div>

      <div className={cn('ladder-body', week && 'has-week')}>
      <ol className="ladder-track">
        {STAGES.map((stage) => {
          const count = counts.stages[stage];
          const due = counts.dueByStage[stage];
          const long = stage === LONG_TERM;
          return (
            <li
              key={stage}
              className={cn('ladder-step', long && 'is-long', due > 0 && 'is-due', count === 0 && 'is-empty')}
              style={{ ['--fill' as string]: `${Math.round((count / total) * 100)}%` }}
            >
              <span className="ladder-node" aria-hidden>
                {long ? <Gem className="h-4 w-4" /> : <span className="tabular-nums">{STEPS[stage]}</span>}
              </span>
              <span className="ladder-label">{t(`vocab.ladder.stage${stage}`)}</span>
              <span className="ladder-note">{t(`vocab.ladder.note${stage}`)}</span>
              <span className="ladder-count tabular-nums">{count}</span>
              <span className="ladder-bar" aria-hidden />
              {due > 0 ? (
                <span className="ladder-due">
                  <span className="ladder-due-dot" aria-hidden />
                  {t('vocab.ladder.dueToday', { count: due })}
                </span>
              ) : (
                <span className="ladder-due is-quiet" aria-hidden>
                  &nbsp;
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {week ? (
        <div className="ladder-week">
          <p className="flex items-center gap-2 text-xs font-bold tracking-[0.16em] text-muted uppercase">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden />
            {t('vocab.ladder.week')}
          </p>
          <ol className="ladder-days">
            {days.map((count, i) => {
              const date = new Date(Date.now() + i * 86400000);
              const name = i === 0 ? t('vocab.ladder.today') : i === 1 ? t('vocab.ladder.tomorrow') : weekday.format(date);
              return (
                <li key={i} className={cn('ladder-day', i === 0 && 'is-today', count === 0 && 'is-empty')}>
                  <span className="ladder-day-count tabular-nums">{count || '·'}</span>
                  <span className="ladder-day-bar" style={{ height: `${count ? Math.max(14, (count / peak) * 100) : 6}%` }} aria-hidden />
                  <span className="ladder-day-name">{name}</span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
      </div>
    </section>
  );
}

/** One word's place on the road: three steps and the long-term flag, and when it comes back. */
export function StageTrack({ card, className }: { card: VocabCard; className?: string }) {
  const { t } = useTranslation();
  const inDays = useInDays();
  const stage = stageOf(card);
  const due = isDue(card);
  const days = daysUntil(card);
  const label = stage === LONG_TERM ? t('vocab.ladder.rowLong') : due ? t('vocab.ladder.rowToday') : inDays(days ?? 0);
  const step = stage === LONG_TERM ? t('vocab.ladder.rowLong') : t('vocab.ladder.rowStep', { n: stage + 1 });

  return (
    <span className={cn('stage-track', due && 'is-due', stage === LONG_TERM && 'is-long', className)} title={`${step} · ${label}`}>
      <span className="stage-track-steps" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className={cn('stage-seg', i < stage && 'is-done', i === stage && 'is-current')} />
        ))}
        <span className={cn('stage-flag', stage === LONG_TERM && 'is-done')} />
      </span>
      <span className="stage-track-label">
        <span className="sr-only">{step}. </span>
        {label}
      </span>
    </span>
  );
}
