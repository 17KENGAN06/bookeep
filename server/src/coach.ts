import { ApiError, ThinkingLevel } from '@google/genai';
import type { Request, Response } from 'express';
import { userFromRequest, getAdminClient } from './supabaseAdmin.js';
import { CATEGORIES, CATEGORY_HINT, forgetWeakSpots, isCategory, logPractice, type CoachLanguage } from './coachShared.js';
import { DAILY_LIMIT, LANGUAGE_NAME, MODEL, TARGETS, allow, getClient, isAdmin, recordTokens, subscribed, takeQuota, type Target } from './practice.js';

// AI coach: weak-spot profile, drills and a level test. Subscribers only, like the practice chat.
// Model calls are few and small: one profile summary a week, one drill or test per click.

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;
type Cefr = (typeof LEVELS)[number];
const DAY = 86_400_000;

type Ctx = { userId: string; language: CoachLanguage; ui: Target; quotaKey: string; admin: boolean };

async function context(req: Request, res: Response, source: Record<string, unknown>): Promise<Ctx | null> {
  const user = await userFromRequest(req).catch(() => null);
  if (!user) {
    res.status(401).json({ error: 'auth_required' });
    return null;
  }
  if (!(await subscribed(user.id))) {
    res.status(403).json({ error: 'subscription_required' });
    return null;
  }
  const language: CoachLanguage = source.language === 'fi' ? 'fi' : 'en';
  const ui: Target = TARGETS.includes(source.ui as Target) ? (source.ui as Target) : 'en';
  return { userId: user.id, language, ui, quotaKey: `practice:u:${user.id}`, admin: await isAdmin(user.id) };
}

/** Rate limits shared with the practice chat; false = answered with an error. */
async function spend(ctx: Ctx, res: Response) {
  if (ctx.admin) return true;
  if (!allow(ctx.quotaKey)) {
    res.status(429).json({ error: 'rate_limited' });
    return false;
  }
  if ((await takeQuota(ctx.quotaKey)) === -1) {
    res.status(429).json({ error: 'daily_limit', limit: DAILY_LIMIT });
    return false;
  }
  return true;
}

async function askJson(ctx: Ctx, system: string, prompt: string, schema: object, maxOutputTokens: number) {
  const ai = getClient();
  if (!ai) throw Object.assign(new Error('not_configured'), { code: 503 });
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: prompt,
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      maxOutputTokens,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  const usage = response.usageMetadata;
  if (usage) recordTokens(ctx.quotaKey, usage.promptTokenCount ?? 0, (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0));
  return JSON.parse(response.text ?? '') as Record<string, unknown>;
}

function fail(res: Response, error: unknown) {
  const code = (error as { code?: number }).code;
  if (code === 503) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (error instanceof ApiError && error.status === 429) {
    res.status(429).json({ error: 'rate_limited' });
    return;
  }
  console.error('Coach request failed', error instanceof ApiError ? `${error.status} ${error.message}` : error);
  res.status(502).json({ error: 'upstream' });
}

function str(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

type LogRow = {
  source: string;
  categories: string[] | null;
  examples: { c: string; wrong: string; right: string }[] | null;
  correct: number | null;
  total: number | null;
  focus: string | null;
  created_at: string;
};

type Profile = {
  summary: string | null;
  summary_lang: string | null;
  strengths: string[] | null;
  focus: { category: string; tip: string }[] | null;
  level_estimate: string | null;
  test_level: string | null;
  test_at: string | null;
  summary_at: string | null;
};

/** Start of this week (Monday 00:00) in the learner's time zone, as a UTC time. */
function weekStart(tzOffsetMinutes: number) {
  const local = new Date(Date.now() - tzOffsetMinutes * 60_000);
  const day = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day);
  return monday + tzOffsetMinutes * 60_000;
}

