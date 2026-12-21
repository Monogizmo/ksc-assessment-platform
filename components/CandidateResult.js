'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Copy, Download, Minus, Paperclip, Plus, Printer, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { DIMS, DIM_INFO, DISC_CAUTION, fmtDateTime, fmtDuration } from '../lib/disc';
import '../app/v6-extras.css';
import { SUBMISSION_BUCKET, fmtBytes, fmtLimit } from '../lib/files';
import '../app/v8-extras.css';
import '../app/v10-extras.css';

const supabase = createClient();

function summaryText(d) {
  if (d.test.kind === 'FILE') {
    return [
      `ผลงานเทส: ${d.test.name}`,
      `ผู้สมัคร: ${d.assignment.candidate_name}${d.assignment.position_name ? ` (ตำแหน่ง ${d.assignment.position_name})` : ''}`,
      `ส่งเมื่อ: ${fmtDateTime(d.assignment.submitted_at)}${d.assignment.late ? ' (ส่งหลังหมดเวลา)' : ''} จำนวนไฟล์ ${(d.files || []).length}`,
      `เปิดดูไฟล์งาน: ${typeof window !== 'undefined' ? window.location.href : ''}`,
    ].join('\n');
  }
  const s = d.scores || {};
  const info = k => `${k} ${DIM_INFO[k].th}`;
  return [
    `ผลแบบประเมิน: ${d.test.name}`,
    `ผู้สมัคร: ${d.assignment.candidate_name}${d.assignment.position_name ? ` (ตำแหน่ง ${d.assignment.position_name})` : ''}`,
    `ส่งเมื่อ: ${fmtDateTime(d.assignment.submitted_at)} ใช้เวลา ${fmtDuration(d.assignment.time_taken_seconds)}${d.assignment.late ? ' (ส่งหลังหมดเวลา)' : ''}`,
    s.primary ? `สไตล์เด่น: ${info(s.primary)} / รอง: ${info(s.secondary)}` : '',
    s.net ? `คะแนนสุทธิ (มากที่สุด − น้อยที่สุด): ${DIMS.map(k => `${k} ${s.net[k] > 0 ? '+' : ''}${s.net[k]}`).join(', ')}` : '',
    `ดูรายละเอียดและคำตอบ: ${typeof window !== 'undefined' ? window.location.href : ''}`,
  ].filter(Boolean).join('\n');
}

