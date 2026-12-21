-- Expect: 3 tables; 3 new columns on candidate_assignments; 11 public functions; 2 storage policies; bucket candidate-submissions (private, 26214400 bytes)
select table_name from information_schema.tables where table_schema='public' and table_name in ('candidate_file_tests','candidate_test_materials','candidate_submission_files') order by 1;
select column_name from information_schema.columns where table_schema='public' and table_name='candidate_assignments' and column_name in ('test_kind','library_test_id','time_limit_minutes') order by 1;
select count(*) as public_functions from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
 ('portal_confirm_upload','cand_file_prepare_upload','cand_file_prepare_remove','cand_material_authorize','save_file_test_settings','add_test_material',
  'remove_test_material','file_tests_admin','list_file_tests','grant_candidate_access','get_candidate_result');
select policyname from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('Staff and shared managers read submissions','HR staff delete submissions') order by 1;
select id, public, file_size_limit from storage.buckets where id='candidate-submissions';
select is_nullable as web_test_id_nullable from information_schema.columns where table_schema='public' and table_name='candidate_assignments' and column_name='web_test_id';
