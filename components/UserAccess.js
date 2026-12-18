'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '../lib/supabase/client';
import { Check, Copy, KeyRound, Pencil, RefreshCw, Search, ShieldCheck, UserPlus } from 'lucide-react';

const supabase = createClient();
const ROLE_LABEL = { HR_ADMIN: 'HR Admin', RECRUITER: 'Recruiter', LINE_MANAGER: 'Line Manager' };
const ROLE_NOTE = {
  HR_ADMIN: 'Full platform access, user access and master data',
  RECRUITER: 'Candidate and assignment management',
  LINE_MANAGER: 'Test library and candidate evaluation'
};
const STATUS_TONE = { ACTIVE: 'success', PENDING: 'pending', INACTIVE: 'neutral' };

const fmtDate = value => value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Never';

const friendlyDbError = error => {
  if (!error) return 'Something went wrong.';
  if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')) {
    return 'Database update required: run supabase/migrations/20261218_user_access.sql in the Supabase SQL Editor first.';
  }
  if (error.code === '42501') return 'Only HR Admin can do this.';
  return error.message || 'Something went wrong.';
};

async function callFunction(body) {
  const { data, error } = await supabase.functions.invoke('admin-user-management', { body });
  if (error) {
    let message = '';
    try { message = (await error.context.json())?.error || ''; } catch { /* no body */ }
    if (!message) {
      const status = error.context?.status;
      message = status === 404
        ? 'The "admin-user-management" Edge Function is not deployed yet. Deploy it in Supabase > Edge Functions (see the guide).'
        : error.name === 'FunctionsFetchError'
          ? 'Cannot reach the Edge Function. Check that it is deployed and your connection is working.'
          : 'The request failed. Please try again.';
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function UserAccess({ toast = () => {} }) {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [me, setMe] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ email: '', display_name: '', roles: ['RECRUITER'] });
  const [editUser, setEditUser] = useState(null);
  const [editName, setEditName] = useState('');
  const [confirmState, setConfirmState] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    const [{ data: auth }, usersResult, rolesResult] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc('admin_list_users'),
      supabase.from('app_roles').select('code,name').order('code')
    ]);
    setMe(auth?.user?.id || '');
    if (usersResult.error) { setLoadError(friendlyDbError(usersResult.error)); setUsers([]); }
    else setUsers(usersResult.data || []);
    if (!rolesResult.error) setRoles(rolesResult.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => ({
    total: users.length,
    active: users.filter(u => u.status === 'ACTIVE').length,
    pending: users.filter(u => u.status === 'PENDING').length,
    inactive: users.filter(u => u.status === 'INACTIVE').length,
    admins: users.filter(u => u.status === 'ACTIVE' && (u.roles || []).includes('HR_ADMIN')).length
  }), [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(u =>
      (statusFilter === 'ALL' || u.status === statusFilter) &&
      (roleFilter === 'ALL' || (u.roles || []).includes(roleFilter)) &&
      (!q || `${u.display_name || ''} ${u.email}`.toLowerCase().includes(q))
    );
  }, [users, query, statusFilter, roleFilter]);

  const run = async (key, task, successMessage) => {
    setBusyKey(key); setError('');
    try { await task(); if (successMessage) toast(successMessage); await load(); }
    catch (err) { setError(err.message || friendlyDbError(err)); }
    finally { setBusyKey(''); }
  };

  const toggleRole = (user, code) => {
    const has = (user.roles || []).includes(code);
    const apply = () => run(`role:${user.id}:${code}`, async () => {
      const { error: rpcError } = await supabase.rpc('set_user_role', { p_user_id: user.id, p_role_code: code, p_granted: !has });
      if (rpcError) throw new Error(friendlyDbError(rpcError));
    }, has ? `${ROLE_LABEL[code]} role removed.` : `${ROLE_LABEL[code]} role granted.`);
    if (has && code === 'HR_ADMIN') {
      setConfirmState({
        title: 'Remove HR Admin role?',
        body: `${user.display_name || user.email} will lose access to user management and master data. At least one active HR Admin must always remain.`,
        action: 'Remove role', onConfirm: apply
      });
    } else apply();
  };

  const setStatus = (user, status) => {
    const apply = () => run(`status:${user.id}`, async () => {
      const { error: rpcError } = await supabase.rpc('set_user_status', { p_user_id: user.id, p_status: status });
      if (rpcError) throw new Error(friendlyDbError(rpcError));
    }, status === 'ACTIVE' ? 'User activated.' : 'User deactivated.');
    if (status === 'INACTIVE') {
      setConfirmState({
        title: 'Deactivate this user?',
        body: `${user.display_name || user.email} will no longer be able to use the platform. Their history and audit records are kept, and you can reactivate them at any time.`,
        action: 'Deactivate', onConfirm: apply
      });
    } else apply();
  };

  const resetPassword = user => setConfirmState({
    title: 'Reset password?',
    body: `A new temporary password will be generated for ${user.display_name || user.email}. Their current password stops working immediately and they must choose a new one at next sign-in.`,
    action: 'Reset password',
    onConfirm: () => run(`reset:${user.id}`, async () => {
      const data = await callFunction({ action: 'reset_password', user_id: user.id });
      setCredentials({ email: data.email, password: data.temporary_password, kind: 'reset' });
    })
  });

  const submitCreate = async event => {
    event.preventDefault();
    setError('');
    const email = createForm.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address.'); return; }
    setBusyKey('create');
    try {
      const data = await callFunction({ action: 'create', email, display_name: createForm.display_name, roles: createForm.roles });
      setCreateOpen(false);
      setCreateForm({ email: '', display_name: '', roles: ['RECRUITER'] });
      setCredentials({ email: data.user.email, password: data.temporary_password, kind: 'create' });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusyKey(''); }
  };

  const submitEditName = async event => {
    event.preventDefault();
    await run(`name:${editUser.id}`, async () => {
      const { error: rpcError } = await supabase.rpc('update_user_display_name', { p_user_id: editUser.id, p_display_name: editName });
      if (rpcError) throw new Error(friendlyDbError(rpcError));
      setEditUser(null);
    }, 'Name updated.');
  };

  const copyPassword = async () => {
    try { await navigator.clipboard.writeText(credentials.password); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError('Copy failed. Select the password and copy it manually.'); }
  };

  const toggleCreateRole = code => setCreateForm(f => ({ ...f, roles: f.roles.includes(code) ? f.roles.filter(r => r !== code) : [...f.roles, code] }));

  if (loadError && !users.length) {
    return <div className="card"><div className="modal-note"><ShieldCheck size={18}/> {loadError}</div><button className="btn secondary" style={{ marginTop: 12 }} onClick={load}><RefreshCw size={15}/> Try again</button></div>;
  }

  return <>
    <div className="section-title"><div><div className="eyebrow">ACCESS CONTROL</div><h1>User access</h1><p>Create accounts, assign roles and control who can use the platform.</p></div>
      <button className="btn primary" onClick={() => { setError(''); setCreateOpen(true); }}><UserPlus size={16}/> Create user</button></div>

    <div className="ua-stats">
      {[['Total users', stats.total], ['Active', stats.active], ['Pending', stats.pending], ['Inactive', stats.inactive], ['Active HR Admins', stats.admins]].map(([label, value]) =>
        <div className="card ua-stat" key={label}><span>{label}</span><b>{loading ? '–' : value}</b></div>)}
    </div>

    <div className="ua-roles">
      {roles.map(r => <div className="card ua-role" key={r.code}><b>{ROLE_LABEL[r.code] || r.name}</b><p>{ROLE_NOTE[r.code] || ''}</p><span>{users.filter(u => u.status === 'ACTIVE' && (u.roles || []).includes(r.code)).length} active</span></div>)}
    </div>

    <div className="card ua-card">
      <div className="ua-toolbar">
        <div className="searchbox"><Search size={15}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search users"/></div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="PENDING">Pending</option><option value="INACTIVE">Inactive</option></select>
        <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)} aria-label="Filter by role"><option value="ALL">All roles</option>{roles.map(r => <option key={r.code} value={r.code}>{ROLE_LABEL[r.code] || r.name}</option>)}</select>
        <button className="btn secondary small" onClick={load} disabled={loading}><RefreshCw size={14}/> Refresh</button>
      </div>
      {error && !createOpen && !editUser && !confirmState && <div className="form-error">{error}</div>}
      <div className="table-scroll"><table className="data-table ua-table"><thead><tr><th>User</th><th>Roles</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead><tbody>
        {loading && <tr><td colSpan="5">Loading users…</td></tr>}
        {!loading && !filtered.length && <tr><td colSpan="5">{users.length ? 'No users match these filters.' : 'No users yet. Use Create user to add the first one.'}</td></tr>}
        {filtered.map(u => {
          const isMe = u.id === me;
          return <tr key={u.id}>
            <td><b>{u.display_name || '(no name)'}</b>{isMe && <span className="ua-you">You</span>}<div className="ua-email">{u.email}</div>{u.must_change_password && <div className="ua-flag">Must set a new password at next sign-in</div>}</td>
            <td><div className="ua-chips">{roles.map(r => {
              const on = (u.roles || []).includes(r.code);
              const lockSelf = isMe && on && r.code === 'HR_ADMIN';
              return <button type="button" key={r.code} className={`ua-chip ${on ? 'on' : ''}`} disabled={!!busyKey || lockSelf}
                title={lockSelf ? 'You cannot remove your own HR Admin role' : on ? 'Click to remove' : 'Click to grant'}
                aria-pressed={on} onClick={() => toggleRole(u, r.code)}>{on && <Check size={12}/>}{ROLE_LABEL[r.code] || r.name}</button>;
            })}</div></td>
            <td><span className={`badge ${STATUS_TONE[u.status] || 'neutral'}`}>{u.status}</span></td>
            <td>{fmtDate(u.last_sign_in_at)}</td>
            <td><div className="ua-actions">
              <button className="btn secondary small" disabled={!!busyKey} onClick={() => { setError(''); setEditUser(u); setEditName(u.display_name || ''); }}><Pencil size={13}/> Name</button>
              {u.status === 'ACTIVE'
                ? <button className="btn secondary small" disabled={!!busyKey || isMe} title={isMe ? 'You cannot deactivate your own account' : ''} onClick={() => setStatus(u, 'INACTIVE')}>Deactivate</button>
                : <button className="btn secondary small" disabled={!!busyKey} onClick={() => setStatus(u, 'ACTIVE')}>Activate</button>}
              <button className="btn secondary small" disabled={!!busyKey || isMe} title={isMe ? 'Use Change password for your own account' : ''} onClick={() => resetPassword(u)}><KeyRound size={13}/> Reset password</button>
            </div></td>
          </tr>;
        })}
      </tbody></table></div>
    </div>

    <div className="card note-card"><ShieldCheck size={19}/><div><b>How access works</b><p>Accounts are created by HR Admin only; there is no public registration. A new user signs in with the temporary password and must choose their own before continuing. Every change here is written to the Audit log, and the platform always keeps at least one active HR Admin.</p></div></div>

    {createOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && busyKey !== 'create') setCreateOpen(false); }}>
      <form className="modal ua-modal" onSubmit={submitCreate}>
        <div className="modal-head"><div><div className="eyebrow">ACCESS CONTROL</div><h2>Create user</h2></div></div>
        <div className="modal-body">
          <label>Work email *<input type="email" value={createForm.email} onChange={e => setCreateForm(f => ({ ...f, email: e.target.value }))} placeholder="name@company.com" autoFocus required/></label>
          <label>Display name<input value={createForm.display_name} onChange={e => setCreateForm(f => ({ ...f, display_name: e.target.value }))} maxLength={100} placeholder="Optional"/></label>
          <fieldset className="ua-fieldset"><legend>Roles</legend>
            {roles.map(r => <label className="ua-check" key={r.code}><input type="checkbox" checked={createForm.roles.includes(r.code)} onChange={() => toggleCreateRole(r.code)}/> <span><b>{ROLE_LABEL[r.code] || r.name}</b><small>{ROLE_NOTE[r.code]}</small></span></label>)}
          </fieldset>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-note">A temporary password will be generated and shown once. Share it with the user through a secure channel.</div>
        </div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => setCreateOpen(false)} disabled={busyKey === 'create'}>Cancel</button><button type="submit" className="btn primary" disabled={busyKey === 'create'}>{busyKey === 'create' ? 'Creating…' : 'Create user'}</button></div>
      </form></div>}

    {editUser && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busyKey) setEditUser(null); }}>
      <form className="modal ua-modal" onSubmit={submitEditName}>
        <div className="modal-head"><div><div className="eyebrow">ACCESS CONTROL</div><h2>Edit name</h2></div></div>
        <div className="modal-body"><div className="ua-email">{editUser.email}</div>
          <label>Display name<input value={editName} onChange={e => setEditName(e.target.value)} maxLength={100} autoFocus/></label>
          {error && <div className="form-error">{error}</div>}</div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => setEditUser(null)} disabled={!!busyKey}>Cancel</button><button type="submit" className="btn primary" disabled={!!busyKey}>Save</button></div>
      </form></div>}

    {confirmState && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busyKey) setConfirmState(null); }}>
      <div className="modal ua-modal">
        <div className="modal-head"><div><div className="eyebrow">PLEASE CONFIRM</div><h2>{confirmState.title}</h2></div></div>
        <div className="modal-body"><p>{confirmState.body}</p>{error && <div className="form-error">{error}</div>}</div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => { setConfirmState(null); setError(''); }} disabled={!!busyKey}>Cancel</button>
          <button type="button" className="btn primary" disabled={!!busyKey} onClick={async () => { await confirmState.onConfirm(); setConfirmState(null); }}>{confirmState.action}</button></div>
      </div></div>}

    {credentials && <div className="modal-backdrop"><div className="modal ua-modal">
      <div className="modal-head"><div><div className="eyebrow">{credentials.kind === 'create' ? 'USER CREATED' : 'PASSWORD RESET'}</div><h2>Temporary password</h2></div></div>
      <div className="modal-body">
        <div className="ua-cred"><span>Email</span><b>{credentials.email}</b></div>
        <div className="ua-cred"><span>Temporary password</span><code>{credentials.password}</code></div>
        <button type="button" className="btn secondary" onClick={copyPassword}>{copied ? <><Check size={15}/> Copied</> : <><Copy size={15}/> Copy password</>}</button>
        <div className="modal-note">This password is shown only once and cannot be retrieved later. Send it through a secure channel. The user must choose a new password at first sign-in. If it is lost, use Reset password.</div>
      </div>
      <div className="modal-actions"><button type="button" className="btn primary" onClick={() => { setCredentials(null); setCopied(false); }}>I have saved it</button></div>
    </div></div>}
  </>;
}
