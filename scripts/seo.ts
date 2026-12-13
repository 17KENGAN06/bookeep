/**
 * Build-time SEO for the static Hostinger deploy.
 *
 * The app is a client-side SPA, so link previews (Telegram, WhatsApp, Facebook, X) and crawlers
 * that do not run JavaScript would only ever see the home page head. At build time this:
 *  - writes the home head into index.html (between the seo:start / seo:end markers),
 *  - writes a prerendered copy of every public page, book and article with its own title,
 *    description, canonical, hreflang, Open Graph and structured data:
 *      English (no ?lang=)   dist/prerender/<path>.html     (home: dist/index.html)
 *      other languages       dist/prerender/<lang>/<path>.html (home: dist/prerender/<lang>/index.html)
 *    public/.htaccess serves them for /about, /books/<slug>, /articles/<slug>?lang=ru and so on;
 *    the SPA takes over in the browser,
 *  - writes sitemap.xml (pages, articles and books, with hreflang alternates and cover images) and robots.txt.
 *
 * Every English copy has a copy in each other language, so .htaccess only has to check the English one.
 *
 * Books come from the public Supabase REST API, found through the Railway API's /api/config.
 * If that fails the build still succeeds, just without book pages in the sitemap.
 * Articles are files in src/content/articles.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ARTICLES, resolveArticle, type ResolvedArticle } from '../src/content/articles/index.ts';
import { blocksToHtml } from '../src/content/markdown.ts';
import {
  articleAlternates,
  articleJsonLd,
  articlePath,
  articleSeoTitle,
  articlesListJsonLd,
  bookJsonLd,
  bookSeoText,
  catalogJsonLd,
  DEFAULT_SEO_LANGUAGE,
  hreflangAlternates,
  localizedUrl,
  OG_IMAGE_PATH,
  OG_IMAGE_SIZE,
  OG_LOCALES,
  SEO_COPY,
  SEO_LANGUAGES,
  SEO_PAGES,
  siteJsonLd,
  SITE_NAME,
  type SeoArticle,
  type SeoBook,
  type SeoLanguage,
} from '../src/seo/shared.ts';

const START = '<!-- seo:start -->';
const END = '<!-- seo:end -->';

type BookRow = {
  slug: string;
  title_original: string;
  title_en: string | null;
  description_en: string | null;
  description_fi: string | null;
  language: string;
  level: string;
  cover_path: string | null;
  page_count: number | null;
  updated_at: string | null;
};

type Alternate = { hreflang: string; href: string };

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonLdTag(data: object, pagePath?: string) {
  // `<` is escaped so a title can never close the script tag.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const attr = pagePath ? ` data-seo-page="${escapeHtml(pagePath)}"` : '';
  return `<script type="application/ld+json"${attr}>${json}</script>`;
}

type HeadInput = {
  origin: string;
  path: string;
  title: string;
  description: string;
  /** The site language this copy is for. Sets og:locale and keywords. */
  language?: SeoLanguage;
  /** Defaults to the page's URL in `language`. */
  canonical?: string;
  /** Defaults to every site language. */
  alternates?: Alternate[];
  image?: string | null;
  type?: 'website' | 'book' | 'article';
  article?: Pick<SeoArticle, 'published' | 'updated'>;
  jsonLd?: object[];
  pageJsonLd?: object | null;
};

export function renderHead({
  origin,
  path,
  title,
  description,
  language = DEFAULT_SEO_LANGUAGE,
  canonical,
  alternates,
  image,
  type = 'website',
  article,
  jsonLd = [],
  pageJsonLd,
}: HeadInput) {
  const copy = SEO_COPY[language];
  const url = canonical ?? localizedUrl(origin, path, language);
  const shareImage = image || `${origin}${OG_IMAGE_PATH}`;
  const e = escapeHtml;
  const lines = [
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(description)}" />`,
    `<meta name="keywords" content="${e(copy.keywords)}" />`,
    `<meta name="robots" content="index,follow,max-image-preview:large" />`,
    `<link rel="canonical" href="${e(url)}" />`,
    ...(alternates ?? hreflangAlternates(origin, path)).map(
      (link) => `<link rel="alternate" hreflang="${link.hreflang}" href="${e(link.href)}" />`,
    ),
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${e(title)}" />`,
    `<meta property="og:description" content="${e(description)}" />`,
    `<meta property="og:url" content="${e(url)}" />`,
    `<meta property="og:image" content="${e(shareImage)}" />`,
    `<meta property="og:image:alt" content="${e(title)}" />`,
    ...(image
      ? []
      : [
          `<meta property="og:image:width" content="${OG_IMAGE_SIZE.width}" />`,
          `<meta property="og:image:height" content="${OG_IMAGE_SIZE.height}" />`,
        ]),
    `<meta property="og:locale" content="${OG_LOCALES[language]}" />`,
    ...SEO_LANGUAGES.filter((other) => other !== language).map(
      (other) => `<meta property="og:locale:alternate" content="${OG_LOCALES[other]}" />`,
    ),
    ...(article
      ? [
          `<meta property="article:published_time" content="${article.published}" />`,
          `<meta property="article:modified_time" content="${article.updated}" />`,
        ]
      : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${e(title)}" />`,
    `<meta name="twitter:description" content="${e(description)}" />`,
    `<meta name="twitter:image" content="${e(shareImage)}" />`,
    ...jsonLd.map((data) => jsonLdTag(data)),
    ...(pageJsonLd ? [jsonLdTag(pageJsonLd, path)] : []),
  ];
  return lines.map((line) => `    ${line}`).join('\n');
}

