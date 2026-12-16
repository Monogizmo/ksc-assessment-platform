import { redirect } from 'next/navigation';
import { getAuthorizedUser } from '../../lib/auth';
export default async function ManagerPage() {
  const auth = await getAuthorizedUser(['LINE_MANAGER']);
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.reason) redirect('/unauthorized');
  return <main className="auth-page"><section className="auth-card auth-message"><h1>Line Manager workspace</h1><p>Authentication is ready. The Line Manager journey will be connected in the next implementation step.</p></section></main>;
}
