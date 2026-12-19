-- =====================================================================
-- v7 (2026-12-21): HR can do everything except manage HR/Admin roles;
-- HR invites Line Managers; HR links Line Managers to positions.
-- Run in Supabase > SQL Editor. One transaction: all-or-nothing.
-- Additive: no rows are modified or deleted. Rollback file restores old rules.
-- =====================================================================
begin;

-- 1) Helpers ----------------------------------------------------------
create or replace function private.is_hr_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.app_roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = (select auth.uid())
      and r.code in ('HR_ADMIN', 'RECRUITER')
      and p.status = 'ACTIVE'
  );
$$;

-- Admin: may manage anyone. HR: may manage only users who hold neither Admin nor HR role (never self).
create or replace function private.can_manage_user(p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when private.has_role('HR_ADMIN') then true
    when private.is_hr_staff() then
      p_target is distinct from (select auth.uid())
      and not exists (
        select 1 from public.user_roles ur
        join public.app_roles r on r.id = ur.role_id
        where ur.user_id = p_target and r.code in ('HR_ADMIN', 'RECRUITER')
      )
    else false
  end;
$$;

revoke all on function private.is_hr_staff() from public, anon;
revoke all on function private.can_manage_user(uuid) from public, anon;
grant execute on function private.is_hr_staff() to authenticated;
grant execute on function private.can_manage_user(uuid) to authenticated;

create or replace function public.current_user_is_hr_staff()
returns boolean language sql stable set search_path = public, pg_temp as $$
  select private.is_hr_staff();
$$;
create or replace function public.current_user_can_manage(p_target uuid)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select private.can_manage_user(p_target);
$$;
revoke all on function public.current_user_is_hr_staff() from public, anon;
revoke all on function public.current_user_can_manage(uuid) from public, anon;
grant execute on function public.current_user_is_hr_staff() to authenticated;
grant execute on function public.current_user_can_manage(uuid) to authenticated;

-- 2) HR may write Tests and Master Data (additive policies) -------------
do $$
declare t text;
begin
  foreach t in array array['applicability_values', 'competencies', 'competency_categories', 'job_families', 'job_family_competencies', 'job_levels', 'organization_units', 'position_competencies', 'position_job_families', 'positions', 'test_applicability', 'test_components', 'test_version_competencies', 'test_versions', 'tests'] loop
    execute format('drop policy if exists %I on public.%I', 'HR staff manages ' || t, t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (private.is_hr_staff()) with check (private.is_hr_staff())',
      'HR staff manages ' || t, t);
  end loop;
end $$;

-- 2.1 Storage bucket for test files (additive; skipped if storage schema is absent)
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "HR staff read assessment files" on storage.objects;
    drop policy if exists "HR staff upload assessment files" on storage.objects;
    drop policy if exists "HR staff update assessment files" on storage.objects;
    drop policy if exists "HR staff delete assessment files" on storage.objects;
    create policy "HR staff read assessment files" on storage.objects for select to authenticated
      using (bucket_id = 'assessment-tests' and private.is_hr_staff());
    create policy "HR staff upload assessment files" on storage.objects for insert to authenticated
      with check (bucket_id = 'assessment-tests' and private.is_hr_staff());
    create policy "HR staff update assessment files" on storage.objects for update to authenticated
      using (bucket_id = 'assessment-tests' and private.is_hr_staff())
      with check (bucket_id = 'assessment-tests' and private.is_hr_staff());
    create policy "HR staff delete assessment files" on storage.objects for delete to authenticated
      using (bucket_id = 'assessment-tests' and private.is_hr_staff());
  end if;
end $$;

-- 3) Test governance RPCs: Admin or HR --------------------------------
CREATE OR REPLACE FUNCTION public.activate_test_version(p_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v record;
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can activate a Version.' using errcode = '42501';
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
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can change Test status.' using errcode = '42501';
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
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can change Test Applicability.' using errcode = '42501';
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

-- 4) Line Manager <-> Position links ----------------------------------
create table if not exists public.lm_position_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  position_id uuid not null references public.positions(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, position_id)
);
create index if not exists lm_position_assignments_user_idx on public.lm_position_assignments (user_id);

alter table public.lm_position_assignments enable row level security;
grant select, insert, update, delete on public.lm_position_assignments to authenticated;

drop policy if exists "LM reads own positions" on public.lm_position_assignments;
create policy "LM reads own positions" on public.lm_position_assignments
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_hr_staff());
drop policy if exists "HR staff manages LM positions" on public.lm_position_assignments;
create policy "HR staff manages LM positions" on public.lm_position_assignments
  for all to authenticated
  using (private.is_hr_staff()) with check (private.is_hr_staff());

