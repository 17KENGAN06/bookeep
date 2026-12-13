/**
 * Articles live in this folder as plain files: one file per article, with a Markdown body per
 * language. To add one, copy an existing file, change the slug and dates, and add it to ARTICLES.
 * The build prerenders every article and lists it in sitemap.xml.
 *
 * Keep this folder free of `@/` imports and browser globals: Node loads it at build time.
 */
import type { SeoLanguage } from '../../seo/shared.ts';
import { parseMarkdown, wordCount, type Block } from '../markdown.ts';
import { chooseLevel } from './choose-your-level.ts';
import { learnEnglishByReading } from './learn-english-by-reading.ts';
import { readingHabit } from './fifteen-minutes-a-day.ts';

export type ArticleText = {
  title: string;
  /** Meta description and list-card text, up to ~160 characters. */
  description: string;
  /** The paragraph under the title. */
  lead: string;
  /** Markdown, see src/content/markdown.ts. */
  body: string;
};

export type ArticleSource = {
  slug: string;
  /** ISO dates, YYYY-MM-DD. */
  published: string;
  updated?: string;
  /** English is required: it is the default and the fallback for every other site language. */
  translations: { en: ArticleText } & Partial<Record<SeoLanguage, ArticleText>>;
};

/** Newest first; articles from the same day keep this order. */
export const ARTICLES: ArticleSource[] = [learnEnglishByReading, chooseLevel, readingHabit].sort((a, b) =>
  b.published.localeCompare(a.published),
);

export function findArticle(slug: string) {
  return ARTICLES.find((article) => article.slug === slug) ?? null;
}

export function articleLanguages(article: ArticleSource) {
  return Object.keys(article.translations) as SeoLanguage[];
}

export type ResolvedArticle = ArticleText & {
  slug: string;
  published: string;
  updated: string;
  /** The language the text is in: the one asked for, or English when there is no translation. */
  language: SeoLanguage;
  languages: SeoLanguage[];
  blocks: Block[];
  words: number;
  minutes: number;
};

const cache = new Map<string, ResolvedArticle>();

export function resolveArticle(article: ArticleSource, language: SeoLanguage): ResolvedArticle {
  const textLanguage: SeoLanguage = article.translations[language] ? language : 'en';
  const key = `${article.slug}:${textLanguage}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const text = article.translations[textLanguage]!;
  const blocks = parseMarkdown(text.body);
  const words = wordCount(blocks);
  const resolved: ResolvedArticle = {
    ...text,
    slug: article.slug,
    published: article.published,
    updated: article.updated ?? article.published,
    language: textLanguage,
    languages: articleLanguages(article),
    blocks,
    words,
    minutes: Math.max(1, Math.round(words / 200)),
  };
  cache.set(key, resolved);
  return resolved;
}
