'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Check, Minus, Plus } from 'lucide-react';

// One set at a time: pick the statement that is MOST like you and the one that is LEAST like you.
export default function DiscRunner({ items, prompt, answers, onChange, onSubmit, submitting, disabled }) {
  const [index, setIndex] = useState(() => {
    const firstOpen = items.findIndex(i => !(answers[i.id]?.most && answers[i.id]?.least));
    return firstOpen === -1 ? 0 : firstOpen;
  });
  const topRef = useRef(null);
  const item = items[index];
  const done = id => !!(answers[id]?.most && answers[id]?.least);
  const answered = useMemo(() => items.filter(i => done(i.id)).length, [items, answers]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (kind, key) => {
    if (disabled) return;
    const cur = { most: null, least: null, ...(answers[item.id] || {}) };
    const other = kind === 'most' ? 'least' : 'most';
    const next = { ...cur };
    if (cur[kind] === key) next[kind] = null;
    else { next[kind] = key; if (cur[other] === key) next[other] = null; }
    onChange(item.id, next);
  };
  useEffect(() => { topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [index]);

  const go = n => setIndex(Math.max(0, Math.min(items.length - 1, n)));
  const cur = answers[item.id] || {};
  const last = index === items.length - 1;

  return (
    <div className="cd-runner" ref={topRef}>
      <div className="cd-progress" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={answered} aria-label="ความคืบหน้า">
        <i style={{ width: `${(answered / items.length) * 100}%` }} />
      </div>
      <div className="cd-progress-text"><b>ชุดที่ {index + 1}</b> จาก {items.length} <span>ตอบแล้ว {answered}</span></div>

      <section className="cd-card" aria-labelledby="cd-q">
        <h2 id="cd-q">{prompt || 'เลือกข้อความที่ตรงกับคุณมากที่สุด 1 ข้อ และน้อยที่สุด 1 ข้อ'}</h2>
        <ul className="cd-options">
          {item.options.map(o => {
            const isMost = cur.most === o.key, isLeast = cur.least === o.key;
            return (
              <li key={o.key} className={`cd-option ${isMost ? 'is-most' : ''} ${isLeast ? 'is-least' : ''}`}>
                <p>{o.text}</p>
                <div className="cd-toggles" role="group" aria-label={`ตัวเลือก: ${o.text}`}>
                  <button type="button" className="cd-tg most" aria-pressed={isMost} disabled={disabled} onClick={() => pick('most', o.key)}>
                    <Plus size={14} aria-hidden /> ตรงที่สุด
                  </button>
                  <button type="button" className="cd-tg least" aria-pressed={isLeast} disabled={disabled} onClick={() => pick('least', o.key)}>
                    <Minus size={14} aria-hidden /> ตรงน้อยที่สุด
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="cd-hint" aria-live="polite">
          {done(item.id) ? 'ตอบครบชุดนี้แล้ว' : !cur.most && !cur.least ? 'เลือกข้อที่ “ตรงที่สุด” และข้อที่ “ตรงน้อยที่สุด”' : !cur.most ? 'ยังไม่ได้เลือกข้อที่ “ตรงที่สุด”' : 'ยังไม่ได้เลือกข้อที่ “ตรงน้อยที่สุด”'}
        </p>
      </section>

      <nav className="cd-nav" aria-label="เลื่อนชุดคำถาม">
        <button type="button" className="cd-btn ghost" onClick={() => go(index - 1)} disabled={index === 0}><ChevronLeft size={16} /> ย้อนกลับ</button>
        {last
          ? <button type="button" className="cd-btn primary" onClick={onSubmit} disabled={submitting || disabled}><Check size={16} /> {submitting ? 'กำลังส่ง…' : 'ส่งคำตอบ'}</button>
          : <button type="button" className="cd-btn primary" onClick={() => go(index + 1)}>ถัดไป <ChevronRight size={16} /></button>}
      </nav>

      <div className="cd-dots" aria-label="ข้ามไปยังชุดคำถาม">
        {items.map((it, n) => (
          <button key={it.id} type="button" className={`cd-dot ${done(it.id) ? 'done' : ''} ${n === index ? 'current' : ''}`} onClick={() => go(n)} aria-label={`ชุดที่ ${n + 1}${done(it.id) ? ' ตอบแล้ว' : ' ยังไม่ได้ตอบ'}`} aria-current={n === index ? 'step' : undefined}>{n + 1}</button>
        ))}
        {!last && answered === items.length && <button type="button" className="cd-btn primary small" onClick={onSubmit} disabled={submitting || disabled}>ส่งคำตอบ</button>}
      </div>
    </div>
  );
}
