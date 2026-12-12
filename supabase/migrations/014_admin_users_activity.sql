-- BookKeep: users panel in /admin. Run in Supabase SQL Editor after 013.
--
--   1. subscriptions.granted_by / granted_at: marks Premium given by hand from /admin.
--   2. admin_user_stats(): totals for the top of the panel (all, new, active, Premium).
--   3. admin_users_overview(): users, newest first, with what they did on the site:
--      last reading, books started, pages read, saved words, explanations asked.
--   4. admin_set_premium(): gives Premium for N days (or with no end), or takes it back.
--      A paying Stripe subscription is never changed from here.
-- Every function refuses anyone who is not in public.admins.

alter table public.subscriptions
  add column if not exists granted_by uuid references auth.users (id) on delete set null,
  add column if not exists granted_at timestamptz;

-- Totals ---------------------------------------------------------------------------------

drop function if exists public.admin_user_stats();
create or replace function public.admin_user_stats()
returns table (
  total bigint,
  new_today bigint,
  new_week bigint,
  new_month bigint,
  active_week bigint,
  premium bigint
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'not admin' using errcode = '42501';
  end if;

  return query
  select
    (select count(*) from auth.users),
    (select count(*) from auth.users where created_at > now() - interval '1 day'),
    (select count(*) from auth.users where created_at > now() - interval '7 days'),
    (select count(*) from auth.users where created_at > now() - interval '30 days'),
    (select count(*) from auth.users u
      where u.last_sign_in_at > now() - interval '7 days'
         or exists (select 1 from public.reading_activity a
                    where a.user_id = u.id and a.read_date > current_date - 7)),
    (select count(*) from public.subscriptions s
      where s.status in ('trialing', 'active', 'past_due')
        and (s.current_period_end is null or s.current_period_end > now() - interval '1 day'));
end;
$$;

revoke all on function public.admin_user_stats() from public, anon;
grant execute on function public.admin_user_stats() to authenticated;

-- Users with activity --------------------------------------------------------------------

-- p_filter: 'all' | 'new' (last 7 days) | 'premium' | 'active' (read or signed in, last 7 days)
drop function if exists public.admin_users_overview(text, text, integer);
create or replace function public.admin_users_overview(
  p_search text default null,
  p_filter text default 'all',
  p_limit integer default 100
)
returns table (
  id uuid,
  email text,
  provider text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  is_admin boolean,
  is_tester boolean,
  subscription_status text,
  subscription_end timestamptz,
  subscription_manual boolean,
  last_read_at timestamptz,
  books_started bigint,
  pages_week bigint,
  pages_total bigint,
  words_saved bigint,
  explains_total bigint
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'not admin' using errcode = '42501';
  end if;

  return query
  with base as (
    select u.*
    from auth.users u
    where (coalesce(trim(p_search), '') = '' or u.email ilike '%' || trim(p_search) || '%')
  )
  select
    u.id,
    u.email::text,
    coalesce(u.raw_app_meta_data ->> 'provider', 'email')::text,
    u.created_at,
    u.last_sign_in_at,
    exists (select 1 from public.admins a where a.user_id = u.id),
    exists (select 1 from public.testers t where t.user_id = u.id),
    s.status,
    s.current_period_end,
    (s.user_id is not null and s.stripe_subscription_id is null),
    rp.last_read_at,
    coalesce(rp.books, 0),
    coalesce(ra.pages_week, 0),
    coalesce(ra.pages_total, 0),
    coalesce(vc.words, 0),
    coalesce(eu.requests, 0)
  from base u
  left join public.subscriptions s on s.user_id = u.id
  left join lateral (
    select max(p.last_read_at) as last_read_at, count(*) as books
    from public.reading_progress p where p.user_id = u.id
  ) rp on true
  left join lateral (
    select
      sum(a.pages_read) filter (where a.read_date > current_date - 7) as pages_week,
      sum(a.pages_read) as pages_total
    from public.reading_activity a where a.user_id = u.id
  ) ra on true
  left join lateral (
    select count(*) as words from public.vocab_cards c where c.user_id = u.id
  ) vc on true
  left join lateral (
    select sum(e.requests) as requests from public.explain_usage e where e.key = 'u:' || u.id::text
  ) eu on true
  where case coalesce(p_filter, 'all')
    when 'new' then u.created_at > now() - interval '7 days'
    when 'premium' then s.status in ('trialing', 'active', 'past_due')
      and (s.current_period_end is null or s.current_period_end > now() - interval '1 day')
    when 'active' then u.last_sign_in_at > now() - interval '7 days'
      or coalesce(ra.pages_week, 0) > 0
    else true
  end
  order by u.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

revoke all on function public.admin_users_overview(text, text, integer) from public, anon;
grant execute on function public.admin_users_overview(text, text, integer) to authenticated;

-- Premium by hand ------------------------------------------------------------------------

-- p_days > 0: Premium until now() + p_days (added on top of a manual grant that is still running).
-- p_days null: Premium with no end date. p_days <= 0: take manual Premium away.
drop function if exists public.admin_set_premium(uuid, integer);
create or replace function public.admin_set_premium(p_user_id uuid, p_days integer)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.subscriptions%rowtype;
  running boolean;
  new_end timestamptz;
begin
  if not public.is_admin() then
    raise exception 'not admin' using errcode = '42501';
  end if;

  select * into current_row from public.subscriptions where user_id = p_user_id;
  running := found
    and current_row.status in ('trialing', 'active', 'past_due')
    and (current_row.current_period_end is null or current_row.current_period_end > now());

  -- A live Stripe subscription belongs to Stripe: its webhook would undo any change here.
  if running and current_row.stripe_subscription_id is not null then
    raise exception 'stripe subscription' using errcode = 'P0001', hint = 'stripe';
  end if;

  if p_days is not null and p_days <= 0 then
    update public.subscriptions
    set status = 'canceled', current_period_end = now(), granted_by = auth.uid(), granted_at = now()
    where user_id = p_user_id;
    return null;
  end if;

  if p_days is null then
    new_end := null;
  elsif running and current_row.current_period_end is not null then
    new_end := current_row.current_period_end + make_interval(days => p_days);
  else
    new_end := now() + make_interval(days => p_days);
  end if;

  insert into public.subscriptions (user_id, plan, status, current_period_end, granted_by, granted_at)
  values (p_user_id, 'premium', 'active', new_end, auth.uid(), now())
  on conflict (user_id) do update
    set plan = 'premium',
        status = 'active',
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = false,
        granted_by = excluded.granted_by,
        granted_at = excluded.granted_at;

  return new_end;
end;
$$;

revoke all on function public.admin_set_premium(uuid, integer) from public, anon;
grant execute on function public.admin_set_premium(uuid, integer) to authenticated;
