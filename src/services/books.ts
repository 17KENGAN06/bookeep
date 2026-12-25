import { mockBooks } from '@/data/mockBooks';
import { isSupabaseConfigured, loadRuntimeConfig } from '@/config/env';
import {
  COVER_BUCKET,
  DEMO_BUCKET,
  getPublicFileUrl,
  getSupabaseClient,
  PDF_BUCKET,
} from '@/services/supabase';
import { BOOK_CATEGORIES, type Book, type BookCategory, type BookLanguage, type CefrLevel } from '@/types/book';
import { fileExtension, isCoverFile, isPdfFile } from '@/utils/files';
import { slugify } from '@/utils/slug';

export type BookDraft = {
  title_original: string;
  title_en: string | null;
  title_fi: string | null;
  title_uk: string | null;
  title_ru: string | null;
  description_en: string | null;
  description_fi: string | null;
  description_uk: string | null;
  description_ru: string | null;
  language: BookLanguage;
  level: CefrLevel;
  categories: BookCategory[];
  published: boolean;
  complete: boolean;
  /** How many first pages the free demo shows (capped at a third of the book). */
  demo_pages: number;
  slug?: string;
};

let booksCache: Book[] | null = null;
let booksRequest: Promise<Book[]> | null = null;

function wait(ms: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function peekPublishedBooks(): Book[] | null {
  return booksCache;
}

export function invalidateBooksCache() {
  booksCache = null;
  booksRequest = null;
}

function mapBook(row: Book): Book {
  return {
    ...row,
    cover_path: getPublicFileUrl(COVER_BUCKET, row.cover_path),
    thumbnail_path: getPublicFileUrl(COVER_BUCKET, row.thumbnail_path),
    // The full PDF is private: keep the storage path, the reader asks for a signed link.
    pdf_path: row.pdf_path ?? null,
    // The demo is private too (migration 019): the reader gets it from the API.
    demo_path: row.demo_path ?? null,
    demo_pages: row.demo_pages ?? 10,
    complete: row.complete ?? true,
    hero_slot: row.hero_slot ?? null,
    // Before migration 017 the column is missing: treat it as no categories.
    categories: (row.categories ?? []).filter((code) => BOOK_CATEGORIES.includes(code)),
  };
}

export function pickHeroBooks(books: Book[]): Book[] {
  const slotted = books
    .filter((book) => book.hero_slot === 1 || book.hero_slot === 2 || book.hero_slot === 3)
    .sort((a, b) => (a.hero_slot ?? 0) - (b.hero_slot ?? 0));
  if (slotted.length > 0) return slotted;
  return books.slice(0, 3);
}

export async function setHomeHeroBooks(slotIds: [string | null, string | null, string | null]) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  const { error } = await supabase.rpc('set_home_hero_books', {
    p_slot_1: slotIds[0],
    p_slot_2: slotIds[1],
    p_slot_3: slotIds[2],
  });
  if (error) throw error;
  invalidateBooksCache();
}

async function fetchPublishedFromSupabase(): Promise<Book[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const { data, error } = await supabase
    .from('books')
    .select('*')
    .eq('published', true)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return ((data ?? []) as Book[]).map(mapBook);
}

async function fetchPublishedFromMocks(): Promise<Book[]> {
  await wait(220);
  return mockBooks
    .filter((book) => book.published)
    .slice()
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function fetchPublishedBooks(): Promise<Book[]> {
  if (booksCache) return booksCache;
  if (booksRequest) return booksRequest;

  booksRequest = (async () => {
    // The config request may have failed on load (e.g. a slow API): try it once more.
    if (!isSupabaseConfigured()) await loadRuntimeConfig();
    if (isSupabaseConfigured()) {
      booksCache = await fetchPublishedFromSupabase();
    } else if (import.meta.env.DEV) {
      booksCache = await fetchPublishedFromMocks();
    } else {
      // Never show sample books on the live site: the page offers a retry instead.
      throw new Error('Supabase is not configured');
    }
    return booksCache;
  })();

  try {
    return await booksRequest;
  } catch (error) {
    booksRequest = null;
    throw error;
  }
}

export async function fetchBookBySlug(slug: string): Promise<Book | null> {
  // The catalog was already loaded on this visit: no second request.
  const known = booksCache?.find((book) => book.slug === slug);
  if (known) return known;

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (!supabase) return null;

    const { data, error } = await supabase
      .from('books')
      .select('*')
      .eq('slug', slug)
      .eq('published', true)
      .maybeSingle();

    if (error) throw error;
    return data ? mapBook(data as Book) : null;
  }

  // Loads the config if needed, or throws on the live site.
  const books = await fetchPublishedBooks();
  return books.find((book) => book.slug === slug) ?? null;
}

