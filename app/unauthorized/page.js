import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthorizedUser } from '../../lib/auth';
import { homeFor, rolesText } from '../../lib/roles';
import SignOutButton from '../../components/SignOutButton';
import '../v6-extras.css';

export const metadata = { title: 'No access · Assessment Center' };

export default async function UnauthorizedPage() {
  const auth = await getAuthorizedUser();
  if (!auth.user) redirect('/login');
  const roles = auth.roles || [];
  const home = homeFor(roles);
  const hasRole = roles.length > 0;
  return (
    <div className="gate-page">
      <div className="gate-card">
        <div className="eyebrow">ACCESS</div>
        <h1>{hasRole ? 'หน้านี้ไม่ได้เปิดให้บทบาทของคุณ' : 'บัญชีของคุณยังไม่ได้รับสิทธิ์ใช้งาน'}</h1>
        <p>
          ล็อกอินในชื่อ <b>{auth.profile?.display_name || auth.profile?.email || auth.user.email}</b>
          {hasRole ? <> · บทบาทปัจจุบัน: <b>{rolesText(roles)}</b></> : null}
        </p>
        <p>{hasRole ? 'กดปุ่มด้านล่างเพื่อไปหน้าที่ตรงกับบทบาทของคุณ หากควรเข้าหน้านี้ได้ ให้แจ้ง Admin ตรวจสอบสิทธิ์' : 'ให้แจ้ง Admin เพื่อกำหนดบทบาทให้บัญชีนี้'}</p>
        <div className="gate-actions">
          {hasRole && home !== '/unauthorized' && <Link className="btn primary" href={home}>ไปหน้าของฉัน</Link>}
          <Link className="btn secondary" href="/help">ศูนย์ช่วยเหลือ</Link>
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