function aggregate(rows: LogRow[], language: CoachLanguage, tz: number) {
  const now = Date.now();
  const recentFrom = now - 14 * DAY;
  const counts = new Map<string, { count: number; recent: number; older: number; examples: { wrong: string; right: string }[] }>();
  const turns = rows.filter((row) => row.source === 'chat' || row.source === 'call').length;
  for (const row of rows) {
    if (row.source !== 'chat' && row.source !== 'call') continue;
    const at = Date.parse(row.created_at);
    for (const c of row.categories ?? []) {
      if (!isCategory(language, c)) continue;
      const entry = counts.get(c) ?? { count: 0, recent: 0, older: 0, examples: [] };
      entry.count += 1;
      if (at >= recentFrom) entry.recent += 1;
      else entry.older += 1;
      for (const ex of row.examples ?? []) if (ex.c === c && entry.examples.length < 2) entry.examples.push({ wrong: ex.wrong, right: ex.right });
      counts.set(c, entry);
    }
  }
  // Trend: share of turns with this mistake in the last 14 days against the 16 days before.
  const recentTurns = rows.filter((row) => (row.source === 'chat' || row.source === 'call') && Date.parse(row.created_at) >= recentFrom).length;
  const olderTurns = turns - recentTurns;
  const weak = [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([category, e]) => {
      const nowRate = recentTurns ? e.recent / recentTurns : 0;
      const before = olderTurns ? e.older / olderTurns : null;
      const trend = before === null || recentTurns < 5 ? 'new' : nowRate < before * 0.8 ? 'down' : nowRate > before * 1.2 ? 'up' : 'flat';
      return { category, count: e.count, share: turns ? Math.round((e.count / turns) * 100) : 0, trend, examples: e.examples };
    });

  // This week's plan progress: messages, calls (turns more than 10 minutes apart start a new call), drills.
  const from = weekStart(tz);
  const week = { messages: 0, calls: 0, drills: 0 };
  let lastCall = 0;
  const callTimes = rows
    .filter((row) => row.source === 'call' && Date.parse(row.created_at) >= from)
    .map((row) => Date.parse(row.created_at))
    .sort((a, b) => a - b);
  for (const at of callTimes) {
    if (at - lastCall > 10 * 60_000) week.calls += 1;
    lastCall = at;
  }
  for (const row of rows) {
    if (Date.parse(row.created_at) < from) continue;
    if (row.source === 'chat') week.messages += 1;
    if (row.source === 'drill') week.drills += 1;
  }
  const drills = rows.filter((row) => row.source === 'drill');
  const drillAccuracy = drills.length
    ? Math.round((drills.reduce((sum, row) => sum + (row.correct ?? 0), 0) / Math.max(1, drills.reduce((sum, row) => sum + (row.total ?? 0), 0))) * 100)
    : null;
  return { weak, turns, week, drillAccuracy, weekStart: new Date(from).toISOString() };
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    focus: {
      type: 'array',
      items: { type: 'object', properties: { category: { type: 'string' }, tip: { type: 'string' } }, required: ['category', 'tip'] },
    },
    level: { type: 'string' },
  },
  required: ['summary', 'strengths', 'focus', 'level'],
};

async function writeSummary(ctx: Ctx, stats: ReturnType<typeof aggregate>, rows: LogRow[], testLevel: string | null) {
  const learning = LANGUAGE_NAME[ctx.language];
  const site = LANGUAGE_NAME[ctx.ui];
  const examples = rows
    .flatMap((row) => row.examples ?? [])
    .slice(0, 12)
    .map((ex) => `${ex.c}: "${ex.wrong}" → "${ex.right}"`)
    .join('\n');
  const system = [
    `You are a kind ${learning} teacher writing a short profile of a learner from their practice log.`,
    `Write in ${site}. Plain text, no markdown, no grammar jargon a beginner would not know.`,
    '"summary": 2–3 sentences: how they are doing, the main pattern in their mistakes, one encouraging point.',
    '"strengths": 2 short things they do well (under 8 words each).',
    `"focus": up to 3 weak types to work on now, most important first; "category" exactly one of: ${CATEGORIES[ctx.language].join(', ')}; "tip": one practical tip, under 15 words.`,
    '"level": your CEFR estimate (A1, A2, B1, B2 or C1) from the examples.',
  ].join('\n');
  const prompt = [
    `Turns practised in 30 days: ${stats.turns}.`,
    `Mistake types (count, share of turns): ${stats.weak.map((w) => `${w.category} ${w.count} (${w.share}%)`).join(', ') || 'none'}.`,
    stats.drillAccuracy !== null ? `Drill accuracy: ${stats.drillAccuracy}%.` : '',
    testLevel ? `Last level test: ${testLevel}.` : '',
    'Examples:',
    examples || '(none)',
  ].join('\n');
  const data = await askJson(ctx, system, prompt, SUMMARY_SCHEMA, 1024);
  const focus = (Array.isArray(data.focus) ? data.focus : [])
    .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>) : {}))
    .filter((item) => isCategory(ctx.language, item.category))
    .slice(0, 3)
    .map((item) => ({ category: item.category as string, tip: str(item.tip, 200) }));
  const level = LEVELS.includes(data.level as Cefr) ? (data.level as string) : null;
  return {
    summary: str(data.summary, 800),
    summary_lang: ctx.ui,
    strengths: (Array.isArray(data.strengths) ? data.strengths : []).map((s) => str(s, 120)).filter(Boolean).slice(0, 3),
    focus,
    level_estimate: level,
    summary_at: new Date().toISOString(),
  };
}

