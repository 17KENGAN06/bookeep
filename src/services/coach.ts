import { env, isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient } from '@/services/supabase';
import { PracticeError } from '@/services/practice';
import type { BookLanguage, UiLanguage } from '@/types/book';

/** Mistake types the coach counts (same lists as the server). */
export const COACH_TYPES: Record<BookLanguage, string[]> = {
  en: ['tenses', 'articles', 'prepositions', 'word_order', 'agreement', 'irregular_verbs', 'plurals', 'pronouns', 'questions', 'vocabulary', 'spelling'],
  fi: ['cases', 'verb_forms', 'consonant_gradation', 'word_order', 'possessive', 'plurals', 'negation', 'questions', 'vocabulary', 'spelling'],
};

export type WeakSpot = {
  category: string;
  count: number;
  /** Share of practised turns with this mistake, in %. */
  share: number;
  trend: 'up' | 'down' | 'flat' | 'new';
  examples: { wrong: string; right: string }[];
};

export type CoachProfile = {
  summary: string | null;
  strengths: string[];
  focus: { category: string; tip: string }[];
  levelEstimate: string | null;
  testLevel: string | null;
  testAt: string | null;
  summaryAt: string | null;
};

export type CoachOverview =
  | { ready: false }
  | {
      ready: true;
      refreshed: boolean;
      weak: WeakSpot[];
      turns: number;
      week: { messages: number; calls: number; drills: number };
      drillAccuracy: number | null;
      weekStart: string;
      profile: CoachProfile | null;
    };

export type DrillItem = { kind: 'fix' | 'gap' | 'translate'; prompt: string; answer: string; accept: string[]; explain: string };

export type TestItem = { level: string; question: string; options: string[]; answer: number };

async function coachFetch<T>(path: string, init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; query?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const session = await getSupabaseClient()?.auth.getSession().catch(() => null);
  const token = session?.data.session?.access_token;
  if (!token && isSupabaseConfigured()) throw new PracticeError('auth_required');
  if (token) headers.Authorization = `Bearer ${token}`;
  const query = init.query ? `?${new URLSearchParams(init.query).toString()}` : '';
  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}/api/coach/${path}${query}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new PracticeError('failed');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (response.status === 401) throw new PracticeError('auth_required');
    if (response.status === 403) throw new PracticeError('subscription_required');
    if (response.status === 429) throw new PracticeError(body?.error === 'daily_limit' ? 'daily_limit' : 'rate_limited');
    if (response.status === 503) throw new PracticeError('not_configured');
    throw new PracticeError('failed');
  }
  return (await response.json()) as T;
}

export function getOverview(language: BookLanguage, ui: UiLanguage, refresh = false) {
  return coachFetch<CoachOverview>('overview', {
    query: { language, ui, tz: String(new Date().getTimezoneOffset()), ...(refresh ? { refresh: '1' } : {}) },
  });
}

export function getDrill(language: BookLanguage, ui: UiLanguage, level: string, category: string, examples: string[]) {
  return coachFetch<{ category: string; items: DrillItem[] }>('drill', { method: 'POST', body: { language, ui, level, category, examples } });
}

export function getTest(language: BookLanguage, ui: UiLanguage) {
  return coachFetch<{ items: TestItem[] }>('test', { method: 'POST', body: { language, ui } });
}

export function sendDrillResult(language: BookLanguage, category: string, correct: number, total: number) {
  return coachFetch<{ ok: true }>('result', { method: 'POST', body: { language, source: 'drill', category, correct, total } });
}

export function sendTestResult(language: BookLanguage, scores: Record<string, { correct: number; total: number }>) {
  return coachFetch<{ level: string }>('result', { method: 'POST', body: { language, source: 'test', scores } });
}

/** Lenient answer check: case, punctuation, extra spaces and curly apostrophes don't matter. */
export function sameAnswer(given: string, expected: string) {
  const norm = (text: string) =>
    text
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return norm(given) === norm(expected);
}

