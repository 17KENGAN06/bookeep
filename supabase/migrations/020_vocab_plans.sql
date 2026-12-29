-- Vocabulary, part 4: a plan of new words for a month or for any dates.
-- The learner picks a language, a month (or own start and end dates) and how many words a day,
-- and pastes a list of words;
-- the AI translates them once (stored in `words`). Each day's portion becomes ordinary cards in the
-- plan's own set when that day comes (words[i].card_id is then filled), so the games, the word
-- list by date and the 3 → 7 → 30 review work with them as with any other word.
-- Deleting a plan keeps the words already given; deleting its set deletes the plan.

create table if not exists public.vocab_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id uuid not null references public.vocab_sets (id) on delete cascade,
  language text not null check (language in ('en', 'fi')),
  target text not null default 'en' check (char_length(target) between 2 and 5),
  -- First and last day of the plan (a whole month, or the learner's own dates; at most a year).
  start_date date not null,
  end_date date not null,
  per_day smallint not null check (per_day between 1 and 50),
  -- [{ "term": "...", "definition": "...", "example": "...", "card_id": null | uuid }]
  words jsonb not null default '[]'::jsonb check (jsonb_typeof(words) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 366)
);

create index if not exists vocab_plans_user_idx on public.vocab_plans (user_id, start_date);

alter table public.vocab_plans enable row level security;

-- Same rule as the rest of the vocabulary: reading your own always, writing with a subscription.
drop policy if exists "Users read own vocab plans" on public.vocab_plans;
drop policy if exists "Subscribers write own vocab plans" on public.vocab_plans;
create policy "Users read own vocab plans"
on public.vocab_plans for select to authenticated
using (user_id = auth.uid());
create policy "Subscribers write own vocab plans"
on public.vocab_plans for all to authenticated
using (user_id = auth.uid() and public.has_active_subscription())
with check (
  user_id = auth.uid()
  and public.has_active_subscription()
  and exists (select 1 from public.vocab_sets s where s.id = set_id and s.user_id = auth.uid())
);

grant select, insert, update, delete on table public.vocab_plans to authenticated, service_role;
