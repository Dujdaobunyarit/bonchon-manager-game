-- Vision Board 2027: extra admins, separate from the game's single admin (game.config admin_user).
-- Run after supabase/visionboard_team.sql. The page tries vb_login first, then the game's mm_login.
create table if not exists vb.admins(username text primary key, pw_hash text not null);
alter table vb.admins enable row level security;
create table if not exists vb.admin_sessions(token uuid primary key default gen_random_uuid(), username text not null, at timestamptz not null default now());
alter table vb.admin_sessions enable row level security;

create or replace function vb.is_admin(p_token uuid) returns boolean language sql stable set search_path = pg_catalog, pg_temp as $$
  select exists(select 1 from game.sessions s where s.token = p_token and s.is_admin)
      or exists(select 1 from vb.admin_sessions a where a.token = p_token and a.at > now() - interval '2 days') $$;

create or replace function public.vb_login(p_id text, p_password text) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare u text := lower(btrim(coalesce(p_id, ''))); tok uuid;
begin
  if not exists(select 1 from vb.admins a where a.username = u
                and a.pw_hash = encode(sha256(convert_to(coalesce(p_password, ''), 'UTF8')), 'hex')) then
    return jsonb_build_object('error', 'ชื่อหรือรหัสผ่านไม่ถูกต้อง');
  end if;
  insert into vb.admin_sessions(username) values (u) returning token into tok;
  return jsonb_build_object('token', tok, 'admin', true);
end $$;
revoke all on function public.vb_login(text, text) from public;
grant execute on function public.vb_login(text, text) to anon, authenticated;

-- First-login setup (added later, migration visionboard_admin_first_login): a row with pw_hash null can be
-- claimed once before claim_until; that first login's password becomes the admin's password.
alter table vb.admins alter column pw_hash drop not null;
alter table vb.admins add column if not exists claim_until timestamptz;
-- (vb_login with the claim branch is in the live database; see the migration of the same name.)
-- Open a new admin for 30 minutes, then they log in once on the page to set their own password:
--   insert into vb.admins(username, claim_until) values ('kes', now() + interval '30 minutes')
--   on conflict (username) do update set pw_hash = null, claim_until = excluded.claim_until;
-- Or set a password directly (type the password yourself, use a lower-case name):
--   insert into vb.admins(username, pw_hash)
--   values ('kes', encode(sha256(convert_to('THE_PASSWORD', 'UTF8')), 'hex'))
--   on conflict (username) do update set pw_hash = excluded.pw_hash;
-- Remove one:  delete from vb.admins where username = 'kes';
