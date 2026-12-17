-- Supabase の SQL Editor で一度だけ実行します。
-- 最後に Auth > Users で確認した自分の UID を site_admin に登録してください。

create table if not exists public.site_admin (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  category text not null check (char_length(category) between 1 and 40),
  description text not null default '',
  version text not null default '' check (char_length(version) <= 30),
  tags text[] not null default '{}',
  download_url text not null check (download_url ~* '^https?://'),
  download_count bigint not null default 0 check (download_count >= 0),
  view_count bigint not null default 0 check (view_count >= 0),
  storage_path text,
  thumbnail_path text,
  image_paths text[] not null default '{}',
  video_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_path text check (avatar_path is null or avatar_path like id::text || '/%'),
  discord_url text not null default '' check (discord_url = '' or (char_length(discord_url) <= 500 and discord_url ~* '^https://')),
  github_url text not null default '' check (github_url = '' or (char_length(github_url) <= 500 and github_url ~* '^https://')),
  x_url text not null default '' check (x_url = '' or (char_length(x_url) <= 500 and x_url ~* '^https://')),
  youtube_url text not null default '' check (youtube_url = '' or (char_length(youtube_url) <= 500 and youtube_url ~* '^https://')),
  updated_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  author_id uuid references auth.users(id) on delete cascade,
  guest_secret_hash text,
  author_name text not null check (char_length(author_name) between 1 and 40),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comment_author_check check (
    (author_id is not null and guest_secret_hash is null) or
    (author_id is null and guest_secret_hash ~ '^[0-9a-f]{32}$')
  )
);

create index if not exists comments_item_created_idx on public.comments (item_id, created_at);

create or replace function public.keep_comment_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.item_id is distinct from old.item_id
     or new.author_id is distinct from old.author_id
     or new.guest_secret_hash is distinct from old.guest_secret_hash then
    raise exception 'Comment ownership cannot be changed';
  end if;
  return new;
end;
$$;
create trigger keep_comment_identity_before_update
  before update on public.comments
  for each row execute function public.keep_comment_identity();

alter table public.site_admin enable row level security;
alter table public.items enable row level security;
alter table public.profiles enable row level security;
alter table public.comments enable row level security;

create policy "Admin can read own role" on public.site_admin
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Anyone can read items" on public.items
  for select to anon, authenticated using (true);
create policy "Admin can add items" on public.items
  for insert to authenticated with check (
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can edit items" on public.items
  for update to authenticated using (
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can delete items" on public.items
  for delete to authenticated using (
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );

create policy "Anyone can read profiles" on public.profiles
  for select to anon, authenticated using (true);
create policy "Members can create own profile" on public.profiles
  for insert to authenticated with check (
    id = (select auth.uid()) and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );
create policy "Members can edit own profile" on public.profiles
  for update to authenticated using (
    id = (select auth.uid()) and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  ) with check (
    id = (select auth.uid()) and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );

create policy "Anyone can read comments" on public.comments
  for select to anon, authenticated using (true);
create policy "Signed in visitors can comment" on public.comments
  for insert to authenticated with check (
    author_id = (select auth.uid()) and guest_secret_hash is null
  );
create policy "Author or admin can edit comments" on public.comments
  for update to authenticated using (
    author_id = (select auth.uid()) or
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  ) with check (
    author_id = (select auth.uid()) or
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Author or admin can delete comments" on public.comments
  for delete to authenticated using (
    author_id = (select auth.uid()) or
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );

revoke all on public.site_admin, public.items, public.profiles, public.comments from anon, authenticated;
grant select on public.site_admin to authenticated;
grant select on public.items, public.profiles to anon, authenticated;
grant select (id, item_id, author_id, author_name, body, created_at, updated_at)
  on public.comments to anon, authenticated;
grant insert, update on public.items, public.profiles to authenticated;
grant delete on public.items to authenticated;
grant insert, update, delete on public.comments to authenticated;

create or replace function public.record_download(p_item_id uuid)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_count bigint;
begin
  update public.items
    set download_count = download_count + 1
    where id = p_item_id
    returning download_count into v_count;
  return v_count;
end;
$$;
revoke all on function public.record_download(uuid) from public;
grant execute on function public.record_download(uuid) to anon, authenticated;

create or replace function public.record_view(p_item_id uuid)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_count bigint;
begin
  update public.items
    set view_count = view_count + 1
    where id = p_item_id
    returning view_count into v_count;
  return v_count;
end;
$$;
revoke all on function public.record_view(uuid) from public;
grant execute on function public.record_view(uuid) to anon, authenticated;

create or replace function public.create_guest_comment(
  p_item_id uuid, p_name text, p_body text, p_secret text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if p_secret !~ '^[0-9a-f]{64}$' or char_length(p_name) not between 1 and 40
     or char_length(p_body) not between 1 and 1000 then
    raise exception 'Invalid comment';
  end if;
  insert into public.comments (item_id, author_name, body, guest_secret_hash)
  values (p_item_id, p_name, p_body, pg_catalog.md5(p_secret))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.edit_guest_comment(
  p_comment_id uuid, p_secret text, p_name text, p_body text
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_secret !~ '^[0-9a-f]{64}$' or char_length(p_name) not between 1 and 40
     or char_length(p_body) not between 1 and 1000 then
    return false;
  end if;
  update public.comments set author_name = p_name, body = p_body, updated_at = now()
  where id = p_comment_id and author_id is null
    and guest_secret_hash = pg_catalog.md5(p_secret);
  return found;
end;
$$;

create or replace function public.delete_guest_comment(
  p_comment_id uuid, p_secret text
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_secret !~ '^[0-9a-f]{64}$' then return false; end if;
  delete from public.comments
  where id = p_comment_id and author_id is null
    and guest_secret_hash = pg_catalog.md5(p_secret);
  return found;
end;
$$;

revoke all on function public.create_guest_comment(uuid,text,text,text) from public;
revoke all on function public.edit_guest_comment(uuid,text,text,text) from public;
revoke all on function public.delete_guest_comment(uuid,text) from public;
grant execute on function public.create_guest_comment(uuid,text,text,text) to anon, authenticated;
grant execute on function public.edit_guest_comment(uuid,text,text,text) to anon, authenticated;
grant execute on function public.delete_guest_comment(uuid,text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('downloads', 'downloads', true, 52428800)
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-images', 'item-images', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-videos', 'item-videos', true, 52428800, array['video/mp4','video/webm'])
on conflict (id) do nothing;

create policy "Admin can upload downloads" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'downloads' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can list downloads" on storage.objects
  for select to authenticated using (
    bucket_id = 'downloads' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );
create policy "Admin can remove downloads" on storage.objects
  for delete to authenticated using (
    bucket_id = 'downloads' and
    exists (select 1 from public.site_admin where user_id = (select auth.uid()))
  );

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

create policy "Members can upload own avatar" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars' and
    (storage.foldername(name))[1] = (select auth.uid())::text and
    coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );
create policy "Members can list own avatar" on storage.objects
  for select to authenticated using (
    bucket_id = 'avatars' and
    (storage.foldername(name))[1] = (select auth.uid())::text and
    coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );
create policy "Members can remove own avatar" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars' and
    (storage.foldername(name))[1] = (select auth.uid())::text and
    coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );

-- 自分のアカウントを作成した後、次の例の UID を実際の UID に置き換えて実行:
-- insert into public.site_admin (user_id) values ('00000000-0000-0000-0000-000000000000');
