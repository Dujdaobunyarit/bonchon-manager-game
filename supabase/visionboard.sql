-- Vision Board 2027 wall (visionboard/). Separate from the game: its own schema vb, bucket and change signal.
-- Browsers get only the vb_* functions, the vb_tick counter and uploads into the visionboard bucket.
-- Each device keeps a random key in localStorage; only its sha256 is stored, so nobody else can edit that device's board or comments.
create schema if not exists vb;
revoke all on schema vb from public, anon, authenticated;

create table if not exists vb.boards(
  id uuid primary key default gen_random_uuid(),
  owner text not null unique,
  name text not null, dept text not null, word text not null default '', goal text not null default '',
  img text not null, w int not null default 4, h int not null default 3,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists vb.hearts(
  board uuid not null references vb.boards(id) on delete cascade,
  voter text not null, at timestamptz not null default now(), primary key(board, voter));
create table if not exists vb.comments(
  id uuid primary key default gen_random_uuid(),
  board uuid not null references vb.boards(id) on delete cascade,
  author text not null, name text not null, body text not null, at timestamptz not null default now());
create index if not exists vb_comments_board on vb.comments(board, at);
alter table vb.boards enable row level security;
alter table vb.hearts enable row level security;
alter table vb.comments enable row level security;

create table if not exists public.vb_tick(id int primary key default 1 check (id = 1), rev bigint not null default 0);
insert into public.vb_tick(id) values (1) on conflict do nothing;
alter table public.vb_tick enable row level security;
drop policy if exists vb_tick_read on public.vb_tick;
create policy vb_tick_read on public.vb_tick for select to anon, authenticated using (true);
revoke all on public.vb_tick from anon, authenticated;
grant select on public.vb_tick to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'vb_tick') then
    alter publication supabase_realtime add table public.vb_tick;
  end if;
end $$;

-- helpers
create or replace function vb.h(p uuid) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select encode(sha256(convert_to('vb:' || p::text, 'UTF8')), 'hex') $$;
create or replace function vb.bump() returns void language sql set search_path = pg_catalog, pg_temp as $$
  update public.vb_tick set rev = rev + 1 where id = 1 $$;
create or replace function vb.txt(x jsonb, k text, n int) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select left(btrim(coalesce(x->>k, '')), n) $$;
create or replace function vb.is_admin(p_token uuid) returns boolean language sql stable set search_path = pg_catalog, pg_temp as $$
  select exists(select 1 from game.sessions s where s.token = p_token and s.is_admin) $$;

-- everything the wall shows, for this device
create or replace function public.vb_list(p_key uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare me text := case when p_key is null then '' else vb.h(p_key) end;
begin
  return jsonb_build_object('boards', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'dept', b.dept, 'word', b.word, 'goal', b.goal, 'img', b.img, 'w', b.w, 'h', b.h,
      'at', (extract(epoch from b.created_at) * 1000)::bigint, 'mine', b.owner = me,
      'hearts', (select count(*) from vb.hearts x where x.board = b.id),
      'liked', exists(select 1 from vb.hearts x where x.board = b.id and x.voter = me),
      'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'body', c.body,
          'at', (extract(epoch from c.at) * 1000)::bigint, 'mine', c.author = me) order by c.at)
        from vb.comments c where c.board = b.id), '[]'::jsonb)
    ) order by b.created_at) from vb.boards b), '[]'::jsonb));
end $$;

