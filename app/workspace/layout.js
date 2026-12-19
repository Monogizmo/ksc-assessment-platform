import { redirect } from 'next/navigation';
import { getAuthorizedUser } from '../../lib/auth';
import SignOutButton from '../../components/SignOutButton';

export default async function WorkspaceLayout({ children }) {
  const auth = await getAuthorizedUser(['HR_ADMIN', 'RECRUITER']);
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.profile?.must_change_password === true) redirect('/change-password');
  if (auth.reason === 'ROLE_NOT_AUTHORIZED') redirect('/unauthorized');
  return <><div className="auth-session-bar"><span>Signed in as <b>{auth.profile.display_name || auth.profile.email}</b> · {auth.roles.join(', ')}</span><SignOutButton /></div>{children}</>;
}
