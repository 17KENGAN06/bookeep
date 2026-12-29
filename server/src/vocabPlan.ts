import { ApiError, ThinkingLevel } from '@google/genai';
import type { Request, Response } from 'express';
import { userFromRequest } from './supabaseAdmin.js';
import { LANGUAGE_NAME, MODEL, TARGETS, allow, getClient, isAdmin, recordTokens, subscribed, takeQuota, type Target } from './practice.js';

// Month plan of words: the learner pastes a list, this translates it once into the site language.
// Subscribers only, like the whole vocabulary. One request = up to 40 words = one model call.

const MAX_WORDS = 40;
const MAX_WORD = 80;

// Same word, same languages: answered once and kept in memory.
const cache = new Map<string, { definition: string; example: string }>();

type Item = { definition: string; example: string };

function clean(value: unknown) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_WORD) : '';
}

/** POST /api/vocab/translate {words: string[], language: 'en'|'fi', ui} → {items: [{definition, example}]} (same order) */
export async function vocabTranslateHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const user = await userFromRequest(req).catch(() => null);
  if (!user) {
    res.status(401).json({ error: 'auth_required' });
    return;
  }
  if (!(await subscribed(user.id))) {
    res.status(403).json({ error: 'subscription_required' });
    return;
  }
  const language: 'en' | 'fi' = body.language === 'fi' ? 'fi' : 'en';
  const ui: Target = TARGETS.includes(body.ui as Target) ? (body.ui as Target) : 'en';
  const words = (Array.isArray(body.words) ? body.words : []).map(clean).slice(0, MAX_WORDS);
  if (!words.some(Boolean)) {
    res.status(400).json({ error: 'empty' });
    return;
  }

  const key = (word: string) => `${language}:${ui}:${word.toLowerCase()}`;
  const missing = [...new Set(words.filter((word) => word && !cache.has(key(word))))];
  if (missing.length) {
    const ai = getClient();
    if (!ai) {
      res.status(503).json({ error: 'not_configured' });
      return;
    }
    const quotaKey = `practice:u:${user.id}`;
    if (!(await isAdmin(user.id))) {
      if (!allow(quotaKey)) {
        res.status(429).json({ error: 'rate_limited' });
        return;
      }
      if ((await takeQuota(quotaKey)) === -1) {
        res.status(429).json({ error: 'daily_limit' });
        return;
      }
    }
    const same = ui === language;
    const system = [
      `You help a learner of ${LANGUAGE_NAME[language]} build a word list.`,
      same
        ? `For each ${LANGUAGE_NAME[language]} word or phrase give "definition": a very short, simple ${LANGUAGE_NAME[language]} meaning (2–6 words, A2 level).`
        : `For each ${LANGUAGE_NAME[language]} word or phrase give "definition": its most common ${LANGUAGE_NAME[ui]} translation, short (1–4 words; two meanings at most, separated by ", ").`,
      `Also give "example": one very easy ${LANGUAGE_NAME[language]} sentence (under 10 words) that uses the word in that meaning.`,
      'Keep the order and the number of items exactly as given. If a word has a small typo, translate the intended word.',
      'If an item is not a real word, give an empty definition.',
    ].join(' ');
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: JSON.stringify(missing),
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { word: { type: 'string' }, definition: { type: 'string' }, example: { type: 'string' } },
                  required: ['word', 'definition', 'example'],
                },
              },
            },
            required: ['items'],
          },
          maxOutputTokens: 4000,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const usage = response.usageMetadata;
      if (usage) recordTokens(quotaKey, usage.promptTokenCount ?? 0, (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0));
      const parsed = JSON.parse(response.text ?? '{}') as { items?: { word?: unknown; definition?: unknown; example?: unknown }[] };
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      // Match by the word itself when the model echoes it, else by position.
      const byWord = new Map(items.map((item) => [clean(item.word).toLowerCase(), item]));
      missing.forEach((word, i) => {
        const item = byWord.get(word.toLowerCase()) ?? items[i];
        if (!item) return;
        const result: Item = {
          definition: typeof item.definition === 'string' ? item.definition.trim().slice(0, 300) : '',
          example: typeof item.example === 'string' ? item.example.trim().slice(0, 300) : '',
        };
        if (!result.definition) return;
        if (cache.size > 50_000) cache.clear();
        cache.set(key(word), result);
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        res.status(429).json({ error: 'rate_limited' });
        return;
      }
      console.error('Vocab translate failed', error instanceof ApiError ? `${error.status} ${error.message}` : error);
      res.status(502).json({ error: 'upstream' });
      return;
    }
  }

  res.json({ items: words.map((word) => cache.get(key(word)) ?? { definition: '', example: '' }) });
}

