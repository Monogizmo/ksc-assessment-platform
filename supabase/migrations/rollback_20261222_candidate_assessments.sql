-- Rollback for 20261222_candidate_assessments.sql
-- WARNING: deletes ALL candidate assignments, answers, scores and shares created since v8.
begin;
drop function if exists public.candidate_get_assignment(text), public.candidate_start(text),
  public.candidate_save_progress(text, jsonb), public.candidate_submit(text, jsonb),
  public.create_candidate_assignment(uuid, text, text, uuid, integer), public.regenerate_candidate_link(uuid, integer),
  public.revoke_candidate_assignment(uuid), public.finalize_overdue_assignments(), public.share_candidate_result(uuid, uuid, text),
  public.unshare_candidate_result(uuid, uuid), public.get_candidate_result(uuid), public.lm_shared_results(),
  public.list_web_tests(), public.preview_web_test(uuid);
drop function if exists private.finalize_assignment(uuid, jsonb, boolean), private.score_web_test(uuid, jsonb),
  private.score_disc(jsonb, jsonb), private.strip_items(jsonb), private.hash_token(text);
drop table if exists public.candidate_result_shares;
drop table if exists public.candidate_assignments;
drop table if exists public.web_tests;
notify pgrst, 'reload schema';
commit;