/**
 * GET /api/coach/overview?language=en&ui=ru&tz=-120[&refresh=1]
 * Weak spots with trend, this week's plan progress and the profile; the text profile is
 * rewritten when it is a week old (or on request, at most once a day).
 */
export async function overviewHandler(req: Request, res: Response) {
  const ctx = await context(req, res, req.query as Record<string, unknown>);
  if (!ctx) return;
  const supabase = getAdminClient();
  if (!supabase) {
    res.json({ ready: false });
    return;
  }
  const tz = Math.max(-840, Math.min(840, Number(req.query.tz) || 0));
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [logResult, profileResult] = await Promise.all([
    supabase
      .from('practice_log')
      .select('source, categories, examples, correct, total, focus, created_at')
      .eq('user_id', ctx.userId)
      .eq('language', ctx.language)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1500),
    supabase.from('practice_profile').select('*').eq('user_id', ctx.userId).eq('language', ctx.language).maybeSingle(),
  ]);
  if (logResult.error) {
    // Migration 015 not run yet.
    res.json({ ready: false });
    return;
  }
  const rows = (logResult.data ?? []) as LogRow[];
  let profile = (profileResult.data ?? null) as Profile | null;
  const stats = aggregate(rows, ctx.language, tz);

  const age = profile?.summary_at ? Date.now() - Date.parse(profile.summary_at) : Infinity;
  const wanted = req.query.refresh === '1' ? ctx.admin || age > DAY : age > 7 * DAY || (profile?.summary_lang && profile.summary_lang !== ctx.ui && age > DAY);
  let refreshed = false;
  if (wanted && stats.turns >= 8 && getClient() && (await spend(ctx, res))) {
    try {
      const fresh = await writeSummary(ctx, stats, rows, profile?.test_level ?? null);
      const { error } = await supabase
        .from('practice_profile')
        .upsert({ user_id: ctx.userId, language: ctx.language, ...fresh, updated_at: new Date().toISOString() });
      if (error) console.warn('Coach profile save failed', error.message);
      profile = { ...(profile ?? ({} as Profile)), ...fresh };
      forgetWeakSpots(ctx.userId, ctx.language);
      refreshed = true;
    } catch (error) {
      console.warn('Coach summary failed', error);
    }
  }
  if (res.headersSent) return;
  res.json({
    ready: true,
    refreshed,
    ...stats,
    profile: profile
      ? {
          summary: profile.summary,
          strengths: profile.strengths ?? [],
          focus: profile.focus ?? [],
          levelEstimate: profile.level_estimate,
          testLevel: profile.test_level,
          testAt: profile.test_at,
          summaryAt: profile.summary_at,
        }
      : null,
  });
}

const DRILL_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['fix', 'gap', 'translate'] },
          prompt: { type: 'string' },
          answer: { type: 'string' },
          accept: { type: 'array', items: { type: 'string' } },
          explain: { type: 'string' },
        },
        required: ['kind', 'prompt', 'answer', 'accept', 'explain'],
      },
    },
  },
  required: ['items'],
};

