'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, KeyRound, MapPin, RefreshCw, Search, ShieldCheck, UserPlus } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { callUserFunction, friendlyDbError } from '../lib/user-admin';
import '../app/v7-extras.css';

const supabase = createClient();
const fmtDate = v => v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Never';

export default function LineManagers({ toast = () => {} }) {
  const [managers, setManagers] = useState([]);
  const [positions, setPositions] = useState([]);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState({ email: '', display_name: '' });
  const [posUser, setPosUser] = useState(null);
  const [posSel, setPosSel] = useState([]);
  const [posQuery, setPosQuery] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    const [m, p, l] = await Promise.all([
      supabase.rpc('hr_list_line_managers'),
      supabase.from('positions').select('id, name, code, status').eq('status', 'ACTIVE').order('name'),
      supabase.from('lm_position_assignments').select('user_id, position_id'),
    ]);
    if (m.error) { setLoadError(friendlyDbError(m.error)); setManagers([]); }
    else setManagers(m.data || []);
    if (p.error) setLoadError(prev => prev || `Unable to load positions: ${p.error.message}`);
    else setPositions(p.data || []);
    if (l.error) setLoadError(prev => prev || friendlyDbError(l.error));
    else setLinks(l.data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const posName = useMemo(() => Object.fromEntries(positions.map(p => [p.id, p.name])), [positions]);
  const positionsOf = id => links.filter(x => x.user_id === id).map(x => x.position_id);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return managers.filter(u => !q || `${u.display_name || ''} ${u.email}`.toLowerCase().includes(q));
  }, [managers, query]);

  const run = async (key, task, ok) => {
    setBusy(key); setError('');
    try { await task(); if (ok) toast(ok); await load(); }
    catch (e) { setError(e.message || friendlyDbError(e)); }
    finally { setBusy(''); }
  };

  const submitInvite = async event => {
    event.preventDefault(); setError('');
    const email = invite.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address.'); return; }
    setBusy('invite');
    try {
      const data = await callUserFunction({ action: 'create', email, display_name: invite.display_name, roles: ['LINE_MANAGER'] });
      setInviteOpen(false); setInvite({ email: '', display_name: '' });
      setCredentials({ email: data.user.email, password: data.temporary_password, kind: 'create' });
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };

  const setStatus = (u, status) => {
    const apply = () => run(`s:${u.id}`, async () => {
      const { error: e } = await supabase.rpc('set_user_status', { p_user_id: u.id, p_status: status });
      if (e) throw new Error(friendlyDbError(e));
    }, status === 'ACTIVE' ? 'Line Manager activated.' : 'Line Manager deactivated.');
    if (status === 'INACTIVE') setConfirm({ title: 'Deactivate this Line Manager?', body: `${u.display_name || u.email} will no longer be able to sign in. Their history is kept and you can reactivate them at any time.`, action: 'Deactivate', onConfirm: apply });
    else apply();
  };

  const resetPassword = u => setConfirm({
    title: 'Reset password?',
    body: `A new temporary password is generated for ${u.display_name || u.email}. The current password stops working immediately and they must choose a new one at next sign-in.`,
    action: 'Reset password',
    onConfirm: () => run(`r:${u.id}`, async () => {
      const data = await callUserFunction({ action: 'reset_password', user_id: u.id });
      setCredentials({ email: data.email, password: data.temporary_password, kind: 'reset' });
    }),
  });

  const openPositions = u => { setError(''); setPosUser(u); setPosSel(positionsOf(u.id)); setPosQuery(''); };
  const savePositions = async event => {
    event.preventDefault();
    await run(`p:${posUser.id}`, async () => {
      const { error: e } = await supabase.rpc('set_lm_positions', { p_user_id: posUser.id, p_position_ids: posSel });
      if (e) throw new Error(friendlyDbError(e));
      setPosUser(null);
    }, 'Positions saved.');
  };
  const toggleSel = id => setPosSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const visiblePositions = positions.filter(p => !posQuery.trim() || `${p.name} ${p.code || ''}`.toLowerCase().includes(posQuery.trim().toLowerCase()));

  const copyPassword = async () => {
    try { await navigator.clipboard.writeText(credentials.password); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError('Copy failed. Select the password and copy it manually.'); }
  };

  if (loadError && !managers.length && !loading) {
    return <div className="card"><div className="modal-note"><ShieldCheck size={18}/> {loadError}</div><button className="btn secondary" style={{ marginTop: 12 }} onClick={load}><RefreshCw size={15}/> Try again</button></div>;
  }

  return <>
    <div className="section-title"><div><div className="eyebrow">LINE MANAGERS</div><h1>Line managers</h1><p>เชิญ Line Manager และผูกตำแหน่งที่แต่ละคนดูแล (หนึ่งคนดูได้หลายตำแหน่ง) Line Manager จะเห็นเฉพาะตำแหน่งที่คุณผูกให้</p></div>
      <button className="btn primary" onClick={() => { setError(''); setInviteOpen(true); }}><UserPlus size={16}/> Invite Line Manager</button></div>

    <div className="card ua-card">
      <div className="ua-toolbar">
        <div className="searchbox"><Search size={15}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search Line Managers"/></div>
        <button className="btn secondary small" onClick={load} disabled={loading}><RefreshCw size={14}/> Refresh</button>
      </div>
      {error && !inviteOpen && !posUser && !confirm && <div className="form-error">{error}</div>}
      <div className="table-scroll"><table className="data-table ua-table"><thead><tr><th>Line Manager</th><th>Positions</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead><tbody>
        {loading && <tr><td colSpan="5">Loading…</td></tr>}
        {!loading && !shown.length && <tr><td colSpan="5">{managers.length ? 'No one matches this search.' : 'ยังไม่มี Line Manager กด Invite Line Manager เพื่อสร้างบัญชีแรก'}</td></tr>}
        {shown.map(u => {
          const ids = positionsOf(u.id);
          return <tr key={u.id}>
            <td><b>{u.display_name || '(no name)'}</b><div className="ua-email">{u.email}</div>{u.must_change_password && <div className="ua-flag">Must set a new password at next sign-in</div>}</td>
            <td>{ids.length ? <div className="ua-chips">{ids.map(id => <span key={id} className="lm-pos-chip">{posName[id] || 'Unknown position'}</span>)}</div> : <span className="lm-muted">ยังไม่ได้ผูกตำแหน่ง</span>}</td>
            <td><span className={`badge ${u.status === 'ACTIVE' ? 'success' : 'neutral'}`}>{u.status}</span></td>
            <td>{fmtDate(u.last_sign_in_at)}</td>
            <td><div className="ua-actions">
              <button className="btn secondary small" disabled={!!busy} onClick={() => openPositions(u)}><MapPin size={13}/> Positions</button>
              {u.manageable && (u.status === 'ACTIVE'
                ? <button className="btn secondary small" disabled={!!busy} onClick={() => setStatus(u, 'INACTIVE')}>Deactivate</button>
                : <button className="btn secondary small" disabled={!!busy} onClick={() => setStatus(u, 'ACTIVE')}>Activate</button>)}
              {u.manageable && <button className="btn secondary small" disabled={!!busy} onClick={() => resetPassword(u)}><KeyRound size={13}/> Reset password</button>}
              {!u.manageable && <span className="lm-muted" title="บัญชีนี้ถือบทบาท Admin/HR ด้วย จัดการได้โดย Admin">Admin/HR account</span>}
            </div></td>
          </tr>;
        })}
      </tbody></table></div>
    </div>

    <div className="card note-card"><ShieldCheck size={19}/><div><b>ข้อควรรู้</b><p>HR เชิญและดูแลได้เฉพาะบัญชี Line Manager ส่วนบัญชี Admin/HR จัดการโดย Admin เท่านั้น บัญชีใหม่ได้รหัสผ่านชั่วคราว (แสดงครั้งเดียว) และต้องตั้งรหัสใหม่ตอนเข้าครั้งแรก ทุกการเปลี่ยนแปลงบันทึกใน Audit log</p></div></div>

    {inviteOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && busy !== 'invite') setInviteOpen(false); }}>
      <form className="modal ua-modal" onSubmit={submitInvite}>
        <div className="modal-head"><div><div className="eyebrow">LINE MANAGERS</div><h2>Invite Line Manager</h2></div></div>
        <div className="modal-body">
          <label>Work email *<input type="email" value={invite.email} onChange={e => setInvite(f => ({ ...f, email: e.target.value }))} placeholder="name@company.com" autoFocus required/></label>
          <label>Display name<input value={invite.display_name} onChange={e => setInvite(f => ({ ...f, display_name: e.target.value }))} maxLength={100} placeholder="Optional"/></label>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-note">ระบบสร้างบัญชีบทบาท Line Manager พร้อมรหัสผ่านชั่วคราว (แสดงครั้งเดียว) ส่งให้ผู้ใช้ผ่านช่องทางที่ปลอดภัย แล้วกด Positions เพื่อผูกตำแหน่ง</div>
        </div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => setInviteOpen(false)} disabled={busy === 'invite'}>Cancel</button><button type="submit" className="btn primary" disabled={busy === 'invite'}>{busy === 'invite' ? 'Creating…' : 'Create account'}</button></div>
      </form></div>}

    {posUser && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setPosUser(null); }}>
      <form className="modal ua-modal" onSubmit={savePositions}>
        <div className="modal-head"><div><div className="eyebrow">LINE MANAGERS</div><h2>Positions for {posUser.display_name || posUser.email}</h2></div></div>
        <div className="modal-body">
          <div className="searchbox"><Search size={15}/><input value={posQuery} onChange={e => setPosQuery(e.target.value)} placeholder="Search position or code" aria-label="Search positions"/></div>
          <div className="lm-pos-list">
            {!positions.length && <div className="lm-muted">ยังไม่มีตำแหน่งที่ Active ใน Settings (Master Data)</div>}
            {visiblePositions.map(p => <label key={p.id} className="lm-pos-option"><input type="checkbox" checked={posSel.includes(p.id)} onChange={() => toggleSel(p.id)}/><span><b>{p.name}</b>{p.code && <small>{p.code}</small>}</span></label>)}
          </div>
          <div className="lm-muted">{posSel.length} selected</div>
          {error && <div className="form-error">{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => setPosUser(null)} disabled={!!busy}>Cancel</button><button type="submit" className="btn primary" disabled={!!busy}>{busy ? 'Saving…' : 'Save positions'}</button></div>
      </form></div>}

    {confirm && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setConfirm(null); }}>
      <div className="modal ua-modal">
        <div className="modal-head"><div><div className="eyebrow">PLEASE CONFIRM</div><h2>{confirm.title}</h2></div></div>
        <div className="modal-body"><p>{confirm.body}</p>{error && <div className="form-error">{error}</div>}</div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => { setConfirm(null); setError(''); }} disabled={!!busy}>Cancel</button>
          <button type="button" className="btn primary" disabled={!!busy} onClick={async () => { await confirm.onConfirm(); setConfirm(null); }}>{confirm.action}</button></div>
      </div></div>}

    {credentials && <div className="modal-backdrop"><div className="modal ua-modal">
      <div className="modal-head"><div><div className="eyebrow">{credentials.kind === 'create' ? 'ACCOUNT CREATED' : 'PASSWORD RESET'}</div><h2>Temporary password</h2></div></div>
      <div className="modal-body">
        <div className="ua-cred"><span>Email</span><b>{credentials.email}</b></div>
        <div className="ua-cred"><span>Temporary password</span><code>{credentials.password}</code></div>
        <button type="button" className="btn secondary" onClick={copyPassword}>{copied ? <><Check size={15}/> Copied</> : <><Copy size={15}/> Copy password</>}</button>
        <div className="modal-note">รหัสนี้แสดงครั้งเดียว ดูย้อนหลังไม่ได้ ส่งผ่านช่องทางที่ปลอดภัย ผู้ใช้ต้องตั้งรหัสใหม่ตอนเข้าครั้งแรก ถ้าหายให้กด Reset password</div>
      </div>
      <div className="modal-actions"><button type="button" className="btn primary" onClick={() => { setCredentials(null); setCopied(false); }}>I have saved it</button></div>
    </div></div>}
  </>;
}
