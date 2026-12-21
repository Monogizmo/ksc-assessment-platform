-- =====================================================================
-- v10 (2026-12-24): Download / Upload tests through the candidate portal
--   - HR turns a Test-library test into a candidate task (time limit, instructions, task files)
--   - the candidate downloads the task files after pressing Start, uploads work files, submits
--   - HR (and Line Managers the result is shared with) open the submitted files
-- Needs v7, v8 and v9. One transaction. Run order: v8 -> v9 -> v10.
-- Alters candidate_assignments (adds 3 columns, web_test_id becomes nullable). Existing rows are unchanged.
-- Candidates never touch Storage directly: uploads and downloads use short-lived signed URLs issued by the
-- Edge Function "candidate-files" after the portal token is checked.
-- =====================================================================
begin;

-- 1) Candidate settings per Test-library test ------------------------------------------------
create table if not exists public.candidate_file_tests (
  test_id uuid primary key references public.tests(id) on delete cascade,
  enabled boolean not null default false,
  time_limit_minutes integer not null default 180 check (time_limit_minutes between 5 and 10080),
  instructions text check (instructions is null or char_length(instructions) <= 4000),
  max_files integer not null default 5 check (max_files between 1 and 10),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Files the candidate downloads (stored in the existing private bucket "assessment-tests") ----
create table if not exists public.candidate_test_materials (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests(id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 200),
  storage_path text not null check (char_length(storage_path) between 1 and 500),
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists candidate_test_materials_test_idx on public.candidate_test_materials (test_id, sort_order);

-- 2) Assignments can now point at a library test (kind FILE) -------------------------------------
alter table public.candidate_assignments alter column web_test_id drop not null;
alter table public.candidate_assignments add column if not exists test_kind text not null default 'WEB';
alter table public.candidate_assignments add column if not exists library_test_id uuid references public.tests(id);
alter table public.candidate_assignments add column if not exists time_limit_minutes integer
  check (time_limit_minutes is null or time_limit_minutes between 5 and 10080);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'candidate_assignments_kind_ck') then
    alter table public.candidate_assignments add constraint candidate_assignments_kind_ck check (
      (test_kind = 'WEB' and web_test_id is not null and library_test_id is null) or
      (test_kind = 'FILE' and library_test_id is not null and web_test_id is null));
  end if;
end $$;
create index if not exists candidate_assignments_library_idx on public.candidate_assignments (library_test_id) where library_test_id is not null;

-- 3) Files the candidate uploads ---------------------------------------------------------------
create table if not exists public.candidate_submission_files (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.candidate_assignments(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  file_size bigint check (file_size is null or file_size >= 0),
  mime_type text,
  status text not null default 'PENDING' check (status in ('PENDING', 'UPLOADED', 'REMOVED')),
  created_at timestamptz not null default now(),
  uploaded_at timestamptz,
  removed_at timestamptz
);
create index if not exists candidate_submission_files_idx on public.candidate_submission_files (assignment_id, status);

-- 4) RLS: HR staff read the tables; every change goes through the functions below -----------------
alter table public.candidate_file_tests enable row level security;
alter table public.candidate_test_materials enable row level security;
alter table public.candidate_submission_files enable row level security;
grant select on public.candidate_file_tests, public.candidate_test_materials, public.candidate_submission_files to authenticated;
drop policy if exists "HR staff reads file test settings" on public.candidate_file_tests;
create policy "HR staff reads file test settings" on public.candidate_file_tests for select to authenticated using (private.is_hr_staff());
drop policy if exists "HR staff reads test materials" on public.candidate_test_materials;
create policy "HR staff reads test materials" on public.candidate_test_materials for select to authenticated using (private.is_hr_staff());
drop policy if exists "HR staff reads submission files" on public.candidate_submission_files;
create policy "HR staff reads submission files" on public.candidate_submission_files for select to authenticated using (private.is_hr_staff());

