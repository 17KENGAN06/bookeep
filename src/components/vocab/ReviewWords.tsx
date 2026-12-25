import { useMemo, useState } from 'react';
import { ChevronDown, Gem, Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StageTrack } from '@/components/vocab/Ladder';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';
import { dueTime, isDue, LONG_TERM, stageOf, STEPS } from '@/utils/srs';

/** All words by where they are on the 3 → 7 → 30 days road; today's first. Review part only. */
export function ReviewWords({ cards }: { cards: VocabCard[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const buckets: Record<string, VocabCard[]> = { today: [], s0: [], s1: [], s2: [], long: [] };
    for (const card of cards) {
      const stage = stageOf(card);
      if (stage === LONG_TERM) buckets.long.push(card);
      else if (isDue(card)) buckets.today.push(card);
      else buckets[`s${stage}`].push(card);
    }
    const soonest = (list: VocabCard[]) => [...list].sort((a, b) => dueTime(a) - dueTime(b));
    return [
      { key: 'today', title: t('vocab.ladder.groupToday'), note: t('vocab.ladder.groupTodayNote'), days: 0, cards: buckets.today },
      ...[0, 1, 2].map((stage) => ({
        key: `s${stage}`,
        title: t('vocab.ladder.groupStep', { n: stage + 1, days: t(`vocab.ladder.stage${stage}`) }),
        note: t(`vocab.ladder.note${stage}`),
        days: STEPS[stage],
        cards: soonest(buckets[`s${stage}`]),
      })),
      { key: 'long', title: t('vocab.ladder.stage3'), note: t('vocab.ladder.note3'), days: 0, cards: buckets.long },
    ];
  }, [cards, t]);
  const isOpen = (key: string) => open[key] ?? key === 'today';

  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">{t('vocab.reviewTab.words')}</h2>
      <div className="mt-4 space-y-3">
        {groups.map((group) =>
          group.cards.length ? (
            <section key={group.key} className={cn('word-group', group.key === 'today' && 'is-today', group.key === 'long' && 'is-long')}>
              <button
                type="button"
                className="word-group-head"
                aria-expanded={isOpen(group.key)}
                onClick={() => setOpen((value) => ({ ...value, [group.key]: !isOpen(group.key) }))}
              >
                <span className="word-group-icon" aria-hidden>
                  {group.key === 'today' ? <Repeat className="h-3.5 w-3.5" /> : group.key === 'long' ? <Gem className="h-3.5 w-3.5" /> : group.days}
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-semibold text-ink">{group.title}</span>
                  <span className="block truncate text-xs text-muted">{group.note}</span>
                </span>
                <span className="word-group-count tabular-nums">{group.cards.length}</span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', isOpen(group.key) && 'rotate-180')} aria-hidden />
              </button>
              {isOpen(group.key) ? (
                <ul className="word-list">
                  {group.cards.map((card) => (
                    <li key={card.id} className="word-row">
                      <div className="word-row-main !cursor-default">
                        <div className="word-row-text">
                          <span className="truncate font-semibold text-ink" lang="en">
                            {card.term}
                          </span>
                          <span className="truncate text-sm text-muted">{card.definition || '—'}</span>
                        </div>
                        <StageTrack card={card} className="word-row-stage" />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null,
        )}
      </div>
    </section>
  );
}
