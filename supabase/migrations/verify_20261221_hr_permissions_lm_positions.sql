-- Expect: 15 'HR staff manages ...' policies on public tables (+1 on lm_position_assignments)
select tablename, policyname, cmd from pg_policies
where schemaname='public' and policyname like 'HR staff manages%' order by tablename;
-- Expect: 4 storage policies (if the storage schema exists)
select policyname, cmd from pg_policies where schemaname='storage' and policyname like 'HR staff%' order by policyname;
-- Expect 8 functions
select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where p.proname in ('is_hr_staff','can_manage_user','current_user_is_hr_staff','current_user_can_manage','set_lm_positions','hr_list_line_managers') order by 1,2;
-- Expect 0 rows now (new table is empty until HR links positions)
select count(*) as links from public.lm_position_assignments;
