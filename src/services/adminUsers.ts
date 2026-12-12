import { getSupabaseClient } from '@/services/supabase';

export type AdminUser = {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  is_admin: boolean;
  is_tester: boolean;
  subscription_status: string | null;
  subscription_end: string | null;
};

/** Accounts for the admin panel (admin_list_users, migration 011). Testers first, then newest. */
export async function fetchAdminUsers(search: string): Promise<AdminUser[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('admin_list_users', { p_search: search.trim() || null, p_limit: 100 });
  if (error) throw error;
  return (data as AdminUser[] | null) ?? [];
}

/** Gives or takes the tester flag: full access without Stripe. */
export async function setTester(userId: string, enabled: boolean) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  const { error } = await supabase.rpc('admin_set_tester', { p_user_id: userId, p_enabled: enabled });
  if (error) throw error;
}

export type AdminUserOverview = AdminUser & {
  provider: string | null;
  subscription_manual: boolean;
  last_read_at: string | null;
  books_started: number;
  pages_week: number;
  pages_total: number;
  words_saved: number;
  explains_total: number;
};

export type AdminUserStats = {
  total: number;
  new_today: number;
  new_week: number;
  new_month: number;
  active_week: number;
  premium: number;
};

export type AdminUserFilter = 'all' | 'new' | 'active' | 'premium';

/** True when the database has no such function yet: migration 014 was not run. */
export function isMissingFunction(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code === 'PGRST202' || code === '42883';
}

/** Users with their activity (admin_users_overview, migration 014). Newest first. */
export async function fetchAdminUsersOverview(search: string, filter: AdminUserFilter): Promise<AdminUserOverview[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('admin_users_overview', {
    p_search: search.trim() || null,
    p_filter: filter,
    p_limit: 200,
  });
  if (error) throw error;
  return ((data as AdminUserOverview[] | null) ?? []).map((row) => ({
    ...row,
    books_started: Number(row.books_started ?? 0),
    pages_week: Number(row.pages_week ?? 0),
    pages_total: Number(row.pages_total ?? 0),
    words_saved: Number(row.words_saved ?? 0),
    explains_total: Number(row.explains_total ?? 0),
  }));
}

export async function fetchAdminUserStats(): Promise<AdminUserStats | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('admin_user_stats');
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Record<keyof AdminUserStats, number | string> | undefined;
  if (!row) return null;
  return {
    total: Number(row.total),
    new_today: Number(row.new_today),
    new_week: Number(row.new_week),
    new_month: Number(row.new_month),
    active_week: Number(row.active_week),
    premium: Number(row.premium),
  };
}

/**
 * Premium by hand: days > 0 adds that many days, null gives it with no end, 0 takes it away.
 * Returns the new end date (null = no end). Refuses accounts with a live Stripe subscription.
 */
export async function setPremium(userId: string, days: number | null) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.rpc('admin_set_premium', { p_user_id: userId, p_days: days });
  if (error) throw error;
  return (data as string | null) ?? null;
}

/** The error admin_set_premium raises for a paying Stripe subscriber. */
export function isStripeManaged(error: unknown) {
  const value = error as { hint?: string; message?: string } | null;
  return value?.hint === 'stripe' || value?.message === 'stripe subscription';
}