-- 5) Storage: private bucket for candidate work (25 MB per file) -------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('candidate-submissions', 'candidate-submissions', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

create or replace function private.can_read_submission(p_name text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select private.is_hr_staff() or exists (
    select 1 from public.candidate_result_shares s
      join public.candidate_assignments a on a.id = s.assignment_id and a.status = 'SUBMITTED'
      join public.profiles p on p.id = s.user_id and p.status = 'ACTIVE'
     where s.user_id = auth.uid() and a.id::text = split_part(coalesce(p_name, ''), '/', 1));
$$;
revoke all on function private.can_read_submission(text) from public, anon;
grant execute on function private.can_read_submission(text) to authenticated;

drop policy if exists "Staff and shared managers read submissions" on storage.objects;
create policy "Staff and shared managers read submissions" on storage.objects for select to authenticated
  using (bucket_id = 'candidate-submissions' and private.can_read_submission(name));
drop policy if exists "HR staff delete submissions" on storage.objects;
create policy "HR staff delete submissions" on storage.objects for delete to authenticated
  using (bucket_id = 'candidate-submissions' and private.is_hr_staff());

-- 6) Helpers ----------------------------------------------------------------------------------------
create or replace function private.file_exts()
returns text[] language sql immutable set search_path = '' as $$
  select array['pdf','doc','docx','xls','xlsx','xlsm','xlsb','csv','tsv','txt','md','rtf','odt','ods','odp','ppt','pptx',
               'zip','ipynb','py','r','rmd','sql','json','pbix','twbx','png','jpg','jpeg']::text[];
$$;
create or replace function private.file_ext(p_name text)
returns text language sql immutable set search_path = '' as $$
  select lower(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]{1,10})$'));
$$;

-- The candidate's assignment when (and only when) work may be uploaded right now; locks the row
create or replace function private.file_open_assignment(p_token text, p_assignment_id uuid)
returns public.candidate_assignments language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid := private.portal_assignment(p_token, p_assignment_id); a public.candidate_assignments%rowtype;
begin
  if v_id is null then return null; end if;
  select * into a from public.candidate_assignments where id = v_id for update;
  if a.test_kind <> 'FILE' or a.status <> 'IN_PROGRESS' or a.revoked_at is not null
     or now() > a.deadline_at + interval '60 seconds' then
    return null;
  end if;
  return a;
end $$;

-- 7) Candidate state: now knows FILE tasks -----------------------------------------------------------
create or replace function private.cand_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; t public.web_tests%rowtype; lt public.tests%rowtype; s public.candidate_file_tests%rowtype; v_state text;
begin
  select * into a from public.candidate_assignments where id = p_id;
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  if a.status = 'IN_PROGRESS' and a.revoked_at is null and now() > a.deadline_at + interval '60 seconds' then
    perform private.finalize_assignment(a.id, a.saved_answers, true);
    select * into a from public.candidate_assignments where id = a.id;
  end if;
  v_state := private.assignment_state(a);

  if a.test_kind = 'FILE' then
    select * into lt from public.tests where id = a.library_test_id;
    select * into s from public.candidate_file_tests where test_id = a.library_test_id;
    return jsonb_build_object(
      'state', v_state, 'server_now', now(), 'assignment_id', a.id, 'candidate_name', a.candidate_name,
      'expires_at', a.expires_at, 'started_at', a.started_at, 'deadline_at', a.deadline_at,
      'test', jsonb_build_object('kind', 'FILE', 'name', lt.name, 'description', null, 'instructions', s.instructions,
        'time_limit_minutes', a.time_limit_minutes, 'item_count', 0, 'instrument_type', 'FILE_UPLOAD', 'prompt', null,
        'max_files', coalesce(s.max_files, 5), 'max_file_mb', 25, 'allowed_extensions', to_jsonb(private.file_exts()),
        'material_count', (select count(*) from public.candidate_test_materials m where m.test_id = a.library_test_id and m.active)),
      'saved_answers', null, 'items', null,
      'materials', case when v_state = 'IN_PROGRESS' then coalesce((
          select jsonb_agg(jsonb_build_object('id', m.id, 'file_name', m.file_name, 'file_size', m.file_size) order by m.sort_order, m.created_at)
            from public.candidate_test_materials m where m.test_id = a.library_test_id and m.active), '[]'::jsonb) else null end,
      'files', case when v_state in ('IN_PROGRESS', 'SUBMITTED') then coalesce((
          select jsonb_agg(jsonb_build_object('id', f.id, 'file_name', f.file_name, 'file_size', f.file_size, 'uploaded_at', f.uploaded_at) order by f.uploaded_at, f.created_at)
            from public.candidate_submission_files f where f.assignment_id = a.id and f.status = 'UPLOADED'), '[]'::jsonb) else null end);
  end if;

  select * into t from public.web_tests where id = a.web_test_id;
  return jsonb_build_object(
    'state', v_state, 'server_now', now(), 'assignment_id', a.id, 'candidate_name', a.candidate_name,
    'expires_at', a.expires_at, 'started_at', a.started_at, 'deadline_at', a.deadline_at,
    'test', jsonb_build_object('kind', 'WEB', 'name', t.name, 'description', t.description, 'instructions', t.instructions,
      'time_limit_minutes', t.time_limit_minutes, 'item_count', jsonb_array_length(t.definition->'items'),
      'instrument_type', t.instrument_type, 'prompt', t.definition->>'prompt'),
    'saved_answers', case when v_state = 'IN_PROGRESS' then a.saved_answers else null end,
    'items', case when v_state = 'IN_PROGRESS' then private.strip_items(t.definition) else null end);
