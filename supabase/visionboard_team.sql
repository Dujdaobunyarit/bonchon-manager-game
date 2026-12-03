-- Vision Board 2027, team mode. Run after supabase/visionboard.sql.
-- The admin (same login as the game, mm_login) switches the wall between 'personal' and 'team'.
-- In team mode each department fills one worksheet: 3 rows of {to, pain, resolution, result, by, owner}.
create table if not exists vb.settings(k text primary key, v jsonb not null);
alter table vb.settings enable row level security;
insert into vb.settings(k, v) values ('mode', '"personal"') on conflict do nothing;

create table if not exists vb.team_plans(
  dept text primary key, owner text not null, rep text not null, rows jsonb not null,
  updated_at timestamptz not null default now());
alter table vb.team_plans enable row level security;

create or replace function public.vb_mode() returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'mode', coalesce((select v #>> '{}' from vb.settings where k = 'mode'), 'personal'),
    'done', coalesce((select jsonb_agg(dept order by dept) from vb.team_plans), '[]'::jsonb)) $$;

create or replace function public.vb_set_mode(p_token uuid, p_mode text) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not vb.is_admin(p_token) then return jsonb_build_object('error', 'ต้องล็อกอินแอดมินก่อน'); end if;
  if p_mode not in ('personal', 'team') then return jsonb_build_object('error', 'โหมดไม่ถูกต้อง'); end if;
  insert into vb.settings(k, v) values ('mode', to_jsonb(p_mode)) on conflict (k) do update set v = excluded.v;
  perform vb.bump();
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

create or replace function public.vb_team_save(p_key uuid, p_body jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare me text; d text := vb.txt(p_body, 'dept', 30); rp text := vb.txt(p_body, 'rep', 40);
  depts text[] := array['Marketing','HR','Training','Operations','Finance','R&D'];
  e jsonb; r jsonb; clean jsonb := '[]'::jsonb; cur text; curname text; n int := 0;
begin
  if p_key is null then return jsonb_build_object('error', 'no_key'); end if;
  me := vb.h(p_key);
  if (select v #>> '{}' from vb.settings where k = 'mode') is distinct from 'team' then return jsonb_build_object('error', 'ตอนนี้ยังไม่เปิดกิจกรรม Team Vision Board'); end if;
  if not (d = any(depts)) then return jsonb_build_object('error', 'เลือกแผนกของคุณก่อน'); end if;
  if rp = '' then return jsonb_build_object('error', 'ใส่ชื่อตัวแทนกลุ่ม'); end if;
  if jsonb_typeof(p_body->'rows') is distinct from 'array' then return jsonb_build_object('error', 'ข้อมูลไม่ครบ'); end if;
  if jsonb_array_length(p_body->'rows') <> 3 then return jsonb_build_object('error', 'ต้องกรอกให้ครบ 3 ข้อ'); end if;
  for e in select * from jsonb_array_elements(p_body->'rows') loop
    n := n + 1;
    r := jsonb_build_object('to', vb.txt(e, 'to', 30), 'pain', vb.txt(e, 'pain', 200), 'resolution', vb.txt(e, 'resolution', 240),
                            'result', vb.txt(e, 'result', 200), 'by', vb.txt(e, 'by', 40), 'owner', vb.txt(e, 'owner', 60));
    if r->>'pain' = '' or r->>'resolution' = '' or r->>'result' = '' or r->>'by' = '' or r->>'owner' = '' then
      return jsonb_build_object('error', 'ข้อ ' || n || ' กรอกยังไม่ครบ');
    end if;
    if not ((r->>'to') = any(depts)) or r->>'to' = d then return jsonb_build_object('error', 'ข้อ ' || n || ' เลือกแผนกที่จะทำให้ (ต้องไม่ใช่แผนกตัวเอง)'); end if;
    clean := clean || jsonb_build_array(r);
  end loop;
  select owner, rep into cur, curname from vb.team_plans where dept = d;
  if cur is not null and cur <> me then
    return jsonb_build_object('error', 'แผนกนี้ส่งแล้วโดย ' || curname || ' จากเครื่องอื่น ถ้าต้องแก้ให้แจ้งแอดมินลบแล้วกรอกใหม่');
  end if;
  insert into vb.team_plans(dept, owner, rep, rows) values (d, me, rp, clean)
  on conflict (dept) do update set rep = excluded.rep, rows = excluded.rows, updated_at = now();
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

-- this device's own plan for a department (so the representative can come back and edit)
create or replace function public.vb_team_mine(p_key uuid, p_dept text) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare p vb.team_plans;
begin
  select * into p from vb.team_plans where dept = p_dept;
  if not found then return jsonb_build_object('empty', true); end if;
  if p_key is not null and p.owner = vb.h(p_key) then
    return jsonb_build_object('mine', true, 'rep', p.rep, 'rows', p.rows);
  end if;
  return jsonb_build_object('locked', true, 'rep', p.rep);
end $$;

-- organiser: every department's plan, for the presenter screen
create or replace function public.vb_team_admin_list(p_token uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not vb.is_admin(p_token) then return jsonb_build_object('error', 'ต้องล็อกอินแอดมินก่อน'); end if;
  return jsonb_build_object('plans', coalesce((select jsonb_agg(jsonb_build_object('dept', dept, 'rep', rep, 'rows', rows,
    'at', (extract(epoch from updated_at) * 1000)::bigint) order by dept) from vb.team_plans), '[]'::jsonb));
end $$;

create or replace function public.vb_team_admin_delete(p_token uuid, p_dept text) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not vb.is_admin(p_token) then return jsonb_build_object('error', 'ต้องล็อกอินแอดมินก่อน'); end if;
  delete from vb.team_plans where dept = p_dept;
  perform vb.bump();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.vb_mode(), public.vb_set_mode(uuid, text), public.vb_team_save(uuid, jsonb), public.vb_team_mine(uuid, text),
  public.vb_team_admin_list(uuid), public.vb_team_admin_delete(uuid, text) from public;
grant execute on function public.vb_mode(), public.vb_set_mode(uuid, text), public.vb_team_save(uuid, jsonb), public.vb_team_mine(uuid, text),
  public.vb_team_admin_list(uuid), public.vb_team_admin_delete(uuid, text) to anon, authenticated;

-- Update (migration visionboard_team_per_dept_items): rows are now 1-15 items, at most 3 per target department,
-- each needing resolution and result; pain, by and owner are optional. The live vb_team_save holds this rule.
