import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getAuthorizedUser } from '../../lib/auth';
import { rolesText } from '../../lib/roles';
import { RoleProvider } from '../../components/RoleContext';
import SignOutButton from '../../components/SignOutButton';
import '../v6-extras.css';

export default async function ManagerLayout({ children }) {
  // Admin and HR may open this page too, to see what a Line Manager sees.
  const auth = await getAuthorizedUser(['LINE_MANAGER', 'HR_ADMIN', 'RECRUITER']);
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.profile?.must_change_password === true) redirect('/change-password');
  if (auth.reason === 'ROLE_NOT_AUTHORIZED') redirect('/unauthorized');
  const name = auth.profile.display_name || auth.profile.email;
  const canWorkspace = auth.roles.includes('HR_ADMIN') || auth.roles.includes('RECRUITER');
  return (
    <RoleProvider roles={auth.roles} name={name} email={auth.profile.email}>
      <div className="auth-session-bar">
        <span>Signed in as <b>{name}</b> · {rolesText(auth.roles)}</span>
        <span className="bar-links">
          {canWorkspace && <Link href="/workspace">HR workspace</Link>}
          <Link href="/help">Help</Link>
          <SignOutButton />
        </span>
      </div>
      {children}
    </RoleProvider>
  );
}
