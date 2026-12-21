-- Rollback for v10 (20261224_candidate_file_tests.sql).
-- Restores the v9 / v8 versions of the functions v10 replaced and removes everything v10 added.
-- WARNING: deletes every file-test assignment (and the record of the files candidates uploaded, and shares of those results).
-- The files themselves stay in Storage: Supabase does not allow deleting Storage objects or buckets with SQL.
-- After running this, open Storage in the Supabase dashboard and empty/delete the bucket "candidate-submissions" if you want the files gone.
begin;

delete from public.candidate_assignments where test_kind = 'FILE';

-- v9 / v8 functions back
drop function if exists public.grant_candidate_access(text, text, uuid[], uuid, integer, uuid[]);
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

revoke all on function public.grant_candidate_access(text, text, uuid[], uuid, integer) from public, anon, authenticated;
grant execute on function public.grant_candidate_access(text, text, uuid[], uuid, integer) to authenticated;

-- v10 additions
drop function if exists
  public.portal_confirm_upload(text, uuid, uuid), public.cand_file_prepare_upload(text, uuid, text, bigint),
  public.cand_file_prepare_remove(text, uuid, uuid), public.cand_material_authorize(text, uuid, uuid),
  public.save_file_test_settings(uuid, boolean, integer, text, integer), public.add_test_material(uuid, text, text, text, bigint),
  public.remove_test_material(uuid), public.file_tests_admin(), public.list_file_tests();
drop policy if exists "Staff and shared managers read submissions" on storage.objects;
drop policy if exists "HR staff delete submissions" on storage.objects;
drop function if exists private.can_read_submission(text), private.file_open_assignment(text, uuid), private.file_exts(), private.file_ext(text);
drop table if exists public.candidate_submission_files, public.candidate_test_materials, public.candidate_file_tests;
alter table public.candidate_assignments drop constraint if exists candidate_assignments_kind_ck;
drop index if exists public.candidate_assignments_library_idx;
alter table public.candidate_assignments drop column if exists time_limit_minutes, drop column if exists library_test_id, drop column if exists test_kind;
alter table public.candidate_assignments alter column web_test_id set not null;

notify pgrst, 'reload schema';
commit;