/** POST /api/coach/drill {language, ui, level, category} → 8 short exercises on one weak spot. */
export async function drillHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  const category = isCategory(ctx.language, body.category) ? body.category : '';
  if (!category) {
    res.status(400).json({ error: 'category' });
    return;
  }
  const level = LEVELS.includes(body.level as Cefr) ? (body.level as Cefr) : 'A2';
  const examples = (Array.isArray(body.examples) ? body.examples : [])
    .slice(0, 3)
    .map((ex) => str(ex, 160))
    .filter(Boolean);
  if (!getClient()) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (!(await spend(ctx, res))) return;
  const learning = LANGUAGE_NAME[ctx.language];
  const site = LANGUAGE_NAME[ctx.ui];
  const system = [
    `You write short ${learning} grammar exercises for a ${level} learner. Focus: ${CATEGORY_HINT[category]}.`,
    'Return 8 items: 3 "fix", 3 "gap", 2 "translate", mixed order, everyday topics, short sentences (under 14 words).',
    `- "fix": "prompt" = a ${learning} sentence with exactly one mistake of this type; "answer" = the corrected sentence.`,
    `- "gap": "prompt" = a ${learning} sentence with one gap written as ___ (the base word may follow in brackets); "answer" = only the missing word(s).`,
    `- "translate": "prompt" = a short sentence in ${site}; "answer" = its natural ${learning} translation that needs this grammar.`,
    '"accept": other fully correct answers (0–3), same form as "answer". ',
    `"explain": why, in ${site}, under 14 words, friendly, no jargon.`,
    'Plain text, no markdown.',
  ].join('\n');
  const prompt = examples.length ? `The learner's own mistakes, for inspiration:\n${examples.join('\n')}` : 'Make the exercises.';
  try {
    const data = await askJson(ctx, system, prompt, DRILL_SCHEMA, 2048);
    const items = (Array.isArray(data.items) ? data.items : [])
      .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>) : {}))
      .map((item) => ({
        kind: item.kind === 'gap' || item.kind === 'translate' ? item.kind : 'fix',
        prompt: str(item.prompt, 300),
        answer: str(item.answer, 300),
        accept: (Array.isArray(item.accept) ? item.accept : []).map((a) => str(a, 300)).filter(Boolean).slice(0, 4),
        explain: str(item.explain, 240),
      }))
      .filter((item) => item.prompt && item.answer)
      .slice(0, 10);
    if (!items.length) {
      res.status(502).json({ error: 'empty' });
      return;
    }
    res.json({ category, items });
  } catch (error) {
    fail(res, error);
  }
}

const TEST_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          level: { type: 'string', enum: [...LEVELS] },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          answer: { type: 'integer' },
        },
        required: ['level', 'question', 'options', 'answer'],
      },
    },
  },
  required: ['items'],
};

/** POST /api/coach/test {language, ui} → 15 multiple-choice questions, 3 per level A1–C1. */
export async function testHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  if (!getClient()) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (!(await spend(ctx, res))) return;
  const learning = LANGUAGE_NAME[ctx.language];
  const system = [
    `You write a short ${learning} placement test: 15 multiple-choice questions, exactly 3 for each CEFR level A1, A2, B1, B2, C1, in that order.`,
    'Mix grammar and vocabulary. Each "question" is one sentence with a gap written as ___ ; 4 short "options"; "answer" = index (0–3) of the only correct option.',
    'Distractors must be clearly wrong for a native speaker. Plain text, no markdown, no instructions inside the question.',
  ].join('\n');
  try {
    const data = await askJson(ctx, system, `Write the test. Seed: ${Math.random().toString(36).slice(2, 8)}`, TEST_SCHEMA, 3072);
    const items = (Array.isArray(data.items) ? data.items : [])
      .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>) : {}))
      .map((item) => ({
        level: LEVELS.includes(item.level as Cefr) ? (item.level as Cefr) : 'B1',
        question: str(item.question, 300),
        options: (Array.isArray(item.options) ? item.options : []).map((o) => str(o, 120)).slice(0, 4),
        answer: Number(item.answer),
      }))
      .filter((item) => item.question && item.options.length === 4 && item.answer >= 0 && item.answer <= 3);
    if (items.length < 10) {
      res.status(502).json({ error: 'empty' });
      return;
    }
    res.json({ items });
  } catch (error) {
    fail(res, error);
  }
}

/** The highest level where the learner got at least 60%, with every level below also passed. */
function levelFromScores(scores: Record<string, { correct: number; total: number }>) {
  let result = 'A1';
  for (const level of LEVELS) {
    const s = scores[level];
    if (!s || !s.total || s.correct / s.total < 0.6) break;
    result = level;
  }
  return result;
}

