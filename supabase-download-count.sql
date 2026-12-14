-- 既存の KamabeSpace データベースにダウンロード数を追加します。
alter table public.items
  add column if not exists download_count bigint not null default 0 check (download_count >= 0);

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
