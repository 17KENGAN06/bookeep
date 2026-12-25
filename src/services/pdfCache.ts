import { env, isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient } from '@/services/supabase';

// Readers never get a plain PDF. The API sends each book encrypted for the signed-in reader
// and hands out the key separately; the key lives only in this tab's memory. The device cache
// below holds the encrypted bytes, so neither the network panel nor the browser's storage
// contains a usable file. Admins download originals from storage (see access.ts).
const CACHE_NAME = 'bookeep-books-v2';
const OLD_CACHES = ['bookeep-pdfs-v1'];
const MAX_FILES = 6;

export type BookFileKind = 'full' | 'demo';

/** What the reader opens: the decrypted bytes, or a plain URL in the local mock catalog. */
export type BookSource = { id: string; data: Uint8Array } | { id: string; url: string };

export class BookFileError extends Error {
  status: number;

  constructor(status: number) {
    super(`Book file request failed: ${status}`);
    this.status = status;
  }
}

const inflight = new Map<string, Promise<ArrayBuffer>>();
const keys = new Map<string, Promise<CryptoKey>>();
// Bumped on sign-out: a download still running then must not land in the cache.
let generation = 0;

for (const name of OLD_CACHES) {
  // Plain PDFs kept by earlier versions of the site.
  if (typeof caches !== 'undefined') void caches.delete(name).catch(() => {});
}

function isDirectUrl(path: string) {
  return path.startsWith('http://') || path.startsWith('https://') || path.startsWith('/');
}

function fileId(bookId: string, kind: BookFileKind, path: string) {
  return `${bookId}:${kind}:${path}`;
}

function cacheKey(id: string) {
  return `https://book-cache.bookeep.local/${encodeURIComponent(id)}`;
}

async function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    return await caches.open(CACHE_NAME);
  } catch {
    // Private mode or storage blocked.
    return null;
  }
}

async function prune(cache: Cache) {
  const stored = await cache.keys();
  // Keys come back in the order they were stored: the oldest go first.
  for (const request of stored.slice(0, Math.max(0, stored.length - MAX_FILES))) {
    await cache.delete(request);
  }
}

async function apiGet(bookId: string, what: 'file' | 'key', kind: BookFileKind): Promise<Response> {
  const session = await getSupabaseClient()?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token || !env.apiUrl) throw new BookFileError(401);
  const response = await fetch(`${env.apiUrl}/api/books/${encodeURIComponent(bookId)}/${what}?kind=${kind}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new BookFileError(response.status);
  return response;
}

function readKey(bookId: string, kind: BookFileKind, id: string) {
  let request = keys.get(id);
  if (!request) {
    request = apiGet(bookId, 'key', kind)
      .then((response) => response.json() as Promise<{ key?: string }>)
      .then(({ key }) => {
        if (!key) throw new BookFileError(500);
        const raw = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
        return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      });
    request.catch(() => keys.delete(id));
    keys.set(id, request);
  }
  return request;
}

/** The encrypted file: from the device cache, or downloaded and then stored. */
async function loadEncrypted(bookId: string, kind: BookFileKind, id: string): Promise<ArrayBuffer> {
  const cache = await openCache();
  const key = cacheKey(id);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return await hit.arrayBuffer();
    } catch {
      // Unreadable entry: download again.
    }
  }

  const startedAt = generation;
  const encrypted = await (await apiGet(bookId, 'file', kind)).arrayBuffer();
  if (cache && startedAt === generation) {
    try {
      await cache.put(key, new Response(encrypted, { headers: { 'Content-Type': 'application/octet-stream' } }));
      await prune(cache);
    } catch {
      // Quota full: the book still opens, it is just not kept.
    }
  }
  return encrypted;
}

function loadOnce(bookId: string, kind: BookFileKind, id: string) {
  let request = inflight.get(id);
  if (!request) {
    request = loadEncrypted(bookId, kind, id).finally(() => inflight.delete(id));
    inflight.set(id, request);
  }
  return request;
}

async function decrypt(encrypted: ArrayBuffer, key: CryptoKey) {
  const iv = new Uint8Array(encrypted, 0, 12);
  const body = new Uint8Array(encrypted, 12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body));
}

/**
 * Opens a book's full PDF or its demo for the reader. Throws BookFileError (403 without a
 * subscription, 401 when signed out) when the reader may not have it.
 */
export async function openBookFile(bookId: string, kind: BookFileKind, path: string): Promise<BookSource> {
  if (isDirectUrl(path) || !isSupabaseConfigured()) return { id: path, url: path };
  const id = fileId(bookId, kind, path);
  const [encrypted, key] = await Promise.all([loadOnce(bookId, kind, id), readKey(bookId, kind, id)]);
  try {
    return { id, data: await decrypt(encrypted, key) };
  } catch {
    // A cached copy from another account or a damaged entry: fetch a fresh one once.
    const cache = await openCache();
    await cache?.delete(cacheKey(id));
    return { id, data: await decrypt(await loadOnce(bookId, kind, id), key) };
  }
}

/** Downloads the encrypted book ahead of time, so Read opens it at once. */
export function warmBookFile(bookId: string, kind: BookFileKind, path: string) {
  if (isDirectUrl(path) || !isSupabaseConfigured()) return;
  const id = fileId(bookId, kind, path);
  void loadOnce(bookId, kind, id).catch(() => {});
  void readKey(bookId, kind, id).catch(() => {});
}

export function clearPdfCache() {
  generation += 1;
  inflight.clear();
  keys.clear();
  try {
    if (typeof caches !== 'undefined') void caches.delete(CACHE_NAME).catch(() => {});
  } catch {
    // Nothing stored.
  }
}