end $$;

create or replace function private.cand_start(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; v_minutes integer;
begin
  select * into a from public.candidate_assignments where id = p_id for update;
  if found and a.status = 'ASSIGNED' and a.revoked_at is null and now() <= a.expires_at then
    if a.test_kind = 'FILE' then
      v_minutes := a.time_limit_minutes;
    else
      select time_limit_minutes into v_minutes from public.web_tests where id = a.web_test_id;
    end if;
    update public.candidate_assignments
       set status = 'IN_PROGRESS', started_at = now(), deadline_at = now() + make_interval(mins => v_minutes)
     where id = a.id;
  end if;
  return private.cand_get(p_id);
end $$;

create or replace function public.portal_get(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c public.candidates%rowtype; r record;
begin
  select * into c from public.candidates where portal_token_hash = private.hash_token(p_token);
  if not found then return jsonb_build_object('state', 'INVALID', 'server_now', now()); end if;
  if c.status = 'CLOSED' then return jsonb_build_object('state', 'CLOSED', 'server_now', now(), 'candidate_name', c.full_name); end if;
  update public.candidates set last_access_at = now() where id = c.id;
  for r in select id, saved_answers from public.candidate_assignments
            where candidate_id = c.id and status = 'IN_PROGRESS' and revoked_at is null and now() > deadline_at + interval '60 seconds' loop
    perform private.finalize_assignment(r.id, r.saved_answers, true);
  end loop;
  return jsonb_build_object('state', 'OK', 'server_now', now(), 'candidate_name', c.full_name,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'assignment_id', a.id, 'kind', a.test_kind, 'state', private.assignment_state(a),
        'test_name', coalesce(w.name, lt.name), 'description', w.description,
        'time_limit_minutes', coalesce(w.time_limit_minutes, a.time_limit_minutes),
        'item_count', case when w.id is not null then jsonb_array_length(w.definition->'items') else null end,
        'expires_at', a.expires_at, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'submitted_at', a.submitted_at)
        order by a.created_at desc)
        from public.candidate_assignments a
        left join public.web_tests w on w.id = a.web_test_id
        left join public.tests lt on lt.id = a.library_test_id
       where a.candidate_id = c.id and a.status <> 'REVOKED' and a.revoked_at is null), '[]'::jsonb));
end $$;

