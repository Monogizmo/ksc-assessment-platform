-- =====================================================================
-- v9 (2026-12-23): candidate portal (one personal link per candidate, many tests)
--                  + position test lists (HR and Line Managers add/remove, with history)
-- Needs v7 (lm_position_assignments, private.is_hr_staff) and v8 (web_tests, candidate_assignments).
-- One transaction. Existing v8 links keep working. Adds tables/functions only.
-- =====================================================================
begin;

-- 1) Candidates (one row per email) -----------------------------------------------
create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  email text not null check (char_length(email) <= 200),
  portal_token_hash text not null unique,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'CLOSED')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_access_at timestamptz
);
create unique index if not exists candidates_email_uidx on public.candidates (lower(email));
alter table public.candidate_assignments add column if not exists candidate_id uuid references public.candidates(id) on delete set null;
create index if not exists candidate_assignments_candidate_idx on public.candidate_assignments (candidate_id);

alter table public.candidates enable row level security;
grant select, insert, update, delete on public.candidates to authenticated;
drop policy if exists "HR staff manages candidates" on public.candidates;
create policy "HR staff manages candidates" on public.candidates for all to authenticated
  using (private.is_hr_staff()) with check (private.is_hr_staff());

-- 2) Shared logic (private), so personal-link and portal paths behave identically --------
create or replace function private.assignment_state(a public.candidate_assignments)
returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when a.revoked_at is not null or a.status = 'REVOKED' then 'REVOKED'
    when a.status = 'SUBMITTED' then 'SUBMITTED'
    when a.status = 'ASSIGNED' and now() > a.expires_at then 'EXPIRED'
    else a.status end;
$$;

create or replace function private.cand_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; t public.web_tests%rowtype; v_state text;
begin
  select * into a from public.candidate_assignments where id = p_id;
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  if a.status = 'IN_PROGRESS' and a.revoked_at is null and now() > a.deadline_at + interval '60 seconds' then
    perform private.finalize_assignment(a.id, a.saved_answers, true);
    select * into a from public.candidate_assignments where id = a.id;
  end if;
  select * into t from public.web_tests where id = a.web_test_id;
  v_state := private.assignment_state(a);
  return jsonb_build_object(
    'state', v_state, 'server_now', now(), 'assignment_id', a.id, 'candidate_name', a.candidate_name,
    'expires_at', a.expires_at, 'started_at', a.started_at, 'deadline_at', a.deadline_at,
    'test', jsonb_build_object('name', t.name, 'description', t.description, 'instructions', t.instructions,
      'time_limit_minutes', t.time_limit_minutes, 'item_count', jsonb_array_length(t.definition->'items'),
      'instrument_type', t.instrument_type, 'prompt', t.definition->>'prompt'),
    'saved_answers', case when v_state = 'IN_PROGRESS' then a.saved_answers else null end,
    'items', case when v_state = 'IN_PROGRESS' then private.strip_items(t.definition) else null end);
end $$;

