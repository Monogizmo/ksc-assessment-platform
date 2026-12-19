'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '../lib/supabase/client';
import { useAuthInfo } from './RoleContext';

export default function ManagerHome() {
  const { name } = useAuthInfo();
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error: e1 } = await supabase
          .from('tests')
          .select('id, test_code, name, description, test_category, status, current_version_id')
          .order('name');
        if (e1) throw e1;
        const rows = data || [];
        const versionIds = [...new Set(rows.map(r => r.current_version_id).filter(Boolean))];
        let comps = [];
        if (versionIds.length) {
          const { data: c, error: e2 } = await supabase
            .from('test_components')
            .select('test_version_id, duration_minutes, question_count, delivery_format, scoring_method')
            .in('test_version_id', versionIds);
          if (e2) throw e2;
          comps = c || [];
        }
        const byVersion = comps.reduce((m, c) => { (m[c.test_version_id] ||= []).push(c); return m; }, {});
        const merged = rows.map(r => {
          const cs = byVersion[r.current_version_id] || [];
          return {
            ...r,
            componentCount: cs.length,
            minutes: cs.reduce((s, c) => s + (Number(c.duration_minutes) || 0), 0),
            questions: cs.reduce((s, c) => s + (Number(c.question_count) || 0), 0),
            scoring: [...new Set(cs.map(c => c.scoring_method).filter(Boolean))].join(', '),
          };
        });
        if (!cancelled) setTests(merged);
      } catch (err) {
        if (!cancelled) setError(err?.message || 'โหลดข้อมูลไม่สำเร็จ');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const categories = useMemo(() => ['All', ...new Set(tests.map(t => t.test_category).filter(Boolean))], [tests]);
  const shown = useMemo(() => tests.filter(t =>
    (cat === 'All' || t.test_category === cat) &&
    `${t.name} ${t.test_code} ${t.description || ''}`.toLowerCase().includes(q.toLowerCase())), [tests, q, cat]);

  return (
    <div className="mgr-page">
      <div className="eyebrow">LINE MANAGER WORKSPACE</div>
      <h1>สวัสดี{name ? ` ${name}` : ''}</h1>
      <p className="mgr-sub">พื้นที่สำหรับ Line Manager: ดูคลังเทสเพื่อเลือกเทสที่เหมาะกับตำแหน่ง และประเมินผลผู้สมัคร</p>

      <div className="mgr-cards">
        <div className="mgr-card"><b>ใช้งานได้ตอนนี้</b><p>ดูคลังเทสและรายละเอียดเทส (ด้านล่าง)</p></div>
        <div className="mgr-card soon"><b>กำลังพัฒนา</b><p>ตำแหน่งที่ HR ผูกให้คุณ, เทสแนะนำ, ส่งใบขอเทส และประเมินผลอัตนัย</p></div>
        <div className="mgr-card"><b>ต้องการความช่วยเหลือ</b><p><Link href="/help">เปิดศูนย์ช่วยเหลือ</Link> หรือแจ้ง Admin</p></div>
      </div>

      <section className="mgr-explorer">
        <div className="mgr-explorer-head">
          <h2>Test explorer</h2>
          <div className="mgr-filters">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหาชื่อเทสหรือรหัส" aria-label="ค้นหาเทส" />
            <select value={cat} onChange={e => setCat(e.target.value)} aria-label="กรองตามหมวด">{categories.map(c => <option key={c} value={c}>{c === 'All' ? 'ทุกหมวด' : c}</option>)}</select>
          </div>
        </div>
        {loading && <div className="mgr-empty">กำลังโหลดคลังเทส…</div>}
        {error && !loading && <div className="mgr-error" role="alert">โหลดคลังเทสไม่สำเร็จ: {error}. ลองรีเฟรชหน้า หรือแจ้ง Admin</div>}
        {!loading && !error && shown.length === 0 && <div className="mgr-empty">{tests.length === 0 ? 'ยังไม่พบเทสที่คุณมีสิทธิ์ดู หากคาดว่าต้องมี ให้แจ้ง Admin ตรวจสิทธิ์การดูคลังเทสของบัญชีนี้' : 'ไม่พบเทสที่ตรงกับตัวกรอง'}</div>}
        <div className="mgr-list">
          {shown.map(t => (
            <article key={t.id} className="mgr-test">
              <div><span className="mgr-code">{t.test_code}</span><h3>{t.name}</h3>{t.description && <p>{t.description}</p>}</div>
              <div className="mgr-meta">
                {t.test_category && <span>{t.test_category}</span>}
                <span>{t.componentCount} องค์ประกอบ</span>
                {t.minutes > 0 && <span>{t.minutes} นาที</span>}
                {t.questions > 0 && <span>{t.questions} ข้อ</span>}
                {t.scoring && <span>{t.scoring}</span>}
                <span className={`mgr-status ${String(t.status || '').toLowerCase()}`}>{t.status}</span>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
