import { env, isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient } from '@/services/supabase';
import type { PlanSentence } from '@/types/vocab';

/** One translated word of a month plan. */
export type TranslatedWord = { term: string; definition: string; example: string };

export type PlanTranslateErrorCode = 'auth_required' | 'subscription_required' | 'rate_limited' | 'daily_limit' | 'not_configured' | 'failed';

export class PlanTranslateError extends Error {
  code: PlanTranslateErrorCode;

  constructor(code: PlanTranslateErrorCode) {
    super(code);
    this.code = code;
  }
}

/** Words per request: small enough for one quick answer from the model. */
const CHUNK = 40;
const SENTENCE_CHUNK = 15;

async function call(path: string, payload: unknown): Promise<unknown> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const session = await getSupabaseClient()?.auth.getSession().catch(() => null);
  const token = session?.data.session?.access_token;
  if (!token && isSupabaseConfigured()) throw new PlanTranslateError('auth_required');
  if (token) headers.Authorization = `Bearer ${token}`;

  const send = () => fetch(`${env.apiUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(payload) });
  let response: Response;
  try {
    response = await send();
    if (response.status >= 500 && response.status !== 503) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      response = await send();
    }
  } catch {
    throw new PlanTranslateError('failed');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (response.status === 401) throw new PlanTranslateError('auth_required');
    if (response.status === 403) throw new PlanTranslateError('subscription_required');
    if (response.status === 429) throw new PlanTranslateError(body?.error === 'daily_limit' ? 'daily_limit' : 'rate_limited');
    if (response.status === 503) throw new PlanTranslateError('not_configured');
    throw new PlanTranslateError('failed');
  }
  return response.json().catch(() => null);
}

async function post(words: string[], language: string, ui: string): Promise<TranslatedWord[]> {
  const data = (await call('/api/vocab/translate', { words, language, ui })) as { items?: Partial<TranslatedWord>[] } | null;
  const items = Array.isArray(data?.items) ? data.items : [];
  // Same order as sent; a word the model skipped keeps an empty translation (editable later).
  return words.map((term, i) => ({
    term,
    definition: typeof items[i]?.definition === 'string' ? items[i].definition!.trim().slice(0, 300) : '',
    example: typeof items[i]?.example === 'string' ? items[i].example!.trim().slice(0, 300) : '',
  }));
}

/** Translates a pasted word list into the site language, a chunk at a time. */
export async function translateWords(
  words: string[],
  language: 'en' | 'fi',
  ui: string,
  onProgress?: (done: number) => void,
): Promise<TranslatedWord[]> {
  const out: TranslatedWord[] = [];
  for (let i = 0; i < words.length; i += CHUNK) {
    out.push(...(await post(words.slice(i, i + CHUNK), language, ui)));
    onProgress?.(out.length);
  }
  return out;
}

/** Three practice sentences per word (same order as given; empty when the AI had none). */
export async function fetchSentences(
  words: { term: string; definition: string }[],
  language: 'en' | 'fi',
  ui: string,
): Promise<PlanSentence[][]> {
  const out: PlanSentence[][] = [];
  for (let i = 0; i < words.length; i += SENTENCE_CHUNK) {
    const part = words.slice(i, i + SENTENCE_CHUNK);
    const data = (await call('/api/vocab/sentences', { words: part, language, ui })) as { items?: { sentences?: PlanSentence[] }[] } | null;
    const items = Array.isArray(data?.items) ? data.items : [];
    part.forEach((_, j) => {
      const list = Array.isArray(items[j]?.sentences) ? items[j].sentences! : [];
      out.push(list.filter((row) => row && typeof row.text === 'string' && typeof row.form === 'string' && row.text.includes(row.form)));
    });
  }
  return out;
}