/**
 * POST /api/coach/result
 * {language, source:'drill', category, correct, total} or {language, source:'test', scores:{A1:{correct,total},…}}
 */
export async function resultHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  const clamp = (value: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
  if (body.source === 'test') {
    const raw = (body.scores && typeof body.scores === 'object' ? body.scores : {}) as Record<string, Record<string, unknown>>;
    const scores: Record<string, { correct: number; total: number }> = {};
    let correct = 0;
    let total = 0;
    for (const level of LEVELS) {
      const t = clamp(raw[level]?.total, 10);
      const c = Math.min(t, clamp(raw[level]?.correct, 10));
      scores[level] = { correct: c, total: t };
      correct += c;
      total += t;
    }
    const level = levelFromScores(scores);
    logPractice({ userId: ctx.userId, language: ctx.language, source: 'test', correct, total, focus: level });
    const supabase = getAdminClient();
    if (supabase) {
      const at = new Date().toISOString();
      const { error } = await supabase
        .from('practice_profile')
        .upsert({ user_id: ctx.userId, language: ctx.language, test_level: level, test_at: at, updated_at: at });
      if (error) console.warn('Coach test save failed', error.message);
    }
    res.json({ level });
    return;
  }
  const category = isCategory(ctx.language, body.category) ? body.category : '';
  const total = clamp(body.total, 20);
  if (!category || !total) {
    res.status(400).json({ error: 'bad_result' });
    return;
  }
  logPractice({
    userId: ctx.userId,
    language: ctx.language,
    source: 'drill',
    focus: category,
    correct: Math.min(total, clamp(body.correct, 20)),
    total,
  });
  res.json({ ok: true });
}

// Translations of chat lines, tips and drill sentences into the site language. Same text, same
// answer: kept in memory so a repeated tap (or another learner) costs nothing.
const translations = new Map<string, string>();

/** POST /api/coach/translate {text, language, ui} → {translation} */
export async function translateHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  const text = str(body.text, 600);
  if (!text) {
    res.status(400).json({ error: 'empty' });
    return;
  }
  const key = `${ctx.language}:${ctx.ui}:${text}`;
  const cached = translations.get(key);
  if (cached) {
    res.json({ translation: cached, cached: true });
    return;
  }
  const ai = getClient();
  if (!ai) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (!ctx.admin && !allow(ctx.quotaKey)) {
    res.status(429).json({ error: 'rate_limited' });
    return;
  }
  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: text,
      config: {
        systemInstruction: `Translate the ${LANGUAGE_NAME[ctx.language]} text into natural ${LANGUAGE_NAME[ctx.ui]}. Reply with the translation only: no quotes, notes or explanations. Keep a ___ gap as ___.`,
        maxOutputTokens: 400,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    }).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 400) {
        return ai.models.generateContent({
          model: MODEL,
          contents: text,
          config: {
            systemInstruction: `Translate the ${LANGUAGE_NAME[ctx.language]} text into natural ${LANGUAGE_NAME[ctx.ui]}. Reply with the translation only.`,
            maxOutputTokens: 400,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      }
      throw error;
    });
    const usage = response.usageMetadata;
    if (usage) recordTokens(ctx.quotaKey, usage.promptTokenCount ?? 0, (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0));
    const translation = (response.text ?? '').trim().slice(0, 1200);
    if (!translation) {
      res.status(502).json({ error: 'empty' });
      return;
    }
    if (translations.size > 20_000) translations.clear();
    translations.set(key, translation);
    res.json({ translation });
  } catch (error) {
    fail(res, error);
  }
}

// Spoken replies for voice calls on iPhone/iPad, where the browser's own speech is muted by the
// silent switch. Played on the page as a normal audio file. Recent lines are kept in memory.
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const TTS_MODELS = [...new Set([TTS_MODEL, 'gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'])];
const TTS_VOICE = process.env.GEMINI_TTS_VOICE || 'Kore';
const spokenCache = new Map<string, Buffer>();

