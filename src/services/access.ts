import { isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient, PDF_BUCKET } from '@/services/supabase';

// Signed links let the reader open a private file. They are kept for the tab's life
// so going back to a book reuses the link and the browser's cached copy of the PDF.
const SIGNED_TTL_SECONDS = 60 * 60 * 6;
const REUSE_MARGIN_MS = 30 * 60 * 1000;
const SIGNED_CACHE_KEY = 'bookeep_signed_pdfs';

type SignedEntry = { url: string; expiresAt: number };

function readSignedCache(): Record<string, SignedEntry> {
  try {
    return JSON.parse(sessionStorage.getItem(SIGNED_CACHE_KEY) ?? '{}') as Record<string, SignedEntry>;
  } catch {
    return {};
  }
}

function writeSignedCache(cache: Record<string, SignedEntry>) {
  try {
    sessionStorage.setItem(SIGNED_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Private mode: a new link is made on every open.
  }
}

export function clearSignedPdfCache() {
  try {
    sessionStorage.removeItem(SIGNED_CACHE_KEY);
  } catch {
    // Nothing stored.
  }
}

/** True for admins and readers with an active subscription. The database decides. */
export async function fetchHasSubscription(): Promise<boolean> {
  // Mock catalog (no Supabase): everything is open so the app can be tried locally.
  if (!isSupabaseConfigured()) return true;
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('has_active_subscription');
  if (error) throw error;
  return data === true;
}

function isDirectUrl(path: string) {
  return path.startsWith('http://') || path.startsWith('https://') || path.startsWith('/');
}

/**
 * A link to the original PDF, for admins only: downloads and making demos in /admin.
 * Storage refuses everyone else (RLS on book-pdfs, migration 019); readers get the book
 * through the API instead (services/pdfCache.ts).
 */
export async function getFullPdfUrl(path: string, options: { download?: string } = {}): Promise<string> {
  if (isDirectUrl(path)) return path;
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  const cacheKey = options.download ? `${path}#download` : path;
  const cache = readSignedCache();
  const cached = cache[cacheKey];
  if (cached && cached.expiresAt - REUSE_MARGIN_MS > Date.now()) return cached.url;

  const { data, error } = await supabase.storage
    .from(PDF_BUCKET)
    .createSignedUrl(path, SIGNED_TTL_SECONDS, options.download ? { download: options.download } : undefined);
  if (error || !data?.signedUrl) throw error ?? new Error('No signed URL');

  cache[cacheKey] = { url: data.signedUrl, expiresAt: Date.now() + SIGNED_TTL_SECONDS * 1000 };
  writeSignedCache(cache);
  return data.signedUrl;
}

/** Saves the original PDF on the admin's computer. Only /admin offers this. */
export async function downloadFullPdf(path: string, fileName: string) {
  let signedUrl: string | null = null;
  try {
    signedUrl = await getFullPdfUrl(path, { download: fileName });
    const response = await fetch(signedUrl);
    if (!response.ok) throw new Error('download');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch {
    if (signedUrl) window.open(signedUrl, '_blank', 'noopener,noreferrer');
  }
}
