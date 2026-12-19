-- =====================================================================
-- User Access: roles, activation, forced password change (2026-12-18)
-- Run in Supabase > SQL Editor. One transaction: all-or-nothing.
-- Does NOT modify or delete existing rows. The new column defaults to false.
-- Safe to run BEFORE deploying the new app version.
-- =====================================================================
begin;

-- 1) Flag: user must choose a new password at next sign-in (set when HR Admin creates / resets an account)
alter table public.profiles add column if not exists must_change_password boolean not null default false;

-- 2) Safety: the platform must always keep at least one ACTIVE HR Admin

-- 2.1 Removing / changing an HR_ADMIN role assignment
create or replace function private.guard_last_hr_admin_roles()
returns trigger language plpgsql as $$
declare
  v_admin uuid;
begin
  select id into v_admin from public.app_roles where code = 'HR_ADMIN';

  if old.role_id is distinct from v_admin
     or (tg_op = 'UPDATE' and new.role_id = old.role_id and new.user_id = old.user_id) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('last_hr_admin_guard'));

  if exists (select 1 from public.profiles where id = old.user_id and status = 'ACTIVE')
     and not exists (
       select 1 from public.user_roles ur
       join public.profiles p on p.id = ur.user_id
       where ur.role_id = v_admin and p.status = 'ACTIVE' and ur.user_id <> old.user_id
     ) then
    raise exception 'At least one ACTIVE HR Admin must remain. Assign HR Admin to another active user first.'
      using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

drop trigger if exists trg_guard_last_hr_admin_roles on public.user_roles;
create trigger trg_guard_last_hr_admin_roles before update or delete on public.user_roles
  for each row execute function private.guard_last_hr_admin_roles();

-- 2.2 Deactivating / deleting the last ACTIVE HR Admin profile
create or replace function private.guard_last_hr_admin_profile()
returns trigger language plpgsql as $$
declare
  v_admin uuid;
begin
  if tg_op = 'UPDATE' and not (old.status = 'ACTIVE' and new.status <> 'ACTIVE') then
    return new;
  end if;
  if tg_op = 'DELETE' and old.status <> 'ACTIVE' then
    return old;
  end if;

  select id into v_admin from public.app_roles where code = 'HR_ADMIN';

  if exists (select 1 from public.user_roles where user_id = old.id and role_id = v_admin) then
    perform pg_advisory_xact_lock(hashtext('last_hr_admin_guard'));
    if not exists (
      select 1 from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
      where ur.role_id = v_admin and p.status = 'ACTIVE' and ur.user_id <> old.id
    ) then
      raise exception 'At least one ACTIVE HR Admin must remain. Assign HR Admin to another active user first.'
        using errcode = '23514';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

drop trigger if exists trg_guard_last_hr_admin_profile on public.profiles;
create trigger trg_guard_last_hr_admin_profile before update of status or delete on public.profiles
  for each row execute function private.guard_last_hr_admin_profile();

-- 3) Functions used by the app

-- 3.1 Is the signed-in user an HR Admin? (used by the Edge Function)
create or replace function public.current_user_is_hr_admin()
returns boolean language sql stable set search_path = public, pg_temp as $$
  select private.has_role('HR_ADMIN');
$$;

-- 3.2 List users with roles and last sign-in (SECURITY DEFINER: reads auth.users, so it checks the role itself)
create or replace function public.admin_list_users()
returns table (
  id uuid, email text, display_name text, status text, must_change_password boolean,
  roles text[], last_sign_in_at timestamptz, created_at timestamptz
)
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  if not private.has_role('HR_ADMIN') then
    raise exception 'Only HR Admin can view users.' using errcode = '42501';
  end if;
  return query
  select p.id, p.email, p.display_name, p.status, p.must_change_password,
         coalesce((select array_agg(ar.code order by ar.code)
                     from public.user_roles ur join public.app_roles ar on ar.id = ur.role_id
                    where ur.user_id = p.id), '{}'::text[]),
         u.last_sign_in_at, p.created_at
    from public.profiles p
    left join auth.users u on u.id = p.id
   order by p.created_at;
end $$;

-- 3.3 Activate / deactivate a user
create or replace function public.set_user_status(p_user_id uuid, p_status text)
returns void language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 3.4 Grant / revoke a role
create or replace function public.set_user_role(p_user_id uuid, p_role_code text, p_granted boolean)
returns void language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 3.5 Edit display name
create or replace function public.update_user_display_name(p_user_id uuid, p_display_name text)
returns void language plpgsql set search_path = public, pg_temp as $$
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
end $$;

-- 3.6 Called by the user after choosing a new password (clears their own flag only)
create or replace function public.complete_password_change()
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

-- 4) Only signed-in users may call these
revoke all on function public.current_user_is_hr_admin() from public, anon;
revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.set_user_status(uuid, text) from public, anon;
revoke all on function public.set_user_role(uuid, text, boolean) from public, anon;
revoke all on function public.update_user_display_name(uuid, text) from public, anon;
revoke all on function public.complete_password_change() from public, anon;
grant execute on function public.current_user_is_hr_admin() to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.set_user_status(uuid, text) to authenticated;
grant execute on function public.set_user_role(uuid, text, boolean) to authenticated;
grant execute on function public.update_user_display_name(uuid, text) to authenticated;
grant execute on function public.complete_password_change() to authenticated;

notify pgrst, 'reload schema';

commit;