-- 8) Functions the Edge Function calls with the service key (never callable from the browser) ------------
create or replace function public.cand_file_prepare_upload(p_token text, p_assignment_id uuid, p_file_name text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.candidate_assignments%rowtype; v_name text; v_ext text; v_max integer; v_count integer;
  v_id uuid := gen_random_uuid(); v_path text; v_stale text[];
begin
  a := private.file_open_assignment(p_token, p_assignment_id);
  if a.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN'); end if;
  v_name := btrim(regexp_replace(coalesce(p_file_name, ''), '^.*[\\/]', ''));
  if char_length(v_name) = 0 or char_length(v_name) > 200 then return jsonb_build_object('ok', false, 'code', 'BAD_NAME'); end if;
  v_ext := private.file_ext(v_name);
  if v_ext is null or not (v_ext = any(private.file_exts())) then return jsonb_build_object('ok', false, 'code', 'TYPE_NOT_ALLOWED'); end if;
  if p_size is null or p_size <= 0 then return jsonb_build_object('ok', false, 'code', 'EMPTY'); end if;
  if p_size > 26214400 then return jsonb_build_object('ok', false, 'code', 'TOO_LARGE'); end if;

  with s as (
    update public.candidate_submission_files set status = 'REMOVED', removed_at = now()
     where assignment_id = a.id and status = 'PENDING' and created_at < now() - interval '1 hour' returning storage_path)
  select coalesce(array_agg(storage_path), '{}'::text[]) into v_stale from s;

  select max_files into v_max from public.candidate_file_tests where test_id = a.library_test_id;
  v_max := coalesce(v_max, 5);
  select count(*) into v_count from public.candidate_submission_files where assignment_id = a.id and status in ('PENDING', 'UPLOADED');
  if v_count >= v_max then return jsonb_build_object('ok', false, 'code', 'TOO_MANY', 'max', v_max); end if;

  v_path := a.id::text || '/' || v_id::text || '.' || v_ext;
  insert into public.candidate_submission_files (id, assignment_id, storage_path, file_name, file_size, status)
  values (v_id, a.id, v_path, v_name, p_size, 'PENDING');
  return jsonb_build_object('ok', true, 'file_id', v_id, 'path', v_path, 'file_name', v_name, 'stale_paths', to_jsonb(v_stale));
end $$;

create or replace function public.cand_file_prepare_remove(p_token text, p_assignment_id uuid, p_file_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; f public.candidate_submission_files%rowtype;
begin
  a := private.file_open_assignment(p_token, p_assignment_id);
  if a.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN'); end if;
  select * into f from public.candidate_submission_files where id = p_file_id and assignment_id = a.id and status in ('PENDING', 'UPLOADED') for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  update public.candidate_submission_files set status = 'REMOVED', removed_at = now() where id = f.id;
  return jsonb_build_object('ok', true, 'path', f.storage_path);
end $$;

create or replace function public.cand_material_authorize(p_token text, p_assignment_id uuid, p_material_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; m public.candidate_test_materials%rowtype;
begin
  a := private.file_open_assignment(p_token, p_assignment_id);
  if a.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN'); end if;
  select * into m from public.candidate_test_materials where id = p_material_id and test_id = a.library_test_id and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'bucket', 'assessment-tests', 'path', m.storage_path, 'file_name', m.file_name);
end $$;

-- Called by the candidate's browser after the upload finished: checks the object really exists ------------
create or replace function public.portal_confirm_upload(p_token text, p_assignment_id uuid, p_file_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.candidate_assignments%rowtype; f public.candidate_submission_files%rowtype; v_size bigint; v_mime text; v_found boolean;
begin
  a := private.file_open_assignment(p_token, p_assignment_id);
  if a.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN'); end if;
  select * into f from public.candidate_submission_files where id = p_file_id and assignment_id = a.id for update;
  if not found or f.status <> 'PENDING' then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  select true, (o.metadata->>'size')::bigint, o.metadata->>'mimetype' into v_found, v_size, v_mime
    from storage.objects o where o.bucket_id = 'candidate-submissions' and o.name = f.storage_path;
  if v_found is not true then return jsonb_build_object('ok', false, 'code', 'NOT_UPLOADED'); end if;
  update public.candidate_submission_files
     set status = 'UPLOADED', file_size = coalesce(v_size, file_size), mime_type = left(v_mime, 200), uploaded_at = now()
   where id = f.id;
  return jsonb_build_object('ok', true) || private.cand_get(a.id);
end $$;

-- 9) HR: settings, task files, listing ------------------------------------------------------------------
create or replace function public.save_file_test_settings(
  p_test_id uuid, p_enabled boolean, p_time_limit_minutes integer, p_instructions text, p_max_files integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_instr text := nullif(btrim(coalesce(p_instructions, '')), '');
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  if not exists (select 1 from public.tests where id = p_test_id and status = 'ACTIVE') then
    raise exception 'Test not found or not active. Activate the test in Test library first.' using errcode = '22023';
  end if;
  if p_time_limit_minutes is null or p_time_limit_minutes < 5 or p_time_limit_minutes > 10080 then
    raise exception 'Time limit must be 5 minutes to 7 days.' using errcode = '22023'; end if;
  if p_max_files is null or p_max_files < 1 or p_max_files > 10 then raise exception 'Maximum files must be 1-10.' using errcode = '22023'; end if;
  if v_instr is not null and char_length(v_instr) > 4000 then raise exception 'Instructions are too long (max 4000 characters).' using errcode = '22023'; end if;
  insert into public.candidate_file_tests (test_id, enabled, time_limit_minutes, instructions, max_files, updated_by, updated_at)
  values (p_test_id, coalesce(p_enabled, false), p_time_limit_minutes, v_instr, p_max_files, auth.uid(), now())
  on conflict (test_id) do update set enabled = excluded.enabled, time_limit_minutes = excluded.time_limit_minutes,
    instructions = excluded.instructions, max_files = excluded.max_files, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'SAVE_FILE_TEST_SETTINGS', 'TEST', p_test_id::text,
          jsonb_build_object('enabled', coalesce(p_enabled, false), 'minutes', p_time_limit_minutes, 'max_files', p_max_files));
end $$;

create or replace function public.add_test_material(p_test_id uuid, p_file_name text, p_storage_path text, p_mime_type text, p_file_size bigint)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_name text := btrim(regexp_replace(coalesce(p_file_name, ''), '^.*[\\/]', '')); v_path text := btrim(coalesce(p_storage_path, ''));
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  if not exists (select 1 from public.tests where id = p_test_id) then raise exception 'Test not found.' using errcode = '22023'; end if;
  if char_length(v_name) = 0 or char_length(v_name) > 200 then raise exception 'File name must be 1-200 characters.' using errcode = '22023'; end if;
  if not (v_path like 'candidate-materials/' || p_test_id::text || '/%'
          or exists (select 1 from public.test_versions v where v.test_id = p_test_id and v.storage_path = v_path)) then
    raise exception 'The file must be uploaded for this test (or be a file of one of its versions).' using errcode = '22023';
  end if;
  if (select count(*) from public.candidate_test_materials where test_id = p_test_id and active) >= 10 then
    raise exception 'A test can have at most 10 task files.' using errcode = '23514'; end if;
  insert into public.candidate_test_materials (test_id, file_name, storage_path, mime_type, file_size, sort_order, created_by)
  values (p_test_id, v_name, v_path, left(p_mime_type, 200), p_file_size,
          coalesce((select max(sort_order) + 1 from public.candidate_test_materials where test_id = p_test_id), 0), auth.uid())
  returning id into v_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'ADD_TEST_MATERIAL', 'TEST', p_test_id::text, jsonb_build_object('file', v_name));
  return v_id;
end $$;

create or replace function public.remove_test_material(p_material_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.candidate_test_materials%rowtype;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  select * into m from public.candidate_test_materials where id = p_material_id;
  if not found then raise exception 'Task file not found.'; end if;
  update public.candidate_test_materials set active = false where id = m.id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'REMOVE_TEST_MATERIAL', 'TEST', m.test_id::text, jsonb_build_object('file', m.file_name));
end $$;

create or replace function public.file_tests_admin()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can do this.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'test_id', t.id, 'code', t.test_code, 'name', t.name, 'category', t.test_category,
      'enabled', coalesce(s.enabled, false), 'time_limit_minutes', coalesce(s.time_limit_minutes, 180),
      'instructions', s.instructions, 'max_files', coalesce(s.max_files, 5),
      'has_upload_component', exists (select 1 from public.test_components c where c.test_version_id = t.current_version_id and c.delivery_format = 'FILE_UPLOAD'),
      'library_file', (select jsonb_build_object('name', v.source_file_name, 'path', v.storage_path, 'size', v.file_size, 'mime', v.mime_type)
                         from public.test_versions v where v.id = t.current_version_id and v.storage_path is not null),
      'materials', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'file_name', m.file_name, 'storage_path', m.storage_path, 'file_size', m.file_size)
                                                order by m.sort_order, m.created_at)
                               from public.candidate_test_materials m where m.test_id = t.id and m.active), '[]'::jsonb))
      order by t.name)
      from public.tests t left join public.candidate_file_tests s on s.test_id = t.id
     where t.status = 'ACTIVE'), '[]'::jsonb);
