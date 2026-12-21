-- =====================================================================
-- v8 (2026-12-22): candidate links + web test runner (DISC pilot) + results + share to Line Manager
-- Run in Supabase > SQL Editor. One transaction. Adds new tables/functions only;
-- no existing table is altered. Rollback file removes everything added here.
-- =====================================================================
begin;

create extension if not exists pgcrypto with schema extensions;

-- 1) Web tests (content + scoring key live ONLY here; never sent to candidates) ----
create table if not exists public.web_tests (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  instrument_type text not null check (instrument_type in ('DISC_FORCED_CHOICE')),
  time_limit_minutes integer not null check (time_limit_minutes between 1 and 240),
  instructions text,
  definition jsonb not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  is_builtin boolean not null default false,
  library_test_id uuid,  -- reserved: link to the Test library entry later
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Assignments: one personal link per candidate per test ----------------------
create table if not exists public.candidate_assignments (
  id uuid primary key default gen_random_uuid(),
  web_test_id uuid not null references public.web_tests(id),
  candidate_name text not null check (char_length(btrim(candidate_name)) between 1 and 120),
  candidate_email text check (candidate_email is null or char_length(candidate_email) <= 200),
  position_id uuid references public.positions(id) on delete set null,
  token_hash text not null unique,
  status text not null default 'ASSIGNED' check (status in ('ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'REVOKED')),
  expires_at timestamptz not null,
  started_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  revoked_at timestamptz,
  late boolean not null default false,
  saved_answers jsonb not null default '{}'::jsonb,
  answers jsonb,
  scores jsonb,
  time_taken_seconds integer,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists candidate_assignments_created_idx on public.candidate_assignments (created_at desc);
create index if not exists candidate_assignments_status_idx on public.candidate_assignments (status);

-- 3) Results shared with Line Managers -----------------------------------------
create table if not exists public.candidate_result_shares (
  assignment_id uuid not null references public.candidate_assignments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  shared_by uuid references public.profiles(id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  shared_at timestamptz not null default now(),
  primary key (assignment_id, user_id)
);

-- 4) RLS: only Admin/HR touch these tables directly. Candidates and LMs go through functions.
alter table public.web_tests enable row level security;
alter table public.candidate_assignments enable row level security;
alter table public.candidate_result_shares enable row level security;
grant select, insert, update, delete on public.web_tests, public.candidate_assignments, public.candidate_result_shares to authenticated;

drop policy if exists "HR staff manages web tests" on public.web_tests;
create policy "HR staff manages web tests" on public.web_tests for all to authenticated
  using (private.is_hr_staff()) with check (private.is_hr_staff());
drop policy if exists "HR staff manages candidate assignments" on public.candidate_assignments;
create policy "HR staff manages candidate assignments" on public.candidate_assignments for all to authenticated
  using (private.is_hr_staff()) with check (private.is_hr_staff());
drop policy if exists "HR staff manages result shares" on public.candidate_result_shares;
create policy "HR staff manages result shares" on public.candidate_result_shares for all to authenticated
  using (private.is_hr_staff()) with check (private.is_hr_staff());

-- 5) Internal helpers -----------------------------------------------------------
create or replace function private.hash_token(p_token text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
$$;

-- Items without scoring information (what a candidate or previewer may see)
create or replace function private.strip_items(p_def jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id', x.i->>'id',
      'options', (select coalesce(jsonb_agg(jsonb_build_object('key', o->>'key', 'text', o->>'text') order by oo.ord), '[]'::jsonb)
                    from jsonb_array_elements(x.i->'options') with ordinality as oo(o, ord)))
    order by x.ord), '[]'::jsonb)
  from jsonb_array_elements(p_def->'items') with ordinality as x(i, ord);
$$;

-- DISC forced choice: Most +1 to a style, Least +1 to "least"; net = most - least
create or replace function private.score_disc(p_def jsonb, p_answers jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_item jsonb; v_ans jsonb; v_most text; v_least text; v_dm text; v_dl text;
  m jsonb := '{"D":0,"I":0,"S":0,"C":0}'::jsonb;
  l jsonb := '{"D":0,"I":0,"S":0,"C":0}'::jsonb;
  n jsonb := '{}'::jsonb;
  v_answered integer := 0;
  v_total integer := jsonb_array_length(p_def->'items');
  v_order text[];
  k text;
begin
  for v_item in select * from jsonb_array_elements(p_def->'items') loop
    v_ans := p_answers -> (v_item->>'id');
    if v_ans is null or jsonb_typeof(v_ans) <> 'object' then continue; end if;
    v_most := v_ans->>'most'; v_least := v_ans->>'least';
    if v_most is null or v_least is null or v_most = v_least then continue; end if;
    select o->>'dim' into v_dm from jsonb_array_elements(v_item->'options') o where o->>'key' = v_most;
    select o->>'dim' into v_dl from jsonb_array_elements(v_item->'options') o where o->>'key' = v_least;
    if v_dm is null or v_dl is null then continue; end if;
    m := jsonb_set(m, array[v_dm], to_jsonb((m->>v_dm)::int + 1));
    l := jsonb_set(l, array[v_dl], to_jsonb((l->>v_dl)::int + 1));
    v_answered := v_answered + 1;
  end loop;
  foreach k in array array['D','I','S','C'] loop
    n := n || jsonb_build_object(k, (m->>k)::int - (l->>k)::int);
  end loop;
  select array_agg(d order by (n->>d)::int desc, (m->>d)::int desc, position(d in 'DISC'))
    into v_order from unnest(array['D','I','S','C']) d;
  return jsonb_build_object('instrument', 'DISC_FORCED_CHOICE', 'most', m, 'least', l, 'net', n,
    'answered', v_answered, 'total', v_total, 'order', to_jsonb(v_order),
    'primary', v_order[1], 'secondary', v_order[2]);
end $$;

create or replace function private.score_web_test(p_web_test_id uuid, p_answers jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t record;
begin
  select * into t from public.web_tests where id = p_web_test_id;
  if not found then return null; end if;
  if t.instrument_type = 'DISC_FORCED_CHOICE' then
    return private.score_disc(t.definition, coalesce(p_answers, '{}'::jsonb));
  end if;
  return null;
end $$;

-- Move an in-progress assignment to SUBMITTED and score it
create or replace function private.finalize_assignment(p_id uuid, p_answers jsonb, p_late boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.candidate_assignments a
     set status = 'SUBMITTED', submitted_at = now(), late = p_late,
         answers = coalesce(p_answers, '{}'::jsonb),
         scores = private.score_web_test(a.web_test_id, coalesce(p_answers, '{}'::jsonb)),
         time_taken_seconds = greatest(0, extract(epoch from (now() - a.started_at))::int)
   where a.id = p_id and a.status = 'IN_PROGRESS' and a.revoked_at is null;
end $$;

revoke all on function private.hash_token(text), private.strip_items(jsonb), private.score_disc(jsonb, jsonb),
  private.score_web_test(uuid, jsonb), private.finalize_assignment(uuid, jsonb, boolean) from public, anon, authenticated;

-- 6) Candidate-facing functions (callable with the public key; the token is the credential) ----
create or replace function public.candidate_get_assignment(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.candidate_assignments%rowtype;
  t public.web_tests%rowtype;
  v_state text;
begin
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;

  -- Time ran out and the candidate never came back: score what was saved
  if a.status = 'IN_PROGRESS' and a.revoked_at is null and now() > a.deadline_at + interval '60 seconds' then
    perform private.finalize_assignment(a.id, a.saved_answers, true);
    select * into a from public.candidate_assignments where id = a.id;
  end if;

  select * into t from public.web_tests where id = a.web_test_id;
  v_state := case
    when a.revoked_at is not null or a.status = 'REVOKED' then 'REVOKED'
    when a.status = 'SUBMITTED' then 'SUBMITTED'
    when a.status = 'ASSIGNED' and now() > a.expires_at then 'EXPIRED'
    else a.status end;

  return jsonb_build_object(
    'state', v_state,
    'server_now', now(),
    'candidate_name', a.candidate_name,
    'expires_at', a.expires_at,
    'started_at', a.started_at,
    'deadline_at', a.deadline_at,
    'test', jsonb_build_object('name', t.name, 'description', t.description, 'instructions', t.instructions,
      'time_limit_minutes', t.time_limit_minutes, 'item_count', jsonb_array_length(t.definition->'items'),
      'instrument_type', t.instrument_type, 'prompt', t.definition->>'prompt'),
    'saved_answers', case when v_state = 'IN_PROGRESS' then a.saved_answers else null end,
    'items', case when v_state = 'IN_PROGRESS' then private.strip_items(t.definition) else null end
  );
end $$;

create or replace function public.candidate_start(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_minutes integer;
begin
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token) for update;
  if found and a.status = 'ASSIGNED' and a.revoked_at is null and now() <= a.expires_at then
    select time_limit_minutes into v_minutes from public.web_tests where id = a.web_test_id;
    update public.candidate_assignments
       set status = 'IN_PROGRESS', started_at = now(), deadline_at = now() + make_interval(mins => v_minutes)
     where id = a.id;
  end if;
  return public.candidate_get_assignment(p_token);
end $$;

create or replace function public.candidate_save_progress(p_token text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then
    return jsonb_build_object('ok', false, 'server_now', now());
  end if;
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if not found or a.status <> 'IN_PROGRESS' or a.revoked_at is not null
     or now() > a.deadline_at + interval '60 seconds' then
    return jsonb_build_object('ok', false, 'server_now', now());
  end if;
  update public.candidate_assignments set saved_answers = p_answers where id = a.id;
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

create or replace function public.candidate_submit(p_token text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_late boolean; v_ans jsonb;
begin
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token) for update;
  if found and a.status = 'IN_PROGRESS' and a.revoked_at is null then
    v_late := now() > a.deadline_at + interval '30 seconds';
    if v_late or p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then
      v_ans := a.saved_answers;       -- late (or malformed): only what was saved in time counts
    else
      v_ans := p_answers;
    end if;
    perform private.finalize_assignment(a.id, v_ans, v_late);
  end if;
  return public.candidate_get_assignment(p_token);
end $$;

-- 7) Admin / HR functions -------------------------------------------------------
create or replace function public.create_candidate_assignment(
  p_web_test_id uuid, p_candidate_name text, p_candidate_email text, p_position_id uuid, p_valid_days integer default 7)
returns table (assignment_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_token text; v_id uuid; v_exp timestamptz; v_name text := btrim(coalesce(p_candidate_name, '')); v_email text := nullif(btrim(coalesce(p_candidate_email, '')), '');
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can assign tests.' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 120 then raise exception 'Enter the candidate name (max 120 characters).' using errcode = '22023'; end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then raise exception 'Email format is not valid.' using errcode = '22023'; end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 60 then raise exception 'Link validity must be 1-60 days.' using errcode = '22023'; end if;
  if not exists (select 1 from public.web_tests where id = p_web_test_id and status = 'ACTIVE') then raise exception 'Test not found or not active.' using errcode = '22023'; end if;
  if p_position_id is not null and not exists (select 1 from public.positions where id = p_position_id) then raise exception 'Position not found.' using errcode = '22023'; end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  v_exp := now() + make_interval(days => p_valid_days);
  insert into public.candidate_assignments (web_test_id, candidate_name, candidate_email, position_id, token_hash, expires_at, created_by)
  values (p_web_test_id, v_name, v_email, p_position_id, private.hash_token(v_token), v_exp, auth.uid())
  returning id into v_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'CREATE_ASSIGNMENT', 'CANDIDATE_ASSIGNMENT', v_id::text,
          jsonb_build_object('web_test_id', p_web_test_id, 'candidate', v_name, 'valid_days', p_valid_days));
  return query select v_id, v_token, v_exp;
end $$;

create or replace function public.regenerate_candidate_link(p_assignment_id uuid, p_valid_days integer default 7)
returns table (token text, expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_token text; v_exp timestamptz;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can assign tests.' using errcode = '42501'; end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 60 then raise exception 'Link validity must be 1-60 days.' using errcode = '22023'; end if;
  select * into a from public.candidate_assignments where id = p_assignment_id for update;
  if not found then raise exception 'Assignment not found.'; end if;
  if a.status in ('SUBMITTED', 'REVOKED') then raise exception 'This assignment is already %; a new link is not possible.', lower(a.status) using errcode = '23514'; end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  v_exp := case when a.status = 'ASSIGNED' then now() + make_interval(days => p_valid_days) else a.expires_at end;
  update public.candidate_assignments set token_hash = private.hash_token(v_token), expires_at = v_exp where id = a.id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'REGENERATE_ASSIGNMENT_LINK', 'CANDIDATE_ASSIGNMENT', a.id::text, '{}'::jsonb);
  return query select v_token, v_exp;
end $$;

create or replace function public.revoke_candidate_assignment(p_assignment_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.candidate_assignments%rowtype;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can assign tests.' using errcode = '42501'; end if;
  select * into a from public.candidate_assignments where id = p_assignment_id for update;
  if not found then raise exception 'Assignment not found.'; end if;
  if a.status = 'SUBMITTED' then raise exception 'A submitted test cannot be revoked.' using errcode = '23514'; end if;
  update public.candidate_assignments set status = 'REVOKED', revoked_at = coalesce(revoked_at, now()) where id = a.id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'REVOKE_ASSIGNMENT', 'CANDIDATE_ASSIGNMENT', a.id::text, '{}'::jsonb);
end $$;

create or replace function public.finalize_overdue_assignments()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n integer := 0;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  for r in select id, saved_answers from public.candidate_assignments
            where status = 'IN_PROGRESS' and revoked_at is null and now() > deadline_at + interval '60 seconds' loop
    perform private.finalize_assignment(r.id, r.saved_answers, true);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.share_candidate_result(p_assignment_id uuid, p_user_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can share results.' using errcode = '42501'; end if;
  if not exists (select 1 from public.candidate_assignments where id = p_assignment_id and status = 'SUBMITTED') then
    raise exception 'Only submitted results can be shared.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.user_roles ur join public.app_roles r on r.id = ur.role_id
                 join public.profiles p on p.id = ur.user_id
                 where ur.user_id = p_user_id and r.code = 'LINE_MANAGER' and p.status = 'ACTIVE') then
    raise exception 'The recipient must be an active Line Manager.' using errcode = '23514';
  end if;
  insert into public.candidate_result_shares (assignment_id, user_id, shared_by, note)
  values (p_assignment_id, p_user_id, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (assignment_id, user_id) do update set note = excluded.note, shared_by = excluded.shared_by, shared_at = now();
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'SHARE_RESULT', 'CANDIDATE_ASSIGNMENT', p_assignment_id::text, jsonb_build_object('user_id', p_user_id));
end $$;

create or replace function public.unshare_candidate_result(p_assignment_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can share results.' using errcode = '42501'; end if;
  delete from public.candidate_result_shares where assignment_id = p_assignment_id and user_id = p_user_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'UNSHARE_RESULT', 'CANDIDATE_ASSIGNMENT', p_assignment_id::text, jsonb_build_object('user_id', p_user_id));
end $$;

-- 8) Readers for results / tests ----------------------------------------------
create or replace function public.get_candidate_result(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.candidate_assignments%rowtype; t public.web_tests%rowtype; v_staff boolean := private.is_hr_staff(); v_pos text;
begin
  select * into a from public.candidate_assignments where id = p_assignment_id;
  if not found then return null; end if;
  if not v_staff and not exists (
       select 1 from public.candidate_result_shares s join public.profiles p on p.id = s.user_id
        where s.assignment_id = a.id and s.user_id = auth.uid() and p.status = 'ACTIVE') then
    return null;
  end if;
  select * into t from public.web_tests where id = a.web_test_id;
  select name into v_pos from public.positions where id = a.position_id;
  return jsonb_build_object(
    'can_manage', v_staff,
    'assignment', jsonb_build_object('id', a.id, 'candidate_name', a.candidate_name, 'candidate_email', a.candidate_email,
       'position_name', v_pos, 'status', a.status, 'created_at', a.created_at, 'expires_at', a.expires_at,
       'started_at', a.started_at, 'deadline_at', a.deadline_at, 'submitted_at', a.submitted_at, 'late', a.late,
       'time_taken_seconds', a.time_taken_seconds, 'revoked_at', a.revoked_at),
    'test', jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name, 'instrument_type', t.instrument_type,
       'time_limit_minutes', t.time_limit_minutes, 'prompt', t.definition->>'prompt'),
    'items', t.definition->'items',
    'answers', a.answers,
    'scores', a.scores,
    'shares', case when v_staff then coalesce((
        select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(p.display_name, p.email), 'email', p.email,
                'note', s.note, 'shared_at', s.shared_at) order by s.shared_at)
          from public.candidate_result_shares s join public.profiles p on p.id = s.user_id
         where s.assignment_id = a.id), '[]'::jsonb) else null end);
end $$;

create or replace function public.lm_shared_results()
returns table (assignment_id uuid, candidate_name text, position_name text, test_name text,
               submitted_at timestamptz, scores jsonb, note text, shared_at timestamptz, shared_by_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.candidate_name, pos.name, t.name, a.submitted_at, a.scores, s.note, s.shared_at,
         coalesce(sb.display_name, sb.email)
    from public.candidate_result_shares s
    join public.candidate_assignments a on a.id = s.assignment_id and a.status = 'SUBMITTED'
    join public.web_tests t on t.id = a.web_test_id
    left join public.positions pos on pos.id = a.position_id
    left join public.profiles sb on sb.id = s.shared_by
    join public.profiles me on me.id = s.user_id and me.status = 'ACTIVE'
   where s.user_id = auth.uid()
   order by s.shared_at desc;
$$;

create or replace function public.list_web_tests()
returns table (id uuid, code text, name text, description text, instrument_type text, time_limit_minutes integer, item_count integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.code, t.name, t.description, t.instrument_type, t.time_limit_minutes, jsonb_array_length(t.definition->'items')
    from public.web_tests t
   where t.status = 'ACTIVE' and private.is_active_user()
   order by t.name;
$$;

create or replace function public.preview_web_test(p_web_test_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.web_tests%rowtype;
begin
  if not private.is_active_user() then raise exception 'Sign in required.' using errcode = '42501'; end if;
  select * into t from public.web_tests where id = p_web_test_id and status = 'ACTIVE';
  if not found then return null; end if;
  return jsonb_build_object('test', jsonb_build_object('name', t.name, 'description', t.description, 'instructions', t.instructions,
      'time_limit_minutes', t.time_limit_minutes, 'item_count', jsonb_array_length(t.definition->'items'),
      'instrument_type', t.instrument_type, 'prompt', t.definition->>'prompt'),
    'items', private.strip_items(t.definition));
end $$;

-- 9) Function permissions ---------------------------------------------------------
revoke all on function
  public.candidate_get_assignment(text), public.candidate_start(text), public.candidate_save_progress(text, jsonb), public.candidate_submit(text, jsonb),
  public.create_candidate_assignment(uuid, text, text, uuid, integer), public.regenerate_candidate_link(uuid, integer),
  public.revoke_candidate_assignment(uuid), public.finalize_overdue_assignments(), public.share_candidate_result(uuid, uuid, text),
  public.unshare_candidate_result(uuid, uuid), public.get_candidate_result(uuid), public.lm_shared_results(),
  public.list_web_tests(), public.preview_web_test(uuid)
  from public, anon, authenticated;
grant execute on function public.candidate_get_assignment(text), public.candidate_start(text),
  public.candidate_save_progress(text, jsonb), public.candidate_submit(text, jsonb) to anon, authenticated;
grant execute on function
  public.create_candidate_assignment(uuid, text, text, uuid, integer), public.regenerate_candidate_link(uuid, integer),
  public.revoke_candidate_assignment(uuid), public.finalize_overdue_assignments(), public.share_candidate_result(uuid, uuid, text),
  public.unshare_candidate_result(uuid, uuid), public.get_candidate_result(uuid), public.lm_shared_results(),
  public.list_web_tests(), public.preview_web_test(uuid)
  to authenticated;

-- 10) Built-in pilot test: DISC-style behavioural questionnaire (original wording) -------
insert into public.web_tests (code, name, description, instrument_type, time_limit_minutes, instructions, definition, is_builtin)
values ('DISC-STYLE-V1', 'แบบประเมินรูปแบบพฤติกรรม (DISC)', $d$แบบประเมินรูปแบบพฤติกรรมในการทำงานตามกรอบ DISC (Dominance, Influence, Steadiness, Conscientiousness) แบบเลือกข้อที่ตรงมากที่สุด/น้อยที่สุด 24 ชุด ข้อความเขียนขึ้นใหม่โดยโครงการ ไม่ได้คัดลอกจากแบบทดสอบเชิงพาณิชย์$d$, 'DISC_FORCED_CHOICE', 20,
$i$แบบประเมินนี้ดูรูปแบบพฤติกรรมของคุณในการทำงาน ไม่มีคำตอบถูกหรือผิด
• แต่ละข้อมีข้อความ 4 ข้อ ให้เลือก “ตรงกับฉันมากที่สุด” 1 ข้อ และ “ตรงกับฉันน้อยที่สุด” 1 ข้อ
• ตอบตามที่คุณเป็นจริงในการทำงาน ไม่ใช่ตามที่คิดว่าองค์กรอยากได้
• ใช้เวลาประมาณ 10-15 นาที ระบบเริ่มจับเวลาเมื่อกด “เริ่มทำแบบประเมิน” และหยุดไม่ได้
• คำตอบถูกบันทึกอัตโนมัติ หากเน็ตหลุดสามารถเปิดลิงก์เดิมเพื่อทำต่อภายในเวลาที่เหลือ$i$,
$j${"prompt": "เลือกข้อความที่ตรงกับคุณ “มากที่สุด” 1 ข้อ และ “น้อยที่สุด” 1 ข้อ", "items": [{"id": "q01", "options": [{"key": "a", "text": "ฉันชวนคนอื่นให้คล้อยตามความคิดของฉันได้ง่าย", "dim": "I"}, {"key": "b", "text": "ฉันรับฟังเพื่อนร่วมงานอย่างใจเย็นจนจบ", "dim": "S"}, {"key": "c", "text": "ฉันตัดสินใจได้เร็วแม้ข้อมูลยังไม่ครบทั้งหมด", "dim": "D"}, {"key": "d", "text": "ฉันตรวจงานซ้ำจนมั่นใจว่าไม่มีข้อผิดพลาด", "dim": "C"}]}, {"id": "q02", "options": [{"key": "a", "text": "ฉันชอบงานที่ท้าทายและมีเป้าหมายชัดเจน", "dim": "D"}, {"key": "b", "text": "ฉันทำงานตามจังหวะที่สม่ำเสมอและคาดเดาได้", "dim": "S"}, {"key": "c", "text": "ฉันวิเคราะห์ข้อมูลอย่างละเอียดก่อนสรุปความเห็น", "dim": "C"}, {"key": "d", "text": "ฉันรู้สึกมีพลังเมื่อได้ทำงานร่วมกับคนหลายๆ คน", "dim": "I"}]}, {"id": "q03", "options": [{"key": "a", "text": "ฉันยึดมาตรฐานและขั้นตอนที่กำหนดไว้อย่างเคร่งครัด", "dim": "C"}, {"key": "b", "text": "ฉันพูดตรงๆ เมื่อเห็นว่าสิ่งใดไม่เป็นไปตามเป้า", "dim": "D"}, {"key": "c", "text": "ฉันพยายามรักษาความสัมพันธ์ที่ดีในทีมไม่ให้เกิดความขัดแย้ง", "dim": "S"}, {"key": "d", "text": "ฉันทำให้บรรยากาศการประชุมสนุกและเป็นกันเอง", "dim": "I"}]}, {"id": "q04", "options": [{"key": "a", "text": "ฉันเป็นที่พึ่งที่เพื่อนร่วมงานไว้ใจได้เสมอ", "dim": "S"}, {"key": "b", "text": "ฉันจัดระเบียบเอกสารและข้อมูลให้ค้นหาได้ง่าย", "dim": "C"}, {"key": "c", "text": "ฉันเล่าเรื่องและสร้างแรงบันดาลใจให้คนรอบข้างได้", "dim": "I"}, {"key": "d", "text": "ฉันรับหน้าที่เป็นผู้นำเมื่อทีมยังไม่มีทิศทาง", "dim": "D"}]}, {"id": "q05", "options": [{"key": "a", "text": "ฉันพร้อมแข่งขันเพื่อให้ได้ผลลัพธ์ที่ดีที่สุด", "dim": "D"}, {"key": "b", "text": "ฉันมองโลกในแง่ดีและทำให้ทีมมีกำลังใจ", "dim": "I"}, {"key": "c", "text": "ฉันช่วยประคับประคองทีมให้ผ่านช่วงเปลี่ยนแปลงอย่างนุ่มนวล", "dim": "S"}, {"key": "d", "text": "ฉันตั้งคำถามเพื่อตรวจสอบความถูกต้องของข้อมูลก่อนใช้งาน", "dim": "C"}]}, {"id": "q06", "options": [{"key": "a", "text": "ฉันวางแผนอย่างรอบคอบก่อนลงมือทำงานทุกครั้ง", "dim": "C"}, {"key": "b", "text": "ฉันอึดอัดเมื่องานล่าช้าโดยไม่มีเหตุผลที่ชัดเจน", "dim": "D"}, {"key": "c", "text": "ฉันสร้างความสัมพันธ์กับคนใหม่ๆ ได้อย่างรวดเร็ว", "dim": "I"}, {"key": "d", "text": "ฉันชอบทำงานในสภาพแวดล้อมที่มั่นคงและไม่เปลี่ยนบ่อย", "dim": "S"}]}, {"id": "q07", "options": [{"key": "a", "text": "ฉันช่วยงานเพื่อนร่วมงานโดยไม่รอให้ขอ", "dim": "S"}, {"key": "b", "text": "ฉันถนัดนำเสนอความคิดต่อหน้าผู้คน", "dim": "I"}, {"key": "c", "text": "ฉันกล้าตัดสินใจในสถานการณ์ที่มีความเสี่ยง", "dim": "D"}, {"key": "d", "text": "ฉันให้ความสำคัญกับรายละเอียดเล็กๆ ที่คนอื่นอาจมองข้าม", "dim": "C"}]}, {"id": "q08", "options": [{"key": "a", "text": "ฉันแสดงความรู้สึกและความคิดเห็นอย่างเปิดเผย", "dim": "I"}, {"key": "b", "text": "ฉันผลักดันให้งานเดินหน้าแม้จะเจออุปสรรค", "dim": "D"}, {"key": "c", "text": "ฉันอธิบายเหตุผลสนับสนุนข้อสรุปด้วยข้อมูลและหลักฐาน", "dim": "C"}, {"key": "d", "text": "ฉันอดทนกับงานซ้ำๆ ได้ดีและทำต่อเนื่อง", "dim": "S"}]}, {"id": "q09", "options": [{"key": "a", "text": "ฉันชอบให้งานมีสีสันและมีสิ่งใหม่ๆ เข้ามา", "dim": "I"}, {"key": "b", "text": "ฉันตรวจสอบความเสี่ยงให้ครบก่อนเริ่มโครงการ", "dim": "C"}, {"key": "c", "text": "ฉันให้เวลาคนอื่นปรับตัวก่อนจะเปลี่ยนวิธีทำงาน", "dim": "S"}, {"key": "d", "text": "ฉันชอบเป็นคนกำหนดทิศทางมากกว่ารอคำสั่ง", "dim": "D"}]}, {"id": "q10", "options": [{"key": "a", "text": "ฉันได้พลังจากการได้รับความชื่นชมและการยอมรับ", "dim": "I"}, {"key": "b", "text": "ฉันเห็นอกเห็นใจเมื่อเพื่อนร่วมงานมีปัญหา", "dim": "S"}, {"key": "c", "text": "ฉันเปรียบเทียบทางเลือกอย่างเป็นระบบก่อนตัดสินใจ", "dim": "C"}, {"key": "d", "text": "ฉันมุ่งเน้นผลลัพธ์มากกว่ากระบวนการ", "dim": "D"}]}, {"id": "q11", "options": [{"key": "a", "text": "ฉันโต้แย้งอย่างตรงไปตรงมาเมื่อไม่เห็นด้วย", "dim": "D"}, {"key": "b", "text": "ฉันแยกข้อเท็จจริงออกจากความเห็นส่วนตัวก่อนพิจารณา", "dim": "C"}, {"key": "c", "text": "ฉันหลีกเลี่ยงการเผชิญหน้าและหาทางประนีประนอม", "dim": "S"}, {"key": "d", "text": "ฉันหาวิธีสื่อสารให้คนที่เห็นต่างกลับมาเข้าใจกัน", "dim": "I"}]}, {"id": "q12", "options": [{"key": "a", "text": "ฉันไม่ส่งงานจนกว่าจะแน่ใจว่าถูกต้องครบถ้วน", "dim": "C"}, {"key": "b", "text": "ฉันชอบทำให้บรรยากาศการทำงานคึกคัก", "dim": "I"}, {"key": "c", "text": "ฉันรักษาความสงบและความต่อเนื่องของงานในทีม", "dim": "S"}, {"key": "d", "text": "ฉันตั้งเป้าหมายที่สูงให้ตัวเองและทีม", "dim": "D"}]}, {"id": "q13", "options": [{"key": "a", "text": "ฉันเข้าสังคมเก่งและมีคนรู้จักมากมาย", "dim": "I"}, {"key": "b", "text": "ฉันเรียนรู้กฎระเบียบให้ครบถ้วนก่อนทำงานใหม่", "dim": "C"}, {"key": "c", "text": "ฉันมักเป็นคนเริ่มลงมือก่อนที่คนอื่นจะพร้อม", "dim": "D"}, {"key": "d", "text": "ฉันเป็นผู้ฟังที่ดีและให้กำลังใจคนอื่น", "dim": "S"}]}, {"id": "q14", "options": [{"key": "a", "text": "ฉันนิ่งสงบและไม่ตื่นตระหนกเมื่อมีปัญหา", "dim": "S"}, {"key": "b", "text": "ฉันตอบสนองต่อวิกฤตด้วยการสั่งการที่ชัดเจน", "dim": "D"}, {"key": "c", "text": "ฉันค้นหาสาเหตุของปัญหาอย่างละเอียดก่อนแก้ไข", "dim": "C"}, {"key": "d", "text": "ฉันช่วยให้ทีมผ่อนคลายในช่วงวิกฤต", "dim": "I"}]}, {"id": "q15", "options": [{"key": "a", "text": "ฉันไม่กลัวที่จะท้าทายวิธีทำงานเดิมๆ ที่ไม่ได้ผล", "dim": "D"}, {"key": "b", "text": "ฉันเสนอไอเดียแปลกใหม่และชวนคนอื่นมาลองด้วยกัน", "dim": "I"}, {"key": "c", "text": "ฉันทดสอบวิธีใหม่ให้แน่ใจก่อนนำไปใช้จริง", "dim": "C"}, {"key": "d", "text": "ฉันเคารพวิธีที่ทีมเคยทำและปรับเปลี่ยนทีละน้อย", "dim": "S"}]}, {"id": "q16", "options": [{"key": "a", "text": "ฉันต้องการความมั่นคงและรู้ว่าต้องคาดหวังอะไร", "dim": "S"}, {"key": "b", "text": "ฉันต้องการอำนาจในการตัดสินใจเพื่อให้งานเดินหน้า", "dim": "D"}, {"key": "c", "text": "ฉันต้องการอิสระในการแสดงความคิดสร้างสรรค์", "dim": "I"}, {"key": "d", "text": "ฉันต้องการเวลาเพียงพอเพื่อทำงานให้ได้คุณภาพ", "dim": "C"}]}, {"id": "q17", "options": [{"key": "a", "text": "ฉันวัดความสำเร็จจากผลลัพธ์ที่จับต้องได้", "dim": "D"}, {"key": "b", "text": "ฉันวัดความสำเร็จจากความถูกต้องและคุณภาพของงาน", "dim": "C"}, {"key": "c", "text": "ฉันวัดความสำเร็จจากความพึงพอใจของคนรอบข้าง", "dim": "I"}, {"key": "d", "text": "ฉันวัดความสำเร็จจากความราบรื่นและความสามัคคีของทีม", "dim": "S"}]}, {"id": "q18", "options": [{"key": "a", "text": "ฉันพูดอย่างระมัดระวังและเลือกใช้คำที่แม่นยำ", "dim": "C"}, {"key": "b", "text": "ฉันพูดคุยอย่างมีชีวิตชีวาและใช้ท่าทางประกอบ", "dim": "I"}, {"key": "c", "text": "ฉันพูดเร็ว ตรงประเด็น และสรุปให้กระชับ", "dim": "D"}, {"key": "d", "text": "ฉันพูดช้าๆ ใจเย็น และรับฟังก่อนตอบ", "dim": "S"}]}, {"id": "q19", "options": [{"key": "a", "text": "ฉันตรวจสอบนโยบายและแนวปฏิบัติก่อนดำเนินการ", "dim": "C"}, {"key": "b", "text": "ฉันเปิดโอกาสให้ทุกคนมีส่วนร่วมในการตัดสินใจ", "dim": "S"}, {"key": "c", "text": "ฉันหาพันธมิตรมาสนับสนุนความคิดของฉัน", "dim": "I"}, {"key": "d", "text": "ฉันจัดลำดับความสำคัญและตัดสิ่งที่ไม่จำเป็นออกอย่างเด็ดขาด", "dim": "D"}]}, {"id": "q20", "options": [{"key": "a", "text": "เมื่อมีคนทำพลาด ฉันวิเคราะห์สาเหตุและวางแนวทางป้องกัน", "dim": "C"}, {"key": "b", "text": "เมื่อมีคนทำพลาด ฉันอดทนและช่วยประคับประคองให้เขาปรับปรุงเอง", "dim": "S"}, {"key": "c", "text": "เมื่อมีคนทำพลาด ฉันชี้ปัญหาให้เห็นและให้แก้ทันที", "dim": "D"}, {"key": "d", "text": "เมื่อมีคนทำพลาด ฉันให้กำลังใจและมองหาข้อดี", "dim": "I"}]}, {"id": "q21", "options": [{"key": "a", "text": "ฉันชอบงานที่ได้ดูแลและสนับสนุนผู้อื่น", "dim": "S"}, {"key": "b", "text": "ฉันชอบงานที่ต้องใช้ความละเอียดและความเชี่ยวชาญเฉพาะทาง", "dim": "C"}, {"key": "c", "text": "ฉันชอบรับผิดชอบงานใหญ่ที่มีผลกระทบสูง", "dim": "D"}, {"key": "d", "text": "ฉันชอบงานที่ได้พบปะผู้คนและสร้างเครือข่าย", "dim": "I"}]}, {"id": "q22", "options": [{"key": "a", "text": "ฉันมักถูกมองว่าเป็นคนจริงจังและมุ่งมั่น", "dim": "D"}, {"key": "b", "text": "ฉันมักถูกมองว่าเป็นคนใจดีและพึ่งพาได้", "dim": "S"}, {"key": "c", "text": "ฉันมักถูกมองว่าเป็นคนร่าเริงและเข้ากับคนง่าย", "dim": "I"}, {"key": "d", "text": "ฉันมักถูกมองว่าเป็นคนรอบคอบและมีเหตุผล", "dim": "C"}]}, {"id": "q23", "options": [{"key": "a", "text": "ภายใต้ความกดดัน ฉันคุยกับคนอื่นเพื่อระบายและหาแนวทาง", "dim": "I"}, {"key": "b", "text": "ภายใต้ความกดดัน ฉันยิ่งมุ่งมั่นและเร่งผลักดันงาน", "dim": "D"}, {"key": "c", "text": "ภายใต้ความกดดัน ฉันรักษาความสงบและทำงานต่อไปอย่างสม่ำเสมอ", "dim": "S"}, {"key": "d", "text": "ภายใต้ความกดดัน ฉันยึดแผนและตรวจรายละเอียดมากขึ้น", "dim": "C"}]}, {"id": "q24", "options": [{"key": "a", "text": "สิ่งที่ฉันกังวลที่สุดคือความขัดแย้งหรือการเปลี่ยนแปลงอย่างกะทันหัน", "dim": "S"}, {"key": "b", "text": "สิ่งที่ฉันกังวลที่สุดคือการถูกปฏิเสธหรือไม่ได้รับการยอมรับ", "dim": "I"}, {"key": "c", "text": "สิ่งที่ฉันกังวลที่สุดคือการทำผิดพลาดหรือคุณภาพไม่ได้มาตรฐาน", "dim": "C"}, {"key": "d", "text": "สิ่งที่ฉันกังวลที่สุดคือการเสียโอกาสหรือเสียการควบคุม", "dim": "D"}]}]}$j$::jsonb, true)
on conflict (code) do update set name = excluded.name, description = excluded.description,
  instructions = excluded.instructions, definition = excluded.definition, time_limit_minutes = excluded.time_limit_minutes, updated_at = now();

notify pgrst, 'reload schema';
commit;
