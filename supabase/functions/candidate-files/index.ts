// Edge Function "candidate-files" (v10)
// Gives candidates short-lived signed URLs to upload their work and to download the task files.
// Every request is checked in the database with the candidate's portal token (functions cand_file_* /
// cand_material_authorize, executable only with the service key). Deploy with JWT verification OFF:
//   supabase functions deploy candidate-files --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SUBMISSIONS = 'candidate-submissions';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, code: 'METHOD' }, 405);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, code: 'BAD_REQUEST' }, 400); }

  const token = typeof b.token === 'string' ? b.token : '';
  const assignmentId = typeof b.assignment_id === 'string' ? b.assignment_id : '';
  if (token.length < 10 || token.length > 200 || !UUID.test(assignmentId)) return json({ ok: false, code: 'BAD_REQUEST' }, 400);

  try {
    switch (b.action) {
      case 'prepare_upload': {
        const fileName = typeof b.file_name === 'string' ? b.file_name : '';
        const size = Number(b.size);
        if (!fileName || !Number.isFinite(size)) return json({ ok: false, code: 'BAD_REQUEST' }, 400);
        const { data, error } = await admin.rpc('cand_file_prepare_upload', {
          p_token: token, p_assignment_id: assignmentId, p_file_name: fileName, p_size: Math.floor(size),
        });
        if (error) throw error;
        if (!data?.ok) return json(data);
        const stale: string[] = Array.isArray(data.stale_paths) ? data.stale_paths : [];
        if (stale.length) await admin.storage.from(SUBMISSIONS).remove(stale);   // best effort
        const { data: signed, error: e2 } = await admin.storage.from(SUBMISSIONS).createSignedUploadUrl(data.path);
        if (e2 || !signed) throw e2 ?? new Error('No signed upload URL');
        return json({ ok: true, file_id: data.file_id, path: data.path, upload_token: signed.token });
      }
      case 'remove_file': {
        const fileId = typeof b.file_id === 'string' ? b.file_id : '';
        if (!UUID.test(fileId)) return json({ ok: false, code: 'BAD_REQUEST' }, 400);
        const { data, error } = await admin.rpc('cand_file_prepare_remove', {
          p_token: token, p_assignment_id: assignmentId, p_file_id: fileId,
        });
        if (error) throw error;
        if (!data?.ok) return json(data);
        const { error: e2 } = await admin.storage.from(SUBMISSIONS).remove([data.path]);
        if (e2) console.error('remove object failed', data.path, e2.message);      // row is already REMOVED
        return json({ ok: true });
      }
      case 'material_url': {
        const materialId = typeof b.material_id === 'string' ? b.material_id : '';
        if (!UUID.test(materialId)) return json({ ok: false, code: 'BAD_REQUEST' }, 400);
        const { data, error } = await admin.rpc('cand_material_authorize', {
          p_token: token, p_assignment_id: assignmentId, p_material_id: materialId,
        });
        if (error) throw error;
        if (!data?.ok) return json(data);
        const { data: signed, error: e2 } = await admin.storage.from(data.bucket).createSignedUrl(data.path, 300, { download: data.file_name });
        if (e2 || !signed) throw e2 ?? new Error('No signed URL');
        return json({ ok: true, url: signed.signedUrl });
      }
      default:
        return json({ ok: false, code: 'BAD_REQUEST' }, 400);
    }
  } catch (e) {
    console.error('candidate-files error', e instanceof Error ? e.message : e);
    return json({ ok: false, code: 'SERVER_ERROR' }, 500);
  }
});
