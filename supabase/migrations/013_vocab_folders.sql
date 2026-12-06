-- Vocabulary, part 2:
--  * folders that group sets (a set is in one folder or in none);
--  * a simple example sentence per card ("example"), next to the sentence from the book;
--  * the vocabulary is a subscription feature: anyone keeps reading their own words, but
--    adding, changing and studying (which saves progress) needs has_active_subscription()
--    (subscribers, testers and admins — see 011_testers.sql).

create table if not exists public.vocab_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vocab_folders_user_idx on public.vocab_folders (user_id, title);

alter table public.vocab_sets
  add column if not exists folder_id uuid references public.vocab_folders (id) on delete set null;

create index if not exists vocab_sets_folder_idx on public.vocab_sets (folder_id);

alter table public.vocab_cards
  add column if not exists example text not null default '';

alter table public.vocab_cards drop constraint if exists vocab_cards_example_check;
alter table public.vocab_cards
  add constraint vocab_cards_example_check check (char_length(example) <= 500);

alter table public.vocab_folders enable row level security;

-- Reading your own words: always. Writing: with a subscription.
drop policy if exists "Users manage own vocab sets" on public.vocab_sets;
drop policy if exists "Users read own vocab sets" on public.vocab_sets;
drop policy if exists "Subscribers write own vocab sets" on public.vocab_sets;
create policy "Users read own vocab sets"
on public.vocab_sets for select to authenticated
using (user_id = auth.uid());
create policy "Subscribers write own vocab sets"
on public.vocab_sets for all to authenticated
using (user_id = auth.uid() and public.has_active_subscription())
with check (
  user_id = auth.uid()
  and public.has_active_subscription()
  and (folder_id is null or exists (select 1 from public.vocab_folders f where f.id = folder_id and f.user_id = auth.uid()))
);

drop policy if exists "Users manage own vocab cards" on public.vocab_cards;
drop policy if exists "Users read own vocab cards" on public.vocab_cards;
drop policy if exists "Subscribers write own vocab cards" on public.vocab_cards;
create policy "Users read own vocab cards"
on public.vocab_cards for select to authenticated
using (user_id = auth.uid());
create policy "Subscribers write own vocab cards"
on public.vocab_cards for all to authenticated
using (user_id = auth.uid() and public.has_active_subscription())
with check (
  user_id = auth.uid()
  and public.has_active_subscription()
  and exists (select 1 from public.vocab_sets s where s.id = set_id and s.user_id = auth.uid())
);

drop policy if exists "Users read own vocab folders" on public.vocab_folders;
drop policy if exists "Subscribers write own vocab folders" on public.vocab_folders;
create policy "Users read own vocab folders"
on public.vocab_folders for select to authenticated
using (user_id = auth.uid());
create policy "Subscribers write own vocab folders"
on public.vocab_folders for all to authenticated
using (user_id = auth.uid() and public.has_active_subscription())
with check (user_id = auth.uid() and public.has_active_subscription());

grant select, insert, update, delete on table public.vocab_folders to authenticated, service_role;