export async function fetchAllBooks(): Promise<Book[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const { data, error } = await supabase
    .from('books')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return ((data ?? []) as Book[]).map(mapBook);
}

export async function fetchBookById(id: string): Promise<Book | null> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const { data, error } = await supabase.from('books').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? mapBook(data as Book) : null;
}

async function uniqueSlug(base: string, excludeId?: string) {
  const supabase = getSupabaseClient();
  if (!supabase) return slugify(base);

  const root = slugify(base);
  let candidate = root;
  let attempt = 2;

  while (true) {
    const query = supabase.from('books').select('id').eq('slug', candidate).maybeSingle();
    const { data, error } = await query;
    if (error) throw error;
    if (!data || (excludeId && (data as { id: string }).id === excludeId)) return candidate;
    candidate = `${root}-${attempt}`;
    attempt += 1;
  }
}

async function uploadObject(bucket: string, path: string, file: File) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    // Every upload gets a new UUID path, so a stored file never changes.
    cacheControl: '31536000',
    upsert: false,
  });

  if (error) throw error;
  return path;
}

export async function uploadCover(bookId: string, file: File) {
  if (!isCoverFile(file)) throw new Error('Invalid cover file');
  const path = `${bookId}/${crypto.randomUUID()}.${fileExtension(file, 'jpg')}`;
  return uploadObject(COVER_BUCKET, path, file);
}

export async function uploadThumbnail(bookId: string, file: File) {
  if (!isCoverFile(file)) throw new Error('Invalid thumbnail file');
  const path = `${bookId}/thumb-${crypto.randomUUID()}.${fileExtension(file, 'jpg')}`;
  return uploadObject(COVER_BUCKET, path, file);
}

export async function uploadPdf(bookId: string, file: File) {
  if (!isPdfFile(file)) throw new Error('Invalid PDF file');
  const path = `${bookId}/${crypto.randomUUID()}.pdf`;
  return uploadObject(PDF_BUCKET, path, file);
}

type DemoResult = { demo_path: string; page_count: number };

// A failed demo never blocks saving the book: the dashboard shows it as missing.
async function makeDemo(bookId: string, source: () => Promise<ArrayBuffer>, pages: number): Promise<DemoResult | null> {
  try {
    const { buildDemoPdf, uploadDemo } = await import('@/services/demo');
    const demo = await buildDemoPdf(await source(), pages);
    const path = await uploadDemo(bookId, demo.file);
    return { demo_path: path, page_count: demo.totalPages };
  } catch (error) {
    console.warn('Demo PDF was not created', error);
    return null;
  }
}

async function removeStoragePath(bucket: string, path: string | null) {
  if (!path || path.startsWith('http://') || path.startsWith('https://') || path.startsWith('/')) {
    return;
  }
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.storage.from(bucket).remove([path]);
}

export async function createBook(input: {
  draft: BookDraft;
  cover: File;
  thumbnail?: File | null;
  pdf: File;
}) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const id = crypto.randomUUID();
  const slug = await uniqueSlug(input.draft.slug || input.draft.title_original);
  const coverPath = await uploadCover(id, input.cover);
  const thumbnailPath = input.thumbnail ? await uploadThumbnail(id, input.thumbnail) : null;
  const pdfPath = await uploadPdf(id, input.pdf);
  const pdfFile = input.pdf;
  const demo = await makeDemo(id, () => pdfFile.arrayBuffer(), input.draft.demo_pages);

  const { data, error } = await supabase
    .from('books')
    .insert({
      id,
      ...input.draft,
      slug,
      cover_path: coverPath,
      thumbnail_path: thumbnailPath,
      pdf_path: pdfPath,
      ...(demo ?? {}),
    })
    .select('*')
    .single();

  if (error) {
    await removeStoragePath(COVER_BUCKET, coverPath);
    await removeStoragePath(COVER_BUCKET, thumbnailPath);
    await removeStoragePath(PDF_BUCKET, pdfPath);
    await removeStoragePath(DEMO_BUCKET, demo?.demo_path ?? null);
    throw error;
  }

  invalidateBooksCache();
  return mapBook(data as Book);
}

