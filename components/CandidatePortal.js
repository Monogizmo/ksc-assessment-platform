'use client';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Link2Off, TriangleAlert } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import { fmtLimit } from '../lib/files';
import '../app/candidate.css';

const supabase = createClient();
const dateTh = v => new Date(v).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeTh = v => new Date(v).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Frame({ children }) {
  return (
    <div className="cd-page">
      <header className="cd-top"><div className="cd-brand"><span className="cd-mark" aria-hidden>A</span><div><b>Assessment Center</b><small>แบบประเมินของฉัน</small></div></div></header>
      <main className="cd-main">{children}</main>
      <footer className="cd-foot">หากมีปัญหาในการเข้าใช้งาน กรุณาติดต่อเจ้าหน้าที่ HR ที่ส่งลิงก์ให้คุณ</footer>
    </div>
  );
}
const Notice = ({ icon: Icon, tone, title, children }) => <div className={`cd-notice ${tone || ''}`}><Icon size={30} aria-hidden /><h1>{title}</h1><p>{children}</p></div>;

function daysLeft(expires) {
  const ms = new Date(expires).getTime() - Date.now();
  const d = Math.ceil(ms / 86400000);
  return d <= 1 ? 'เหลือไม่ถึง 1 วัน' : `เหลือ ${d} วัน`;
}

export default function CandidatePortal({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const { data: res, error: e } = await supabase.rpc('portal_get', { p_token: token });
    if (e) { setError('เชื่อมต่อไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); return; }
    setData(res);
  }, [token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const f = () => load(); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, [load]);

  if (error) return <Frame><Notice icon={TriangleAlert} tone="warn" title="เชื่อมต่อไม่สำเร็จ">{error}<br /><button className="cd-btn primary" style={{ marginTop: 16 }} onClick={load}>ลองใหม่</button></Notice></Frame>;
  if (!data) return <Frame><div className="cd-loading" role="status">กำลังโหลด…</div></Frame>;
  if (data.state === 'INVALID') return <Frame><Notice icon={Link2Off} tone="warn" title="ไม่พบลิงก์นี้">ลิงก์อาจไม่ครบหรือถูกเปลี่ยนใหม่แล้ว กรุณาใช้ลิงก์ล่าสุดที่ HR ส่งให้ หรือติดต่อ HR เพื่อขอลิงก์ใหม่</Notice></Frame>;
  if (data.state === 'CLOSED') return <Frame><Notice icon={Link2Off} tone="warn" title="สิทธิ์การเข้าถึงถูกปิดแล้ว">กรุณาติดต่อ HR หากคิดว่าเกิดความผิดพลาด</Notice></Frame>;

  const items = data.items || [];
  const open = items.filter(i => ['ASSIGNED', 'IN_PROGRESS'].includes(i.state));
  return (
    <Frame>
      <div className="cd-portal-head">
        <p style={{ margin: 0 }}>สวัสดี</p>
        <h1>{data.candidate_name}</h1>
        <p>{open.length > 0 ? `คุณมีแบบประเมินที่ต้องทำ ${open.length} รายการ` : items.length ? 'ขณะนี้ไม่มีแบบประเมินที่ต้องทำ' : 'ยังไม่มีแบบประเมินที่ได้รับสิทธิ์'}</p>
      </div>
      <ul className="cd-tests">
        {items.map(i => {
          const active = ['ASSIGNED', 'IN_PROGRESS'].includes(i.state);
          const href = `/c/${token}/${i.assignment_id}`;
          return (
            <li key={i.assignment_id} className={`cd-testcard ${active ? '' : 'dim'}`}>
              <div className="cd-row">
                <h2>{i.test_name}</h2>
                {i.state === 'SUBMITTED' && <span className="cd-chip ok"><CheckCircle2 size={14} /> ส่งแล้ว</span>}
                {i.state === 'IN_PROGRESS' && <span className="cd-chip run"><Clock3 size={14} /> กำลังทำ</span>}
                {i.state === 'ASSIGNED' && <span className="cd-chip">ยังไม่เริ่ม</span>}
                {i.state === 'EXPIRED' && <span className="cd-chip bad">หมดอายุ</span>}
              </div>
              {i.description && <p>{i.description}</p>}
              <div className="cd-chips">{i.kind === 'FILE' ? <span className="cd-chip">ดาวน์โหลดโจทย์ + อัปโหลดงาน</span> : <span className="cd-chip">{i.item_count} ชุดคำถาม</span>}<span className="cd-chip">เวลา {i.kind === 'FILE' ? fmtLimit(i.time_limit_minutes) : `${i.time_limit_minutes} นาที`}</span><span className="cd-chip">ทำได้ครั้งเดียว</span></div>
              {i.state === 'ASSIGNED' && <div className="cd-valid">ใช้ได้ถึง <b>{dateTh(i.expires_at)}</b> ({daysLeft(i.expires_at)})</div>}
              {i.state === 'IN_PROGRESS' && <div className="cd-valid">ต้องส่งก่อน <b>{dateTimeTh(i.deadline_at)}</b> ระบบจับเวลาไปแล้ว กดทำต่อได้ทันที</div>}
              {i.state === 'SUBMITTED' && <div className="cd-valid">ส่งเมื่อ {dateTimeTh(i.submitted_at)}</div>}
              {i.state === 'EXPIRED' && <div className="cd-valid">หมดอายุเมื่อ {dateTh(i.expires_at)} หากยังต้องการทำ กรุณาติดต่อ HR</div>}
              {active && <div><a className="cd-btn primary" href={href}>{i.state === 'IN_PROGRESS' ? 'ทำต่อ' : 'ดูรายละเอียดและเริ่มทำ'}</a></div>}
            </li>
          );
        })}
      </ul>
      <p className="cd-fineprint" style={{ marginTop: 18 }}>เก็บลิงก์หน้านี้ไว้ เมื่อ HR เพิ่มแบบประเมินใหม่ จะขึ้นในหน้านี้โดยอัตโนมัติ ไม่ต้องรอลิงก์ใหม่ อย่าส่งต่อลิงก์ให้ผู้อื่น</p>
    </Frame>
  );
}
