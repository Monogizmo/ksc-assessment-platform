'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AUDIENCES, ARTICLES, FAQ, STATUS_TEXT } from '../lib/help-content';

const norm = s => String(s || '').toLowerCase();

export default function HelpCenter({ defaultAudience = 'hr', homeHref = '/' }) {
  const [audience, setAudience] = useState(defaultAudience);
  const [q, setQ] = useState('');
  const query = norm(q).trim();

  const articles = useMemo(() => {
    if (!query) return (ARTICLES[audience] || []).map(a => ({ ...a, aud: audience }));
    return AUDIENCES.flatMap(au => (ARTICLES[au.id] || []).map(a => ({ ...a, aud: au.id })))
      .filter(a => norm([a.title, a.summary, ...a.steps, ...a.tips].join(' ')).includes(query));
  }, [audience, query]);

  const faq = useMemo(() => FAQ.filter(f => !query || norm(f.q + f.a).includes(query)), [query]);
  const audLabel = id => AUDIENCES.find(a => a.id === id)?.label;
  const current = AUDIENCES.find(a => a.id === audience);

  return (
    <div className="help-page">
      <header className="help-head">
        <Link href={homeHref} className="help-back">← กลับหน้าหลัก</Link>
        <div className="eyebrow">HELP CENTER</div>
        <h1>ศูนย์ช่วยเหลือ</h1>
        <p>คู่มือการใช้งานทุกฟังก์ชัน แยกตามบทบาท ป้ายสถานะบอกว่าฟังก์ชันไหนใช้งานได้จริงแล้วและอันไหนยังเป็นตัวอย่าง</p>
        <input className="help-search" value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหา เช่น รีเซ็ตรหัสผ่าน, เวอร์ชัน, ผู้สมัคร" aria-label="ค้นหาคู่มือ" />
      </header>

      {!query && (
        <div className="help-tabs" role="tablist">
          {AUDIENCES.map(a => (
            <button key={a.id} role="tab" aria-selected={audience === a.id} className={audience === a.id ? 'active' : ''} onClick={() => setAudience(a.id)}>{a.label}</button>
          ))}
        </div>
      )}
      {!query && current && <p className="help-blurb">{current.blurb}</p>}
      {query && <p className="help-blurb">ผลการค้นหา "{q}" ในทุกบทบาท</p>}

      <section className="help-list">
        {articles.map(a => (
          <details key={a.aud + a.id} className="help-item">
            <summary>
              <span className="help-title">{a.title}</span>
              <span className={`help-status ${a.status}`}>{STATUS_TEXT[a.status]}</span>
              {query && <span className="help-aud">{audLabel(a.aud)}</span>}
              <small>{a.summary}</small>
            </summary>
            <ol>{a.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            {a.tips.length > 0 && <ul className="help-tips">{a.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          </details>
        ))}
        {articles.length === 0 && <div className="help-empty">ไม่พบหัวข้อที่ตรงกับคำค้น</div>}
      </section>

      <h2 className="help-h2">คำถามที่พบบ่อย</h2>
      <section className="help-list">
        {faq.map(f => (
          <details key={f.q} className="help-item"><summary><span className="help-title">{f.q}</span></summary><p>{f.a}</p></details>
        ))}
        {faq.length === 0 && <div className="help-empty">ไม่พบคำถามที่ตรงกับคำค้น</div>}
      </section>

      <footer className="help-foot">ยังแก้ปัญหาไม่ได้ แจ้ง Admin ของระบบพร้อมแคปหน้าจอและบอกว่ากดอะไรก่อนเกิดปัญหา</footer>
    </div>
  );
}
