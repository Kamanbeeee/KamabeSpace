-- 既存の KamabeSpace に紹介画像と長い Markdown 説明を追加します。
alter table public.items
  add column if not exists image_paths text[] not null default '{}' check (cardinality(image_paths) <= 4);

alter table public.items drop constraint if exists items_description_check;
alter table public.items add constraint items_description_check
  check (char_length(description) <= 10000);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-images', 'item-images', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;

create policy "Admin can upload item images" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'item-images' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can list item images" on storage.objects
  for select to authenticated using (
    bucket_id = 'item-images' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can remove item images" on storage.objects
  for delete to authenticated using (
    bucket_id = 'item-images' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
