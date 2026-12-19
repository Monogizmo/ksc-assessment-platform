// Shared helpers for user-management screens (Admin: User access, HR: Line managers).
import { createClient } from './supabase/client';

export const friendlyDbError = error => {
  if (!error) return 'Something went wrong.';
  if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')) {
    return 'Database update required: run supabase/migrations/20261221_hr_permissions_lm_positions.sql in the Supabase SQL Editor first.';
  }
  if (error.code === '42501') return error.message || 'You do not have permission to do this.';
  return error.message || 'Something went wrong.';
};

export async function callUserFunction(body) {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('admin-user-management', { body });
  if (error) {
    let message = '';
    try { message = (await error.context.json())?.error || ''; } catch { /* no body */ }
    if (!message) {
      const status = error.context?.status;
      message = status === 404
        ? 'The "admin-user-management" Edge Function is not deployed yet. Deploy it in Supabase > Edge Functions (see the guide).'
        : error.name === 'FunctionsFetchError'
          ? 'Cannot reach the Edge Function. Check that it is deployed and your connection is working.'
          : 'The request failed. Please try again.';
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