end $$;

create or replace function public.list_file_tests()
returns table (id uuid, code text, name text, time_limit_minutes integer, max_files integer, material_count integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.test_code, t.name, s.time_limit_minutes, s.max_files,
         (select count(*)::int from public.candidate_test_materials m where m.test_id = t.id and m.active)
    from public.tests t join public.candidate_file_tests s on s.test_id = t.id and s.enabled
   where t.status = 'ACTIVE' and private.is_active_user()
   order by t.name;
$$;

-- 10) HR: grant access now takes web tests and file tests together --------------------------------------
drop function if exists public.grant_candidate_access(text, text, uuid[], uuid, integer);
create or replace function public.grant_candidate_access(
  p_full_name text, p_email text, p_web_test_ids uuid[], p_position_id uuid, p_valid_days integer default 7, p_library_test_ids uuid[] default '{}')
returns table (candidate_id uuid, token text, is_new boolean, granted integer, skipped integer, expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c public.candidates%rowtype; v_name text := btrim(coalesce(p_full_name, '')); v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text; v_ids uuid[]; v_lib uuid[]; v_t uuid; v_granted integer := 0; v_skipped integer := 0; v_exp timestamptz; v_new boolean := false;
  v_minutes integer;
begin
  if not private.is_hr_staff() then raise exception 'Only Admin or HR can grant test access.' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 120 then raise exception 'Enter the candidate name (max 120 characters).' using errcode = '22023'; end if;
  if v_email = '' or char_length(v_email) > 200 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a valid candidate email.' using errcode = '22023'; end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 60 then raise exception 'Access period must be 1-60 days.' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(coalesce(p_web_test_ids, '{}'::uuid[])) x;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_lib from unnest(coalesce(p_library_test_ids, '{}'::uuid[])) x;
  if cardinality(v_ids) + cardinality(v_lib) = 0 or cardinality(v_ids) + cardinality(v_lib) > 10 then raise exception 'Select 1-10 tests.' using errcode = '22023'; end if;
  if cardinality(v_ids) > 0 and (select count(*) from public.web_tests where id = any(v_ids) and status = 'ACTIVE') <> cardinality(v_ids) then
    raise exception 'One or more tests were not found or are not active.' using errcode = '22023'; end if;
  if cardinality(v_lib) > 0 and (select count(*) from public.tests t join public.candidate_file_tests s on s.test_id = t.id and s.enabled
                                  where t.id = any(v_lib) and t.status = 'ACTIVE') <> cardinality(v_lib) then
    raise exception 'One or more file tests are not active or not enabled for candidates.' using errcode = '22023'; end if;
  if p_position_id is not null and not exists (select 1 from public.positions where id = p_position_id) then raise exception 'Position not found.' using errcode = '22023'; end if;

  v_exp := now() + make_interval(days => p_valid_days);
  select * into c from public.candidates where lower(email) = v_email for update;
  if not found then
    v_token := encode(extensions.gen_random_bytes(24), 'hex'); v_new := true;
    insert into public.candidates (full_name, email, portal_token_hash, created_by)
    values (v_name, v_email, private.hash_token(v_token), auth.uid()) returning * into c;
  elsif c.status = 'CLOSED' then
    v_token := encode(extensions.gen_random_bytes(24), 'hex'); v_new := true;       -- re-opened: old link stays dead
    update public.candidates set status = 'ACTIVE', portal_token_hash = private.hash_token(v_token), full_name = v_name where id = c.id returning * into c;
  else
    update public.candidates set full_name = v_name where id = c.id returning * into c;
  end if;

  foreach v_t in array v_ids loop
    if exists (select 1 from public.candidate_assignments a
                where a.candidate_id = c.id and a.web_test_id = v_t and a.revoked_at is null
                  and (a.status = 'IN_PROGRESS' or (a.status = 'ASSIGNED' and a.expires_at > now()))) then
      v_skipped := v_skipped + 1;
    else
      insert into public.candidate_assignments (web_test_id, candidate_name, candidate_email, position_id, token_hash, expires_at, created_by, candidate_id)
      values (v_t, c.full_name, c.email, p_position_id, private.hash_token(encode(extensions.gen_random_bytes(24), 'hex')), v_exp, auth.uid(), c.id);
      v_granted := v_granted + 1;
    end if;
  end loop;

  foreach v_t in array v_lib loop
    if exists (select 1 from public.candidate_assignments a
                where a.candidate_id = c.id and a.library_test_id = v_t and a.revoked_at is null
                  and (a.status = 'IN_PROGRESS' or (a.status = 'ASSIGNED' and a.expires_at > now()))) then
      v_skipped := v_skipped + 1;
    else
      select s.time_limit_minutes into v_minutes from public.candidate_file_tests s where s.test_id = v_t;
      insert into public.candidate_assignments (test_kind, library_test_id, time_limit_minutes, candidate_name, candidate_email, position_id, token_hash, expires_at, created_by, candidate_id)
      values ('FILE', v_t, v_minutes, c.full_name, c.email, p_position_id, private.hash_token(encode(extensions.gen_random_bytes(24), 'hex')), v_exp, auth.uid(), c.id);
      v_granted := v_granted + 1;
    end if;
  end loop;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'GRANT_TEST_ACCESS', 'CANDIDATE', c.id::text,
          jsonb_build_object('tests', v_ids, 'file_tests', v_lib, 'granted', v_granted, 'skipped', v_skipped, 'valid_days', p_valid_days));
  return query select c.id, v_token, v_new, v_granted, v_skipped, v_exp;
