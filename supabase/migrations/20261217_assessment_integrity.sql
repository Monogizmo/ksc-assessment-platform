-- =====================================================================
-- Assessment Platform: data-integrity migration  (2026-12-17)
-- Safe to run in Supabase > SQL Editor. Runs as ONE transaction:
-- if anything fails, nothing is changed.
-- Does NOT modify or delete existing rows.
-- Compatible with the currently deployed app (the app can be updated after).
-- =====================================================================
begin;

-- 0) Pre-check: stop early if existing data would violate the new rules
do $$
begin
  if exists (
    select 1 from public.test_versions
    where status = 'ACTIVE' group by test_id having count(*) > 1
  ) then
    raise exception 'Pre-check failed: some Tests have more than one ACTIVE version. Fix this data first, then re-run.';
  end if;
end $$;

-- 1) Only one ACTIVE version per Test
create unique index if not exists test_versions_one_active_per_test
  on public.test_versions (test_id) where status = 'ACTIVE';

-- 2) Keep updated_at honest (columns exist but nothing was updating them)
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_touch_updated_at on public.competencies;
create trigger trg_touch_updated_at before update on public.competencies
  for each row execute function private.touch_updated_at();
drop trigger if exists trg_touch_updated_at on public.job_families;
create trigger trg_touch_updated_at before update on public.job_families
  for each row execute function private.touch_updated_at();
drop trigger if exists trg_touch_updated_at on public.positions;
create trigger trg_touch_updated_at before update on public.positions
  for each row execute function private.touch_updated_at();
drop trigger if exists trg_touch_updated_at on public.tests;
create trigger trg_touch_updated_at before update on public.tests
  for each row execute function private.touch_updated_at();
drop trigger if exists trg_touch_updated_at on public.test_requests;
create trigger trg_touch_updated_at before update on public.test_requests
  for each row execute function private.touch_updated_at();

-- 3) A Version that is no longer DRAFT is locked
--    Only its status (and effective_date) may change, following allowed transitions.
--    Only DRAFT versions can be deleted.
create or replace function private.guard_test_version()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'DRAFT' then
      raise exception 'Version % is % and cannot be deleted. Only Draft versions can be deleted.',
        old.version_number, old.status using errcode = '23514';
    end if;
    return old;
  end if;

  if old.status = 'DRAFT' then
    return new;
  end if;

  if (new.test_id, new.version_number, new.source_file_name, new.storage_path, new.mime_type,
      new.file_size, new.created_at_source, new.uploaded_at, new.uploaded_by, new.change_summary)
     is distinct from
     (old.test_id, old.version_number, old.source_file_name, old.storage_path, old.mime_type,
      old.file_size, old.created_at_source, old.uploaded_at, old.uploaded_by, old.change_summary) then
    raise exception 'Version % is locked (status %). Create a new Version to change its content.',
      old.version_number, old.status using errcode = '23514';
  end if;

  if new.status is distinct from old.status and not (
       (old.status = 'ACTIVE'   and new.status in ('INACTIVE', 'ARCHIVED')) or
       (old.status = 'INACTIVE' and new.status in ('ACTIVE', 'ARCHIVED'))
     ) then
    raise exception 'Status change % -> % is not allowed for a Version.',
      old.status, new.status using errcode = '23514';
  end if;

  return new;
end $$;

drop trigger if exists trg_guard_test_version on public.test_versions;
create trigger trg_guard_test_version before update or delete on public.test_versions
  for each row execute function private.guard_test_version();

-- 4) Components and competency mapping can only change while the Version is DRAFT
create or replace function private.guard_version_children()
returns trigger language plpgsql as $$
declare
  v_ids uuid[];
  v_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then
    v_ids := array[old.test_version_id];
  elsif tg_op = 'INSERT' then
    v_ids := array[new.test_version_id];
  else
    v_ids := array[old.test_version_id, new.test_version_id];
  end if;

  foreach v_id in array v_ids loop
    select status into v_status from public.test_versions where id = v_id;
    if v_status is not null and v_status <> 'DRAFT' then
      raise exception 'This Version is % and locked. Create a new Version to change components or competency mapping.',
        v_status using errcode = '23514';
    end if;
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists trg_guard_version_children on public.test_components;
create trigger trg_guard_version_children before insert or update or delete on public.test_components
  for each row execute function private.guard_version_children();
drop trigger if exists trg_guard_version_children on public.test_version_competencies;
create trigger trg_guard_version_children before insert or update or delete on public.test_version_competencies
  for each row execute function private.guard_version_children();

-- 5) Atomic operations (each runs as a single transaction, RLS still applies)

-- 5.1 Activate a Version: previous ACTIVE -> INACTIVE, this one -> ACTIVE, Test updated, audit written
create or replace function public.activate_test_version(p_version_id uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 5.2 Deactivate / archive a Test (its ACTIVE version becomes INACTIVE in the same step)
create or replace function public.set_test_status(p_test_id uuid, p_status text)
returns void language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 5.3 Replace a Test's PRIMARY applicability in one step (no half-saved or duplicated sets)
--     p_values example: [{"dimension":"JOB_LEVEL","id":"<uuid>"}, {"dimension":"POSITION","id":"<uuid>"}]
create or replace function public.save_test_applicability(p_test_id uuid, p_note text, p_values jsonb)
returns uuid language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 6) Only signed-in users may call these functions
revoke all on function public.activate_test_version(uuid) from public, anon;
revoke all on function public.set_test_status(uuid, text) from public, anon;
revoke all on function public.save_test_applicability(uuid, text, jsonb) from public, anon;
grant execute on function public.activate_test_version(uuid) to authenticated;
grant execute on function public.set_test_status(uuid, text) to authenticated;
grant execute on function public.save_test_applicability(uuid, text, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