function replaceHead(html: string, head: string) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start === -1 || end === -1) throw new Error('index.html is missing the seo:start / seo:end markers');
  return `${html.slice(0, start + START.length)}\n${head}\n    ${html.slice(end)}`;
}

function setHtmlLang(html: string, language: SeoLanguage) {
  return html.replace(/<html lang="[^"]*"/, `<html lang="${language}"`);
}

/** A plain-HTML version of the page for crawlers without JavaScript. The app replaces it on load. */
function noscript(heading: string, text: string, links: { href: string; label: string }[] = [], bodyHtml = '', lang?: string) {
  const e = escapeHtml;
  const list = links.length
    ? `<ul>${links.map((link) => `<li><a href="${e(link.href)}">${e(link.label)}</a></li>`).join('')}</ul>`
    : '';
  const langAttr = lang ? ` lang="${lang}"` : '';
  return `<noscript><main${langAttr}><h1>${e(heading)}</h1><p>${e(text)}</p>${bodyHtml}${list}</main></noscript>`;
}

function withNoscript(html: string, content: string) {
  return html.replace('<div id="root"></div>', `<div id="root"></div>\n    ${content}`);
}

export function homeHead(origin: string, language: SeoLanguage = DEFAULT_SEO_LANGUAGE) {
  const page = SEO_COPY[language].pages.home;
  return renderHead({ origin, path: '/', language, title: page.title, description: page.description, jsonLd: [siteJsonLd(origin)] });
}

export function applyHomeHead(html: string, origin: string) {
  return replaceHead(html, homeHead(origin));
}

async function fetchJson<T>(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return (await response.json()) as T;
}

export async function loadBooks(apiUrl: string): Promise<SeoBook[]> {
  if (!apiUrl) return [];
  try {
    const config = await fetchJson<{ supabaseUrl?: string; supabasePublishableKey?: string }>(`${apiUrl}/api/config`);
    const base = config.supabaseUrl?.replace(/\/$/, '');
    const key = config.supabasePublishableKey;
    if (!base || !key) return [];
    const select = 'slug,title_original,title_en,description_en,description_fi,language,level,cover_path,page_count,updated_at';
    const rows = await fetchJson<BookRow[]>(
      `${base}/rest/v1/books?select=${select}&published=eq.true&language=eq.en&order=created_at.desc`,
      { apikey: key, Authorization: `Bearer ${key}` },
    );
    return rows
      .filter((row) => row.slug)
      .map((row) => ({
        slug: row.slug,
        title: row.title_en?.trim() || row.title_original,
        description: row.description_en?.trim() || row.description_fi?.trim() || '',
        language: row.language,
        level: row.level,
        cover: !row.cover_path
          ? null
          : /^https?:\/\//.test(row.cover_path)
            ? row.cover_path
            : `${base}/storage/v1/object/public/book-covers/${row.cover_path}`,
        pageCount: row.page_count,
        updatedAt: row.updated_at,
      }));
  } catch (error) {
    console.warn(`[seo] Books not loaded, sitemap has pages only: ${(error as Error).message}`);
    return [];
  }
}

