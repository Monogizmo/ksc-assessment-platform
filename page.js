import Link from 'next/link';
export default function UnauthorizedPage() {
  return <main className="auth-page"><section className="auth-card auth-message"><h1>Access not authorized</h1><p>This account does not have a role that can access this area. Please contact HR Admin if you believe this is a mistake.</p><Link href="/login" className="auth-back">Back to sign in</Link></section></main>;
}
