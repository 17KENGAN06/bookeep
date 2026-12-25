-- 018: book files are for admins only in storage.
--
-- Readers no longer fetch PDFs from storage. The API (server/src/bookFiles.ts) reads the
-- file with the service key, checks the reader (demo: any signed-in reader; full book:
-- subscribers, testers, admins) and sends it encrypted. So:
--   1. book-pdfs: only admins may read (download / make demos in /admin). Subscribers
--      lose the direct storage access they had since migration 010.
--   2. book-demos becomes PRIVATE, readable only by admins (it was public, so anyone with
--      the link could save the demo).
-- Uploading, replacing and deleting stay admin-only as before (005, 010).
-- Run this AFTER the new site and API are deployed: the old site reads storage directly.

drop policy if exists "Public can read pdfs" on storage.objects;
drop policy if exists "Subscribers can read pdfs" on storage.objects;
drop policy if exists "Admins can read pdfs" on storage.objects;
create policy "Admins can read pdfs"
on storage.objects
for select
to authenticated
using (bucket_id = 'book-pdfs' and public.is_admin());

update storage.buckets set public = false where id in ('book-pdfs', 'book-demos');

drop policy if exists "Public can read demos" on storage.objects;
drop policy if exists "Admins can read demos" on storage.objects;
create policy "Admins can read demos"
on storage.objects
for select
to authenticated
using (bucket_id = 'book-demos' and public.is_admin());
