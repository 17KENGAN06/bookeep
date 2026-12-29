import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CalendarRange, Check, Languages, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common/Toast';
import { SpeakButton } from '@/components/vocab/kit';
import { LEVELS, MODES } from '@/components/vocab/modes';
import { ReviewLadder } from '@/components/vocab/Ladder';
import { ReviewPanel } from '@/components/vocab/ReviewPanel';
import { splitCards, useVocab } from '@/hooks/useVocab';
import { PlanTranslateError, translateWords } from '@/services/vocabPlan';
import type { VocabCard, VocabPlan } from '@/types/vocab';
import { cn } from '@/utils/cn';
import {
  PLAN_MAX_PER_DAY,
  PLAN_MAX_WORDS,
  PLAN_PER_DAY,
  PLAN_MAX_DAYS,
  addDays,
  coverage,
  daysBetween,
  lastOpenDay,
  monthChoices,
  monthLabel,
  monthRange,
  parseWordList,
  planDayKey,
  planLength,
  planTitle,
  planToday,
  todayKey,
  wordIndexesFor,
} from '@/utils/vocabPlan';
import { dayLabel } from '@/utils/vocabDays';

const LANGUAGES = ['en', 'fi'] as const;
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fi: 'Suomi',
  ru: 'Русский',
  uk: 'Українська',
  pl: 'Polski',
  de: 'Deutsch',
  fr: 'Français',
  it: 'Italiano',
  es: 'Español',
};

function errorKey(error: unknown) {
  if (error instanceof PlanTranslateError) return `vocab.plan.errors.${error.code}`;
  return 'vocab.plan.errors.save';
}

/** "Слов хватит на 12 дней из 31: добавьте ещё 95" — or that the month is covered. */
function CoverageNote({ words, perDay, days }: { words: number; perDay: number; days: number }) {
  const { t } = useTranslation();
  if (!words || days < 1) return null;
  const c = coverage(words, perDay, days);
  if (c.missing) {
    return (
      <p className="plan-note is-warn" role="status">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>
          {t('vocab.plan.short', { covered: c.daysCovered, days: c.days })} {t('vocab.plan.addMore', { count: c.missing })}
        </span>
      </p>
    );
  }
  return (
    <p className="plan-note is-ok" role="status">
      <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        {t('vocab.plan.enough', { count: c.days })}
        {c.extra ? ` ${t('vocab.plan.extra', { count: c.extra })}` : ''}
      </span>
    </p>
  );
}

