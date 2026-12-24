-- Book categories (topics). A book can be in several; empty means none yet.
-- Allowed values match BOOK_CATEGORIES in src/types/book.ts.

alter table public.books
  add column if not exists categories text[] not null default '{}';

alter table public.books
  drop constraint if exists books_categories_check;

alter table public.books
  add constraint books_categories_check
  check (categories <@ array['psychology', 'literature', 'thrillers', 'philosophy', 'biography']::text[]);

create index if not exists books_categories_idx on public.books using gin (categories);
