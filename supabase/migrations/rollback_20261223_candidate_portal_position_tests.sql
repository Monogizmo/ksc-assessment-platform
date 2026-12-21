-- Rollback for v9. Restores the v8 versions of the personal-link functions.
-- WARNING: deletes candidates, portal links and the position test history. Assignments created through the portal keep working only if you re-run v8 logic (their candidate_id is cleared).
begin;
create or replace function public.candidate_get_assignment(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; t public.web_tests%rowtype; v_state text;
begin
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  if a.status = 'IN_PROGRESS' and a.revoked_at is null and now() > a.deadline_at + interval '60 seconds' then
    perform private.finalize_assignment(a.id, a.saved_answers, true);
    select * into a from public.candidate_assignments where id = a.id;
  end if;
  select * into t from public.web_tests where id = a.web_test_id;
  v_state := case when a.revoked_at is not null or a.status = 'REVOKED' then 'REVOKED' when a.status = 'SUBMITTED' then 'SUBMITTED'
    when a.status = 'ASSIGNED' and now() > a.expires_at then 'EXPIRED' else a.status end;
  return jsonb_build_object('state', v_state, 'server_now', now(), 'candidate_name', a.candidate_name, 'expires_at', a.expires_at,
    'started_at', a.started_at, 'deadline_at', a.deadline_at,
    'test', jsonb_build_object('name', t.name, 'description', t.description, 'instructions', t.instructions, 'time_limit_minutes', t.time_limit_minutes,
      'item_count', jsonb_array_length(t.definition->'items'), 'instrument_type', t.instrument_type, 'prompt', t.definition->>'prompt'),
    'saved_answers', case when v_state = 'IN_PROGRESS' then a.saved_answers else null end,
    'items', case when v_state = 'IN_PROGRESS' then private.strip_items(t.definition) else null end);
end $$;
create or replace function public.candidate_start(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_minutes integer;
begin
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token) for update;
  if found and a.status = 'ASSIGNED' and a.revoked_at is null and now() <= a.expires_at then
    select time_limit_minutes into v_minutes from public.web_tests where id = a.web_test_id;
    update public.candidate_assignments set status = 'IN_PROGRESS', started_at = now(), deadline_at = now() + make_interval(mins => v_minutes) where id = a.id;
  end if;
  return public.candidate_get_assignment(p_token);
end $$;
create or replace function public.candidate_save_progress(p_token text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then return jsonb_build_object('ok', false, 'server_now', now()); end if;
  select * into a from public.candidate_assignments where token_hash = private.hash_token(p_token);
  if not found or a.status <> 'IN_PROGRESS' or a.revoked_at is not null or now() > a.deadline_at + interval '60 seconds' then return jsonb_build_object('ok', false, 'server_now', now()); end if;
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
    if v_late or p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 100000 then v_ans := a.saved_answers; else v_ans := p_answers; end if;
    perform private.finalize_assignment(a.id, v_ans, v_late);
  end if;
  return public.candidate_get_assignment(p_token);
end $$;

drop function if exists public.portal_get(text), public.portal_get_assignment(text, uuid), public.portal_start(text, uuid),
  public.portal_save_progress(text, uuid, jsonb), public.portal_submit(text, uuid, jsonb),
  public.grant_candidate_access(text, text, uuid[], uuid, integer), public.rotate_candidate_portal_link(uuid), public.revoke_candidate_access(uuid),
  public.add_position_test(uuid, text, uuid, text), public.remove_position_test(uuid, text, uuid, text),
  public.position_tests(uuid), public.position_test_history(uuid), public.position_test_counts();
drop function if exists private.portal_assignment(text, uuid), private.cand_submit(uuid, jsonb), private.cand_save(uuid, jsonb),
  private.cand_start(uuid), private.cand_get(uuid), private.can_edit_position_tests(uuid), private.position_test_is_current(uuid, text, uuid);
drop table if exists public.position_test_events;
alter table public.candidate_assignments drop column if exists candidate_id;
drop table if exists public.candidates;
drop function if exists private.assignment_state(public.candidate_assignments);
notify pgrst, 'reload schema';
commit;
