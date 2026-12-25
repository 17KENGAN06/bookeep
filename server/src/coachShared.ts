import { getAdminClient } from './supabaseAdmin.js';

// Mistake types the AI coach counts. A fixed list, so the dashboard can add them up over time.
export const CATEGORIES = {
  en: ['tenses', 'articles', 'prepositions', 'word_order', 'agreement', 'irregular_verbs', 'plurals', 'pronouns', 'questions', 'vocabulary', 'spelling'],
  fi: ['cases', 'verb_forms', 'consonant_gradation', 'word_order', 'possessive', 'plurals', 'negation', 'questions', 'vocabulary', 'spelling'],
} as const;

export type CoachLanguage = keyof typeof CATEGORIES;

/** What each type means, for the model. */
export const CATEGORY_HINT: Record<string, string> = {
  tenses: 'verb tense (past/present/future, perfect, continuous)',
  articles: 'a / an / the, or a missing article',
  prepositions: 'prepositions (in, on, at, to, for...)',
  word_order: 'word order',
  agreement: 'subject–verb agreement (he go → he goes)',
  irregular_verbs: 'irregular verb forms (buyed → bought)',
  plurals: 'singular / plural forms',
  pronouns: 'pronouns (he/him, who/which...)',
  questions: 'question or negative structure (do/does, inversion)',
  vocabulary: 'wrong word or unnatural word choice',
  spelling: 'spelling',
  cases: 'noun cases (partitive, genitive, local cases...)',
  verb_forms: 'verb conjugation and forms',
  consonant_gradation: 'consonant gradation (kk/k, pp/p, t/d...)',
  possessive: 'possessive suffixes (-ni, -si...)',
  negation: 'negative verb (en, et, ei...)',
};

export function isCategory(language: CoachLanguage, value: unknown): value is string {
  return typeof value === 'string' && (CATEGORIES[language] as readonly string[]).includes(value);
}

export type LogExample = { c: string; wrong: string; right: string };

/** One practice turn into the learner's log. Never blocks or fails the request. */
export function logPractice(row: {
  userId: string;
  language: CoachLanguage;
  source: 'chat' | 'call' | 'drill' | 'test';
  categories?: string[];
  examples?: LogExample[];
  correct?: number;
  total?: number;
  focus?: string;
}) {
  const supabase = getAdminClient();
  if (!supabase) return;
  void supabase
    .from('practice_log')
    .insert({
      user_id: row.userId,
      language: row.language,
      source: row.source,
      categories: row.categories ?? [],
      examples: (row.examples ?? []).slice(0, 3),
      correct: row.correct ?? null,
      total: row.total ?? null,
      focus: row.focus ?? null,
    })
    .then(({ error }) => {
      // Before migration 015 the table is missing: the practice itself still works.
      if (error) console.warn('Practice log failed', error.message);
    });
}

// The learner's top weak spots, so conversations can steer toward them. Cached for 10 minutes.
const focusCache = new Map<string, { at: number; focus: string[] }>();

export async function weakSpots(userId: string, language: CoachLanguage): Promise<string[]> {
  const key = `${userId}:${language}`;
  const cached = focusCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.focus;
  let focus: string[] = [];
  const supabase = getAdminClient();
  if (supabase) {
    const { data } = await supabase
      .from('practice_profile')
      .select('focus')
      .eq('user_id', userId)
      .eq('language', language)
      .maybeSingle();
    const list = Array.isArray(data?.focus) ? (data.focus as { category?: unknown }[]) : [];
    focus = list.map((item) => item.category).filter((value): value is string => isCategory(language, value)).slice(0, 2);
    // No profile yet: use the most frequent types from the recent log.
    if (!focus.length) {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data: rows } = await supabase
        .from('practice_log')
        .select('categories')
        .eq('user_id', userId)
        .eq('language', language)
        .gte('created_at', since)
        .limit(300);
      const counts = new Map<string, number>();
      for (const row of rows ?? []) for (const c of (row.categories as string[]) ?? []) counts.set(c, (counts.get(c) ?? 0) + 1);
      focus = [...counts.entries()]
        .filter(([c, n]) => n >= 3 && isCategory(language, c))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([c]) => c);
    }
  }
  if (focusCache.size > 5000) focusCache.clear();
  focusCache.set(key, { at: Date.now(), focus });
  return focus;
}

export function forgetWeakSpots(userId: string, language: CoachLanguage) {
  focusCache.delete(`${userId}:${language}`);
}
