import { redirect } from 'next/navigation';
import { getAuthorizedUser } from '../../lib/auth';
import { homeFor } from '../../lib/roles';
import HelpCenter from '../../components/HelpCenter';
import '../v6-extras.css';

export const metadata = { title: 'Help Center · Assessment Center' };

export default async function HelpPage() {
  const auth = await getAuthorizedUser();
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.profile?.must_change_password === true) redirect('/change-password');
  const roles = auth.roles || [];
  const defaultAudience = roles.includes('HR_ADMIN') ? 'admin' : roles.includes('RECRUITER') ? 'hr' : roles.includes('LINE_MANAGER') ? 'lm' : 'hr';
  return <HelpCenter defaultAudience={defaultAudience} homeHref={homeFor(roles)} />;
}
