import type { CardStatus, SrsState } from '@/types/vocab';

/**
 * Review ladder 3 → 7 → 30 days, then the word is in long-term memory.
 *
 * - A word saved from a book (or typed in) is first checked 3 days after it was added.
 * - Each wait counts from the last successful check: remembered on day 3 → next check 7 days
 *   later → then 30 days later → after that it is in long-term memory and no longer comes back.
 * - "Hard" (or a wrong answer in a game): the same step again tomorrow.
 * - "Forgot" in review: the word starts over, next check in 3 days.
 *
 * No extra columns: `interval_days` holds the wait of the step the word is on
 * (3, 7, 30, or LONG_TERM_DAYS), `reps` the steps passed, `due_at` the next check.
 */

/** 1 forgot, 2 hard, 3 remembered. */
export type Grade = 1 | 2 | 3;

export const STEPS: readonly number[] = [3, 7, 30];
/** Stage index: 0..2 waiting for the 3/7/30-day check, 3 in long-term memory. */
export type Stage = 0 | 1 | 2 | 3;
export const LONG_TERM: Stage = 3;
const LONG_TERM_DAYS = 3650;
const DAY = 86400000;

/** Which step the word is on. Old SM-2 intervals map to the nearest step. */
export function stageOf(card: Pick<SrsState, 'interval_days'>): Stage {
  const days = card.interval_days;
  if (days >= 365) return 3;
  if (days > 7) return 2;
  if (days > 3) return 1;
  return 0;
}

function endOfDay(time: number) {
  const date = new Date(time);
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function startOfDay(time: number) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** When the word's next check is (ms), or Infinity once it is in long-term memory. */
export function dueTime(card: SrsState & { created_at?: string }) {
  if (stageOf(card) === LONG_TERM) return Infinity;
  if (!card.last_reviewed_at && card.created_at) return new Date(card.created_at).getTime() + STEPS[0] * DAY;
  return new Date(card.due_at).getTime();
}

/** Due today (any time today counts) or overdue. */
export function isDue(card: SrsState & { created_at?: string }, now = Date.now()) {
  return dueTime(card) <= endOfDay(now);
}

/** Calendar days until the next check: 0 today (or overdue), 1 tomorrow… null in long-term memory. */
export function daysUntil(card: SrsState & { created_at?: string }, now = Date.now()) {
  const due = dueTime(card);
  if (!Number.isFinite(due)) return null;
  return Math.max(0, Math.round((startOfDay(due) - startOfDay(now)) / DAY));
}

/** What an answer does: the stage the word lands on and how many days until it comes back. */
export function outcome(card: SrsState, grade: Grade): { stage: Stage; days: number | null } {
  const stage = stageOf(card);
  if (grade === 1) return { stage: 0, days: STEPS[0] };
  if (grade === 2) return { stage, days: 1 };
  const next = Math.min(3, stage + 1) as Stage;
  return { stage: next, days: next === LONG_TERM ? null : STEPS[next] };
}

/** The card after this answer. */
export function schedule(card: SrsState, grade: Grade, now = new Date()): SrsState {
  const { stage, days } = outcome(card, grade);
  const wait = stage === LONG_TERM ? LONG_TERM_DAYS : STEPS[stage];
  return {
    ease: card.ease,
    interval_days: wait,
    reps: stage as number,
    lapses: grade === 1 && card.last_reviewed_at ? card.lapses + 1 : card.lapses,
    due_at: new Date(now.getTime() + (days ?? LONG_TERM_DAYS) * DAY).toISOString(),
    last_reviewed_at: now.toISOString(),
  };
}

export function cardStatus(card: SrsState): CardStatus {
  if (stageOf(card) === LONG_TERM) return 'mastered';
  if (!card.last_reviewed_at) return 'new';
  return 'learning';
}

/** Words on each stage, and how many are due today. */
export function ladderCounts(cards: Array<SrsState & { created_at?: string }>, now = Date.now()) {
  const stages = [0, 0, 0, 0];
  const dueByStage = [0, 0, 0, 0];
  let due = 0;
  for (const card of cards) {
    const stage = stageOf(card);
    stages[stage] += 1;
    if (isDue(card, now)) {
      due += 1;
      dueByStage[stage] += 1;
    }
  }
  return { stages, dueByStage, due };
}

/** Words coming back on each of the next `days` days (index 0 = today, overdue included). */
export function forecast(cards: Array<SrsState & { created_at?: string }>, days = 7, now = Date.now()) {
  const out = Array.from({ length: days }, () => 0);
  for (const card of cards) {
    const day = daysUntil(card, now);
    if (day !== null && day < days) out[day] += 1;
  }
  return out;
}
