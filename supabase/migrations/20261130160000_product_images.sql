-- =====================================================================
-- Product photos uploaded by farmers
--
-- Public bucket `product-images`, one folder per farm:
--   product-images/<farm_id>/<timestamp>-<random>.webp
--
-- Size is kept small on purpose to save storage: the app resizes photos to
-- at most 1200px and compresses them to under ~300 KB before uploading, and
-- the bucket itself refuses anything over 500 KB or that is not an image.
--
-- A farmer may only upload into / delete from their own farm's folder.
-- Anyone can view the photos (they are shown on the public marketplace).
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 512000, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "product-images: farmers upload to own folder" on storage.objects;
create policy "product-images: farmers upload to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select public.my_farm_id())::text
  );

drop policy if exists "product-images: farmers delete own photos" on storage.objects;
create policy "product-images: farmers delete own photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select public.my_farm_id())::text
  );

-- Needed so the delete policy above can see the farmer's own rows.
drop policy if exists "product-images: farmers see own photos" on storage.objects;
create policy "product-images: farmers see own photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select public.my_farm_id())::text
  );
