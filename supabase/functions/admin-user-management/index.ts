// Supabase Edge Function: admin-user-management
// Admin: manages any account. HR: may create / reset only Line Manager accounts.
// Creates accounts with a temporary password and resets passwords.
// The service-role key never leaves the server; the browser only sends the signed-in user's session.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const ROLES = ['HR_ADMIN', 'RECRUITER', 'LINE_MANAGER'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pick(chars: string) {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return chars[n[0] % chars.length];
}
function temporaryPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*?-_';
  const all = upper + lower + digits;
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 16) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    const j = n[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return json({ error: 'Please sign in again.' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // 1) Who is calling? (verified with the caller's own session, subject to RLS)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) return json({ error: 'Your session is not valid. Please sign in again.' }, 401);
    const caller = userData.user;

    const { data: isStaff, error: staffError } = await userClient.rpc('current_user_is_hr_staff');
    if (staffError || isStaff !== true) return json({ error: 'Only Admin or HR can manage users.' }, 403);
    const { data: isAdminRaw } = await userClient.rpc('current_user_is_hr_admin');
    const isAdmin = isAdminRaw === true;
    const { data: callerProfile } = await userClient.from('profiles').select('status').eq('id', caller.id).maybeSingle();
    if (callerProfile?.status !== 'ACTIVE') return json({ error: 'Your account is not active.' }, 403);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const body = await req.json().catch(() => ({}));

    // ---------------------------------------------------------------- create
    if (body.action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        return json({ error: 'Enter a valid email address.' }, 400);
      }
      const displayName = String(body.display_name ?? '').trim().slice(0, 100) || null;
      const roles = Array.isArray(body.roles) ? [...new Set(body.roles.map(String))] : [];
      if (roles.some((r) => !ROLES.includes(r))) return json({ error: 'Unknown role.' }, 400);
      // HR may only create Line Manager accounts (Admin and HR roles are Admin-only).
      if (!isAdmin && (roles.length !== 1 || roles[0] !== 'LINE_MANAGER')) {
        return json({ error: 'HR can create Line Manager accounts only. Ask Admin to create Admin or HR accounts.' }, 403);
      }

      const password = temporaryPassword();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: displayName ? { display_name: displayName } : {},
      });
      if (createError || !created?.user) {
        if (/already|registered|exists/i.test(createError?.message ?? '')) {
          return json({ error: 'This email already has an account.' }, 409);
        }
        console.error('createUser failed', createError?.message);
        return json({ error: 'Unable to create the account.' }, 400);
      }
      const newId = created.user.id;

      const rollback = async () => {
        await admin.from('user_roles').delete().eq('user_id', newId);
        await admin.from('profiles').delete().eq('id', newId);
        await admin.auth.admin.deleteUser(newId);
      };

      const { error: profileError } = await admin.from('profiles').upsert({
        id: newId, email, display_name: displayName, status: 'ACTIVE', must_change_password: true,
      });
      if (profileError) {
        console.error('profile upsert failed', profileError.message);
        await rollback();
        return json({ error: 'Unable to create the profile. Nothing was saved.' }, 500);
      }

      if (roles.length) {
        const { data: roleRows, error: roleLookupError } = await admin.from('app_roles').select('id, code').in('code', roles);
        if (roleLookupError || !roleRows || roleRows.length !== roles.length) {
          await rollback();
          return json({ error: 'Unable to assign roles. Nothing was saved.' }, 500);
        }
        const { error: assignError } = await admin.from('user_roles').insert(
          roleRows.map((r) => ({ user_id: newId, role_id: r.id, assigned_by: caller.id })),
        );
        if (assignError) {
          console.error('role assign failed', assignError.message);
          await rollback();
          return json({ error: 'Unable to assign roles. Nothing was saved.' }, 500);
        }
      }

      const { error: auditError } = await admin.from('audit_logs').insert({
        actor_id: caller.id, action: 'CREATE_USER', entity_type: 'USER', entity_id: newId, details: { email, roles },
      });
      if (auditError) console.error('audit failed', auditError.message);

      return json({ user: { id: newId, email }, temporary_password: password });
    }

    // -------------------------------------------------------- reset_password
    if (body.action === 'reset_password') {
      const userId = String(body.user_id ?? '');
      if (!UUID.test(userId)) return json({ error: 'Invalid user.' }, 400);
      if (userId === caller.id) return json({ error: 'Use Change password for your own account.' }, 400);

      const { data: target } = await admin.from('profiles').select('id, email').eq('id', userId).maybeSingle();
      if (!target) return json({ error: 'User not found.' }, 404);
      if (!isAdmin) {
        const { data: allowed } = await userClient.rpc('current_user_can_manage', { p_target: userId });
        if (allowed !== true) return json({ error: 'HR can reset passwords of Line Manager accounts only. Ask Admin for this account.' }, 403);
      }

      const password = temporaryPassword();
      const { error: resetError } = await admin.auth.admin.updateUserById(userId, { password });
      if (resetError) {
        console.error('reset failed', resetError.message);
        return json({ error: 'Unable to reset the password.' }, 400);
      }
      await admin.from('profiles').update({ must_change_password: true }).eq('id', userId);
      const { error: auditError } = await admin.from('audit_logs').insert({
        actor_id: caller.id, action: 'RESET_PASSWORD', entity_type: 'USER', entity_id: userId, details: {},
      });
      if (auditError) console.error('audit failed', auditError.message);

      return json({ email: target.email, temporary_password: password });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (error) {
    console.error('Unexpected error', error);
    return json({ error: 'Unexpected error. Please try again.' }, 500);
  }
});
