-- Run AFTER the migration, one statement at a time.

-- A) expect 2 triggers, 6 functions, and 1 column
select tgname, tgrelid::regclass as on_table from pg_trigger
 where not tgisinternal and tgname in ('trg_guard_last_hr_admin_roles','trg_guard_last_hr_admin_profile');

select proname from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('current_user_is_hr_admin','admin_list_users','set_user_status','set_user_role','update_user_display_name','complete_password_change');

select column_name, data_type, column_default from information_schema.columns
 where table_schema = 'public' and table_name = 'profiles' and column_name = 'must_change_password';

-- B) self-test (changes nothing). "Success. No rows returned" = PASSED. An error message = FAILED.
--    Needs exactly one ACTIVE HR Admin; otherwise it does nothing.
do $$
declare
  v_admin_role uuid;
  v_user uuid;
begin
  select id into v_admin_role from public.app_roles where code = 'HR_ADMIN';
  if (select count(*) from public.user_roles ur join public.profiles p on p.id = ur.user_id
       where ur.role_id = v_admin_role and p.status = 'ACTIVE') <> 1 then
    return;
  end if;
  select ur.user_id into v_user from public.user_roles ur join public.profiles p on p.id = ur.user_id
   where ur.role_id = v_admin_role and p.status = 'ACTIVE';

  begin
    delete from public.user_roles where user_id = v_user and role_id = v_admin_role;
    raise exception 'TEST FAILED: the last HR Admin role could be removed';
  exception when check_violation then
    null; -- expected: protected
  end;

  begin
    update public.profiles set status = 'INACTIVE' where id = v_user;
    raise exception 'TEST FAILED: the last HR Admin could be deactivated';
  exception when check_violation then
    null; -- expected: protected
  end;
end $$;
