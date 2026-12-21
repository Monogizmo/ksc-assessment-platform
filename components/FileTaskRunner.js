'use client';
import { useRef, useState } from 'react';
import { Download, FileUp, Loader2, Paperclip, Send, Trash2, TriangleAlert } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { SUBMISSION_BUCKET, fileErrorText, fileExt, fmtBytes } from '../lib/files';

const supabase = createClient();

/**
 * The working screen of a download / upload test (kind FILE).
 * Props: data (state from the database), portalToken, assignmentId,
 *        onState(res) to hand back a fresh state, onSubmit() to submit, submitting, disabled (time is over).
 */
export default function FileTaskRunner({ data, portalToken, assignmentId, onState, onSubmit, submitting, disabled }) {
  const t = data.test || {};
  const files = data.files || [];
  const materials = data.materials || [];
  const [uploads, setUploads] = useState([]);          // [{key, name, status: 'uploading' | 'error', message}]
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const inputRef = useRef(null);
  const uploading = uploads.some(u => u.status === 'uploading');
  const allowed = t.allowed_extensions || [];
  const maxFiles = t.max_files || 5;
  const maxMb = t.max_file_mb || 25;

  const invoke = async body => {
    const { data: res, error } = await supabase.functions.invoke('candidate-files', { body: { token: portalToken, assignment_id: assignmentId, ...body } });
    if (error) return { ok: false, code: 'SERVER_ERROR' };
    return res || { ok: false, code: 'SERVER_ERROR' };
  };
  const refresh = async () => {
    const { data: res } = await supabase.rpc('portal_get_assignment', { p_token: portalToken, p_assignment_id: assignmentId });
    if (res?.state) onState(res);
  };
  const setUpload = (key, patch) => setUploads(list => list.map(u => (u.key === key ? { ...u, ...patch } : u)));
  const dropUpload = key => setUploads(list => list.filter(u => u.key !== key));

  const uploadOne = async (file, slotsLeft) => {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const fail = message => setUploads(list => [...list.filter(u => u.key !== key), { key, name: file.name, status: 'error', message }]);
    if (!allowed.includes(fileExt(file.name))) return fail('ไม่รองรับไฟล์ชนิดนี้');
    if (file.size === 0) return fail('ไฟล์ว่างเปล่า');
    if (file.size > maxMb * 1024 * 1024) return fail(`ไฟล์ใหญ่เกิน ${maxMb} MB`);
    if (slotsLeft <= 0) return fail('ส่งไฟล์ครบจำนวนสูงสุดแล้ว');
    setUploads(list => [...list, { key, name: file.name, status: 'uploading' }]);
    const prep = await invoke({ action: 'prepare_upload', file_name: file.name, size: file.size });
    if (!prep.ok) { setUpload(key, { status: 'error', message: fileErrorText(prep.code) }); return; }
    const { error: upErr } = await supabase.storage.from(SUBMISSION_BUCKET).uploadToSignedUrl(prep.path, prep.upload_token, file, { contentType: file.type || undefined });
    if (upErr) { setUpload(key, { status: 'error', message: 'อัปโหลดไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่' }); await invoke({ action: 'remove_file', file_id: prep.file_id }); return; }
    const { data: res, error } = await supabase.rpc('portal_confirm_upload', { p_token: portalToken, p_assignment_id: assignmentId, p_file_id: prep.file_id });
    if (error || !res?.ok) { setUpload(key, { status: 'error', message: fileErrorText(res?.code) }); return; }
    onState(res); dropUpload(key);
  };

  const onPick = async event => {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    setNotice('');
    let slots = maxFiles - files.length - uploads.filter(u => u.status === 'uploading').length;
    for (const f of picked) { await uploadOne(f, slots); slots -= 1; }
  };

  const remove = async f => {
    setBusyId(f.id); setNotice('');
    const res = await invoke({ action: 'remove_file', file_id: f.id });
    setBusyId('');
    if (!res.ok) setNotice(fileErrorText(res.code));
    await refresh();
  };

  const download = async m => {
    setBusyId(m.id); setNotice('');
    const res = await invoke({ action: 'material_url', material_id: m.id });
    setBusyId('');
    if (!res.ok || !res.url) { setNotice(fileErrorText(res.code)); return; }
    const a = document.createElement('a'); a.href = res.url; a.rel = 'noreferrer'; document.body.appendChild(a); a.click(); a.remove();
  };

  return (
    <div className="cd-file">
      {(t.instructions || '').trim() && (
        <section className="cd-card"><h2>โจทย์และคำแนะนำ</h2><div className="cd-instr">{t.instructions.split('\n').map((l, i) => <p key={i}>{l}</p>)}</div></section>
      )}

      <section className="cd-card">
        <h2>1. ดาวน์โหลดไฟล์โจทย์</h2>
        {materials.length === 0
          ? <p className="cd-hint" style={{ marginTop: 0 }}>เทสนี้ไม่มีไฟล์แนบ ทำตามโจทย์ด้านบนได้เลย</p>
          : <ul className="cd-filelist">{materials.map(m => (
              <li key={m.id}><Paperclip size={16} aria-hidden /><span className="cd-fname">{m.file_name}{m.file_size != null && <small>{fmtBytes(m.file_size)}</small>}</span>
                <button className="cd-btn small" onClick={() => download(m)} disabled={busyId === m.id}>{busyId === m.id ? <Loader2 size={15} className="cd-spin" /> : <Download size={15} />} ดาวน์โหลด</button></li>
            ))}</ul>}
      </section>

      <section className="cd-card">
        <h2>2. อัปโหลดไฟล์งานของคุณ</h2>
        <p className="cd-hint" style={{ marginTop: 0 }}>ส่งได้สูงสุด {maxFiles} ไฟล์ ไฟล์ละไม่เกิน {maxMb} MB รองรับ {allowed.join(', ')} หากต้องการแก้ไฟล์ ให้ลบไฟล์เดิมแล้วอัปโหลดใหม่ ทำได้จนกว่าจะกดส่งงาน</p>
        <input ref={inputRef} type="file" multiple hidden onChange={onPick} accept={allowed.map(e => `.${e}`).join(',')} />
        <button className="cd-btn primary" onClick={() => inputRef.current?.click()} disabled={disabled || submitting || files.length + uploads.filter(u => u.status === 'uploading').length >= maxFiles}>
          <FileUp size={17} /> เลือกไฟล์เพื่ออัปโหลด</button>
        {notice && <p className="cd-error" role="alert">{notice}</p>}
        <ul className="cd-filelist" aria-live="polite">
          {files.map(f => (
            <li key={f.id}><Paperclip size={16} aria-hidden /><span className="cd-fname">{f.file_name}<small>{fmtBytes(f.file_size)} • อัปโหลดแล้ว</small></span>
              <button className="cd-btn small ghost" onClick={() => remove(f)} disabled={busyId === f.id || submitting || disabled} aria-label={`ลบ ${f.file_name}`}>{busyId === f.id ? <Loader2 size={15} className="cd-spin" /> : <Trash2 size={15} />} ลบ</button></li>
          ))}
          {uploads.map(u => (
            <li key={u.key} className={u.status === 'error' ? 'bad' : ''}>
              {u.status === 'uploading' ? <Loader2 size={16} className="cd-spin" aria-hidden /> : <TriangleAlert size={16} aria-hidden />}
              <span className="cd-fname">{u.name}<small>{u.status === 'uploading' ? 'กำลังอัปโหลด…' : u.message}</small></span>
              {u.status === 'error' && <button className="cd-btn small ghost" onClick={() => dropUpload(u.key)}>ปิด</button>}
            </li>
          ))}
          {files.length === 0 && uploads.length === 0 && <li className="empty">ยังไม่มีไฟล์ที่อัปโหลด</li>}
        </ul>
      </section>

      <section className="cd-card">
        <h2>3. ส่งงาน</h2>
        <p className="cd-hint" style={{ marginTop: 0 }}>กดส่งเมื่อพร้อม หลังส่งแล้วแก้ไขหรืออัปโหลดเพิ่มไม่ได้ หากหมดเวลา ระบบจะส่งไฟล์ที่อัปโหลดไว้ให้อัตโนมัติ</p>
        <button className="cd-btn primary large" onClick={() => setConfirmOpen(true)} disabled={disabled || submitting || uploading}><Send size={17} /> {uploading ? 'รอให้อัปโหลดเสร็จก่อน' : 'ส่งงาน'}</button>
      </section>

      {confirmOpen && (
        <div className="cd-modal" role="dialog" aria-modal="true" aria-labelledby="cd-fconfirm">
          <div className="cd-modal-card">
            <Send size={26} aria-hidden />
            <h2 id="cd-fconfirm">{files.length === 0 ? 'ยังไม่ได้อัปโหลดไฟล์' : `ส่งงาน ${files.length} ไฟล์?`}</h2>
            <p>{files.length === 0 ? 'ถ้าส่งตอนนี้ HR จะไม่เห็นไฟล์งานของคุณ และส่งซ้ำไม่ได้ ต้องการส่งเลยหรือกลับไปอัปโหลดก่อน' : 'หลังส่งแล้วแก้ไขหรือเพิ่มไฟล์ไม่ได้'}</p>
            <div className="cd-modal-actions">
              <button className="cd-btn ghost" onClick={() => setConfirmOpen(false)}>กลับไปแก้ไข</button>
              <button className="cd-btn primary" onClick={() => { setConfirmOpen(false); onSubmit(); }} disabled={submitting}>{submitting ? 'กำลังส่ง…' : 'ส่งงาน'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
