import { redirect } from 'next/navigation';
import { getAuthorizedUser } from '../lib/auth';

export default async function Home() {
  const auth = await getAuthorizedUser();
  if (!auth.user) redirect('/login');
  if (auth.reason === 'ACCOUNT_NOT_ACTIVE' || auth.reason === 'PROFILE_UNAVAILABLE') redirect('/pending');
  if (auth.profile?.must_change_password === true) redirect('/change-password');
  if (auth.roles.includes('HR_ADMIN') || auth.roles.includes('RECRUITER')) redirect('/workspace');
  if (auth.roles.includes('LINE_MANAGER')) redirect('/manager');
  redirect('/unauthorized');
}