/** Weekly goals, kept in this browser. */
export type WeekGoals = { calls: number; drills: number; messages: number };
const GOALS_KEY = 'bookeep_coach_goals';
export const DEFAULT_GOALS: WeekGoals = { calls: 3, drills: 2, messages: 30 };

export function readGoals(): WeekGoals {
  try {
    const raw = JSON.parse(localStorage.getItem(GOALS_KEY) ?? 'null') as Partial<WeekGoals> | null;
    return { ...DEFAULT_GOALS, ...(raw ?? {}) };
  } catch {
    return DEFAULT_GOALS;
  }
}

export function saveGoals(goals: WeekGoals) {
  try {
    localStorage.setItem(GOALS_KEY, JSON.stringify(goals));
  } catch {
    /* private mode */
  }
}

/** The coach's language and the learner's level come from the practice setup. */
export function readPracticeSetup(): { language: BookLanguage; level: string } {
  try {
    const raw = JSON.parse(localStorage.getItem('bookeep_practice_setup') ?? 'null') as { language?: string; level?: string } | null;
    return { language: raw?.language === 'fi' ? 'fi' : 'en', level: raw?.level ?? 'A2' };
  } catch {
    return { language: 'en', level: 'A2' };
  }
}

export function savePracticeLanguage(language: BookLanguage) {
  try {
    const raw = JSON.parse(localStorage.getItem('bookeep_practice_setup') ?? 'null') as Record<string, unknown> | null;
    localStorage.setItem('bookeep_practice_setup', JSON.stringify({ level: 'A2', topic: 'free', bookSlug: null, ...(raw ?? {}), language }));
  } catch {
    /* ignore */
  }
}

// Translations stay in this browser too, so a second tap on the same line needs no request.
const TRANSLATE_KEY = 'bookeep_coach_tr';
const memory = new Map<string, string>();

function readTranslations(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TRANSLATE_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function cachedTranslation(text: string, language: BookLanguage, ui: UiLanguage) {
  const key = `${language}:${ui}:${text}`;
  return memory.get(key) ?? readTranslations()[key] ?? null;
}

export async function translateText(text: string, language: BookLanguage, ui: UiLanguage) {
  const key = `${language}:${ui}:${text}`;
  const known = cachedTranslation(text, language, ui);
  if (known) return known;
  const { translation } = await coachFetch<{ translation: string }>('translate', { method: 'POST', body: { text, language, ui } });
  memory.set(key, translation);
  try {
    const all = readTranslations();
    const keys = Object.keys(all);
    // Keep the newest 300.
    for (const old of keys.slice(0, Math.max(0, keys.length - 299))) delete all[old];
    all[key] = translation;
    localStorage.setItem(TRANSLATE_KEY, JSON.stringify(all));
  } catch {
    /* storage full: memory cache only */
  }
  return translation;
}

export type PracticeReport = {
  id: string;
  language: BookLanguage;
  source: 'chat' | 'call';
  title: string;
  turns: number;
  created_at: string;
  report: {
    summary: string;
    level: string | null;
    didWell: string[];
    workOn: { point: string; wrong: string; right: string; category: string }[];
    phrases: { phrase: string; meaning: string }[];
    nextStep: string;
  };
};

export function createReport(
  language: BookLanguage,
  ui: UiLanguage,
  level: string,
  source: 'chat' | 'call',
  transcript: { role: 'user' | 'ai'; text: string }[],
) {
  return coachFetch<{ report: PracticeReport; saved: boolean }>('report', { method: 'POST', body: { language, ui, level, source, transcript } });
}

export function listReports(language: BookLanguage) {
  return coachFetch<{ ready: boolean; reports: PracticeReport[] }>('reports', { query: { language } });
}

export function deleteReport(id: string) {
  return coachFetch<{ ok: true }>(`reports/${id}`, { method: 'DELETE' });
}
