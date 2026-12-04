-- Personal vocabulary: sets of cards (word or phrase + translation), saved from the reader's
-- explain card or added/imported by hand, with spaced-repetition state per card.
-- Every row belongs to one account; nobody else can read it.

create table if not exists public.vocab_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  -- Set made automatically for words saved while reading this book.
  book_id uuid references public.books (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vocab_sets_user_idx on public.vocab_sets (user_id, updated_at desc);
create unique index if not exists vocab_sets_user_book_idx
  on public.vocab_sets (user_id, book_id) where book_id is not null;

create table if not exists public.vocab_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id uuid not null references public.vocab_sets (id) on delete cascade,
  term text not null check (char_length(term) between 1 and 400),
  definition text not null default '' check (char_length(definition) <= 1000),
  explanation text not null default '' check (char_length(explanation) <= 1000),
  -- Sentence from the book the word was found in (for "fill the gap").
  context text not null default '' check (char_length(context) <= 1000),
  definition_lang text,
  book_id uuid references public.books (id) on delete set null,
  page integer,
  starred boolean not null default false,
  -- Spaced repetition (SM-2 style).
  ease real not null default 2.5,
  interval_days real not null default 0,
  reps integer not null default 0,
  lapses integer not null default 0,
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vocab_cards_set_idx on public.vocab_cards (set_id, created_at);
create index if not exists vocab_cards_user_due_idx on public.vocab_cards (user_id, due_at);

alter table public.vocab_sets enable row level security;
alter table public.vocab_cards enable row level security;

drop policy if exists "Users manage own vocab sets" on public.vocab_sets;
create policy "Users manage own vocab sets"
on public.vocab_sets
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Users manage own vocab cards" on public.vocab_cards;
create policy "Users manage own vocab cards"
on public.vocab_cards
for all
to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (select 1 from public.vocab_sets s where s.id = set_id and s.user_id = auth.uid())
);

grant select, insert, update, delete on table public.vocab_sets to authenticated, service_role;
grant select, insert, update, delete on table public.vocab_cards to authenticated, service_role;
