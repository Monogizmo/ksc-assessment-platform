'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabase/client';
import { ClipboardCheck, LockKeyhole, Mail } from 'lucide-react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (signInError) {
      setError('Unable to sign in. Check your email and password, or contact HR Admin.');
      setBusy(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return <main className="auth-page"><section className="auth-card">
    <div className="auth-brand"><div className="auth-brand-icon"><ClipboardCheck size={24}/></div><div><b>Assessment Center</b><small>RECRUITMENT PLATFORM</small></div></div>
    <div className="auth-heading"><span>SECURE ACCESS</span><h1>Welcome back</h1><p>Sign in with your authorized work account to continue.</p></div>
    <form onSubmit={submit} className="auth-form">
      <label>Email address<div className="auth-input"><Mail size={17}/><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@company.com" required/></div></label>
      <label>Password<div className="auth-input"><LockKeyhole size={17}/><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" required/></div></label>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="auth-submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <p className="auth-footnote">Access is restricted to accounts provisioned by HR Admin. New account registration is not available.</p>
  </section><footer className="auth-copyright">Recruitment Assessment Platform · Internal use only</footer></main>;
}