end $$;

-- 11) Results: file tasks list their files (paths are only returned to HR / managers the result is shared with) ----
create or replace function public.get_candidate_result(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.candidate_assignments%rowtype; t public.web_tests%rowtype; lt public.tests%rowtype; v_staff boolean := private.is_hr_staff(); v_pos text;
begin
  select * into a from public.candidate_assignments where id = p_assignment_id;
  if not found then return null; end if;
  if not v_staff and not exists (
       select 1 from public.candidate_result_shares s join public.profiles p on p.id = s.user_id
        where s.assignment_id = a.id and s.user_id = auth.uid() and p.status = 'ACTIVE') then
    return null;
  end if;
  select * into t from public.web_tests where id = a.web_test_id;
  select * into lt from public.tests where id = a.library_test_id;
  select name into v_pos from public.positions where id = a.position_id;
  return jsonb_build_object(
    'can_manage', v_staff,
    'assignment', jsonb_build_object('id', a.id, 'candidate_name', a.candidate_name, 'candidate_email', a.candidate_email,
       'position_name', v_pos, 'status', a.status, 'created_at', a.created_at, 'expires_at', a.expires_at,
       'started_at', a.started_at, 'deadline_at', a.deadline_at, 'submitted_at', a.submitted_at, 'late', a.late,
       'time_taken_seconds', a.time_taken_seconds, 'revoked_at', a.revoked_at),
    'test', case when a.test_kind = 'FILE'
       then jsonb_build_object('id', lt.id, 'code', lt.test_code, 'name', lt.name, 'kind', 'FILE', 'instrument_type', 'FILE_UPLOAD',
              'time_limit_minutes', a.time_limit_minutes, 'prompt', null)
       else jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name, 'kind', 'WEB', 'instrument_type', t.instrument_type,
              'time_limit_minutes', t.time_limit_minutes, 'prompt', t.definition->>'prompt') end,
    'items', case when a.test_kind = 'FILE' then null else t.definition->'items' end,
    'answers', a.answers,
    'scores', a.scores,
    'files', case when a.test_kind = 'FILE' then coalesce((
        select jsonb_agg(jsonb_build_object('id', f.id, 'file_name', f.file_name, 'file_size', f.file_size, 'uploaded_at', f.uploaded_at, 'path', f.storage_path)
                         order by f.uploaded_at, f.created_at)
          from public.candidate_submission_files f where f.assignment_id = a.id and f.status = 'UPLOADED'), '[]'::jsonb) else null end,
    'shares', case when v_staff then coalesce((
        select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(p.display_name, p.email), 'email', p.email,
                'note', s.note, 'shared_at', s.shared_at) order by s.shared_at)
          from public.candidate_result_shares s join public.profiles p on p.id = s.user_id
         where s.assignment_id = a.id), '[]'::jsonb) else null end);