export async function updateBook(
  id: string,
  input: {
    draft: BookDraft;
    cover?: File | null;
    thumbnail?: File | null;
    pdf?: File | null;
    currentCoverPath?: string | null;
    currentThumbnailPath?: string | null;
    currentPdfPath?: string | null;
    currentDemoPath?: string | null;
    currentDemoPages?: number | null;
  },
) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const slug = await uniqueSlug(input.draft.slug || input.draft.title_original, id);
  let coverPath: string | undefined;
  let thumbnailPath: string | undefined;
  let pdfPath: string | undefined;

  if (input.cover) coverPath = await uploadCover(id, input.cover);
  if (input.thumbnail) thumbnailPath = await uploadThumbnail(id, input.thumbnail);
  if (input.pdf) pdfPath = await uploadPdf(id, input.pdf);

  // A new PDF, a changed page count or a missing demo means a fresh demo copy.
  const storedPdf = storagePathFromPublicUrl(input.currentPdfPath ?? null, PDF_BUCKET);
  const newPdf = input.pdf;
  let demo: DemoResult | null = null;
  if (newPdf) {
    demo = await makeDemo(id, () => newPdf.arrayBuffer(), input.draft.demo_pages);
  } else if (storedPdf && (!input.currentDemoPath || input.currentDemoPages !== input.draft.demo_pages)) {
    const { downloadFullPdf } = await import('@/services/demo');
    demo = await makeDemo(id, () => downloadFullPdf(storedPdf), input.draft.demo_pages);
  }

  const { data, error } = await supabase
    .from('books')
    .update({
      ...input.draft,
      slug,
      ...(coverPath ? { cover_path: coverPath } : {}),
      ...(thumbnailPath ? { thumbnail_path: thumbnailPath } : {}),
      ...(pdfPath ? { pdf_path: pdfPath } : {}),
      ...(demo ?? {}),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    if (coverPath) await removeStoragePath(COVER_BUCKET, coverPath);
    if (thumbnailPath) await removeStoragePath(COVER_BUCKET, thumbnailPath);
    if (pdfPath) await removeStoragePath(PDF_BUCKET, pdfPath);
    if (demo) await removeStoragePath(DEMO_BUCKET, demo.demo_path);
    throw error;
  }

  if (demo) {
    await removeStoragePath(DEMO_BUCKET, storagePathFromPublicUrl(input.currentDemoPath ?? null, DEMO_BUCKET));
  }
  if (coverPath) await removeStoragePath(COVER_BUCKET, storagePathFromPublicUrl(input.currentCoverPath ?? null, COVER_BUCKET));
  if (thumbnailPath) {
    await removeStoragePath(COVER_BUCKET, storagePathFromPublicUrl(input.currentThumbnailPath ?? null, COVER_BUCKET));
  }
  if (pdfPath) await removeStoragePath(PDF_BUCKET, storagePathFromPublicUrl(input.currentPdfPath ?? null, PDF_BUCKET));

  invalidateBooksCache();
  return mapBook(data as Book);
}

export async function deleteBook(book: Book) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const { error } = await supabase.from('books').delete().eq('id', book.id);
  if (error) throw error;

  const coverPath = storagePathFromPublicUrl(book.cover_path, COVER_BUCKET);
  const thumbnailPath = storagePathFromPublicUrl(book.thumbnail_path, COVER_BUCKET);
  const pdfPath = storagePathFromPublicUrl(book.pdf_path, PDF_BUCKET);
  const demoPath = storagePathFromPublicUrl(book.demo_path, DEMO_BUCKET);
  await removeStoragePath(COVER_BUCKET, coverPath);
  await removeStoragePath(COVER_BUCKET, thumbnailPath);
  await removeStoragePath(PDF_BUCKET, pdfPath);
  await removeStoragePath(DEMO_BUCKET, demoPath);
  invalidateBooksCache();
}

/** Makes (or remakes) the demo PDF of a stored book from its full PDF. Admin only. */
export async function regenerateDemo(book: Book) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  const storedPdf = storagePathFromPublicUrl(book.pdf_path, PDF_BUCKET);
  if (!storedPdf) throw new Error('This book has no PDF');

  const { buildDemoPdf, downloadFullPdf, uploadDemo } = await import('@/services/demo');
  const demo = await buildDemoPdf(await downloadFullPdf(storedPdf), book.demo_pages);
  const demoPath = await uploadDemo(book.id, demo.file);

  const { error } = await supabase
    .from('books')
    .update({ demo_path: demoPath, page_count: demo.totalPages })
    .eq('id', book.id);
  if (error) {
    await removeStoragePath(DEMO_BUCKET, demoPath);
    throw error;
  }
  await removeStoragePath(DEMO_BUCKET, storagePathFromPublicUrl(book.demo_path, DEMO_BUCKET));
  invalidateBooksCache();
}

function storagePathFromPublicUrl(value: string | null, bucket: string) {
  if (!value) return null;
  if (!value.startsWith('http://') && !value.startsWith('https://')) return value;
  const marker = `/object/public/${bucket}/`;
  const index = value.indexOf(marker);
  if (index === -1) return null;
  return decodeURIComponent(value.slice(index + marker.length));
}
