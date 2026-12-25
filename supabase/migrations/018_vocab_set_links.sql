-- Vocabulary, part 3: a word can be in more than one set.
-- A card keeps its own set (set_id, e.g. the book it was saved from) and its date (created_at);
-- vocab_set_cards adds it to other sets as well, without copying it, so its review steps stay one.
-- Removing a word from such a set only removes the link.

create table if not exists public.vocab_set_cards (
  set_id uuid not null references public.vocab_sets (id) on delete cascade,
  card_id uuid not null references public.vocab_cards (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (set_id, card_id)
);

create index if not exists vocab_set_cards_user_idx on public.vocab_set_cards (user_id);
create index if not exists vocab_set_cards_card_idx on public.vocab_set_cards (card_id);

alter table public.vocab_set_cards enable row level security;

-- Same rule as the rest of the vocabulary: reading your own always, writing with a subscription.
drop policy if exists "Users read own vocab set links" on public.vocab_set_cards;
drop policy if exists "Subscribers write own vocab set links" on public.vocab_set_cards;
create policy "Users read own vocab set links"
on public.vocab_set_cards for select to authenticated
using (user_id = auth.uid());
create policy "Subscribers write own vocab set links"
on public.vocab_set_cards for all to authenticated
using (user_id = auth.uid() and public.has_active_subscription())
with check (
  user_id = auth.uid()
  and public.has_active_subscription()
  and exists (select 1 from public.vocab_sets s where s.id = set_id and s.user_id = auth.uid())
  and exists (select 1 from public.vocab_cards c where c.id = card_id and c.user_id = auth.uid())
);

grant select, insert, delete on table public.vocab_set_cards to authenticated, service_role;
