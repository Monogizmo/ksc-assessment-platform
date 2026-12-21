'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Eye, FileText, KeyRound, Plus, RefreshCw, Search, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { DIM_INFO, fmtDateTime } from '../lib/disc';
import { fmtLimit } from '../lib/files';
import FileTestsAdmin from './FileTestsAdmin';
import '../app/v6-extras.css';
import '../app/v8-extras.css';

const supabase = createClient();
const COLS = 'id, candidate_id, web_test_id, test_kind, library_test_id, time_limit_minutes, candidate_name, candidate_email, position_id, status, expires_at, started_at, deadline_at, submitted_at, revoked_at, late, scores, time_taken_seconds, created_at';
const missing = e => e && (['42P01', 'PGRST205', 'PGRST202'].includes(e.code) || /does not exist|Could not find/i.test(e.message || ''));

const statusOf = a => {
  const now = Date.now();
  if (a.status === 'REVOKED') return ['Revoked', 'neutral'];
  if (a.status === 'SUBMITTED') return a.late ? ['Submitted (late)', 'warning'] : ['Submitted', 'success'];
  if (a.status === 'IN_PROGRESS') return new Date(a.deadline_at).getTime() + 60000 < now ? ['Time expired', 'warning'] : ['In progress', 'info'];
  if (new Date(a.expires_at).getTime() < now) return ['Access expired', 'danger'];
  return ['Not started', 'neutral'];
};
const FILTERS = ['All', 'Not started', 'In progress', 'Submitted', 'Closed'];
const filterOf = label => label.startsWith('Submitted') ? 'Submitted' : label === 'Not started' ? 'Not started' : label === 'In progress' ? 'In progress' : 'Closed';
const thDate = v => new Date(v).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });

