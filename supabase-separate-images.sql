-- 既存サイトのサムネイルと説明用画像を分け、画像の枚数制限を解除します。
alter table public.items
  add column if not exists thumbnail_path text;

-- 既存の配布物は、これまでの先頭画像をサムネイルとして引き継ぎます。
update public.items
set thumbnail_path = image_paths[1]
where thumbnail_path is null and cardinality(image_paths) > 0;

alter table public.items drop constraint if exists items_image_paths_check;
alter table public.items drop constraint if exists items_description_check;