-- create or replace this device's board
create or replace function public.vb_save(p_key uuid, p_body jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare me text; n text := vb.txt(p_body, 'name', 40); d text := vb.txt(p_body, 'dept', 30); im text := vb.txt(p_body, 'img', 80); bid uuid;
begin
  if p_key is null then return jsonb_build_object('error', 'no_key'); end if;
  me := vb.h(p_key);
  if n = '' or d not in ('Marketing','HR','Training','Operations','Finance','R&D','อื่น ๆ') then return jsonb_build_object('error', 'ใส่ชื่อเล่นและเลือกแผนก'); end if;
  if im !~ '^[0-9a-f-]{36}\.jpg$' then return jsonb_build_object('error', 'ไม่พบรูป'); end if;
  insert into vb.boards(owner, name, dept, word, goal, img, w, h)
  values (me, n, d, vb.txt(p_body, 'word', 30), vb.txt(p_body, 'goal', 160), im,
          least(10000, greatest(1, coalesce((p_body->>'w')::int, 4))), least(10000, greatest(1, coalesce((p_body->>'h')::int, 3))))
  on conflict (owner) do update set name = excluded.name, dept = excluded.dept, word = excluded.word, goal = excluded.goal,
    img = excluded.img, w = excluded.w, h = excluded.h, updated_at = now()
  returning id into bid;
  perform vb.bump();
  return jsonb_build_object('id', bid);
exception when invalid_text_representation or numeric_value_out_of_range then
  return jsonb_build_object('error', 'ข้อมูลไม่ถูกต้อง');
end $$;

create or replace function public.vb_delete_mine(p_key uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from vb.boards where owner = vb.h(p_key);
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vb_heart(p_key uuid, p_board uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare me text := vb.h(p_key);
begin
  if exists(select 1 from vb.hearts where board = p_board and voter = me) then
    delete from vb.hearts where board = p_board and voter = me;
  elsif exists(select 1 from vb.boards where id = p_board) then
    insert into vb.hearts(board, voter) values (p_board, me) on conflict do nothing;
  end if;
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vb_comment(p_key uuid, p_board uuid, p_name text, p_body text) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare me text := vb.h(p_key); n text := left(btrim(coalesce(p_name, '')), 40); t text := left(btrim(coalesce(p_body, '')), 200);
begin
  if n = '' or t = '' then return jsonb_build_object('error', 'ใส่ชื่อเล่นและข้อความ'); end if;
  if not exists(select 1 from vb.boards where id = p_board) then return jsonb_build_object('error', 'ไม่พบบอร์ดนี้'); end if;
  if (select count(*) from vb.comments where author = me) >= 100 then return jsonb_build_object('error', 'คอมเมนต์ครบ 100 ข้อความแล้ว'); end if;
  insert into vb.comments(board, author, name, body) values (p_board, me, n, t);
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vb_comment_delete(p_key uuid, p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from vb.comments where id = p_id and author = vb.h(p_key);
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

-- organiser moderation: the game's admin login (mm_login) gives the token
create or replace function public.vb_admin_delete(p_token uuid, p_board uuid, p_comment uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not vb.is_admin(p_token) then return jsonb_build_object('error', 'ต้องล็อกอินแอดมินก่อน'); end if;
  if p_board is not null then delete from vb.boards where id = p_board; end if;
  if p_comment is not null then delete from vb.comments where id = p_comment; end if;
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.vb_list(uuid), public.vb_save(uuid, jsonb), public.vb_delete_mine(uuid), public.vb_heart(uuid, uuid),
  public.vb_comment(uuid, uuid, text, text), public.vb_comment_delete(uuid, uuid), public.vb_admin_delete(uuid, uuid, uuid) from public;
grant execute on function public.vb_list(uuid), public.vb_save(uuid, jsonb), public.vb_delete_mine(uuid), public.vb_heart(uuid, uuid),
  public.vb_comment(uuid, uuid, text, text), public.vb_comment_delete(uuid, uuid), public.vb_admin_delete(uuid, uuid, uuid) to anon, authenticated;

-- photos: public bucket, JPEG only (the page converts), 3 MB; browsers may only add new files named <uuid>.jpg
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('visionboard', 'visionboard', true, 3145728, array['image/jpeg']) on conflict (id) do nothing;
drop policy if exists vb_upload on storage.objects;
create policy vb_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'visionboard' and name ~ '^[0-9a-f-]{36}\.jpg$');