create or replace function private.cand_start(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_minutes integer;
begin
  select * into a from public.candidate_assignments where id = p_id for update;
  if found and a.status = 'ASSIGNED' and a.revoked_at is null and now() <= a.expires_at then
    select time_limit_minutes into v_minutes from public.web_tests where id = a.web_test_id;
    update public.candidate_assignments
       set status = 'IN_PROGRESS', started_at = now(), deadline_at = now() + make_interval(mins => v_minutes)
     where id = a.id;
  end if;
  return private.cand_get(p_id);
end $$;

create or replace function private.cand_save(p_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then
    return jsonb_build_object('ok', false, 'server_now', now());
  end if;
  select * into a from public.candidate_assignments where id = p_id;
  if not found or a.status <> 'IN_PROGRESS' or a.revoked_at is not null or now() > a.deadline_at + interval '60 seconds' then
    return jsonb_build_object('ok', false, 'server_now', now());
  end if;
  update public.candidate_assignments set saved_answers = p_answers where id = a.id;
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

create or replace function private.cand_submit(p_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_late boolean; v_ans jsonb;
begin
  select * into a from public.candidate_assignments where id = p_id for update;
  if found and a.status = 'IN_PROGRESS' and a.revoked_at is null then
    v_late := now() > a.deadline_at + interval '30 seconds';
    if v_late or p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then
      v_ans := a.saved_answers;
    else
      v_ans := p_answers;
    end if;
    perform private.finalize_assignment(a.id, v_ans, v_late);
  end if;
  return private.cand_get(p_id);
end $$;

-- Personal-link functions (v8 signatures kept) now delegate
create or replace function public.candidate_get_assignment(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_get(v_id);
end $$;
create or replace function public.candidate_start(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_start(v_id);
end $$;
create or replace function public.candidate_save_progress(p_token text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if v_id is null then return jsonb_build_object('ok', false, 'server_now', now()); end if;
  return private.cand_save(v_id, p_answers);
end $$;
create or replace function public.candidate_submit(p_token text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_submit(v_id, p_answers);
end $$;

-- 3) Candidate portal: one link, a list of granted tests -------------------------------
create or replace function private.portal_assignment(p_token text, p_assignment_id uuid)
returns uuid language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select a.id from public.candidate_assignments a join public.candidates c on c.id = a.candidate_id
   where c.portal_token_hash = private.hash_token(p_token) and c.status = 'ACTIVE' and a.id = p_assignment_id;
$$;

create or replace function public.portal_get(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c public.candidates%rowtype; r record;
begin
  select * into c from public.candidates where portal_token_hash = private.hash_token(p_token);
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  if c.status = 'CLOSED' then return jsonb_build_object('state', 'CLOSED', 'server_now', now(), 'candidate_name', c.full_name); end if;
  update public.candidates set last_access_at = now() where id = c.id;
  for r in select id, saved_answers from public.candidate_assignments
            where candidate_id = c.id and status = 'IN_PROGRESS' and revoked_at is null and now() > deadline_at + interval '60 seconds' loop
    perform private.finalize_assignment(r.id, r.saved_answers, true);
  end loop;
  return jsonb_build_object('state', 'OK', 'server_now', now(), 'candidate_name', c.full_name,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'assignment_id', a.id, 'state', private.assignment_state(a), 'test_name', t.name, 'description', t.description,
        'time_limit_minutes', t.time_limit_minutes, 'item_count', jsonb_array_length(t.definition->'items'),
        'expires_at', a.expires_at, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'submitted_at', a.submitted_at)
        order by a.created_at desc)
        from public.candidate_assignments a join public.web_tests t on t.id = a.web_test_id
       where a.candidate_id = c.id and a.status <> 'REVOKED' and a.revoked_at is null), '[]'::jsonb));
end $$;

create or replace function public.portal_get_assignment(p_token text, p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid := private.portal_assignment(p_token, p_assignment_id);
begin
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_get(v_id);
end $$;
create or replace function public.portal_start(p_token text, p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid := private.portal_assignment(p_token, p_assignment_id);
begin
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_start(v_id);
end $$;
create or replace function public.portal_save_progress(p_token text, p_assignment_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid := private.portal_assignment(p_token, p_assignment_id);
begin
  if v_id is null then return jsonb_build_object('ok', false, 'server_now', now()); end if;
  return private.cand_save(v_id, p_answers);
end $$;
create or replace function public.portal_submit(p_token text, p_assignment_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid := private.portal_assignment(p_token, p_assignment_id);
begin
  if v_id is null then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  return private.cand_submit(v_id, p_answers);
end $$;

-- 4) HR: grant access by email (one or many tests) --------------------------------------
create or replace function public.grant_candidate_access(
  p_full_name text, p_email text, p_web_test_ids uuid[], p_position_id uuid, p_valid_days integer default 7)
returns table (candidate_id uuid, token text, is_new boolean, granted integer, skipped integer, expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c public.candidates%rowtype; v_name text := btrim(coalesce(p_full_name, '')); v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text; v_ids uuid[]; v_t uuid; v_granted integer := 0; v_skipped integer := 0; v_exp timestamptz; v_new boolean := false; v_assign uuid;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can grant test access.' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 120 then raise exception 'Enter the candidate name (max 120 characters).' using errcode = '22023'; end if;
  if v_email = '' or char_length(v_email) > 200 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a valid candidate email.' using errcode = '22023'; end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 60 then raise exception 'Access period must be 1-60 days.' using errcode = '22023'; end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_web_test_ids, '{}'::uuid[])) x;
  if v_ids is null or cardinality(v_ids) = 0 or cardinality(v_ids) > 10 then raise exception 'Select 1-10 tests.' using errcode = '22023'; end if;
  if (select count(*) from public.web_tests where id = any(v_ids) and status = 'ACTIVE') <> cardinality(v_ids) then raise exception 'One or more tests were not found or are not active.' using errcode = '22023'; end if;
  if p_position_id is not null and not exists (select 1 from public.positions where id = p_position_id) then raise exception 'Position not found.' using errcode = '22023'; end if;

  v_exp := now() + make_interval(days => p_valid_days);
  select * into c from public.candidates where lower(email) = v_email for update;
  if not found then
    v_token := encode(extensions.gen_random_bytes(24), 'hex'); v_new := true;
    insert into public.candidates (full_name, email, portal_token_hash, created_by)
    values (v_name, v_email, private.hash_token(v_token), auth.uid()) returning * into c;
  elsif c.status = 'CLOSED' then
    v_token := encode(extensions.gen_random_bytes(24), 'hex'); v_new := true;       -- re-opened: old link stays dead
    update public.candidates set status = 'ACTIVE', portal_token_hash = private.hash_token(v_token), full_name = v_name where id = c.id returning * into c;
  else
    update public.candidates set full_name = v_name where id = c.id returning * into c;
  end if;

  foreach v_t in array v_ids loop
    if exists (select 1 from public.candidate_assignments a
                where a.candidate_id = c.id and a.web_test_id = v_t and a.revoked_at is null
                  and (a.status = 'IN_PROGRESS' or (a.status = 'ASSIGNED' and a.expires_at > now()))) then
      v_skipped := v_skipped + 1;
    else
      insert into public.candidate_assignments (web_test_id, candidate_name, candidate_email, position_id, token_hash, expires_at, created_by, candidate_id)
      values (v_t, c.full_name, c.email, p_position_id, private.hash_token(encode(extensions.gen_random_bytes(24), 'hex')), v_exp, auth.uid(), c.id)
      returning id into v_assign;
      v_granted := v_granted + 1;
    end if;
  end loop;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'GRANT_TEST_ACCESS', 'CANDIDATE', c.id::text,
          jsonb_build_object('tests', v_ids, 'granted', v_granted, 'skipped', v_skipped, 'valid_days', p_valid_days));
  return query select c.id, v_token, v_new, v_granted, v_skipped, v_exp;
end $$;

create or replace function public.rotate_candidate_portal_link(p_candidate_id uuid)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c public.candidates%rowtype; v_token text;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  select * into c from public.candidates where id = p_candidate_id for update;
  if not found then raise exception 'Candidate not found.'; end if;
  if c.status = 'CLOSED' then raise exception 'This candidate''s access is closed. Grant a test again to reopen it.' using errcode = '23514'; end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  update public.candidates set portal_token_hash = private.hash_token(v_token) where id = c.id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'ROTATE_PORTAL_LINK', 'CANDIDATE', c.id::text, '{}'::jsonb);
  return v_token;
end $$;

create or replace function public.revoke_candidate_access(p_candidate_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  if not exists (select 1 from public.candidates where id = p_candidate_id) then raise exception 'Candidate not found.'; end if;
  update public.candidate_assignments set status = 'REVOKED', revoked_at = coalesce(revoked_at, now())
   where candidate_id = p_candidate_id and status in ('ASSIGNED', 'IN_PROGRESS');
  update public.candidates set status = 'CLOSED' where id = p_candidate_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'REVOKE_CANDIDATE_ACCESS', 'CANDIDATE', p_candidate_id::text, '{}'::jsonb);
end $$;

-- 5) Position test lists: HR and Line Managers add / remove, every change is kept ---------
create table if not exists public.position_test_events (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.positions(id) on delete cascade,
  test_ref_type text not null check (test_ref_type in ('LIBRARY', 'WEB')),
  test_ref_id uuid not null,
  action text not null check (action in ('ADD', 'REMOVE')),
  source text not null check (source in ('HR', 'LM')),
  actor_id uuid references public.profiles(id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists position_test_events_idx on public.position_test_events (position_id, test_ref_type, test_ref_id, created_at desc);
alter table public.position_test_events enable row level security;
grant select on public.position_test_events to authenticated;
drop policy if exists "HR staff reads position test events" on public.position_test_events;
create policy "HR staff reads position test events" on public.position_test_events for select to authenticated using (private.is_hr_staff());

create or replace function private.can_edit_position_tests(p_position_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_hr_staff() or exists (
    select 1 from public.lm_position_assignments l
      join public.user_roles ur on ur.user_id = l.user_id join public.app_roles r on r.id = ur.role_id
      join public.profiles p on p.id = l.user_id
     where l.user_id = (select auth.uid()) and l.position_id = p_position_id and r.code = 'LINE_MANAGER' and p.status = 'ACTIVE');
$$;
revoke all on function private.can_edit_position_tests(uuid) from public, anon;
grant execute on function private.can_edit_position_tests(uuid) to authenticated;

create or replace function private.position_test_is_current(p_position_id uuid, p_type text, p_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select e.action = 'ADD' from public.position_test_events e
                    where e.position_id = p_position_id and e.test_ref_type = p_type and e.test_ref_id = p_id
                    order by e.created_at desc, e.id desc limit 1), false);
$$;
revoke all on function private.position_test_is_current(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.add_position_test(p_position_id uuid, p_ref_type text, p_ref_id uuid, p_note text default null)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.can_edit_position_tests(p_position_id) then raise exception 'You can only change tests for positions you manage.' using errcode = '42501'; end if;
  if p_ref_type = 'LIBRARY' then
    if not exists (select 1 from public.tests where id = p_ref_id and status = 'ACTIVE') then raise exception 'Test not found or not active.' using errcode = '22023'; end if;
  elsif p_ref_type = 'WEB' then
    if not exists (select 1 from public.web_tests where id = p_ref_id and status = 'ACTIVE') then raise exception 'Test not found or not active.' using errcode = '22023'; end if;
  else raise exception 'Unknown test type.' using errcode = '22023'; end if;
  if private.position_test_is_current(p_position_id, p_ref_type, p_ref_id) then return false; end if;
  insert into public.position_test_events (position_id, test_ref_type, test_ref_id, action, source, actor_id, note)
  values (p_position_id, p_ref_type, p_ref_id, 'ADD', case when private.is_hr_staff() then 'HR' else 'LM' end, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''));
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'ADD_POSITION_TEST', 'POSITION', p_position_id::text, jsonb_build_object('type', p_ref_type, 'test_id', p_ref_id));
  return true;
end $$;

create or replace function public.remove_position_test(p_position_id uuid, p_ref_type text, p_ref_id uuid, p_note text default null)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.can_edit_position_tests(p_position_id) then raise exception 'You can only change tests for positions you manage.' using errcode = '42501'; end if;
  if not private.position_test_is_current(p_position_id, p_ref_type, p_ref_id) then return false; end if;
  insert into public.position_test_events (position_id, test_ref_type, test_ref_id, action, source, actor_id, note)
  values (p_position_id, p_ref_type, p_ref_id, 'REMOVE', case when private.is_hr_staff() then 'HR' else 'LM' end, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''));
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'REMOVE_POSITION_TEST', 'POSITION', p_position_id::text, jsonb_build_object('type', p_ref_type, 'test_id', p_ref_id));
  return true;
end $$;

create or replace function public.position_tests(p_position_id uuid)
returns table (test_ref_type text, test_ref_id uuid, test_code text, test_name text, added_by_name text, added_source text, added_at timestamptz, note text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.can_edit_position_tests(p_position_id) then raise exception 'You can only view tests for positions you manage.' using errcode = '42501'; end if;
  return query
  with last as (
    select distinct on (e.test_ref_type, e.test_ref_id) e.*
      from public.position_test_events e where e.position_id = p_position_id
     order by e.test_ref_type, e.test_ref_id, e.created_at desc, e.id desc)
  select l.test_ref_type, l.test_ref_id, coalesce(t.test_code, w.code), coalesce(t.name, w.name),
         coalesce(pr.display_name, pr.email), l.source, l.created_at, l.note
    from last l
    left join public.tests t on l.test_ref_type = 'LIBRARY' and t.id = l.test_ref_id
    left join public.web_tests w on l.test_ref_type = 'WEB' and w.id = l.test_ref_id
    left join public.profiles pr on pr.id = l.actor_id
   where l.action = 'ADD'
   order by l.created_at desc;
end $$;

create or replace function public.position_test_history(p_position_id uuid)
returns table (action text, test_ref_type text, test_ref_id uuid, test_code text, test_name text, actor_name text, source text, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.can_edit_position_tests(p_position_id) then raise exception 'You can only view tests for positions you manage.' using errcode = '42501'; end if;
  return query
  select e.action, e.test_ref_type, e.test_ref_id, coalesce(t.test_code, w.code), coalesce(t.name, w.name),
         coalesce(pr.display_name, pr.email), e.source, e.note, e.created_at
    from public.position_test_events e
    left join public.tests t on e.test_ref_type = 'LIBRARY' and t.id = e.test_ref_id
    left join public.web_tests w on e.test_ref_type = 'WEB' and w.id = e.test_ref_id
    left join public.profiles pr on pr.id = e.actor_id
   where e.position_id = p_position_id
   order by e.created_at desc, e.id desc limit 200;
end $$;

create or replace function public.position_test_counts()
returns table (position_id uuid, n integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can view this.' using errcode = '42501'; end if;
  return query
  select x.position_id, count(*)::int from (
    select distinct on (e.position_id, e.test_ref_type, e.test_ref_id) e.position_id, e.action
      from public.position_test_events e order by e.position_id, e.test_ref_type, e.test_ref_id, e.created_at desc, e.id desc) x
   where x.action = 'ADD' group by x.position_id;
end $$;

-- 6) Permissions -----------------------------------------------------------------------------
revoke all on function
  private.assignment_state(public.candidate_assignments), private.cand_get(uuid), private.cand_start(uuid),
  private.cand_save(uuid, jsonb), private.cand_submit(uuid, jsonb), private.portal_assignment(text, uuid)
  from public, anon, authenticated;
revoke all on function
  public.portal_get(text), public.portal_get_assignment(text, uuid), public.portal_start(text, uuid),
  public.portal_save_progress(text, uuid, jsonb), public.portal_submit(text, uuid, jsonb),
  public.grant_candidate_access(text, text, uuid[], uuid, integer), public.rotate_candidate_portal_link(uuid),
  public.revoke_candidate_access(uuid), public.add_position_test(uuid, text, uuid, text), public.remove_position_test(uuid, text, uuid, text),
  public.position_tests(uuid), public.position_test_history(uuid), public.position_test_counts()
  from public, anon, authenticated;
grant execute on function public.portal_get(text), public.portal_get_assignment(text, uuid), public.portal_start(text, uuid),
  public.portal_save_progress(text, uuid, jsonb), public.portal_submit(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.grant_candidate_access(text, text, uuid[], uuid, integer), public.rotate_candidate_portal_link(uuid),
  public.revoke_candidate_access(uuid), public.add_position_test(uuid, text, uuid, text), public.remove_position_test(uuid, text, uuid, text),
  public.position_tests(uuid), public.position_test_history(uuid), public.position_test_counts() to authenticated;

notify pgrst, 'reload schema';
commit;
