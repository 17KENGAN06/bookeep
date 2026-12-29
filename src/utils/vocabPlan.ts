import type { VocabPlan } from '@/types/vocab';
import { dayKey } from '@/utils/vocabDays';

/**
 * A plan covers the days from start_date to end_date. Days are numbered from 1 (the first day);
 * day n gets words[(n - 1) * per_day … n * per_day - 1].
 */

/** Most words one plan holds. */
export const PLAN_MAX_WORDS = 1000;
export const PLAN_PER_DAY = [5, 10, 15, 20] as const;
export const PLAN_MAX_PER_DAY = 50;
/** Longest plan, in days. */
export const PLAN_MAX_DAYS = 366;

const DAY_MS = 86_400_000;

/** Words pasted "through commas": commas, semicolons and new lines all split; repeats are dropped. */
export function parseWordList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n\r،、，]+/)) {
    const word = raw.replace(/\s+/g, ' ').replace(/^[\s"'«»“”.\-–—•*\d)]+|[\s"'«»“”.]+$/g, '').trim().slice(0, 80);
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

function parse(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Local-calendar days between two YYYY-MM-DD dates (b − a). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.UTC(...ymd(b)) - Date.UTC(...ymd(a))) / DAY_MS);
}

function ymd(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [y, m - 1, d];
}

export function addDays(key: string, days: number) {
  const date = parse(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

export function todayKey() {
  return dayKey(new Date());
}

/** This month and the next eleven, as YYYY-MM-01. */
export function monthChoices(count = 12) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => dayKey(new Date(now.getFullYear(), now.getMonth() + i, 1)));
}

/** A whole month as a date range; the current month starts today. */
export function monthRange(month: string) {
  const first = parse(month);
  const last = dayKey(new Date(first.getFullYear(), first.getMonth() + 1, 0));
  const today = todayKey();
  return { start: today > month ? today : month, end: last };
}

export function planLength(plan: Pick<VocabPlan, 'start_date' | 'end_date'>) {
  return daysBetween(plan.start_date, plan.end_date) + 1;
}

/** How far a number of words goes over the days: days covered, words missing, words left over. */
export function coverage(words: number, perDay: number, days: number) {
  const needed = days * perDay;
  return {
    days,
    needed,
    daysCovered: Math.min(days, Math.floor(words / perDay)),
    missing: Math.max(0, needed - words),
    extra: Math.max(0, words - needed),
  };
}

/** Plan day (from 1) → indexes of that day's words in plan.words. */
export function wordIndexesFor(plan: Pick<VocabPlan, 'per_day' | 'words'>, day: number) {
  const from = (day - 1) * plan.per_day;
  if (day < 1) return [];
  const out: number[] = [];
  for (let i = from; i < Math.min(plan.words.length, from + plan.per_day); i += 1) out.push(i);
  return out;
}

/** The calendar date of a plan day. */
export function planDayKey(plan: Pick<VocabPlan, 'start_date'>, day: number) {
  return addDays(plan.start_date, day - 1);
}

/** Where today is for this plan: before it, inside it (which day), or after it. */
export function planToday(plan: Pick<VocabPlan, 'start_date' | 'end_date'>): { when: 'before' } | { when: 'during'; day: number } | { when: 'after' } {
  const today = todayKey();
  if (today < plan.start_date) return { when: 'before' };
  if (today > plan.end_date) return { when: 'after' };
  return { when: 'during', day: daysBetween(plan.start_date, today) + 1 };
}

/** The last plan day whose words are already given out (0 = none yet). */
export function lastOpenDay(plan: Pick<VocabPlan, 'start_date' | 'end_date'>) {
  const now = planToday(plan);
  if (now.when === 'before') return 0;
  if (now.when === 'after') return planLength(plan);
  return now.day;
}

export function monthLabel(key: string, locale: string) {
  const text = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(parse(key));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Январь 2027" for a whole month, else "3 янв. – 20 февр." */
export function planTitle(plan: Pick<VocabPlan, 'start_date' | 'end_date'>, locale: string) {
  const start = parse(plan.start_date);
  const end = parse(plan.end_date);
  const lastOfMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const wholeMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear() && end.getDate() === lastOfMonth;
  if (wholeMonth) return monthLabel(plan.start_date, locale);
  const sameYear = start.getFullYear() === end.getFullYear() && start.getFullYear() === new Date().getFullYear();
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  return `${format.format(start)} – ${format.format(end)}`;
}