export default function CandidateResult({ id }) {
  const [d, setD] = useState(null);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [lms, setLms] = useState([]);
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [showAnswers, setShowAnswers] = useState(false);
  const [opening, setOpening] = useState('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('get_candidate_result', { p_assignment_id: id });
    if (e) { setError(e.message); setState('error'); return; }
    if (!data) { setState('denied'); return; }
    setD(data); setState('ok');
    if (data.can_manage) {
      const r = await supabase.rpc('hr_list_line_managers');
      if (!r.error) setLms((r.data || []).filter(u => u.status === 'ACTIVE'));
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const sharedIds = useMemo(() => new Set((d?.shares || []).map(s => s.user_id)), [d]);
  const share = async () => {
    if (!pick) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('share_candidate_result', { p_assignment_id: id, p_user_id: pick, p_note: note });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setPick(''); setNote(''); load();
  };
  const unshare = async userId => {
    setBusy(true);
    const { error: e } = await supabase.rpc('unshare_candidate_result', { p_assignment_id: id, p_user_id: userId });
    setBusy(false);
    if (e) setError(e.message); else load();
  };
  const openFile = async f => {
    setOpening(f.id); setError('');
    const { data: signed, error: e } = await supabase.storage.from(SUBMISSION_BUCKET).createSignedUrl(f.path, 120, { download: f.file_name });
    setOpening('');
    if (e || !signed) { setError('เปิดไฟล์ไม่สำเร็จ ' + (e?.message || '')); return; }
    const a = document.createElement('a'); a.href = signed.signedUrl; a.rel = 'noreferrer'; document.body.appendChild(a); a.click(); a.remove();
  };
  const copy = async (kind, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(kind); setTimeout(() => setCopied(''), 1800); } catch { setError('คัดลอกไม่สำเร็จ ลองเลือกข้อความแล้วคัดลอกเอง'); }
  };

  if (state === 'loading') return <div className="rs-page"><p className="rs-muted">กำลังโหลดผล…</p></div>;
  if (state === 'error') return <div className="rs-page"><div className="rs-card"><b>โหลดผลไม่สำเร็จ</b><p className="rs-muted">{error}</p>{/function|schema/i.test(error) && <p className="rs-muted">ตรวจสอบว่ารัน migration v8 แล้ว</p>}</div></div>;
  if (state === 'denied') return <div className="rs-page"><div className="rs-card"><ShieldAlert size={22} /><b> ไม่พบผลนี้ หรือคุณไม่มีสิทธิ์ดู</b><p className="rs-muted">Line Manager จะเห็นเฉพาะผลที่ HR แชร์ให้ ติดต่อ HR หากต้องการดูผลนี้</p><Link href="/">กลับหน้าหลัก</Link></div></div>;

  const a = d.assignment, s = d.scores;
  const itemsById = Object.fromEntries((d.items || []).map(i => [i.id, i]));
  const submitted = a.status === 'SUBMITTED';
  const isFile = d.test.kind === 'FILE';

  return (
    <div className="rs-page">
      <div className="rs-head no-print">
        <Link href={d.can_manage ? '/workspace' : '/manager'} className="rs-back"><ArrowLeft size={15} /> กลับ</Link>
        <div className="rs-actions">
          {submitted && <button className="btn secondary small" onClick={() => copy('sum', summaryText(d))}>{copied === 'sum' ? <><Check size={14} /> คัดลอกแล้ว</> : <><Copy size={14} /> คัดลอกสรุป</>}</button>}
          {submitted && <button className="btn secondary small" onClick={() => window.print()}><Printer size={14} /> พิมพ์ / บันทึก PDF</button>}
        </div>
      </div>

      <section className="rs-card rs-id">
        <div>
          <div className="rs-eyebrow">{d.test.name}</div>
          <h1>{a.candidate_name}</h1>
          <p className="rs-muted">{[a.position_name && `ตำแหน่ง ${a.position_name}`, a.candidate_email].filter(Boolean).join(' • ') || 'ไม่ได้ระบุตำแหน่ง'}</p>
        </div>
        <dl className="rs-meta">
          <div><dt>สถานะ</dt><dd>{submitted ? 'ส่งแล้ว' : a.status === 'IN_PROGRESS' ? 'กำลังทำ' : a.status === 'REVOKED' ? 'ยกเลิกลิงก์' : 'ยังไม่เริ่ม'}</dd></div>
          <div><dt>ส่งเมื่อ</dt><dd>{fmtDateTime(a.submitted_at)}</dd></div>
          <div><dt>ใช้เวลา</dt><dd>{fmtDuration(a.time_taken_seconds)} <small>(จำกัด {isFile ? fmtLimit(d.test.time_limit_minutes) : `${d.test.time_limit_minutes} นาที`})</small></dd></div>
          {a.late && <div><dt>หมายเหตุ</dt><dd className="rs-warn">{isFile ? 'ส่งหลังหมดเวลา หรือระบบส่งให้เมื่อหมดเวลา ไฟล์ที่เห็นคือไฟล์ที่อัปโหลดไว้แล้ว' : 'ส่งหลังหมดเวลา นับเฉพาะคำตอบที่บันทึกทันเวลา'}</dd></div>}
        </dl>
      </section>

      {!submitted && <section className="rs-card"><p>ผู้สมัครยังไม่ส่งคำตอบ จึงยังไม่มีผลคะแนน</p></section>}

      {submitted && isFile && (
        <section className="rs-card">
          <h2>ไฟล์งานที่ผู้สมัครส่ง ({(d.files || []).length} ไฟล์)</h2>
          {error && <p className="rs-warn" role="alert">{error}</p>}
          <ul className="rs-files">
            {(d.files || []).length === 0 && <li className="rs-muted">ผู้สมัครส่งงานโดยไม่มีไฟล์แนบ</li>}
            {(d.files || []).map(f => (
              <li key={f.id}><Paperclip size={15} aria-hidden /><span>{f.file_name}<small>{fmtBytes(f.file_size)} • อัปโหลด {fmtDateTime(f.uploaded_at)}</small></span>
                <button className="btn secondary small no-print" onClick={() => openFile(f)} disabled={opening === f.id}><Download size={13} /> {opening === f.id ? 'กำลังเปิด…' : 'ดาวน์โหลด'}</button></li>
            ))}
          </ul>
          <p className="rs-caution"><ShieldAlert size={15} /> ไฟล์มาจากผู้สมัครโดยตรง ระบบไม่ได้สแกนไวรัส ควรเปิดด้วยเครื่องที่มีโปรแกรมป้องกันไวรัส และระวังไฟล์ ZIP, Excel ที่มี Macro (.xlsm) หรือลิงก์ในเอกสาร</p>
        </section>
      )}

      {submitted && !isFile && s && (
        <>
          <section className="rs-card">
            <h2>ผลโดยสรุป</h2>
            <div className="rs-primary">
              {[s.primary, s.secondary].map((k, n) => (
                <div key={k} className="rs-style" style={{ '--c': DIM_INFO[k].color, '--bg': DIM_INFO[k].soft }}>
                  <span className="rs-letter">{k}</span>
                  <div><small>{n === 0 ? 'สไตล์เด่น' : 'สไตล์รอง'}</small><b>{DIM_INFO[k].name}</b><span>{DIM_INFO[k].th}</span></div>
                </div>
              ))}
            </div>
            {s.answered < s.total && <p className="rs-warn">ตอบครบ {s.answered} จาก {s.total} ชุด ผลจึงอาจคลาดเคลื่อน</p>}
            <div className="rs-bars" role="table" aria-label="คะแนนสุทธิแต่ละสไตล์">
              {DIMS.map(k => {
                const n = s.net[k], max = s.total || 24, pct = Math.min(50, (Math.abs(n) / max) * 50);
                return (
                  <div key={k} className="rs-barrow" role="row">
                    <div className="rs-barlabel" role="cell"><b style={{ color: DIM_INFO[k].color }}>{k}</b> {DIM_INFO[k].th}</div>
                    <div className="rs-track" role="cell" aria-label={`สุทธิ ${n}`}>
                      <i className="rs-zero" />
                      <i className="rs-fill" style={{ background: DIM_INFO[k].color, width: `${pct}%`, ...(n >= 0 ? { left: '50%' } : { right: '50%' }) }} />
                    </div>
                    <div className="rs-nums" role="cell"><b>{n > 0 ? '+' : ''}{n}</b><small>มากที่สุด {s.most[k]} • น้อยที่สุด {s.least[k]}</small></div>
                  </div>
                );
              })}
            </div>
            <p className="rs-muted rs-note">คะแนนสุทธิ = จำนวนครั้งที่เลือก “ตรงที่สุด” − จำนวนครั้งที่เลือก “ตรงน้อยที่สุด” (ช่วง −{s.total} ถึง +{s.total})</p>
          </section>

          <section className="rs-card">
            <h2>ความหมายของสไตล์เด่น</h2>
            {[s.primary, s.secondary].map(k => (
              <div key={k} className="rs-desc" style={{ '--c': DIM_INFO[k].color }}>
                <b>{k} · {DIM_INFO[k].name} ({DIM_INFO[k].th})</b>
                <p>{DIM_INFO[k].summary}</p>
                <p><strong>จุดแข็ง:</strong> {DIM_INFO[k].strengths}</p>
                <p><strong>ข้อสังเกต:</strong> {DIM_INFO[k].watch}</p>
              </div>
            ))}
            <p className="rs-caution"><ShieldAlert size={15} /> {DISC_CAUTION}</p>
          </section>

          <section className="rs-card">
            <div className="rs-sec-head">
              <h2>คำตอบที่ผู้สมัครเลือก</h2>
              <button className="btn secondary small no-print" onClick={() => setShowAnswers(v => !v)}>{showAnswers ? 'ซ่อน' : 'แสดงทั้ง 24 ชุด'}</button>
            </div>
            <div className={`rs-answers ${showAnswers ? 'open' : ''}`}>
              {(showAnswers ? d.items : []).map((it, n) => {
                const ans = d.answers?.[it.id] || {};
                return (
                  <div key={it.id} className="rs-aset">
                    <div className="rs-asettitle">ชุดที่ {n + 1}{!(ans.most && ans.least) && <em> (ไม่ได้ตอบ)</em>}</div>
                    {it.options.map(o => (
                      <div key={o.key} className={`rs-aopt ${ans.most === o.key ? 'm' : ''} ${ans.least === o.key ? 'l' : ''}`}>
                        <span className="rs-mark">{ans.most === o.key ? <><Plus size={12} /> ที่สุด</> : ans.least === o.key ? <><Minus size={12} /> น้อยที่สุด</> : ''}</span>
                        <span className="rs-text">{o.text}</span>
                        <span className="rs-chip" style={{ background: DIM_INFO[o.dim].soft, color: DIM_INFO[o.dim].color }}>{o.dim}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
              {!showAnswers && <p className="rs-muted">กด “แสดงทั้ง 24 ชุด” เพื่อดูข้อความที่ผู้สมัครเลือก “ตรงที่สุด” และ “ตรงน้อยที่สุด” พร้อมสไตล์ของแต่ละข้อ</p>}
            </div>
          </section>
        </>
      )}

      {d.can_manage && submitted && (
        <section className="rs-card no-print">
          <h2>ส่งต่อให้ Line Manager</h2>
          <p className="rs-muted">เลือก Line Manager ที่ต้องการให้ดูผลนี้ ผู้รับจะเห็นในหน้า Line Manager ของตัวเอง (ต้องล็อกอิน) หรือคัดลอกสรุปด้านบนไปส่งอีเมลเองได้</p>
          <div className="rs-share">
            <select value={pick} onChange={e => setPick(e.target.value)} aria-label="เลือก Line Manager">
              <option value="">เลือก Line Manager…</option>
              {lms.filter(u => !sharedIds.has(u.id)).map(u => <option key={u.id} value={u.id}>{u.display_name || u.email} ({u.email})</option>)}
            </select>
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="ข้อความถึงผู้รับ (ไม่บังคับ)" aria-label="ข้อความถึงผู้รับ" />
            <button className="btn primary" disabled={!pick || busy} onClick={share}><Send size={14} /> ส่งต่อ</button>
          </div>
          {error && <p className="rs-warn" role="alert">{error}</p>}
          <ul className="rs-shares">
            {(d.shares || []).length === 0 && <li className="rs-muted">ยังไม่ได้ส่งต่อให้ใคร</li>}
            {(d.shares || []).map(sh => (
              <li key={sh.user_id}><span><b>{sh.name}</b> <small>{sh.email} • {fmtDateTime(sh.shared_at)}</small>{sh.note && <em>“{sh.note}”</em>}</span>
                <button className="btn secondary small" disabled={busy} onClick={() => unshare(sh.user_id)}><Trash2 size={13} /> เลิกแชร์</button></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