function wavFromPcm(pcm: Buffer, rate = 24_000) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** POST /api/coach/speak {text, language} → audio/wav */
export async function speakHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  const text = str(body.text, 400);
  if (!text) {
    res.status(400).json({ error: 'empty' });
    return;
  }
  const key = `${ctx.language}:${text}`;
  const send = (wav: Buffer) => {
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(wav);
  };
  const cached = spokenCache.get(key);
  if (cached) {
    send(cached);
    return;
  }
  const ai = getClient();
  if (!ai) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (!ctx.admin && !allow(`speak:u:${ctx.userId}`, 150)) {
    res.status(429).json({ error: 'rate_limited' });
    return;
  }
  try {
    const ask = (model: string) =>
      ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: `Say warmly and clearly, at a calm pace: ${text}` }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
        },
      });
    // Voice models are previews with small quotas of their own: when one says "enough" (or is
    // gone), the next one speaks.
    let response;
    let lastError: unknown;
    // Preview voice models now and then refuse a line with 400 ("tried to generate text"): the same
    // line usually works on a second try, so each model gets two.
    outer: for (const model of TTS_MODELS) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          response = await ask(model);
          break outer;
        } catch (error) {
          lastError = error;
          const status = error instanceof ApiError ? error.status : 0;
          console.warn('Voice model failed', model, status, error instanceof ApiError ? error.message : error);
          if (status !== 400 && status < 500) break;
        }
      }
    }
    if (!response) throw lastError;
    const usage = response.usageMetadata;
    if (usage) recordTokens(ctx.quotaKey, usage.promptTokenCount ?? 0, usage.candidatesTokenCount ?? 0);
    const part = response.candidates?.[0]?.content?.parts?.find((item) => item.inlineData?.data);
    const data = part?.inlineData?.data;
    if (!data) {
      res.status(502).json({ error: 'empty' });
      return;
    }
    const rate = Number(/rate=(\d+)/.exec(part?.inlineData?.mimeType ?? '')?.[1]) || 24_000;
    const wav = wavFromPcm(Buffer.from(data, 'base64'), rate);
    if (spokenCache.size >= 60) spokenCache.delete(spokenCache.keys().next().value as string);
    spokenCache.set(key, wav);
    send(wav);
  } catch (error) {
    fail(res, error);
  }
}

// Reviews of a whole conversation ("Разборы"), kept until the learner deletes them.
const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    level: { type: 'string' },
    didWell: { type: 'array', items: { type: 'string' } },
    workOn: {
      type: 'array',
      items: {
        type: 'object',
        properties: { point: { type: 'string' }, wrong: { type: 'string' }, right: { type: 'string' }, category: { type: 'string' } },
        required: ['point', 'wrong', 'right', 'category'],
      },
    },
    phrases: {
      type: 'array',
      items: { type: 'object', properties: { phrase: { type: 'string' }, meaning: { type: 'string' } }, required: ['phrase', 'meaning'] },
    },
    nextStep: { type: 'string' },
  },
  required: ['title', 'summary', 'level', 'didWell', 'workOn', 'phrases', 'nextStep'],
};

type ReportRow = { id: string; language: string; source: string; title: string; report: Record<string, unknown>; turns: number; created_at: string };

