-- Rollback for 20261221_hr_permissions_lm_positions.sql (restores the Admin-only rules)
begin;
CREATE OR REPLACE FUNCTION public.activate_test_version(p_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v record;
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can activate a Version.' using errcode = '42501';
  end if;

  select * into v from public.test_versions where id = p_version_id for update;
  if not found then
    raise exception 'Version not found.';
  end if;
  if v.status = 'ARCHIVED' then
    raise exception 'An Archived Version cannot be activated.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.test_components where test_version_id = p_version_id) then
    raise exception 'Add at least one Test Component before activation.' using errcode = '23514';
  end if;

  update public.test_versions set status = 'INACTIVE'
   where test_id = v.test_id and status = 'ACTIVE' and id <> p_version_id;
  update public.test_versions set status = 'ACTIVE' where id = p_version_id;
  update public.tests set status = 'ACTIVE', current_version_id = p_version_id where id = v.test_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'ACTIVATE_VERSION', 'TEST_VERSION', p_version_id::text,
          jsonb_build_object('test_id', v.test_id, 'version_number', v.version_number));
end $function$;

CREATE OR REPLACE FUNCTION public.set_test_status(p_test_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can change Test status.' using errcode = '42501';
  end if;
  if p_status not in ('INACTIVE', 'ARCHIVED') then
    raise exception 'Allowed statuses here: INACTIVE, ARCHIVED. To activate a Test, activate one of its Versions.' using errcode = '23514';
  end if;

  perform 1 from public.tests where id = p_test_id for update;
  if not found then
    raise exception 'Test not found.';
  end if;

  update public.test_versions set status = 'INACTIVE' where test_id = p_test_id and status = 'ACTIVE';
  update public.tests set status = p_status where id = p_test_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'UPDATE_STATUS', 'TEST', p_test_id::text, jsonb_build_object('status', p_status));
end $function$;

CREATE OR REPLACE FUNCTION public.save_test_applicability(p_test_id uuid, p_note text, p_values jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id uuid;
  v_values jsonb := coalesce(p_values, '[]'::jsonb);
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can change Test Applicability.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_values) <> 'array' then
    raise exception 'p_values must be a JSON array.' using errcode = '22023';
  end if;

  perform 1 from public.tests where id = p_test_id for update;
  if not found then
    raise exception 'Test not found.';
  end if;

  delete from public.test_applicability where test_id = p_test_id and applicability_type = 'PRIMARY';

  insert into public.test_applicability (test_id, applicability_type, note)
  values (p_test_id, 'PRIMARY', nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  insert into public.applicability_values
    (applicability_id, dimension, organization_unit_id, job_family_id, position_id, job_level_id)
  select v_id, s.x->>'dimension',
    case when s.x->>'dimension' = 'ORGANIZATION' then (s.x->>'id')::uuid end,
    case when s.x->>'dimension' = 'JOB_FAMILY'   then (s.x->>'id')::uuid end,
    case when s.x->>'dimension' = 'POSITION'     then (s.x->>'id')::uuid end,
    case when s.x->>'dimension' = 'JOB_LEVEL'    then (s.x->>'id')::uuid end
  from (select distinct x from jsonb_array_elements(v_values) as x) s;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'UPDATE_APPLICABILITY', 'TEST', p_test_id::text,
          jsonb_build_object('value_count', jsonb_array_length(v_values)));

  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.set_user_status(p_user_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can change user status.' using errcode = '42501';
  end if;
  if p_status not in ('ACTIVE', 'INACTIVE') then
    raise exception 'Status must be ACTIVE or INACTIVE.' using errcode = '23514';
  end if;
  if p_user_id = auth.uid() and p_status <> 'ACTIVE' then
    raise exception 'You cannot deactivate your own account.' using errcode = '23514';
  end if;

  update public.profiles set status = p_status where id = p_user_id;
  if not found then raise exception 'User not found.'; end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'SET_USER_STATUS', 'USER', p_user_id::text, jsonb_build_object('status', p_status));
end $function$;

CREATE OR REPLACE FUNCTION public.set_user_role(p_user_id uuid, p_role_code text, p_granted boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_role uuid;
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can change roles.' using errcode = '42501';
  end if;

  select id into v_role from public.app_roles where code = p_role_code;
  if v_role is null then raise exception 'Unknown role.' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'User not found.'; end if;

  if p_granted then
    insert into public.user_roles (user_id, role_id, assigned_by)
    values (p_user_id, v_role, auth.uid())
    on conflict (user_id, role_id) do nothing;
  else
    if p_user_id = auth.uid() and p_role_code = 'HR_ADMIN' then
      raise exception 'You cannot remove your own HR Admin role. Ask another HR Admin to do it.' using errcode = '23514';
    end if;
    delete from public.user_roles where user_id = p_user_id and role_id = v_role;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when p_granted then 'GRANT_ROLE' else 'REVOKE_ROLE' end, 'USER', p_user_id::text,
          jsonb_build_object('role', p_role_code));
end $function$;

CREATE OR REPLACE FUNCTION public.update_user_display_name(p_user_id uuid, p_display_name text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can edit users.' using errcode = '42501';
  end if;
  if v_name is not null and char_length(v_name) > 100 then
    raise exception 'Name is too long (max 100 characters).' using errcode = '22001';
  end if;
  update public.profiles set display_name = v_name where id = p_user_id;
  if not found then raise exception 'User not found.'; end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'UPDATE_USER', 'USER', p_user_id::text, jsonb_build_object('display_name', v_name));
end $function$;

do $$
declare t text;
begin
  foreach t in array array['applicability_values', 'competencies', 'competency_categories', 'job_families', 'job_family_competencies', 'job_levels', 'organization_units', 'position_competencies', 'position_job_families', 'positions', 'test_applicability', 'test_components', 'test_version_competencies', 'test_versions', 'tests'] loop
    execute format('drop policy if exists %I on public.%I', 'HR staff manages ' || t, t);
  end loop;
  if to_regclass('storage.objects') is not null then
    drop policy if exists "HR staff read assessment files" on storage.objects;
    drop policy if exists "HR staff upload assessment files" on storage.objects;
    drop policy if exists "HR staff update assessment files" on storage.objects;
    drop policy if exists "HR staff delete assessment files" on storage.objects;
  end if;
end $$;
drop policy if exists "LM reads own positions" on public.lm_position_assignments;
drop policy if exists "HR staff manages LM positions" on public.lm_position_assignments;
drop function if exists public.hr_list_line_managers();
drop function if exists public.set_lm_positions(uuid, uuid[]);
-- NOTE: the table below holds Line Manager -> position links. Uncomment ONLY if you accept losing them.
-- drop table if exists public.lm_position_assignments;
drop function if exists public.current_user_can_manage(uuid);
drop function if exists public.current_user_is_hr_staff();
drop function if exists private.can_manage_user(uuid);
drop function if exists private.is_hr_staff();
notify pgrst, 'reload schema';
commit;