function writeFile(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export function toSeoArticle(article: ResolvedArticle): SeoArticle {
  return {
    slug: article.slug,
    title: article.title,
    description: article.description,
    published: article.published,
    updated: article.updated,
    language: article.language,
    languages: article.languages,
    words: article.words,
  };
}

/** Where the prerendered copy of `path` in `language` goes. */
function prerenderFile(outDir: string, path: string, language: SeoLanguage) {
  const name = path === '/' ? 'index' : path.slice(1);
  if (language === DEFAULT_SEO_LANGUAGE) {
    return path === '/' ? resolve(outDir, 'index.html') : resolve(outDir, 'prerender', `${name}.html`);
  }
  return resolve(outDir, 'prerender', language, `${name}.html`);
}

export function writePrerenderedPages(outDir: string, builtIndex: string, origin: string, books: SeoBook[]) {
  let count = 0;
  for (const language of SEO_LANGUAGES) {
    const copy = SEO_COPY[language];
    const write = (path: string, head: string, body: string, htmlLang: SeoLanguage = language) => {
      const html = setHtmlLang(builtIndex, htmlLang);
      writeFile(prerenderFile(outDir, path, language), withNoscript(replaceHead(html, head), body));
      count += 1;
    };
    const link = (path: string) => (language === DEFAULT_SEO_LANGUAGE ? path : `${path}?lang=${language}`);
    const bookLinks = books.map((book) => ({ href: link(`/books/${book.slug}`), label: `${book.title} (${book.level})` }));
    const articles = ARTICLES.map((article) => resolveArticle(article, language));
    const articleLinks = articles.map((article) => ({
      href: article.language === DEFAULT_SEO_LANGUAGE ? articlePath(article.slug) : `${articlePath(article.slug)}?lang=${article.language}`,
      label: article.title,
    }));

    for (const page of SEO_PAGES) {
      const text = copy.pages[page.key];
      if (page.key === 'home') {
        write('/', homeHead(origin, language), noscript(text.title, text.description, [...articleLinks, ...bookLinks]));
        continue;
      }
      const pageJsonLd =
        page.key === 'books' && books.length
          ? catalogJsonLd(origin, books, language)
          : page.key === 'articles'
            ? articlesListJsonLd(origin, articles.map(toSeoArticle), language)
            : null;
      const links = page.key === 'books' ? bookLinks : page.key === 'articles' ? articleLinks : [];
      const head = renderHead({ origin, path: page.path, language, title: text.title, description: text.description, pageJsonLd });
      write(page.path, head, noscript(text.title, text.description, links));
    }

    for (const book of books) {
      const path = `/books/${book.slug}`;
      const text = bookSeoText(book, language);
      const head = renderHead({
        origin,
        path,
        language,
        title: text.title,
        description: text.description,
        image: book.cover,
        type: 'book',
        pageJsonLd: bookJsonLd(origin, book, language),
      });
      write(path, head, noscript(text.title, text.description, [{ href: link('/books'), label: copy.catalog }]));
    }

    for (const article of articles) {
      const path = articlePath(article.slug);
      const seo = toSeoArticle(article);
      const head = renderHead({
        origin,
        path,
        language: article.language,
        canonical: localizedUrl(origin, path, article.language),
        alternates: articleAlternates(origin, seo),
        title: articleSeoTitle(article),
        description: article.description,
        type: 'article',
        article: seo,
        pageJsonLd: articleJsonLd(origin, seo, language),
      });
      write(
        path,
        head,
        noscript(article.title, article.lead, [{ href: link('/articles'), label: copy.articlesLabel }], blocksToHtml(article.blocks), article.language),
        article.language,
      );
    }
  }
  return count;
}

export function sitemapXml(origin: string, books: SeoBook[], buildDate: string) {
  const e = escapeHtml;
  const entry = (
    path: string,
    changefreq: string,
    priority: string,
    lastmod: string,
    image?: { loc: string; title: string } | null,
    alternates: Alternate[] = hreflangAlternates(origin, path),
    loc = `${origin}${path}`,
  ) => {
    const links = alternates
      .map((link) => `    <xhtml:link rel="alternate" hreflang="${link.hreflang}" href="${e(link.href)}" />`)
      .join('\n');
    const imageTag = image
      ? `\n    <image:image>\n      <image:loc>${e(image.loc)}</image:loc>\n      <image:title>${e(image.title)}</image:title>\n    </image:image>`
      : '';
    return `  <url>\n    <loc>${e(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n${links}${imageTag}\n  </url>`;
  };

  const newestBook = books.map((book) => book.updatedAt?.slice(0, 10) ?? '').sort().at(-1);
  const newestArticle = ARTICLES.map((article) => article.updated ?? article.published).sort().at(-1);
  const lastmodFor = (key: string) =>
    (key === 'books' && newestBook) || (key === 'articles' && newestArticle) || buildDate;

  // Each translation of an article is its own URL, so each gets an entry with the same alternates.
  const articleEntries = ARTICLES.flatMap((source) =>
    resolveArticle(source, DEFAULT_SEO_LANGUAGE).languages.map((language) => {
      const article = resolveArticle(source, language);
      const path = articlePath(article.slug);
      return entry(path, 'monthly', '0.7', article.updated, null, articleAlternates(origin, article), localizedUrl(origin, path, language));
    }),
  );

  // Pages and books exist in every site language: one entry per language, each listing all of them.
  const everyLanguage = (path: string, changefreq: string, priority: string, lastmod: string, image?: { loc: string; title: string } | null) =>
    SEO_LANGUAGES.map((language) =>
      entry(path, changefreq, priority, lastmod, image, hreflangAlternates(origin, path), localizedUrl(origin, path, language)),
    );

  const urls = [
    ...SEO_PAGES.flatMap((page) => everyLanguage(page.path, page.changefreq, page.priority, lastmodFor(page.key))),
    ...articleEntries,
    ...books.flatMap((book) =>
      everyLanguage(`/books/${book.slug}`, 'monthly', '0.8', book.updatedAt?.slice(0, 10) || buildDate, book.cover ? { loc: book.cover, title: book.title } : null),
    ),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>
`;
}

export function robotsTxt(origin: string) {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /read/
Disallow: /auth/
Disallow: /prerender/
${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`;
}
