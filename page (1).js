import Link from 'next/link';
export default function PendingPage() {
  return <main className="auth-page"><section className="auth-card auth-message"><div className="auth-brand-icon"><span aria-hidden="true">🔒</span></div><h1>Account pending approval</h1><p>Your account exists but is not active yet. Please contact HR Admin to verify your access.</p><Link href="/login" className="auth-back">Back to sign in</Link></section></main>;
}
