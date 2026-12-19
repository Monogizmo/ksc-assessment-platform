-- Run AFTER the migration. Read-only checks + one self-test that changes nothing.

-- A) should list 6 triggers + 1 index + 3 functions
select tgname, tgrelid::regclass as on_table from pg_trigger
 where not tgisinternal and tgname in ('trg_guard_test_version','trg_guard_version_children','trg_touch_updated_at')
 order by 2,1;
select indexname from pg_indexes where indexname = 'test_versions_one_active_per_test';
select proname from pg_proc where proname in ('activate_test_version','set_test_status','save_test_applicability');

-- B) self-test: an ACTIVE version must refuse edits (prints NOTICE; changes nothing)
do $$
declare v uuid;
begin
  select id into v from public.test_versions where status = 'ACTIVE' limit 1;
  if v is null then
    raise notice 'SKIP: no ACTIVE version exists yet.';
    return;
  end if;
  begin
    update public.test_versions set change_summary = coalesce(change_summary, '') || 'x' where id = v;
    raise exception 'TEST FAILED: an ACTIVE version could be edited';
  exception when check_violation then
    raise notice 'OK: ACTIVE version is locked';
  end;
end $$;
