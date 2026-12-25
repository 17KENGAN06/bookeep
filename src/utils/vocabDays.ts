import type { VocabCard } from '@/types/vocab';

/** The local calendar day a word was added on, as YYYY-MM-DD. */
export function dayKey(iso: string | Date) {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isDayKey(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

/** Words grouped by the day they were added, newest day first; inside a day, newest first. */
export function groupByDay(cards: VocabCard[]) {
  const days = new Map<string, VocabCard[]>();
  for (const card of cards) {
    const key = dayKey(card.created_at);
    days.set(key, [...(days.get(key) ?? []), card]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([key, list]) => ({ key, cards: list.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)) }));
}

/** "Today", "Yesterday" or "24 December" (with the year when it is not this year). */
export function dayLabel(key: string, locale: string, words: { today: string; yesterday: string }) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  if (key === dayKey(today)) return words.today;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(yesterday)) return words.yesterday;
  const sameYear = y === today.getFullYear();
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), weekday: sameYear ? 'short' : undefined }).format(date);
}
