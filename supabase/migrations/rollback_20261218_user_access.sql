-- Undo 20261218_user_access.sql. Does not touch any user, role or profile data.
-- The column profiles.must_change_password is kept (dropping it would delete data); the app ignores it if unused.
begin;
drop function if exists public.current_user_is_hr_admin();
drop function if exists public.admin_list_users();
drop function if exists public.set_user_status(uuid, text);
drop function if exists public.set_user_role(uuid, text, boolean);
drop function if exists public.update_user_display_name(uuid, text);
drop function if exists public.complete_password_change();
drop trigger if exists trg_guard_last_hr_admin_roles on public.user_roles;
drop trigger if exists trg_guard_last_hr_admin_profile on public.profiles;
drop function if exists private.guard_last_hr_admin_roles();
drop function if exists private.guard_last_hr_admin_profile();
notify pgrst, 'reload schema';
commit;
