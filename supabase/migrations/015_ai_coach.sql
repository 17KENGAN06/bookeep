-- AI coach (the "AI-тренер" section):
--  * practice_log: one row per practice turn (chat message, call turn, drill, level test), with the
--    types of mistakes found. The server writes it with the service role; readers see their own rows.
--  * practice_profile: the learner's weak spots and strengths per language, written by the server
--    from the log (summary refreshed about once a week), plus the last level-test result.
-- Both are read by the site for the coach dashboard. Nothing here is visible to other users.

create table if not exists public.practice_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  language text not null check (language in ('en', 'fi')),
  source text not null check (source in ('chat', 'call', 'drill', 'test')),
  -- Mistake types found in this turn (a type can repeat). Empty = no mistakes.
  categories text[] not null default '{}',
  -- A few examples: [{"c": "tenses", "wrong": "I go yesterday", "right": "I went yesterday"}]
  examples jsonb not null default '[]'::jsonb,
  -- Drills and tests: how many items were right out of how many.
  correct integer,
  total integer,
  -- Drill topic (a mistake type) when source = 'drill'.
  focus text,
  created_at timestamptz not null default now()
);

create index if not exists practice_log_user_idx on public.practice_log (user_id, language, created_at desc);

alter table public.practice_log enable row level security;

drop policy if exists "Users read own practice log" on public.practice_log;
create policy "Users read own practice log"
on public.practice_log for select to authenticated
using (user_id = auth.uid());

create table if not exists public.practice_profile (
  user_id uuid not null references auth.users (id) on delete cascade,
  language text not null check (language in ('en', 'fi')),
  -- Short description of the learner, in the site language it was written for.
  summary text not null default '',
  summary_lang text not null default 'en',
  strengths jsonb not null default '[]'::jsonb,
  -- [{"category": "articles", "tip": "..."}], most important first.
  focus jsonb not null default '[]'::jsonb,
  -- The model's estimate from the conversations, and the last level test.
  level_estimate text,
  test_level text,
  test_at timestamptz,
  summary_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, language)
);

alter table public.practice_profile enable row level security;

drop policy if exists "Users read own practice profile" on public.practice_profile;
create policy "Users read own practice profile"
on public.practice_profile for select to authenticated
using (user_id = auth.uid());

-- Writes come only from the server (service role bypasses RLS), so no insert/update policies.
grant select on public.practice_log to authenticated;
grant select on public.practice_profile to authenticated;
