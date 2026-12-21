import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getAuthorizedUser } from '../../../lib/auth';
import { rolesText } from '../../../lib/roles';
import SignOutButton from '../../../components/SignOutButton';
import '../../v6-extras.css';
import '../../v8-extras.css';

export const metadata = { title: 'Assessment result', robots: { index: false, follow: false } };

export default async function ResultsLayout({ children }) {
  const auth = await getAuthorizedUser(['HR_ADMIN', 'RECRUITER', 'LINE_MANAGER']);
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.profile?.must_change_password === true) redirect('/change-password');
  if (auth.reason === 'ROLE_NOT_AUTHORIZED') redirect('/unauthorized');
  const name = auth.profile.display_name || auth.profile.email;
  const isStaff = auth.roles.includes('HR_ADMIN') || auth.roles.includes('RECRUITER');
  return (
    <>
      <div className="auth-session-bar no-print">
        <span>Signed in as <b>{name}</b> · {rolesText(auth.roles)}</span>
        <span className="bar-links">
          <Link href={isStaff ? '/workspace' : '/manager'}>{isStaff ? 'HR workspace' : 'My page'}</Link>
          <Link href="/help">Help</Link><SignOutButton />
        </span>
      </div>
      {children}
    </>
  );
}