end $$;

create or replace function public.lm_shared_results()
returns table (assignment_id uuid, candidate_name text, position_name text, test_name text,
               submitted_at timestamptz, scores jsonb, note text, shared_at timestamptz, shared_by_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.candidate_name, pos.name, coalesce(t.name, lt.name), a.submitted_at, a.scores, s.note, s.shared_at,
         coalesce(sb.display_name, sb.email)
    from public.candidate_result_shares s
    join public.candidate_assignments a on a.id = s.assignment_id and a.status = 'SUBMITTED'
    left join public.web_tests t on t.id = a.web_test_id
    left join public.tests lt on lt.id = a.library_test_id
    left join public.positions pos on pos.id = a.position_id
    left join public.profiles sb on sb.id = s.shared_by
    join public.profiles me on me.id = s.user_id and me.status = 'ACTIVE'
   where s.user_id = auth.uid()
   order by s.shared_at desc;
$$;

-- 12) Permissions ---------------------------------------------------------------------------------------------
revoke all on function
  private.file_exts(), private.file_ext(text), private.file_open_assignment(text, uuid), private.cand_get(uuid), private.cand_start(uuid)
  from public, anon, authenticated;
revoke all on function
  public.portal_get(text), public.portal_confirm_upload(text, uuid, uuid),
  public.cand_file_prepare_upload(text, uuid, text, bigint), public.cand_file_prepare_remove(text, uuid, uuid), public.cand_material_authorize(text, uuid, uuid),
  public.save_file_test_settings(uuid, boolean, integer, text, integer), public.add_test_material(uuid, text, text, text, bigint),
  public.remove_test_material(uuid), public.file_tests_admin(), public.list_file_tests(),
  public.grant_candidate_access(text, text, uuid[], uuid, integer, uuid[]), public.get_candidate_result(uuid), public.lm_shared_results()
  from public, anon, authenticated;
grant execute on function public.portal_get(text), public.portal_confirm_upload(text, uuid, uuid) to anon, authenticated;
grant execute on function public.cand_file_prepare_upload(text, uuid, text, bigint), public.cand_file_prepare_remove(text, uuid, uuid),
  public.cand_material_authorize(text, uuid, uuid) to service_role;
grant execute on function public.save_file_test_settings(uuid, boolean, integer, text, integer), public.add_test_material(uuid, text, text, text, bigint),
  public.remove_test_material(uuid), public.file_tests_admin(), public.list_file_tests(),
  public.grant_candidate_access(text, text, uuid[], uuid, integer, uuid[]), public.get_candidate_result(uuid), public.lm_shared_results() to authenticated;

notify pgrst, 'reload schema';
commit;