function PlanForm({ onCancel, onCreated, hasPlans }: { onCancel: () => void; onCreated: (id: string) => void; hasPlans: boolean }) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const locale = i18n.resolvedLanguage ?? 'en';
  const months = useMemo(() => monthChoices(), []);
  const [language, setLanguage] = useState<'en' | 'fi'>('en');
  const [rangeMode, setRangeMode] = useState<'month' | 'dates'>('month');
  // With a week or less left in this month, the next month is the likelier choice.
  const [month, setMonth] = useState(() => (daysBetween(todayKey(), monthRange(months[0]).end) < 7 ? months[1] : months[0]));
  const today = todayKey();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 29));
  const [perDay, setPerDay] = useState(10);
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const words = useMemo(() => parseWordList(text), [text]);
  const range = rangeMode === 'month' ? monthRange(month) : { start: from, end: to };
  const days = range.start && range.end ? daysBetween(range.start, range.end) + 1 : 0;
  const badRange = days < 1 || days > PLAN_MAX_DAYS;
  const tooMany = words.length > PLAN_MAX_WORDS;
  const target = (i18n.resolvedLanguage ?? 'en').slice(0, 2);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!words.length || tooMany || badRange || busy !== null) return;
    setError('');
    setBusy(0);
    try {
      const translated = await translateWords(words, language, target, setBusy);
      const plan = await vocab.createPlan({
        title: `${t('vocab.plan.setTitle')} · ${planTitle({ start_date: range.start, end_date: range.end }, locale)}`,
        language,
        target,
        start_date: range.start,
        end_date: range.end,
        per_day: perDay,
        words: translated,
      });
      onCreated(plan.id);
    } catch (failure) {
      setError(t(errorKey(failure)));
    } finally {
      setBusy(null);
    }
  };

  return (
    <form onSubmit={submit} className="lux-panel mt-6 space-y-5 rounded-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">{t('vocab.plan.newTitle')}</h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">{t('vocab.plan.newLead')}</p>
        </div>
        {hasPlans ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            {t('vocab.cancel')}
          </button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-ink">{t('vocab.plan.language')}</span>
          <div className="seg" role="radiogroup" aria-label={t('vocab.plan.language')}>
            {LANGUAGES.map((code) => (
              <button key={code} type="button" role="radio" aria-checked={language === code} className="seg-item" onClick={() => setLanguage(code)}>
                {LANGUAGE_NAMES[code]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink">{t('vocab.plan.period')}</span>
            <div className="seg !p-0.5" role="radiogroup" aria-label={t('vocab.plan.period')}>
              <button type="button" role="radio" aria-checked={rangeMode === 'month'} className="seg-item !min-h-7 !px-2.5 text-xs" onClick={() => setRangeMode('month')}>
                {t('vocab.plan.byMonth')}
              </button>
              <button type="button" role="radio" aria-checked={rangeMode === 'dates'} className="seg-item !min-h-7 !px-2.5 text-xs" onClick={() => setRangeMode('dates')}>
                {t('vocab.plan.byDates')}
              </button>
            </div>
          </div>
          {rangeMode === 'month' ? (
            <select className="field-control" value={month} onChange={(event) => setMonth(event.target.value)} aria-label={t('vocab.plan.month')}>
              {months.map((value) => (
                <option key={value} value={value}>
                  {monthLabel(value, locale)}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="date"
                className="field-control min-w-0 flex-1 text-sm"
                value={from}
                min={today}
                aria-label={t('vocab.plan.from')}
                onChange={(event) => {
                  const value = event.target.value;
                  setFrom(value);
                  if (value && to && to < value) setTo(value);
                }}
              />
              <span className="text-muted" aria-hidden>–</span>
              <input
                type="date"
                className="field-control min-w-0 flex-1 text-sm"
                value={to}
                min={from || today}
                max={from ? addDays(from, PLAN_MAX_DAYS - 1) : undefined}
                aria-label={t('vocab.plan.to')}
                onChange={(event) => setTo(event.target.value)}
              />
            </div>
          )}
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-ink">{t('vocab.plan.perDay')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg" role="radiogroup" aria-label={t('vocab.plan.perDay')}>
              {PLAN_PER_DAY.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={!custom && perDay === value}
                  className="seg-item !px-3"
                  onClick={() => {
                    setCustom(false);
                    setPerDay(value);
                  }}
                >
                  {value}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={custom} className="seg-item !px-3" onClick={() => setCustom(true)}>
                {t('vocab.plan.other')}
              </button>
            </div>
            {custom ? (
              <input
                type="number"
                className="field-control !min-h-10 !w-20 text-sm"
                min={1}
                max={PLAN_MAX_PER_DAY}
                value={perDay}
                aria-label={t('vocab.plan.perDay')}
                onChange={(event) => setPerDay(Math.max(1, Math.min(PLAN_MAX_PER_DAY, Math.round(Number(event.target.value) || 1))))}
              />
            ) : null}
          </div>
        </div>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-ink">{t('vocab.plan.words', { language: LANGUAGE_NAMES[language] })}</span>
        <textarea
          className="field-control min-h-40 !py-3 text-sm leading-relaxed"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={language === 'fi' ? 'talo, kirja, ystävä, juosta, kaunis, …' : 'house, borrow, gloomy, give up, achieve, …'}
          spellCheck={false}
          lang={language}
          data-lenis-prevent
        />
      </label>

      <div className="space-y-2">
        <p className="text-sm text-muted tabular-nums">
          {t('vocab.plan.count', { count: words.length })}
          {!badRange ? ` · ${t('vocab.plan.needed', { count: days * perDay, days, perDay })}` : ''}
          {!badRange && rangeMode === 'month' && range.start === today && !range.start.endsWith('-01') ? ` · ${t('vocab.plan.fromToday')}` : ''}
        </p>
        {badRange ? <p className="plan-note is-warn">{t('vocab.plan.badRange', { count: PLAN_MAX_DAYS })}</p> : null}
        <CoverageNote words={words.length} perDay={perDay} days={badRange ? 0 : days} />
        {tooMany ? <p className="plan-note is-warn">{t('vocab.plan.tooMany', { count: PLAN_MAX_WORDS })}</p> : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={!words.length || tooMany || badRange || busy !== null}>
          {busy !== null ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
          {busy !== null ? t('vocab.plan.translating', { done: busy, count: words.length }) : t('vocab.plan.create')}
        </button>
        <span className="inline-flex items-center gap-1.5 text-xs text-faint">
          <Languages className="h-3.5 w-3.5" aria-hidden />
          {t('vocab.plan.translateTo', { language: LANGUAGE_NAMES[target] ?? target })}
        </span>
      </div>
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
    </form>
  );
}

function DayGames({ plan, day, count }: { plan: VocabPlan; day: number; count: number }) {
  const { t } = useTranslation();
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {LEVELS.flatMap((level) => MODES.filter((item) => item.level === level && item.mode !== 'review')).map(({ mode, icon: Icon, minCards }) => {
        const tooFew = count < minCards;
        return (
          <Link
            key={mode}
            to={`/vocabulary/plan/${plan.id}/${day}/${mode}`}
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
  );
}

/** The cards a plan day has given out (words deleted from the vocabulary drop out). */
export function planDayCards(plan: VocabPlan, day: number, cards: VocabCard[]) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  return wordIndexesFor(plan, day)
    .map((index) => plan.words[index].card_id)
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((card): card is VocabCard => Boolean(card));
}

function PlanDetail({ plan, onBack }: { plan: VocabPlan; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const { notify } = useToast();
  const locale = i18n.resolvedLanguage ?? 'en';
  const total = planLength(plan);
  const openUpTo = lastOpenDay(plan);
  const now = planToday(plan);
  const todayDay = now.when === 'during' ? now.day : null;
  const [picked, setPicked] = useState<number | null>(todayDay ?? (openUpTo ? openUpTo : null));
  const [more, setMore] = useState('');
  const [adding, setAdding] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const moreWords = useMemo(() => parseWordList(more), [more]);
  const c = coverage(plan.words.length, plan.per_day, total);
  const planCards = useMemo(() => vocab.cards.filter((card) => card.set_id === plan.set_id), [vocab.cards, plan.set_id]);

  const pickedCards = picked ? planDayCards(plan, picked, vocab.cards) : [];
  const pickedOpen = picked !== null && picked <= openUpTo;
  const pickedCount = picked ? wordIndexesFor(plan, picked).length : 0;

  const addMore = async (event: FormEvent) => {
    event.preventDefault();
    if (!moreWords.length || adding !== null) return;
    setAdding(0);
    try {
      const translated = await translateWords(moreWords, plan.language, plan.target, setAdding);
      const added = await vocab.addPlanWords(plan.id, translated);
      setMore('');
      notify(t('vocab.plan.added', { count: added }));
    } catch (failure) {
      notify(t(errorKey(failure)), 'error');
    } finally {
      setAdding(null);
    }
  };

  // One small calendar per month the plan touches; days outside the plan are dimmed.
  const months = useMemo(() => {
    const list: string[] = [];
    let cursor = `${plan.start_date.slice(0, 7)}-01`;
    while (cursor <= plan.end_date) {
      list.push(cursor);
      const [y, m] = cursor.split('-').map(Number);
      cursor = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
    }
    return list;
  }, [plan.start_date, plan.end_date]);
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(2024, 0, 1 + i)));

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <button type="button" className="text-link inline-flex items-center gap-1.5 text-sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('vocab.plan.all')}
          </button>
          <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">{planTitle(plan, locale)}</h2>
          <p className="mt-1 text-sm text-muted">
            {LANGUAGE_NAMES[plan.language]} · {t('vocab.plan.perDayShort', { count: plan.per_day })} · {t('vocab.plan.count', { count: plan.words.length })}
          </p>
        </div>
        <Link to={`/vocabulary/sets/${plan.set_id}`} className="btn btn-secondary btn-sm">
          {t('vocab.plan.openSet')}
        </Link>
      </div>

      <CoverageNote words={plan.words.length} perDay={plan.per_day} days={total} />

      {planCards.length ? (
        <ReviewPanel cards={planCards} to={`/vocabulary/review?plan=${plan.id}`} title={t('vocab.split.planReviewTitle')} note={t('vocab.split.planReviewNote')} compact />
      ) : null}

      {now.when === 'before' ? (
        <p className="plan-note">
          <CalendarRange className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{t('vocab.plan.startsOn', { date: dayLabel(plan.start_date, locale, { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') }) })}</span>
        </p>
      ) : null}

      <div className="plan-months">
        {months.map((month) => {
          const [y, m] = month.split('-').map(Number);
          const length = new Date(y, m, 0).getDate();
          const blanks = (new Date(y, m - 1, 1).getDay() + 6) % 7;
          return (
            <div key={month}>
              {months.length > 1 ? <p className="mb-2 text-sm font-semibold text-ink">{monthLabel(month, locale)}</p> : null}
              <div className="plan-calendar" role="grid" aria-label={monthLabel(month, locale)}>
                {weekdays.map((name, i) => (
                  <span key={`w${i}`} className="plan-weekday" aria-hidden>
                    {name}
                  </span>
                ))}
                {Array.from({ length: blanks }, (_, i) => (
                  <span key={`b${i}`} aria-hidden />
                ))}
                {Array.from({ length }, (_, i) => {
                  const date = `${month.slice(0, 8)}${String(i + 1).padStart(2, '0')}`;
                  if (date < plan.start_date || date > plan.end_date) {
                    return (
                      <span key={date} className="plan-day is-outside" aria-hidden>
                        <span className="plan-day-num">{i + 1}</span>
                      </span>
                    );
                  }
                  const day = daysBetween(plan.start_date, date) + 1;
                  const count = wordIndexesFor(plan, day).length;
                  const open = day <= openUpTo;
                  const state = !count ? 'is-empty' : open ? (day === todayDay ? 'is-today' : 'is-past') : 'is-future';
                  return (
                    <button
                      key={date}
                      type="button"
                      className={cn('plan-day', state, picked === day && 'is-picked')}
                      onClick={() => setPicked(day)}
                      aria-label={`${i + 1}: ${count ? t('vocab.days.words', { count }) : t('vocab.plan.noWords')}`}
                    >
                      <span className="plan-day-num">{i + 1}</span>
                      <span className="plan-day-count">{count ? count : '—'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {picked !== null ? (
        <section className={cn('word-group', picked === todayDay && 'is-today')}>
          <div className="word-group-head !cursor-default">
            <span className="word-group-icon" aria-hidden>
              {Number(planDayKey(plan, picked).slice(8, 10))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink first-letter:uppercase">
                {dayLabel(planDayKey(plan, picked), locale, { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') })}
              </span>
              <span className="block truncate text-xs text-muted">
                {pickedCount ? t('vocab.days.words', { count: pickedCount }) : t('vocab.plan.noWords')}
              </span>
            </span>
          </div>
          {!pickedCount ? (
            <p className="border-t border-line px-4 py-3 text-sm text-muted">{t('vocab.plan.dayEmpty')}</p>
          ) : !pickedOpen ? (
            <>
              <p className="flex items-center gap-2 border-t border-line px-4 py-3 text-sm text-muted">
                <CalendarRange className="h-4 w-4 shrink-0" aria-hidden />
                {t('vocab.plan.locked')}
              </p>
              <ul className="word-list">
                {wordIndexesFor(plan, picked).map((index) => (
                  <li key={index} className="word-row">
                    <div className="word-row-main !cursor-default">
                      <div className="word-row-text">
                        <span className="truncate font-semibold text-ink" lang={plan.language}>
                          {plan.words[index].term}
                        </span>
                        <span className="truncate text-sm text-muted">{plan.words[index].definition || '—'}</span>
                      </div>
                      <div className="word-row-actions !opacity-100">
                        <SpeakButton text={plan.words[index].term} language={plan.language} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <div className="plan-practice border-t border-line px-4 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="icon-tile icon-tile-sm text-accent" aria-hidden>
                    <Sparkles />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">{t('vocab.practice.title')}</p>
                    <p className="text-sm text-muted">{t('vocab.practice.lead')}</p>
                  </div>
                  <Link to={`/vocabulary/plan/${plan.id}/${picked}/practice`} className="btn btn-primary">
                    <Sparkles className="h-4 w-4" aria-hidden />
                    {t('vocab.practice.start')}
                  </Link>
                </div>
              </div>
              <div className="border-t border-line px-4 py-3">
                <p className="text-xs text-muted">{t('vocab.plan.studyNote')}</p>
                <DayGames plan={plan} day={picked} count={pickedCards.length} />
              </div>
              <ul className="word-list">
                {pickedCards.map((card) => (
                  <li key={card.id} className="word-row">
                    <div className="word-row-main !cursor-default">
                      <div className="word-row-text">
                        <span className="truncate font-semibold text-ink" lang={plan.language}>
                          {card.term}
                        </span>
                        <span className="truncate text-sm text-muted">{card.definition || '—'}</span>
                      </div>
                      <div className="word-row-actions !opacity-100">
                        <SpeakButton text={card.term} />
                      </div>
                    </div>
                  </li>
                ))}
                {!pickedCards.length ? <li className="px-4 py-3 text-sm text-muted">{t('vocab.plan.preparing')}</li> : null}
              </ul>
            </>
          )}
        </section>
      ) : null}

      <form onSubmit={addMore} className="lux-card space-y-3 rounded-card p-4 sm:p-5">
        <div>
          <h3 className="font-semibold text-ink">{t('vocab.plan.moreTitle')}</h3>
          <p className="mt-1 text-sm text-muted">{c.missing ? t('vocab.plan.addMore', { count: c.missing }) : t('vocab.plan.moreLead')}</p>
        </div>
        <textarea
          className="field-control min-h-24 !py-3 text-sm leading-relaxed"
          value={more}
          onChange={(event) => setMore(event.target.value)}
          placeholder={plan.language === 'fi' ? 'talo, kirja, ystävä, …' : 'house, borrow, gloomy, …'}
          spellCheck={false}
          lang={plan.language}
          data-lenis-prevent
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary btn-sm" disabled={!moreWords.length || adding !== null || plan.words.length + moreWords.length > PLAN_MAX_WORDS}>
            {adding !== null ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            {adding !== null ? t('vocab.plan.translating', { done: adding, count: moreWords.length }) : moreWords.length ? t('vocab.plan.addWords', { count: moreWords.length }) : t('vocab.plan.moreTitle')}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {confirmDelete ? (
          <>
            <button
              type="button"
              className="btn btn-sm !bg-danger !text-white"
              onClick={() => {
                void vocab.deletePlan(plan.id).catch(() => notify(t('vocab.errors.save'), 'error'));
                onBack();
              }}
            >
              {t('vocab.plan.confirmDelete')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
              {t('vocab.cancel')}
            </button>
            <span className="text-faint">{t('vocab.plan.deleteHint')}</span>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-4 w-4" aria-hidden />
            {t('vocab.plan.delete')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Third tab of the vocabulary: month plans of new words. */
export function MonthPlans() {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const locale = i18n.resolvedLanguage ?? 'en';
  const [params, setParams] = useSearchParams();
  const planId = params.get('plan');
  const [creating, setCreating] = useState(false);
  const plan = vocab.plans.find((item) => item.id === planId) ?? null;
  const { deliver } = vocab;

  // Today's words (and missed days) are given out as soon as the plans are open.
  useEffect(() => {
    vocab.plans.forEach((item) => void deliver(item.id).catch(() => undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocab.plans.length, deliver]);

  const openPlan = (id: string | null) => setParams(id ? { tab: 'plan', plan: id } : { tab: 'plan' }, { replace: true });

  if (!vocab.plansReady) {
    return <p className="vocab-empty-note mt-6">{t('vocab.plan.notReady')}</p>;
  }
  if (plan) return <PlanDetail key={plan.id} plan={plan} onBack={() => openPlan(null)} />;
  if (creating || !vocab.plans.length) {
    return (
      <PlanForm
        hasPlans={vocab.plans.length > 0}
        onCancel={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          openPlan(id);
        }}
      />
    );
  }

  const planCards = splitCards(vocab).plan;
  const sorted = [...vocab.plans].sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm leading-relaxed text-muted">{t('vocab.plan.lead')}</p>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t('vocab.plan.new')}
        </button>
      </div>
      {planCards.length ? (
        <div className="mt-5">
          <ReviewPanel cards={planCards} to="/vocabulary/review?scope=plan" title={t('vocab.split.planReviewTitle')} note={t('vocab.split.planReviewNote')} />
        </div>
      ) : null}
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((item) => {
          const now = planToday(item);
          const todayCount = now.when === 'during' ? wordIndexesFor(item, now.day).length : 0;
          const c = coverage(item.words.length, item.per_day, planLength(item));
          const given = item.words.filter((word) => word.card_id).length;
          const pct = item.words.length ? Math.round((given / item.words.length) * 100) : 0;
          return (
            <button key={item.id} type="button" onClick={() => openPlan(item.id)} className="lux-card lift focus-ring flex flex-col rounded-card p-5 text-left">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-lg font-semibold tracking-tight text-ink">{planTitle(item, locale)}</h3>
                <span className="pill shrink-0">{LANGUAGE_NAMES[item.language]}</span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {t('vocab.plan.perDayShort', { count: item.per_day })} · {t('vocab.plan.count', { count: item.words.length })}
              </p>
              <p className={cn('mt-3 text-sm font-semibold', now.when === 'during' ? 'text-accent' : 'text-muted')}>
                {now.when === 'during'
                  ? todayCount
                    ? t('vocab.plan.todayWords', { count: todayCount })
                    : t('vocab.plan.todayNone')
                  : now.when === 'before'
                    ? t('vocab.plan.notStarted')
                    : t('vocab.plan.finished')}
              </p>
              {c.missing ? (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-warning">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  {t('vocab.plan.short', { covered: c.daysCovered, days: c.days })}
                </p>
              ) : null}
              <div className="mt-auto pt-5">
                <div className="meter">
                  <div className="meter-fill" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-2 text-xs text-faint">{t('vocab.plan.given', { done: given, count: item.words.length })}</p>
              </div>
            </button>
          );
        })}
      </div>
      {planCards.length ? <ReviewLadder cards={planCards} className="mt-8" /> : null}
    </div>
  );
}
