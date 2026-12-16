import { createClient } from './supabase/server';

export async function getAuthorizedUser(allowedRoles = []) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { user: null, profile: null, roles: [], reason: 'SIGNED_OUT' };

  const [{ data: profile, error: profileError }, { data: assignments, error: rolesError }] = await Promise.all([
    supabase.from('profiles').select('id,email,display_name,status').eq('id', user.id).maybeSingle(),
    supabase.from('user_roles').select('role:app_roles(code)').eq('user_id', user.id),
  ]);

  if (profileError || rolesError || !profile) {
    return { user, profile: null, roles: [], reason: 'PROFILE_UNAVAILABLE' };
  }
  const roles = (assignments || []).map((item) => item.role?.code).filter(Boolean);
  if (profile.status !== 'ACTIVE') return { user, profile, roles, reason: 'ACCOUNT_NOT_ACTIVE' };
  if (allowedRoles.length && !roles.some((role) => allowedRoles.includes(role))) {
    return { user, profile, roles, reason: 'ROLE_NOT_AUTHORIZED' };
  }
  return { user, profile, roles, reason: null };
}
