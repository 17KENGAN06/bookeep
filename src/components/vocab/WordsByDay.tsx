import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, CheckSquare, ChevronDown, GraduationCap, Search, Square, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common/Toast';
import { SpeakButton } from '@/components/vocab/kit';
import { LEVELS, MODES } from '@/components/vocab/modes';
import { useVocab } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';
import { dayLabel, groupByDay } from '@/utils/vocabDays';

/**
 * Words saved from books, by the day they were added. A day can be studied on its own (any game,
 * free practice); words can be picked one by one or a whole day at a time and deleted.
 */
export function WordsByDay({ cards: source, openDay, lead, noGames }: { cards: VocabCard[]; openDay?: string | null; lead?: string; noGames?: boolean }) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const { notify } = useToast();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [gamesFor, setGamesFor] = useState<string | null>(null);
  const locale = i18n.resolvedLanguage ?? 'en';

  const days = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cards = q ? source.filter((card) => `${card.term} ${card.definition}`.toLowerCase().includes(q)) : source;
    return groupByDay(cards);
  }, [source, query]);

  useEffect(() => {
    if (!openDay) return;
    setOpen((value) => ({ ...value, [openDay]: true }));
    window.setTimeout(() => document.getElementById(`day-${openDay}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  }, [openDay]);

  // The two newest days are open; older ones open on tap (all open while searching).
  const isOpen = (key: string, index: number) => open[key] ?? (index < 2 || Boolean(query.trim()));
  const toggle = (id: string) => setSelected((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  const clear = () => {
    setSelected([]);
    setConfirmDelete(false);
  };

  if (!source.length) return null;

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm leading-relaxed text-muted">{lead ?? ''}</p>
        <label className="relative min-w-0 flex-1 sm:max-w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            className="field-control !min-h-10 !pl-9 text-sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('vocab.search')}
            aria-label={t('vocab.search')}
          />
        </label>
      </div>

      {selected.length ? (
        <div className="vocab-select-bar">
          <span className="font-semibold text-ink tabular-nums">{t('vocab.select.count', { count: selected.length })}</span>
          <span className="flex-1" />
          {confirmDelete ? (
            <button
              type="button"
              className="btn btn-sm !bg-danger !text-white"
              onClick={() => {
                void vocab.deleteCards(selected).catch(() => notify(t('vocab.errors.save'), 'error'));
                clear();
              }}
            >
              {t('vocab.select.confirmDelete', { count: selected.length })}
            </button>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {t('vocab.card.delete')}
            </button>
          )}
          <button type="button" className="icon-btn icon-btn-sm" onClick={clear} aria-label={t('vocab.select.clear')} title={t('vocab.select.clear')}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : null}

      <div className="mt-5 space-y-3">
        {days.map((day, index) => {
          const ids = day.cards.map((card) => card.id);
          const allPicked = ids.every((id) => selected.includes(id));
          const expanded = isOpen(day.key, index);
          const label = dayLabel(day.key, locale, { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') });
          return (
            <section key={day.key} id={`day-${day.key}`} className={cn('word-group scroll-mt-28', index === 0 && 'is-today')}>
              <div className="word-group-head !cursor-default">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  aria-expanded={expanded}
                  onClick={() => setOpen((value) => ({ ...value, [day.key]: !expanded }))}
                >
                  <span className="word-group-icon" aria-hidden>
                    <CalendarDays className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink first-letter:uppercase">{label}</span>
                    <span className="block truncate text-xs text-muted">{t('vocab.days.words', { count: day.cards.length })}</span>
                  </span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', expanded && 'rotate-180')} aria-hidden />
                </button>
                {noGames ? null : <button
                  type="button"
                  className={cn('btn btn-ghost btn-sm', gamesFor === day.key && 'text-accent')}
                  aria-expanded={gamesFor === day.key}
                  onClick={() => setGamesFor((value) => (value === day.key ? null : day.key))}
                >
                  <GraduationCap className="h-4 w-4" aria-hidden />
                  <span className="max-sm:sr-only">{t('vocab.days.study')}</span>
                </button>}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-pressed={allPicked}
                  onClick={() =>
                    setSelected((list) => (allPicked ? list.filter((id) => !ids.includes(id)) : [...new Set([...list, ...ids])]))
                  }
                >
                  {allPicked ? <CheckSquare className="h-4 w-4 text-accent" aria-hidden /> : <Square className="h-4 w-4" aria-hidden />}
                  <span className="max-sm:sr-only">{t('vocab.days.pickDay')}</span>
                </button>
              </div>

              {gamesFor === day.key ? (
                <div className="border-t border-line px-4 py-3">
                  <p className="text-xs text-muted">{t('vocab.days.studyNote')}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {LEVELS.flatMap((level) => MODES.filter((item) => item.level === level && item.mode !== 'review')).map(({ mode, icon: Icon, minCards }) => {
                      const tooFew = day.cards.length < minCards;
                      return (
                        <Link
                          key={mode}
                          to={`/vocabulary/day/${day.key}/${mode}`}
                          className={cn('vocab-folder-chip !min-h-9 !text-[0.8125rem]', tooFew && 'pointer-events-none opacity-40')}
                          aria-disabled={tooFew}
                          title={tooFew ? t('vocab.modes.needCards', { count: minCards }) : t(`vocab.modes.${mode}.text`)}
                        >
                          <Icon className="h-4 w-4" aria-hidden />
                          {t(`vocab.modes.${mode}.name`)}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {expanded ? (
                <ul className="word-list">
                  {day.cards.map((card) => {
                    const checked = selected.includes(card.id);
                    return (
                      <li key={card.id} className={cn('word-row', checked && 'is-checked')}>
                        <div className="word-row-main" onClick={() => toggle(card.id)}>
                          <span className="shrink-0 text-accent" aria-hidden>
                            {checked ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5 text-faint" />}
                          </span>
                          <div className="word-row-text">
                            <span className="truncate font-semibold text-ink" lang="en">
                              {card.term}
                            </span>
                            <span className="truncate text-sm text-muted">{card.definition || '—'}</span>
                          </div>
                          <div className="word-row-actions !opacity-100" onClick={(event) => event.stopPropagation()}>
                            <SpeakButton text={card.term} />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}
        {!days.length ? <p className="mt-6 text-center text-sm text-faint">{t('vocab.noMatches')}</p> : null}
      </div>

    </div>
  );
}
