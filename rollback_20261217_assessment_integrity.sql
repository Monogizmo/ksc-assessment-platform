-- Undo 20261217_assessment_integrity.sql (does not touch any data rows)
begin;
drop function if exists public.activate_test_version(uuid);
drop function if exists public.set_test_status(uuid, text);
drop function if exists public.save_test_applicability(uuid, text, jsonb);
drop trigger if exists trg_guard_version_children on public.test_components;
drop trigger if exists trg_guard_version_children on public.test_version_competencies;
drop trigger if exists trg_guard_test_version on public.test_versions;
drop function if exists private.guard_version_children();
drop function if exists private.guard_test_version();
drop trigger if exists trg_touch_updated_at on public.competencies;
drop trigger if exists trg_touch_updated_at on public.job_families;
drop trigger if exists trg_touch_updated_at on public.positions;
drop trigger if exists trg_touch_updated_at on public.tests;
drop trigger if exists trg_touch_updated_at on public.test_requests;
drop function if exists private.touch_updated_at();
drop index if exists public.test_versions_one_active_per_test;
notify pgrst, 'reload schema';
commit;
