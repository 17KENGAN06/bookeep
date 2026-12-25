import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { getAdminClient, hasActiveSubscription, isAdmin, userFromRequest } from './supabaseAdmin.js';

// Book PDFs never leave storage as plain files for readers. Both buckets are private
// (migration 019: only admins may read them there). This server reads the file with the
// service key, checks who is asking, and sends it encrypted. The key comes from a second
// request and is kept only in the reader's memory, so a copy taken from the network panel
// or the browser's cache is not a PDF.

type Kind = 'full' | 'demo';
const BUCKET: Record<Kind, string> = { full: 'book-pdfs', demo: 'book-demos' };

// A reader opens a few books a day. More than this in an hour looks like someone collecting files.
const HOURLY_LIMIT = Number(process.env.BOOK_FILE_HOURLY_LIMIT) || 40;
const hits = new Map<string, { count: number; since: number }>();

function overLimit(userId: string) {
  const now = Date.now();
  const entry = hits.get(userId);
  if (!entry || now - entry.since > 60 * 60_000) {
    if (hits.size > 5000) hits.clear();
    hits.set(userId, { count: 1, since: now });
    return false;
  }
  entry.count += 1;
  return entry.count > HOURLY_LIMIT;
}

// Recently read files stay in memory so a busy book is not fetched from storage every time.
const FILE_CACHE_LIMIT_BYTES = 150 * 1024 * 1024;
const files = new Map<string, Buffer>();
let cachedBytes = 0;

async function readStored(bucket: string, path: string): Promise<Buffer | null> {
  const key = `${bucket}/${path}`;
  const hit = files.get(key);
  if (hit) {
    files.delete(key);
    files.set(key, hit);
    return hit;
  }
  const supabase = getAdminClient();
  if (!supabase) return null;
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) {
    console.warn('Book file download failed', bucket, path, error?.message);
    return null;
  }
  const buffer = Buffer.from(await data.arrayBuffer());
  files.set(key, buffer);
  cachedBytes += buffer.length;
  for (const [oldKey, oldBuffer] of files) {
    if (cachedBytes <= FILE_CACHE_LIMIT_BYTES || oldKey === key) break;
    files.delete(oldKey);
    cachedBytes -= oldBuffer.length;
  }
  return buffer;
}

function secret() {
  return (
    process.env.BOOK_FILE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  );
}

/** One key per reader and file version: a key leaked by one account opens nothing else. */
function fileKey(userId: string, kind: Kind, path: string) {
  return createHmac('sha256', secret()).update(`bookeep-file:v1:${userId}:${kind}:${path}`).digest();
}

/** Storage path from either a bare path or an old public URL of the bucket. */
function storagePath(value: string | null, bucket: string) {
  if (!value) return null;
  if (!value.startsWith('http://') && !value.startsWith('https://')) return value;
  const marker = `/${bucket}/`;
  const index = value.indexOf(marker);
  return index === -1 ? null : decodeURIComponent(value.slice(index + marker.length).split('?')[0]);
}

type Resolved = { userId: string; kind: Kind; bucket: string; path: string };

async function resolve(req: Request, res: Response): Promise<Resolved | null> {
  res.set('Cache-Control', 'private, no-store');
  const kind: Kind = req.query.kind === 'demo' ? 'demo' : 'full';
  const bookId = String(req.params.id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(bookId)) {
    res.status(400).json({ error: 'bad_book' });
    return null;
  }
  const supabase = getAdminClient();
  if (!supabase || !secret()) {
    res.status(503).json({ error: 'not_configured' });
    return null;
  }
  const user = await userFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'auth_required' });
    return null;
  }

  const { data: book, error } = await supabase
    .from('books')
    .select('id, published, pdf_path, demo_path')
    .eq('id', bookId)
    .maybeSingle();
  if (error || !book) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  const admin = await isAdmin(user.id);
  if (!book.published && !admin) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  // The demo is for every signed-in reader; the full book only for subscribers, testers and admins.
  if (kind === 'full' && !admin && !(await hasActiveSubscription(user.id))) {
    res.status(403).json({ error: 'subscription_required' });
    return null;
  }

  const bucket = BUCKET[kind];
  const path = storagePath((kind === 'full' ? book.pdf_path : book.demo_path) as string | null, bucket);
  if (!path) {
    res.status(404).json({ error: 'no_file' });
    return null;
  }
  return { userId: user.id, kind, bucket, path };
}

/** GET /api/books/:id/key?kind=full|demo → { key } (base64), for the reader's memory only. */
export async function bookKeyHandler(req: Request, res: Response) {
  try {
    const found = await resolve(req, res);
    if (!found) return;
    res.json({ key: fileKey(found.userId, found.kind, found.path).toString('base64') });
  } catch (error) {
    console.error('Book key failed', error);
    if (!res.headersSent) res.status(500).json({ error: 'failed' });
  }
}

/** GET /api/books/:id/file?kind=full|demo → 12-byte IV, then AES-256-GCM ciphertext and tag. */
export async function bookFileHandler(req: Request, res: Response) {
  try {
    const found = await resolve(req, res);
    if (!found) return;
    if (overLimit(found.userId)) {
      res.status(429).json({ error: 'too_many' });
      return;
    }
    const plain = await readStored(found.bucket, found.path);
    if (!plain) {
      res.status(404).json({ error: 'no_file' });
      return;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', fileKey(found.userId, found.kind, found.path), iv);
    const body = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Disposition', 'inline');
    res.send(body);
  } catch (error) {
    console.error('Book file failed', error);
    if (!res.headersSent) res.status(500).json({ error: 'failed' });
  }
}
