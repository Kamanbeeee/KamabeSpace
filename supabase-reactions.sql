-- 既存の Supabase プロジェクトの SQL Editor で一度実行します。
-- 配布物とコメントの絵文字リアクションを保存します。

create table if not exists public.reactions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.items(id) on delete cascade,
  comment_id uuid references public.comments(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🔥', '🎉')),
  voter_scope text not null check (voter_scope in ('guest', 'user')),
  voter_id uuid not null,
  created_at timestamptz not null default now(),
  constraint reactions_one_target check ((item_id is null) <> (comment_id is null))
);

create unique index if not exists reactions_item_vote_idx
  on public.reactions (item_id, emoji, voter_scope, voter_id)
  where item_id is not null;
create unique index if not exists reactions_comment_vote_idx
  on public.reactions (comment_id, emoji, voter_scope, voter_id)
  where comment_id is not null;
create index if not exists reactions_item_idx on public.reactions (item_id);
create index if not exists reactions_comment_idx on public.reactions (comment_id);

alter table public.reactions enable row level security;
revoke all on public.reactions from anon, authenticated;

create or replace function public.get_item_reactions(p_item_id uuid, p_visitor_id uuid)
returns table (target_type text, target_id uuid, emoji text, reaction_count bigint, selected boolean)
language sql security definer set search_path = ''
as $$
  select case when r.item_id is not null then 'item' else 'comment' end,
         coalesce(r.item_id, r.comment_id),
         r.emoji,
         count(*),
         bool_or(r.voter_scope = case when (select auth.uid()) is null then 'guest' else 'user' end
                 and r.voter_id = coalesce((select auth.uid()), p_visitor_id))
  from public.reactions r
  where r.item_id = p_item_id
     or r.comment_id in (select c.id from public.comments c where c.item_id = p_item_id)
  group by 1, 2, 3;
$$;

create or replace function public.toggle_reaction(
  p_target_type text, p_target_id uuid, p_emoji text, p_visitor_id uuid
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_scope text;
  v_voter_id uuid;
begin
  if p_target_type not in ('item', 'comment')
     or p_emoji not in ('👍', '❤️', '😂', '🔥', '🎉')
     or p_target_id is null or p_visitor_id is null then
    raise exception 'Invalid reaction';
  end if;

  v_scope := case when (select auth.uid()) is null then 'guest' else 'user' end;
  v_voter_id := coalesce((select auth.uid()), p_visitor_id);

  if p_target_type = 'item' then
    if not exists (select 1 from public.items where id = p_target_id) then
      raise exception 'Item not found';
    end if;
    delete from public.reactions
    where item_id = p_target_id and emoji = p_emoji
      and voter_scope = v_scope and voter_id = v_voter_id;
    if found then return false; end if;
    insert into public.reactions (item_id, emoji, voter_scope, voter_id)
    values (p_target_id, p_emoji, v_scope, v_voter_id);
  else
    if not exists (select 1 from public.comments where id = p_target_id) then
      raise exception 'Comment not found';
    end if;
    delete from public.reactions
    where comment_id = p_target_id and emoji = p_emoji
      and voter_scope = v_scope and voter_id = v_voter_id;
    if found then return false; end if;
    insert into public.reactions (comment_id, emoji, voter_scope, voter_id)
    values (p_target_id, p_emoji, v_scope, v_voter_id);
  end if;
  return true;
end;
$$;

revoke all on function public.get_item_reactions(uuid, uuid) from public;
revoke all on function public.toggle_reaction(text, uuid, text, uuid) from public;
grant execute on function public.get_item_reactions(uuid, uuid) to anon, authenticated;
grant execute on function public.toggle_reaction(text, uuid, text, uuid) to anon, authenticated;
