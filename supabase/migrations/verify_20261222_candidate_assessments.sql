-- Expect 3 tables, 14 public functions, 5 private functions, 3 policies, and 1 built-in test with 24 items
select table_name from information_schema.tables where table_schema='public' and table_name in ('web_tests','candidate_assignments','candidate_result_shares') order by 1;
select n.nspname, count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.proname in ('candidate_get_assignment','candidate_start','candidate_save_progress','candidate_submit','create_candidate_assignment',
  'regenerate_candidate_link','revoke_candidate_assignment','finalize_overdue_assignments','share_candidate_result','unshare_candidate_result',
  'get_candidate_result','lm_shared_results','list_web_tests','preview_web_test','hash_token','strip_items','score_disc','score_web_test','finalize_assignment')
 group by 1 order by 1;
select policyname, tablename from pg_policies where schemaname='public' and tablename in ('web_tests','candidate_assignments','candidate_result_shares') order by 2;
select code, name, time_limit_minutes, jsonb_array_length(definition->'items') as items from public.web_tests;
