-- Expect: candidates + position_test_events tables; candidate_assignments.candidate_id column; 13 public functions; 3+ policies
select table_name from information_schema.tables where table_schema='public' and table_name in ('candidates','position_test_events') order by 1;
select column_name from information_schema.columns where table_schema='public' and table_name='candidate_assignments' and column_name='candidate_id';
select count(*) as public_functions from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
 ('portal_get','portal_get_assignment','portal_start','portal_save_progress','portal_submit','grant_candidate_access','rotate_candidate_portal_link',
  'revoke_candidate_access','add_position_test','remove_position_test','position_tests','position_test_history','position_test_counts');
select policyname, tablename from pg_policies where schemaname='public' and tablename in ('candidates','position_test_events') order by 2;
