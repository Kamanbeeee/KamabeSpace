-- 既存の KamabeSpace に説明用動画の保存先を追加します。一度だけ実行してください。
alter table public.items
  add column if not exists video_paths text[] not null default '{}';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-videos', 'item-videos', true, 52428800, array['video/mp4','video/webm'])
on conflict (id) do nothing;

create policy "Admin can upload item videos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'item-videos' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can list item videos" on storage.objects
  for select to authenticated using (
    bucket_id = 'item-videos' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can remove item videos" on storage.objects
  for delete to authenticated using (
    bucket_id = 'item-videos' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
