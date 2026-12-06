import type { CardStatus, SrsState } from '@/types/vocab';

/** 1 again, 2 hard, 3 good, 4 easy. */
export type Grade = 1 | 2 | 3 | 4;

const MINUTE = 1 / (24 * 60);
const MIN_EASE = 1.3;
const MAX_EASE = 3;
/** Interval (days) from which a word counts as learned. */
export const MASTERED_DAYS = 21;

function clampEase(value: number) {
  return Math.min(MAX_EASE, Math.max(MIN_EASE, value));
}

/** Next interval in days for a grade, without changing anything. */
export function nextInterval(card: SrsState, grade: Grade): number {
  const prev = card.interval_days;
  if (grade === 1) return 10 * MINUTE;
  if (card.reps === 0 || prev < 1) {
    if (grade === 2) return 0.5;
    if (grade === 3) return 1;
    return 4;
  }
  const ease = card.ease;
  if (grade === 2) return Math.max(prev + 0.5, prev * 1.2);
  if (grade === 3) return Math.max(prev + 1, prev * ease);
  return Math.max(prev + 2, prev * ease * 1.3);
}

/** SM-2 style schedule: what the card looks like after this answer. */
export function schedule(card: SrsState, grade: Grade, now = new Date()): SrsState {
  const interval = nextInterval(card, grade);
  const easeDelta = grade === 1 ? -0.2 : grade === 2 ? -0.15 : grade === 4 ? 0.15 : 0;
  return {
    ease: clampEase(card.ease + easeDelta),
    interval_days: Math.round(interval * 10000) / 10000,
    reps: grade === 1 ? 0 : card.reps + 1,
    lapses: grade === 1 && card.reps > 0 ? card.lapses + 1 : card.lapses,
    due_at: new Date(now.getTime() + interval * 86400000).toISOString(),
    last_reviewed_at: now.toISOString(),
  };
}

export function cardStatus(card: SrsState): CardStatus {
  if (!card.last_reviewed_at) return 'new';
  if (card.interval_days >= MASTERED_DAYS) return 'mastered';
  return 'learning';
}

export function isDue(card: SrsState, now = Date.now()) {
  return new Date(card.due_at).getTime() <= now;
}

/** Short label for an interval: 10 min, 12 h, 3 d, 2 mo. Units are localized by the caller. */
export function intervalParts(days: number): { value: number; unit: 'min' | 'hour' | 'day' | 'month' | 'year' } {
  if (days < 1 / 24) return { value: Math.max(1, Math.round(days * 24 * 60)), unit: 'min' };
  if (days < 1) return { value: Math.round(days * 24), unit: 'hour' };
  if (days < 30) return { value: Math.round(days), unit: 'day' };
  if (days < 365) return { value: Math.round(days / 30), unit: 'month' };
  return { value: Math.round((days / 365) * 10) / 10, unit: 'year' };
}
