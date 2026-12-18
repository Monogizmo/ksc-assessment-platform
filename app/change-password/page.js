'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabase/client';
import { ClipboardCheck, LockKeyhole } from 'lucide-react';

export default function ChangePasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => {
      if (!data?.user) router.replace('/login'); else setReady(true);
    });
  }, [router]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password.length < 10) { setError('Use at least 10 characters.'); return; }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) { setError('Use both letters and numbers.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    const supabase = createClient();
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) { setError(updateError.message || 'Unable to change the password.'); setBusy(false); return; }
    const { error: flagError } = await supabase.rpc('complete_password_change');
    if (flagError) { setError('Password changed, but the account could not be updated. Please try again or contact HR Admin.'); setBusy(false); return; }
    router.replace('/');
    router.refresh();
  }

  if (!ready) return null;
  return <main className="auth-page"><section className="auth-card">
    <div className="auth-brand"><div className="auth-brand-icon"><ClipboardCheck size={24}/></div><div><b>Assessment Center</b><small>RECRUITMENT PLATFORM</small></div></div>
    <div className="auth-heading"><span>ONE MORE STEP</span><h1>Choose a new password</h1><p>Your account was created with a temporary password. Choose your own to continue.</p></div>
    <form onSubmit={submit} className="auth-form">
      <label>New password<div className="auth-input"><LockKeyhole size={17}/><input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 10 characters, letters and numbers" required/></div></label>
      <label>Confirm new password<div className="auth-input"><LockKeyhole size={17}/><input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="Re-enter the new password" required/></div></label>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="auth-submit" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
    </form>
  </section></main>;
}