// Sentences for the plan's sentence practice: three short sentences per word, each with the exact
// form of the word as it stands in the sentence and a translation into the site language.
type Sentence = { text: string; translation: string; form: string };
const sentenceCache = new Map<string, Sentence[]>();
const MAX_SENTENCE_WORDS = 15;

function findForm(text: string, form: string) {
  if (!form) return '';
  const at = text.toLowerCase().indexOf(form.toLowerCase());
  return at < 0 ? '' : text.slice(at, at + form.length);
}

/** POST /api/vocab/sentences {words: [{term, definition}], language, ui} → {items: [{sentences: [...]}]} (same order) */
export async function vocabSentencesHandler(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const user = await userFromRequest(req).catch(() => null);
  if (!user) {
    res.status(401).json({ error: 'auth_required' });
    return;
  }
  if (!(await subscribed(user.id))) {
    res.status(403).json({ error: 'subscription_required' });
    return;
  }
  const language: 'en' | 'fi' = body.language === 'fi' ? 'fi' : 'en';
  const ui: Target = TARGETS.includes(body.ui as Target) ? (body.ui as Target) : 'en';
  const words = (Array.isArray(body.words) ? body.words : [])
    .slice(0, MAX_SENTENCE_WORDS)
    .map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return { term: clean(row.term), definition: clean(row.definition) };
    });
  if (!words.some((word) => word.term)) {
    res.status(400).json({ error: 'empty' });
    return;
  }
  const key = (word: { term: string; definition: string }) => `${language}:${ui}:${word.term.toLowerCase()}:${word.definition.toLowerCase()}`;
  const missing = words.filter((word) => word.term && !sentenceCache.has(key(word)));
  if (missing.length) {
    const ai = getClient();
    if (!ai) {
      res.status(503).json({ error: 'not_configured' });
      return;
    }
    const quotaKey = `practice:u:${user.id}`;
    if (!(await isAdmin(user.id))) {
      if (!allow(quotaKey)) {
        res.status(429).json({ error: 'rate_limited' });
        return;
      }
      if ((await takeQuota(quotaKey)) === -1) {
        res.status(429).json({ error: 'daily_limit' });
        return;
      }
    }
    const system = [
      `You write practice sentences for a learner of ${LANGUAGE_NAME[language]} (level A2–B1).`,
      `For each item (a ${LANGUAGE_NAME[language]} word or phrase with its meaning) write exactly 3 different, natural, everyday ${LANGUAGE_NAME[language]} sentences that use it in that meaning.`,
      'Sentences: 5–12 words, simple grammar, vivid and a little fun (people, places, small stories), no names of real brands or famous people.',
      '"form" = the word exactly as it is written inside that sentence (it may be inflected, e.g. "gave up", "talossa"); it must appear in "text" letter for letter.',
      `"translation" = a natural ${LANGUAGE_NAME[ui]} translation of the whole sentence.`,
      'Keep the order and the number of items exactly as given.',
    ].join(' ');
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: JSON.stringify(missing.map((word) => ({ word: word.term, meaning: word.definition }))),
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    word: { type: 'string' },
                    sentences: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: { text: { type: 'string' }, form: { type: 'string' }, translation: { type: 'string' } },
                        required: ['text', 'form', 'translation'],
                      },
                    },
                  },
                  required: ['word', 'sentences'],
                },
              },
            },
            required: ['items'],
          },
          maxOutputTokens: 8000,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const usage = response.usageMetadata;
      if (usage) recordTokens(quotaKey, usage.promptTokenCount ?? 0, (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0));
      const parsed = JSON.parse(response.text ?? '{}') as { items?: { word?: unknown; sentences?: unknown }[] };
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      const byWord = new Map(items.map((item) => [clean(item.word).toLowerCase(), item]));
      missing.forEach((word, i) => {
        const item = byWord.get(word.term.toLowerCase()) ?? items[i];
        const list = Array.isArray(item?.sentences) ? (item.sentences as Record<string, unknown>[]) : [];
        const sentences = list
          .map((row) => {
            const text = typeof row.text === 'string' ? row.text.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
            const form = findForm(text, typeof row.form === 'string' ? row.form.trim() : '') || findForm(text, word.term);
            const translation = typeof row.translation === 'string' ? row.translation.trim().slice(0, 300) : '';
            return { text, form, translation };
          })
          .filter((row) => row.text && row.form)
          .slice(0, 3);
        if (!sentences.length) return;
        if (sentenceCache.size > 20_000) sentenceCache.clear();
        sentenceCache.set(key(word), sentences);
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        res.status(429).json({ error: 'rate_limited' });
        return;
      }
      console.error('Vocab sentences failed', error instanceof ApiError ? `${error.status} ${error.message}` : error);
      res.status(502).json({ error: 'upstream' });
      return;
    }
  }
  res.json({ items: words.map((word) => ({ sentences: word.term ? (sentenceCache.get(key(word)) ?? []) : [] })) });
}