export default function TestAssignments({ toast = () => {} }) {
  const [rows, setRows] = useState([]);
  const [tests, setTests] = useState([]);
  const [fileTests, setFileTests] = useState([]);
  const [libNames, setLibNames] = useState({});
  const [fileCounts, setFileCounts] = useState({});
  const [positions, setPositions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [form, setForm] = useState(null);
  const [link, setLink] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [copied, setCopied] = useState('');
  const [suggested, setSuggested] = useState([]);

  const load = useCallback(async () => {
    setLoading(true); setFatal('');
    await supabase.rpc('finalize_overdue_assignments');
    const [a, t, p] = await Promise.all([
      supabase.from('candidate_assignments').select(COLS).order('created_at', { ascending: false }).limit(300),
      supabase.rpc('list_web_tests'),
      supabase.from('positions').select('id, name').eq('status', 'ACTIVE').order('name'),
    ]);
    if (a.error || t.error) {
      const e = a.error || t.error;
      setFatal(missing(e) ? 'ยังไม่ได้รัน migration (v8: 20261222_candidate_assessments.sql และ v9: 20261223_candidate_portal_position_tests.sql) ใน Supabase' : e.message);
    } else { setRows(a.data || []); setTests(t.data || []); }
    if (!p.error) setPositions(p.data || []);
    // v10 (optional): file tests, names of library tests used by assignments, number of uploaded files
    const ft = await supabase.rpc('list_file_tests');
    setFileTests(ft.error ? [] : ft.data || []);
    const fileRows = (a.data || []).filter(r => r.test_kind === 'FILE');
    if (fileRows.length) {
      const libIds = [...new Set(fileRows.map(r => r.library_test_id))];
      const [n, f] = await Promise.all([
        supabase.from('tests').select('id, name').in('id', libIds),
        supabase.from('candidate_submission_files').select('assignment_id').eq('status', 'UPLOADED').in('assignment_id', fileRows.map(r => r.id)),
      ]);
      setLibNames(Object.fromEntries((n.data || []).map(x => [x.id, x.name])));
      const counts = {}; (f.data || []).forEach(x => { counts[x.assignment_id] = (counts[x.assignment_id] || 0) + 1; });
      setFileCounts(counts);
    }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const testById = useMemo(() => Object.fromEntries([
    ...tests.map(t => [t.id, t]),
    ...fileTests.map(t => [t.id, { ...t, isFile: true }]),
  ]), [tests, fileTests]);
  const testNameOf = a => (a.test_kind === 'FILE' ? libNames[a.library_test_id] || testById[a.library_test_id]?.name : testById[a.web_test_id]?.name) || '—';
  const refOf = a => a.library_test_id || a.web_test_id;
  const posName = useMemo(() => Object.fromEntries(positions.map(p => [p.id, p.name])), [positions]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(a => (filter === 'All' || filterOf(statusOf(a)[0]) === filter) &&
      (!q || `${a.candidate_name} ${a.candidate_email || ''}`.toLowerCase().includes(q)));
  }, [rows, query, filter]);

  const openForm = () => { setError(''); setSuggested([]); setForm({ name: '', email: '', tests: tests.length === 1 && !fileTests.length ? [tests[0].id] : [], files: [], position: '', days: 7 }); };

  // When a position is chosen, pre-tick the web tests HR / Line Managers set for that position
  const pickPosition = async positionId => {
    setForm(f => ({ ...f, position: positionId }));
    if (!positionId) { setSuggested([]); return; }
    const { data } = await supabase.rpc('position_tests', { p_position_id: positionId });
    const ids = (data || []).filter(x => x.test_ref_type === 'WEB').map(x => x.test_ref_id).filter(id => testById[id] && !testById[id].isFile);
    const fileIds = (data || []).filter(x => x.test_ref_type === 'LIBRARY').map(x => x.test_ref_id).filter(id => testById[id]?.isFile);
    setSuggested([...ids, ...fileIds]);
    if (ids.length || fileIds.length) setForm(f => ({ ...f, tests: [...new Set([...f.tests, ...ids])], files: [...new Set([...f.files, ...fileIds])] }));
  };
  const toggleTest = id => setForm(f => ({ ...f, tests: f.tests.includes(id) ? f.tests.filter(x => x !== id) : [...f.tests, id] }));
  const toggleFile = id => setForm(f => ({ ...f, files: f.files.includes(id) ? f.files.filter(x => x !== id) : [...f.files, id] }));

  const showLink = payload => setLink({ ...payload, url: payload.token ? `${window.location.origin}/c/${payload.token}` : null });

  const grant = async event => {
    event.preventDefault(); setError('');
    if (!form.name.trim()) { setError('กรุณากรอกชื่อผู้สมัคร'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('กรุณากรอกอีเมลผู้สมัครให้ถูกต้อง'); return; }
    if (!form.tests.length && !form.files.length) { setError('กรุณาเลือกเทสอย่างน้อย 1 รายการ'); return; }
    if (form.tests.length + form.files.length > 10) { setError('เลือกเทสได้ไม่เกิน 10 รายการต่อครั้ง'); return; }
    setBusy('grant');
    const { data, error: e } = await supabase.rpc('grant_candidate_access', {
      p_full_name: form.name, p_email: form.email, p_web_test_ids: form.tests,
      p_position_id: form.position || null, p_valid_days: Number(form.days) || 7, p_library_test_ids: form.files });
    setBusy('');
    if (e) { setError(e.message); return; }
    const r = Array.isArray(data) ? data[0] : data;
    setForm(null);
    showLink({ name: form.name.trim(), email: form.email.trim(), token: r.token, isNew: r.is_new, granted: r.granted, skipped: r.skipped,
      expires: r.expires_at, tests: [...form.tests, ...form.files], candidateId: r.candidate_id });
    load();
  };

  const rotate = a => setConfirm({
    title: 'สร้างลิงก์ใหม่ให้ผู้สมัคร?', action: 'สร้างลิงก์ใหม่',
    body: `ลิงก์เดิมของ ${a.candidate_name} จะใช้ไม่ได้ทันที (เทสที่ทำค้างอยู่และคำตอบยังอยู่) ต้องส่งลิงก์ใหม่ให้ผู้สมัคร`,
    run: async () => {
      const { data, error: e } = await supabase.rpc('rotate_candidate_portal_link', { p_candidate_id: a.candidate_id });
      if (e) throw e;
      showLink({ name: a.candidate_name, email: a.candidate_email, token: data, isNew: false, granted: 0, skipped: 0, expires: a.expires_at, tests: [refOf(a)], candidateId: a.candidate_id, regen: true }); load();
    } });
  const regenerateLegacy = a => setConfirm({
    title: 'สร้างลิงก์ใหม่?', action: 'สร้างลิงก์ใหม่',
    body: `ลิงก์เดิมของ ${a.candidate_name} จะใช้ไม่ได้ทันที`,
    run: async () => {
      const { data, error: e } = await supabase.rpc('regenerate_candidate_link', { p_assignment_id: a.id, p_valid_days: 7 });
      if (e) throw e;
      const r = Array.isArray(data) ? data[0] : data;
      setLink({ name: a.candidate_name, email: a.candidate_email, token: r.token, legacy: true, expires: r.expires_at, tests: [refOf(a)], url: `${window.location.origin}/t/${r.token}`, granted: 1, skipped: 0 }); load();
    } });
  const revoke = a => setConfirm({
    title: 'ยกเลิกสิทธิ์เทสนี้?', action: 'ยกเลิกสิทธิ์',
    body: `${a.candidate_name} จะทำเทส "${testNameOf(a)}" ไม่ได้อีก (ข้อมูลที่ตอบไว้ยังอยู่ในระบบ) เทสอื่นของผู้สมัครไม่กระทบ ยกเลิกแล้วย้อนกลับไม่ได้ แต่ให้สิทธิ์ใหม่ได้`,
    run: async () => { const { error: e } = await supabase.rpc('revoke_candidate_assignment', { p_assignment_id: a.id }); if (e) throw e; toast('ยกเลิกสิทธิ์แล้ว'); load(); } });
  const closeAccess = a => setConfirm({
    title: 'ปิดสิทธิ์ทั้งหมดของผู้สมัคร?', action: 'ปิดสิทธิ์ทั้งหมด',
    body: `${a.candidate_name} จะเข้าลิงก์ไม่ได้อีก และเทสที่ยังไม่ส่งทุกรายการถูกยกเลิก ผลที่ส่งแล้วยังอยู่ ให้สิทธิ์ใหม่ภายหลังได้ (ระบบจะออกลิงก์ใหม่)`,
    run: async () => { const { error: e } = await supabase.rpc('revoke_candidate_access', { p_candidate_id: a.candidate_id }); if (e) throw e; toast('ปิดสิทธิ์แล้ว'); load(); } });

  const runConfirm = async () => {
    setBusy('confirm'); setError('');
    try { await confirm.run(); setConfirm(null); } catch (e) { setError(e.message); }
    setBusy('');
  };
  const copy = async (kind, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(kind); setTimeout(() => setCopied(''), 1800); } catch { setError('คัดลอกไม่สำเร็จ ลองเลือกข้อความแล้วคัดลอกเอง'); }
  };
  const message = l => {
    const lines = (l.tests || []).map(id => `• ${testById[id]?.name || 'แบบประเมิน'} (${testById[id]?.isFile ? `ดาวน์โหลดโจทย์และอัปโหลดงาน เวลา ${fmtLimit(testById[id].time_limit_minutes)}` : `${testById[id]?.time_limit_minutes || '-'} นาที`})`).join('\n');
    const first = l.url
      ? `ลิงก์เข้าใช้งาน: ${l.url}`
      : 'เข้าใช้งานผ่านลิงก์เดิมที่เคยได้รับ (แบบประเมินใหม่จะขึ้นในหน้าเดียวกัน)';
    return `เรียน คุณ${l.name}\n\nขอเชิญทำแบบประเมินดังนี้\n${lines}\n\nแต่ละรายการระบบจะเริ่มจับเวลาเมื่อกดปุ่ม "เริ่มทำ" และทำได้เพียงครั้งเดียว\n${first}\nสิทธิ์ใช้ได้ถึงวันที่ ${thDate(l.expires)}\n\nแนะนำให้ทำในช่วงที่มีเวลาต่อเนื่อง และใช้อินเทอร์เน็ตที่เสถียร หากพบปัญหาในการเข้าลิงก์ กรุณาตอบกลับอีเมลนี้\n\nขอบคุณครับ/ค่ะ`;
  };

  if (fatal) return <div className="card note-card"><ShieldCheck size={19} /><div><b>เปิดหน้านี้ไม่ได้</b><p>{fatal}</p></div></div>;

  return <>
    <div className="section-title"><div><div className="eyebrow">ASSESSMENT DELIVERY</div><h1>Test assignments</h1><p>ให้สิทธิ์ผู้สมัครทำเทสบนเว็บผ่านอีเมล + ลิงก์เฉพาะตัว (ผู้สมัครมีหน้ารายการเทสของตัวเอง เห็นเฉพาะเทสที่ได้สิทธิ์และวันหมดอายุ)</p></div>
      <button className="btn primary" onClick={openForm} disabled={!tests.length && !fileTests.length}><Plus size={16} /> Grant test access</button></div>

    <div className="card table-card">
      <div className="toolbar">
        <div className="filter-tabs">{FILTERS.map(f => <button key={f} className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)}>{f}</button>)}</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="searchbox"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search candidate" aria-label="Search candidate" /></div>
          {tests.map(t => <a key={t.id} className="btn secondary small" href={`/preview/${t.id}`} target="_blank" rel="noreferrer" title="ดูหน้าตาที่ผู้สมัครเห็น (ไม่บันทึกคำตอบ)"><Eye size={13} /> Preview {t.code}</a>)}
          <button className="btn secondary small" onClick={load} disabled={loading}><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>
      {error && !form && !confirm && <div className="form-error">{error}</div>}
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Candidate</th><th>Test</th><th>Position</th><th>Status</th><th>Result</th><th>Granted</th><th>Actions</th></tr></thead><tbody>
        {loading && <tr><td colSpan="7">Loading…</td></tr>}
        {!loading && !shown.length && <tr><td colSpan="7">{rows.length ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีการให้สิทธิ์ กด Grant test access เพื่อเริ่ม'}</td></tr>}
        {shown.map(a => {
          const [label, tone] = statusOf(a); const s = a.scores;
          const open = ['ASSIGNED', 'IN_PROGRESS'].includes(a.status);
          return <tr key={a.id}>
            <td><div className="candidate-cell"><div><b>{a.candidate_name}</b>{a.candidate_email && <small>{a.candidate_email}</small>}</div></div></td>
            <td>{testNameOf(a)}{a.test_kind === 'FILE' && <span className="ta-small">แบบไฟล์ • {fmtLimit(a.time_limit_minutes)}</span>}</td>
            <td>{posName[a.position_id] || <span className="ta-small">—</span>}</td>
            <td><span className={`badge ${tone}`}>{label}</span>{a.status === 'ASSIGNED' && new Date(a.expires_at) > new Date() && <span className="ta-small">ใช้ได้ถึง {fmtDateTime(a.expires_at)}</span>}</td>
            <td>{a.status === 'SUBMITTED' && a.test_kind === 'FILE'
              ? <span className="ta-style">ส่ง {fileCounts[a.id] || 0} ไฟล์<span className="ta-small" style={{ marginLeft: 4 }}>{fmtDateTime(a.submitted_at)}{a.late ? ' (ช้า)' : ''}</span></span>
              : a.status === 'SUBMITTED' && s?.primary
              ? <span className="ta-style"><i style={{ background: DIM_INFO[s.primary].color }}>{s.primary}</i>{s.primary}{s.secondary}<span className="ta-small" style={{ marginLeft: 4 }}>{fmtDateTime(a.submitted_at)}</span></span>
              : <span className="ta-small">—</span>}</td>
            <td>{fmtDateTime(a.created_at)}</td>
            <td><div className="ta-actions">
              {a.status === 'SUBMITTED' && <Link className="btn secondary small" href={`/results/${a.id}`}><FileText size={13} /> Result</Link>}
              {open && a.candidate_id && <button className="btn secondary small" disabled={!!busy} onClick={() => rotate(a)}><KeyRound size={13} /> New link</button>}
              {open && !a.candidate_id && <button className="btn secondary small" disabled={!!busy} onClick={() => regenerateLegacy(a)}><KeyRound size={13} /> New link</button>}
              {open && <button className="btn secondary small" disabled={!!busy} onClick={() => revoke(a)}><Trash2 size={13} /> Revoke test</button>}
              {open && a.candidate_id && <button className="btn secondary small" disabled={!!busy} onClick={() => closeAccess(a)}><UserX size={13} /> Close all</button>}
            </div></td>
          </tr>;
        })}
      </tbody></table></div>
    </div>

    <div className="card note-card"><ShieldCheck size={19} /><div><b>วิธีเข้าถึงของผู้สมัคร และความปลอดภัย</b><p>ผู้สมัครไม่ต้องมีรหัสผ่านและไม่ต้องล็อกอิน แต่ใช้ลิงก์เฉพาะตัว (1 ลิงก์ต่อ 1 คน) ซึ่งเป็นข้อความสุ่มยาวที่เดาไม่ได้ เปิดแล้วเห็นเฉพาะเทสที่ HR ให้สิทธิ์พร้อมวันหมดอายุ การใช้อีเมลอย่างเดียวเป็นกุญแจไม่ปลอดภัย (ใครรู้อีเมลก็เปิดและเผาสิทธิ์ทำเทสของคนอื่นได้) ระบบเก็บเฉพาะค่าแฮชของลิงก์ จึงแสดงลิงก์ได้ครั้งเดียวตอนสร้าง หากลืมคัดลอกกด New link ให้สิทธิ์เพิ่มภายหลังให้ผู้สมัครคนเดิม เทสใหม่จะขึ้นในลิงก์เดิมอัตโนมัติ ระบบยังไม่ส่งอีเมลแจ้งเอง ให้คัดลอกข้อความพร้อมส่งไปส่งทาง Outlook</p></div></div>

    <FileTestsAdmin toast={toast} onChanged={load} />

    {form && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setForm(null); }}>
      <form className="modal" onSubmit={grant}>
        <div className="modal-head"><div><div className="eyebrow">ASSESSMENT DELIVERY</div><h2>Grant test access</h2></div></div>
        <div className="modal-body"><div className="form-grid">
          <label>Candidate name *<input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} maxLength={120} autoFocus required /></label>
          <label>Candidate email *<input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} required /></label>
          <label>Position<select value={form.position} onChange={e => pickPosition(e.target.value)}><option value="">ไม่ระบุ</option>{positions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Access valid for (days)<input type="number" min="1" max="60" value={form.days} onChange={e => setForm(f => ({ ...f, days: e.target.value }))} /></label>
          <div className="full"><div className="form-label" style={{ marginTop: 0 }}>Tests * {suggested.length > 0 && <span className="ta-small" style={{ display: 'inline' }}> (ติ๊กให้แล้วตามเทสที่ตั้งไว้สำหรับตำแหน่งนี้)</span>}</div>
            <div className="select-test-list" style={{ marginTop: 6, marginBottom: 0 }}>
              {tests.map(t => <label key={t.id} className="select-test"><input type="checkbox" checked={form.tests.includes(t.id)} onChange={() => toggleTest(t.id)} />
                <span className="check-custom"><Check size={12} /></span><span><b>{t.name}</b><small>{t.code} • {t.item_count} ชุด • {t.time_limit_minutes} นาที{suggested.includes(t.id) ? ' • ตั้งไว้สำหรับตำแหน่งนี้' : ''}</small></span></label>)}
            </div>
            {fileTests.length > 0 && <>
              <div className="form-label" style={{ marginTop: 12 }}>เทสแบบไฟล์ (ดาวน์โหลดโจทย์ แล้วอัปโหลดงาน)</div>
              <div className="select-test-list" style={{ marginTop: 6, marginBottom: 0 }}>
                {fileTests.map(t => <label key={t.id} className="select-test"><input type="checkbox" checked={form.files.includes(t.id)} onChange={() => toggleFile(t.id)} />
                  <span className="check-custom"><Check size={12} /></span><span><b>{t.name}</b><small>{t.code} • เวลา {fmtLimit(t.time_limit_minutes)} • ส่งได้ {t.max_files} ไฟล์ • ไฟล์โจทย์ {t.material_count}{suggested.includes(t.id) ? ' • ตั้งไว้สำหรับตำแหน่งนี้' : ''}</small></span></label>)}
              </div></>}
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-note">ผู้สมัครได้ลิงก์เดียวสำหรับทุกเทส (ถ้ามีอีเมลนี้อยู่แล้ว จะเพิ่มเทสเข้าลิงก์เดิม ไม่ต้องส่งลิงก์ใหม่) สิทธิ์หมดอายุตามจำนวนวัน หากผู้สมัครยังไม่กดเริ่ม เมื่อกดเริ่มแล้วจะมีเวลาตามที่เทสกำหนดและทำได้ครั้งเดียว</div></div>
        <div className="modal-actions"><button type="button" className="btn secondary" onClick={() => setForm(null)} disabled={!!busy}>Cancel</button><button type="submit" className="btn primary" disabled={!!busy}>{busy ? 'Granting…' : 'Grant access'}</button></div>
      </form></div>}

    {link && <div className="modal-backdrop"><div className="modal">
      <div className="modal-head"><div><div className="eyebrow">{link.regen ? 'NEW LINK' : 'ACCESS GRANTED'}</div><h2>ให้สิทธิ์ {link.name} แล้ว</h2></div></div>
      <div className="modal-body">
        {!link.regen && !link.legacy && <p style={{ fontSize: 12, margin: '0 0 8px' }}>เพิ่ม {link.granted} เทส{link.skipped > 0 ? ` (ข้าม ${link.skipped} เทสที่ผู้สมัครมีสิทธิ์ค้างอยู่แล้ว)` : ''} สิทธิ์ใช้ได้ถึง {thDate(link.expires)}</p>}
        {link.url
          ? <><p style={{ fontSize: 12, margin: 0 }}>ลิงก์นี้แสดงครั้งเดียว คัดลอกแล้วส่งให้ผู้สมัครทางอีเมล/แชต</p>
            <div className="ta-link-box"><input readOnly value={link.url} onFocus={e => e.target.select()} aria-label="Candidate link" />
              <button className="btn primary" onClick={() => copy('link', link.url)}>{copied === 'link' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy link</>}</button></div></>
          : <div className="modal-note" style={{ marginTop: 0 }}>ผู้สมัครคนนี้มีลิงก์อยู่แล้ว เทสที่เพิ่มจะขึ้นในลิงก์เดิมโดยอัตโนมัติ ถ้าลิงก์เดิมหาย ปิดหน้านี้แล้วกด New link ที่แถวของผู้สมัคร (ลิงก์เดิมจะใช้ไม่ได้)</div>}
        <label className="form-label">ข้อความพร้อมส่ง (แก้ไขได้)<textarea className="ta-msg" defaultValue={message(link)} id="ta-msg" /></label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button className="btn secondary small" onClick={() => copy('msg', document.getElementById('ta-msg').value)}>{copied === 'msg' ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy message</>}</button>
          {link.email && <button className="btn secondary small" onClick={() => { window.location.href = `mailto:${link.email}?subject=${encodeURIComponent('เชิญทำแบบประเมิน')}&body=${encodeURIComponent(document.getElementById('ta-msg').value)}`; }}>เปิดอีเมลถึง {link.email} (พร้อมข้อความ)</button>}
        </div>
        <div className="modal-note">ห้ามกดเปิดลิงก์ของผู้สมัครเองแล้วกด "เริ่มทำ" เพราะจะเผาสิทธิ์และจับเวลาของผู้สมัคร ถ้าต้องการดูหน้าตา ใช้ปุ่ม Preview ในหน้ารายการ</div>
      </div>
      <div className="modal-actions"><button className="btn primary" onClick={() => { setLink(null); setCopied(''); }}>Done</button></div>
    </div></div>}

    {confirm && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setConfirm(null); }}>
      <div className="modal"><div className="modal-head"><div><div className="eyebrow">PLEASE CONFIRM</div><h2>{confirm.title}</h2></div></div>
        <div className="modal-body"><p>{confirm.body}</p>{error && <div className="form-error">{error}</div>}</div>
        <div className="modal-actions"><button className="btn secondary" onClick={() => { setConfirm(null); setError(''); }} disabled={!!busy}>Cancel</button><button className="btn primary" onClick={runConfirm} disabled={!!busy}>{busy ? 'Working…' : confirm.action}</button></div></div></div>}
  </>;
}
