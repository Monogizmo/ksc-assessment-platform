'use client';
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, FileUp, Library, Paperclip, Save, Trash2, TriangleAlert } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { fmtBytes, fmtLimit } from '../lib/files';
import '../app/v10-extras.css';

const supabase = createClient();
const MATERIAL_BUCKET = 'assessment-tests';
const missing = e => e && (['42P01', 'PGRST205', 'PGRST202'].includes(e.code) || /does not exist|Could not find/i.test(e.message || ''));

/** HR: choose which Test-library tests candidates can take as "download task, upload work", and set them up. */
export default function FileTestsAdmin({ toast = () => {}, onChanged = () => {} }) {
  const [tests, setTests] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState('');
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('file_tests_admin');
    if (e) { if (missing(e)) setHidden(true); else setError(e.message); setTests([]); return; }
    setTests(data || []);
    setDrafts(d => {
      const next = { ...d };
      for (const t of data || []) if (!next[t.test_id]) next[t.test_id] = { enabled: t.enabled, minutes: t.time_limit_minutes, maxFiles: t.max_files, instructions: t.instructions || '' };
      return next;
    });
  }, []);
  useEffect(() => { load(); }, [load]);

  const setDraft = (id, patch) => setDrafts(d => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async t => {
    const d = drafts[t.test_id]; setBusy(`save-${t.test_id}`); setError('');
    const { error: e } = await supabase.rpc('save_file_test_settings', {
      p_test_id: t.test_id, p_enabled: !!d.enabled, p_time_limit_minutes: Number(d.minutes), p_instructions: d.instructions, p_max_files: Number(d.maxFiles) });
    setBusy('');
    if (e) { setError(e.message); return; }
    toast('บันทึกการตั้งค่าแล้ว'); await load(); onChanged();
  };

  const addUpload = async (t, file) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { setError('ไฟล์ใหญ่เกิน 50 MB'); return; }
    setBusy(`mat-${t.test_id}`); setError('');
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `candidate-materials/${t.test_id}/${crypto.randomUUID()}-${safe}`;
    const up = await supabase.storage.from(MATERIAL_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (up.error) { setBusy(''); setError(up.error.message); return; }
    const { error: e } = await supabase.rpc('add_test_material', { p_test_id: t.test_id, p_file_name: file.name, p_storage_path: path, p_mime_type: file.type || null, p_file_size: file.size });
    if (e) { await supabase.storage.from(MATERIAL_BUCKET).remove([path]); setBusy(''); setError(e.message); return; }
    setBusy(''); toast('เพิ่มไฟล์โจทย์แล้ว'); load();
  };
  const addLibraryFile = async t => {
    const f = t.library_file; setBusy(`mat-${t.test_id}`); setError('');
    const { error: e } = await supabase.rpc('add_test_material', { p_test_id: t.test_id, p_file_name: f.name || 'task-file', p_storage_path: f.path, p_mime_type: f.mime || null, p_file_size: f.size || null });
    setBusy('');
    if (e) { setError(e.message); return; }
    toast('เพิ่มไฟล์จากคลังแล้ว'); load();
  };
  const removeMaterial = async m => {
    setBusy(`rm-${m.id}`); setError('');
    const { error: e } = await supabase.rpc('remove_test_material', { p_material_id: m.id });
    setBusy('');
    if (e) { setError(e.message); return; }
    load();
  };

  if (hidden) return null;
  if (!tests) return <div className="card ft-card"><p className="ft-muted">กำลังโหลดเทสแบบไฟล์…</p></div>;

  return (
    <section className="card ft-card" aria-labelledby="ft-title">
      <div className="ft-head">
        <div><div className="eyebrow">DOWNLOAD / UPLOAD TESTS</div><h2 id="ft-title">เทสแบบไฟล์ (ผู้สมัครดาวน์โหลดโจทย์ แล้วอัปโหลดงาน)</h2>
          <p className="ft-muted">เลือกเทสจาก Test library ที่ Active แล้วเปิดให้ผู้สมัครทำผ่านลิงก์ของตัวเอง ตั้งเวลา คำอธิบาย และไฟล์โจทย์ได้ที่นี่ เปิดใช้แล้วจะขึ้นในรายการ Tests ของ Grant test access</p></div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {tests.length === 0 && <div className="ft-empty"><Library size={18} /> ยังไม่มีเทสที่ Active ใน Test library เพิ่มเทสที่เมนู Test library แล้วกด Activate Current Version ก่อน</div>}
      <ul className="ft-list">
        {tests.map(t => {
          const d = drafts[t.test_id] || {}; const isOpen = open === t.test_id;
          const dirty = d.enabled !== t.enabled || Number(d.minutes) !== t.time_limit_minutes || Number(d.maxFiles) !== t.max_files || (d.instructions || '') !== (t.instructions || '');
          const usedLib = t.library_file && t.materials.some(m => m.storage_path === t.library_file.path);
          return (
            <li key={t.test_id} className={`ft-item ${t.enabled ? 'on' : ''}`}>
              <button className="ft-row" onClick={() => setOpen(isOpen ? '' : t.test_id)} aria-expanded={isOpen}>
                <span><b>{t.name}</b><small>{t.code}{t.category ? ` • ${t.category}` : ''}{t.has_upload_component ? ' • มีส่วนอัปโหลดไฟล์' : ''}</small></span>
                <span className={`ft-badge ${t.enabled ? 'on' : ''}`}>{t.enabled ? `เปิดให้ผู้สมัคร • ${fmtLimit(t.time_limit_minutes)} • ไฟล์โจทย์ ${t.materials.length}` : 'ปิดอยู่'}</span>
                <ChevronDown size={16} className={isOpen ? 'flip' : ''} aria-hidden />
              </button>
              {isOpen && (
                <div className="ft-body">
                  <label className="ft-check"><input type="checkbox" checked={!!d.enabled} onChange={e => setDraft(t.test_id, { enabled: e.target.checked })} /> เปิดให้มอบสิทธิ์เทสนี้แก่ผู้สมัคร</label>
                  <div className="ft-grid">
                    <label>เวลาทำ (นาที) *<input type="number" min="5" max="10080" value={d.minutes ?? ''} onChange={e => setDraft(t.test_id, { minutes: e.target.value })} /><small>= {fmtLimit(d.minutes)} นับจากตอนผู้สมัครกดเริ่ม (สูงสุด 7 วัน)</small></label>
                    <label>ส่งไฟล์ได้สูงสุด (ไฟล์)<input type="number" min="1" max="10" value={d.maxFiles ?? ''} onChange={e => setDraft(t.test_id, { maxFiles: e.target.value })} /><small>ไฟล์ละไม่เกิน 25 MB</small></label>
                  </div>
                  <label className="ft-full">โจทย์ / คำแนะนำที่ผู้สมัครเห็น<textarea rows={6} maxLength={4000} value={d.instructions || ''} onChange={e => setDraft(t.test_id, { instructions: e.target.value })} placeholder="เช่น วิเคราะห์ข้อมูลในไฟล์ที่แนบ สรุปข้อค้นพบสำคัญ 3 ข้อ และส่งเป็น Excel + สไลด์สรุป 1 หน้า" /></label>
                  <div className="ft-actions"><button className="btn primary" onClick={() => save(t)} disabled={!!busy || !dirty}><Save size={14} /> {busy === `save-${t.test_id}` ? 'Saving…' : 'บันทึกการตั้งค่า'}</button></div>

                  <h3>ไฟล์โจทย์ที่ผู้สมัครดาวน์โหลด ({t.materials.length}/10)</h3>
                  <p className="ft-muted">ผู้สมัครดาวน์โหลดได้หลังกดเริ่มทำเท่านั้น (ชื่อไฟล์ที่เห็นคือชื่อด้านล่าง)</p>
                  <ul className="ft-mats">
                    {t.materials.length === 0 && <li className="ft-muted">ยังไม่มีไฟล์โจทย์ (ไม่บังคับ ถ้าโจทย์อยู่ในคำแนะนำด้านบนทั้งหมด)</li>}
                    {t.materials.map(m => <li key={m.id}><Paperclip size={14} /><span>{m.file_name}{m.file_size != null && <small> {fmtBytes(m.file_size)}</small>}</span>
                      <button className="btn secondary small" onClick={() => removeMaterial(m)} disabled={!!busy}><Trash2 size={13} /> เอาออก</button></li>)}
                  </ul>
                  <div className="ft-actions">
                    <label className={`btn secondary small ft-upload ${busy ? 'disabled' : ''}`}><FileUp size={13} /> {busy === `mat-${t.test_id}` ? 'กำลังอัปโหลด…' : 'อัปโหลดไฟล์โจทย์'}
                      <input type="file" hidden disabled={!!busy} onChange={e => { addUpload(t, e.target.files?.[0]); e.target.value = ''; }} /></label>
                    {t.library_file && !usedLib && <button className="btn secondary small" onClick={() => addLibraryFile(t)} disabled={!!busy}><Library size={13} /> ใช้ไฟล์จากคลัง ({t.library_file.name})</button>}
                  </div>
                  {t.enabled && t.materials.length === 0 && !(d.instructions || '').trim() && <p className="ft-warn"><TriangleAlert size={14} /> ยังไม่มีทั้งโจทย์และไฟล์ ผู้สมัครจะไม่รู้ว่าต้องทำอะไร</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
