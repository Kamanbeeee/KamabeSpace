-- 既存の KamabeSpace データベースに閲覧数を追加します。
alter table public.items
  add column if not exists view_count bigint not null default 0 check (view_count >= 0);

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