/** POST /api/coach/report {language, ui, level, source, transcript:[{role,text}]} → saved review */
export async function reportHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ctx = await context(req, res, body);
  if (!ctx) return;
  const source = body.source === 'chat' ? 'chat' : 'call';
  const level = LEVELS.includes(body.level as Cefr) ? (body.level as Cefr) : 'A2';
  const transcript = (Array.isArray(body.transcript) ? body.transcript : [])
    .slice(-60)
    .map((turn) => (turn && typeof turn === 'object' ? (turn as Record<string, unknown>) : {}))
    .map((turn) => ({ role: turn.role === 'user' ? 'user' : 'ai', text: str(turn.text, 600) }))
    .filter((turn) => turn.text);
  const learnerTurns = transcript.filter((turn) => turn.role === 'user').length;
  if (learnerTurns < 2) {
    res.status(400).json({ error: 'too_short' });
    return;
  }
  if (!getClient()) {
    res.status(503).json({ error: 'not_configured' });
    return;
  }
  if (!(await spend(ctx, res))) return;
  const learning = LANGUAGE_NAME[ctx.language];
  const site = LANGUAGE_NAME[ctx.ui];
  const system = [
    `You are a kind ${learning} teacher reviewing a ${source === 'call' ? 'spoken call' : 'written chat'} between a learner (about ${level}) and an AI partner.`,
    source === 'call'
      ? 'The learner\'s lines come from speech recognition and may contain recognition errors (similar-sounding words, missing or extra small words, odd punctuation). Count a mistake only when it is clearly the learner\'s own (a grammar pattern, a wrong form that repeats, a wrong word that fits the sound only if they really chose it). When a line looks mis-heard, ignore it. Never mention punctuation or capitals.'
      : 'Ignore small typos, capitals and punctuation.',
    `Write in ${site}, simple and friendly, no grammar jargon. Examples ("wrong", "right", "phrase") stay in ${learning}.`,
    '"title": 3–6 words naming what the conversation was about.',
    '"summary": 2–3 sentences: how it went and the main thing to improve.',
    `"level": your CEFR estimate from this conversation (A1–C1).`,
    '"didWell": 2–3 short points.',
    `"workOn": up to 4 most useful points, most important first; "point" = what to work on (under 15 words); "wrong" = the learner's words; "right" = how to say it; "category" exactly one of: ${CATEGORIES[ctx.language].join(', ')}.`,
    `"phrases": 3–5 useful ${learning} expressions for what they wanted to say, with "meaning" in ${site}.`,
    '"nextStep": one concrete suggestion for the next practice, under 20 words.',
  ].join('\n');
  const prompt = transcript.map((turn) => `${turn.role === 'user' ? 'Learner' : 'Partner'}: ${turn.text}`).join('\n');
  try {
    const data = await askJson(ctx, system, prompt, REPORT_SCHEMA, 2048);
    const list = (value: unknown) => (Array.isArray(value) ? value : []).map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>) : {}));
    const report = {
      summary: str(data.summary, 800),
      level: LEVELS.includes(data.level as Cefr) ? data.level : null,
      didWell: (Array.isArray(data.didWell) ? data.didWell : []).map((item) => str(item, 160)).filter(Boolean).slice(0, 3),
      workOn: list(data.workOn)
        .slice(0, 4)
        .map((item) => ({
          point: str(item.point, 200),
          wrong: str(item.wrong, 200),
          right: str(item.right, 200),
          category: isCategory(ctx.language, item.category) ? item.category : '',
        }))
        .filter((item) => item.point),
      phrases: list(data.phrases)
        .slice(0, 5)
        .map((item) => ({ phrase: str(item.phrase, 120), meaning: str(item.meaning, 160) }))
        .filter((item) => item.phrase),
      nextStep: str(data.nextStep, 240),
    };
    const row = { language: ctx.language, source, title: str(data.title, 120), report, turns: learnerTurns };
    const supabase = getAdminClient();
    let saved: ReportRow | null = null;
    if (supabase) {
      const { data: inserted, error } = await supabase
        .from('practice_reports')
        .insert({ user_id: ctx.userId, ...row })
        .select('id, language, source, title, report, turns, created_at')
        .single();
      if (error) console.warn('Coach report save failed', error.message);
      else saved = inserted as ReportRow;
    }
    res.json({ report: saved ?? { id: '', created_at: new Date().toISOString(), ...row }, saved: Boolean(saved) });
  } catch (error) {
    fail(res, error);
  }
}

/** GET /api/coach/reports?language=en → newest first */
export async function reportsHandler(req: Request, res: Response) {
  const ctx = await context(req, res, req.query as Record<string, unknown>);
  if (!ctx) return;
  const supabase = getAdminClient();
  if (!supabase) {
    res.json({ ready: false, reports: [] });
    return;
  }
  const { data, error } = await supabase
    .from('practice_reports')
    .select('id, language, source, title, report, turns, created_at')
    .eq('user_id', ctx.userId)
    .eq('language', ctx.language)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    res.json({ ready: false, reports: [] });
    return;
  }
  res.json({ ready: true, reports: data ?? [] });
}

/** DELETE /api/coach/reports/:id */
export async function deleteReportHandler(req: Request, res: Response) {
  const ctx = await context(req, res, {});
  if (!ctx) return;
  const supabase = getAdminClient();
  const id = String(req.params.id ?? '');
  if (!supabase || !/^[0-9a-f-]{36}$/i.test(id)) {
    res.status(400).json({ error: 'bad_id' });
    return;
  }
  const { error } = await supabase.from('practice_reports').delete().eq('id', id).eq('user_id', ctx.userId);
  if (error) {
    res.status(502).json({ error: 'failed' });
    return;
  }
  res.json({ ok: true });
}