-- Atomically replace the positions of one Line Manager
create or replace function public.set_lm_positions(p_user_id uuid, p_position_ids uuid[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[] := coalesce((select array_agg(distinct x) from unnest(coalesce(p_position_ids, '{}'::uuid[])) x), '{}'::uuid[]);
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can link Line Managers to positions.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_roles ur join public.app_roles r on r.id = ur.role_id
    where ur.user_id = p_user_id and r.code = 'LINE_MANAGER'
  ) then
    raise exception 'This user is not a Line Manager.' using errcode = '23514';
  end if;
  if (select count(*) from public.positions where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'One or more positions were not found.' using errcode = '23503';
  end if;

  delete from public.lm_position_assignments where user_id = p_user_id and position_id <> all(v_ids);
  insert into public.lm_position_assignments (user_id, position_id, assigned_by)
  select p_user_id, x, auth.uid() from unnest(v_ids) x
  on conflict (user_id, position_id) do nothing;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'SET_LM_POSITIONS', 'USER', p_user_id::text, jsonb_build_object('position_ids', v_ids));
end $$;

-- List Line Managers for HR (HR does not see Admin / HR accounts here)
create or replace function public.hr_list_line_managers()
returns table (
  id uuid, email text, display_name text, status text, must_change_password boolean,
  roles text[], last_sign_in_at timestamptz, created_at timestamptz, manageable boolean
)
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can view Line Managers.' using errcode = '42501';
  end if;
  return query
  select p.id, p.email, p.display_name, p.status, p.must_change_password,
         coalesce((select array_agg(ar.code order by ar.code)
                     from public.user_roles ur2 join public.app_roles ar on ar.id = ur2.role_id
                    where ur2.user_id = p.id), '{}'::text[]),
         u.last_sign_in_at, p.created_at, private.can_manage_user(p.id)
    from public.profiles p
    left join auth.users u on u.id = p.id
   where exists (select 1 from public.user_roles ur join public.app_roles r on r.id = ur.role_id
                  where ur.user_id = p.id and r.code = 'LINE_MANAGER')
   order by p.created_at;
end $$;

revoke all on function public.set_lm_positions(uuid, uuid[]) from public, anon;
revoke all on function public.hr_list_line_managers() from public, anon;
grant execute on function public.set_lm_positions(uuid, uuid[]) to authenticated;
grant execute on function public.hr_list_line_managers() to authenticated;

-- 5) User management: Admin = everything; HR = Line Managers only ----------
create or replace function public.set_user_status(p_user_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can change user status.' using errcode = '42501';
  end if;
  if not private.can_manage_user(p_user_id) then
    raise exception 'HR can manage Line Manager accounts only. Ask Admin for this account.' using errcode = '42501';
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
end $$;

create or replace function public.set_user_role(p_user_id uuid, p_role_code text, p_granted boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role uuid;
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can change roles.' using errcode = '42501';
  end if;
  if not private.has_role('HR_ADMIN') then
    if p_role_code is distinct from 'LINE_MANAGER' then
      raise exception 'Only Admin can grant or remove Admin and HR roles.' using errcode = '42501';
    end if;
    if not private.can_manage_user(p_user_id) then
      raise exception 'HR can manage Line Manager accounts only. Ask Admin for this account.' using errcode = '42501';
    end if;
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
    if p_role_code = 'LINE_MANAGER' then
      delete from public.lm_position_assignments where user_id = p_user_id;
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when p_granted then 'GRANT_ROLE' else 'REVOKE_ROLE' end, 'USER', p_user_id::text,
          jsonb_build_object('role', p_role_code));
end $$;

create or replace function public.update_user_display_name(p_user_id uuid, p_display_name text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
begin
  if not private.is_hr_staff() then
    raise exception 'Only Admin or HR can edit users.' using errcode = '42501';
  end if;
  if not private.can_manage_user(p_user_id) and p_user_id is distinct from auth.uid() then
    raise exception 'HR can manage Line Manager accounts only. Ask Admin for this account.' using errcode = '42501';
  end if;
  if v_name is not null and char_length(v_name) > 100 then
    raise exception 'Name is too long (max 100 characters).' using errcode = '22001';
  end if;
  update public.profiles set display_name = v_name where id = p_user_id;
  if not found then raise exception 'User not found.'; end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'UPDATE_USER', 'USER', p_user_id::text, jsonb_build_object('display_name', v_name));
end $$;

notify pgrst, 'reload schema';

commit;
