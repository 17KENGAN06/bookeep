import { env, isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient } from '@/services/supabase';
import type { BookLanguage, UiLanguage } from '@/types/book';

export type PracticeLevel = 'A1' | 'A2' | 'B1';

export const PRACTICE_LEVELS: PracticeLevel[] = ['A1', 'A2', 'B1'];

/** Ready-made topics; "free" = no topic, "book" = a book from the catalog. */
export const PRACTICE_TOPICS = [
  'daily',
  'travel',
  'food',
  'work',
  'hobbies',
  'films',
  'shopping',
  'health',
  'city',
  'interview',
  'curveball',
  'advice',
  'stories',
  'debate',
  'goals',
  'whatif',
  'psychology',
  'ideas',
] as const;

export type PracticeTopic = (typeof PRACTICE_TOPICS)[number] | 'free' | 'book';

export type PracticeMistake = { wrong: string; right: string; why: string };

export type PracticePhrase = { phrase: string; meaning: string };

export type PracticeCorrection = {
  ok: boolean;
  corrected: string;
  /** The whole message said one level up (B1 learner -> B2 wording). */
  natural: string;
  /** Useful expressions one level up (missing in chats saved before they existed). */
  phrases?: PracticePhrase[];
  mistakes: PracticeMistake[];
  /** Capitals, full stops and similar small things, in one line. */
  minor?: string;
  note: string;
};

/** Suggestions are written one step above the learner's level. */
export const UPPER_LEVEL: Record<PracticeLevel, string> = { A1: 'A2', A2: 'B1', B1: 'B2' };

/** Levels the "say it better" suggestions can be written at. */
export const SUGGEST_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;
export type SuggestLevel = (typeof SUGGEST_LEVELS)[number];

export type PracticeTurn = { role: 'user' | 'ai'; text: string };

export type PracticeRequest = {
  language: BookLanguage;
  ui: UiLanguage;
  level: PracticeLevel;
  /** Level of the suggestions; the server picks one above `level` when missing. */
  target?: SuggestLevel;
  topic: PracticeTopic;
  bookTitle?: string;
  bookDescription?: string;
  history: PracticeTurn[];
  /** Empty string: the AI writes the first message. */
  message: string;
  /** "voice": call mode, a short spoken reply and no correction (cheaper). */
  mode?: 'voice';
  /** Voice call: the turn as base64 WAV, so the server hears it word for word. */
  audio?: string;
  /** Voice call: "walk" = no on-screen tips, the reply itself says the better version. */
  callStyle?: 'screen' | 'walk';
  /** AI coach mini-dialog: the mistake type the talk should make the learner use. */
  focus?: string;
  /** Saved AI phrases the conversation should bring back. */
  practising?: string[];
};

export type PracticeResponse = {
  reply: string;
  /** Voice call: the learner's words said better, to reuse straight away. */
  better?: string;
  /** Voice call: the learner's words as heard from the audio, mistakes kept. */
  heard?: string;
  correction?: PracticeCorrection;
  /** A1–A2: the partner's line in the site language. */
  replyTranslation?: string;
  remaining?: number;
  /** Voice call: the key advanced phrase from "better", to keep. */
  phrase?: PracticePhrase;
  /** Saved phrases the learner just used in their message. */
  used?: string[];
};

export type PracticeErrorCode =
  | 'auth_required'
  | 'subscription_required'
  | 'rate_limited'
  | 'daily_limit'
  | 'not_configured'
  | 'too_long'
  /** The AI or our server didn't answer (the learner's internet is fine). */
  | 'busy'
  | 'failed';

export class PracticeError extends Error {
  code: PracticeErrorCode;

  constructor(code: PracticeErrorCode) {
    super(code);
    this.code = code;
  }
}

export const PRACTICE_MAX_MESSAGE = 600;

export async function sendPractice(request: PracticeRequest, signal?: AbortSignal): Promise<PracticeResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const session = await getSupabaseClient()?.auth.getSession().catch(() => null);
  const token = session?.data.session?.access_token;
  // Local preview without Supabase has no session; the server still refuses requests without one.
  if (!token && isSupabaseConfigured()) throw new PracticeError('auth_required');
  if (token) headers.Authorization = `Bearer ${token}`;

  const post = () =>
    fetch(`${env.apiUrl}/api/practice`, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal,
    });
  let response: Response;
  try {
    response = await post();
    // A dropped request or a hiccup on the server/AI side: one quiet retry before showing an error.
    if (response.status >= 500 && response.status !== 503) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      response = await post();
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    try {
      await new Promise((resolve) => setTimeout(resolve, 600));
      if (signal?.aborted) throw error;
      response = await post();
    } catch (again) {
      if (signal?.aborted) throw again;
      throw new PracticeError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'failed' : 'busy');
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    const code = body?.error;
    if (response.status === 401) throw new PracticeError('auth_required');
    if (response.status === 403) throw new PracticeError('subscription_required');
    if (response.status === 429) throw new PracticeError(code === 'daily_limit' ? 'daily_limit' : 'rate_limited');
    if (response.status === 503) throw new PracticeError('not_configured');
    if (code === 'too_long') throw new PracticeError('too_long');
    throw new PracticeError('busy');
  }

  const data = (await response.json()) as Partial<PracticeResponse>;
  if (typeof data.reply !== 'string' || !data.reply) throw new PracticeError('failed');
  return {
    reply: data.reply,
    better: typeof data.better === 'string' ? data.better : undefined,
    heard: typeof data.heard === 'string' ? data.heard : undefined,
    correction: data.correction,
    replyTranslation: typeof data.replyTranslation === 'string' && data.replyTranslation ? data.replyTranslation : undefined,
    remaining: typeof data.remaining === 'number' ? data.remaining : undefined,
    phrase: data.phrase && typeof data.phrase.phrase === 'string' && data.phrase.phrase ? data.phrase : undefined,
    used: Array.isArray(data.used) ? data.used.filter((item): item is string => typeof item === 'string') : undefined,
  };
}
