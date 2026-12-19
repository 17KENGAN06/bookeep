import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Request } from 'express';

// Server-only client. The service role / secret key bypasses RLS: never send it to the site.
// Either name works: SUPABASE_SERVICE_ROLE_KEY (legacy JWT key) or SUPABASE_SECRET_KEY (sb_secret_...).
let admin: SupabaseClient | null = null;

export function getAdminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  if (admin) return admin;
  try {
    admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (error) {
    // e.g. Node.js below 22 (no native WebSocket) or a malformed SUPABASE_URL.
    console.error('Supabase admin client failed', error instanceof Error ? error.message : error);
    return null;
  }
  return admin;
}

// A reader sends several explain requests a minute; checking each token once a minute is enough.
const TOKEN_TTL_MS = 60 * 1000;
const tokens = new Map<string, { user: User | null; at: number }>();

function bearer(req: Request) {
  const header = req.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

/** The signed-in Supabase user behind the request, or null for guests and bad tokens. */
export async function userFromRequest(req: Request): Promise<User | null> {
  const token = bearer(req);
  if (!token) return null;
  const supabase = getAdminClient();
  if (!supabase) return null;

  const now = Date.now();
  const cached = tokens.get(token);
  if (cached && now - cached.at < TOKEN_TTL_MS) return cached.user;

  const { data, error } = await supabase.auth.getUser(token);
  const user = error ? null : (data.user ?? null);
  if (tokens.size > 5000) tokens.clear();
  tokens.set(token, { user, at: now });
  return user;
}

const adminCache = new Map<string, { ok: boolean; at: number }>();

/** Site admins (public.admins). They have no usage limits. Cached for 5 minutes. */
export async function isAdmin(userId: string): Promise<boolean> {
  const cached = adminCache.get(userId);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.ok;
  const supabase = getAdminClient();
  if (!supabase) return false;
  const { data, error } = await supabase.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) return false;
  if (adminCache.size > 1000) adminCache.clear();
  adminCache.set(userId, { ok: Boolean(data), at: Date.now() });
  return Boolean(data);
}

const ACTIVE = ['trialing', 'active', 'past_due'];
const GRACE_MS = 24 * 60 * 60 * 1000;

/** Same rule as public.has_active_subscription(): admins, testers and active / trialing subscribers. */
export async function hasActiveSubscription(userId: string): Promise<boolean> {
  const supabase = getAdminClient();
  if (!supabase) return false;

  const [{ data: adminRow }, { data: testerRow }, { data: sub }] = await Promise.all([
    supabase.from('admins').select('user_id').eq('user_id', userId).maybeSingle(),
    // Testers are granted in /admin (migration 011). Before it runs the table is missing: no row.
    supabase.from('testers').select('user_id').eq('user_id', userId).maybeSingle(),
    supabase
      .from('subscriptions')
      .select('status, current_period_end')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);
  if (adminRow || testerRow) return true;
  if (!sub || !ACTIVE.includes(sub.status as string)) return false;
  const end = sub.current_period_end as string | null;
  return !end || new Date(end).getTime() > Date.now() - GRACE_MS;
}
