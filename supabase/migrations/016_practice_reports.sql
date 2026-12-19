-- AI coach: a written review of a finished call or chat ("Разборы"). The server writes it;
-- the learner reads and deletes their own.
create table if not exists public.practice_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language text not null check (language in ('en', 'fi')),
  source text not null check (source in ('chat', 'call')),
  title text not null default '',
  report jsonb not null default '{}'::jsonb,
  turns integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists practice_reports_user_idx on public.practice_reports (user_id, created_at desc);

alter table public.practice_reports enable row level security;

drop policy if exists "Users read own practice reports" on public.practice_reports;
create policy "Users read own practice reports"
on public.practice_reports for select to authenticated
using (user_id = auth.uid());

drop policy if exists "Users delete own practice reports" on public.practice_reports;
create policy "Users delete own practice reports"
on public.practice_reports for delete to authenticated
using (user_id = auth.uid());

grant select, delete on public.practice_reports to authenticated;
