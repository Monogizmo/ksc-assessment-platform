'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, Search, ShieldCheck } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import PositionTestsPanel from './PositionTestsPanel';
import '../app/v9-extras.css';

const supabase = createClient();

export default function PositionTests({ toast = () => {} }) {
  const [positions, setPositions] = useState([]);
  const [counts, setCounts] = useState({});
  const [managers, setManagers] = useState([]);
  const [links, setLinks] = useState([]);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [p, c, m, l] = await Promise.all([
      supabase.from('positions').select('id, name, code, status').eq('status', 'ACTIVE').order('name'),
      supabase.rpc('position_test_counts'),
      supabase.rpc('hr_list_line_managers'),
      supabase.from('lm_position_assignments').select('user_id, position_id'),
    ]);
    if (p.error) { setError(p.error.message); setLoading(false); return; }
    setPositions(p.data || []);
    if (!c.error) setCounts(Object.fromEntries((c.data || []).map(r => [r.position_id, r.n])));
    else if (/Could not find|does not exist/i.test(c.error.message || '')) setError('ยังไม่ได้รัน migration v9 (20261223_candidate_portal_position_tests.sql)');
    setManagers(m.data || []); setLinks(l.data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return positions.filter(p => !q || `${p.name} ${p.code || ''}`.toLowerCase().includes(q));
  }, [positions, query]);
  const current = positions.find(p => p.id === selected);
  const lms = useMemo(() => {
    const ids = new Set(links.filter(l => l.position_id === selected).map(l => l.user_id));
    return managers.filter(m => ids.has(m.id));
  }, [links, managers, selected]);

  return <>
    <div className="section-title"><div><div className="eyebrow">JOB & TEST SETUP</div><h1>Position tests</h1><p>กำหนดว่าตำแหน่งไหนใช้เทสอะไร HR และ Line Manager ของตำแหน่งนั้นเพิ่ม/เอาออกได้ ทุกการเปลี่ยนแปลงมีประวัติ (ใคร ทำอะไร เมื่อไร) ไว้เป็นข้อมูลอ้างอิงสำหรับคนที่เข้ามาดูแลต่อ</p></div></div>
    {error && <div className="card note-card"><ShieldCheck size={19} /><div><b>เปิดข้อมูลบางส่วนไม่ได้</b><p>{error}</p></div></div>}
    <div className="pt-layout">
      <aside className="card pt-side">
        <div className="searchbox" style={{ width: '100%' }}><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search position" aria-label="Search position" /></div>
        <ul className="pt-poslist">
          {loading && <li className="pt-muted">Loading…</li>}
          {!loading && !shown.length && <li className="pt-muted">ไม่พบตำแหน่ง (เพิ่มได้ที่ Settings)</li>}
          {shown.map(p => (
            <li key={p.id}><button className={p.id === selected ? 'active' : ''} onClick={() => setSelected(p.id)}>
              <Briefcase size={14} /><span><b>{p.name}</b>{p.code && <small>{p.code}</small>}</span><em>{counts[p.id] || 0}</em></button></li>
          ))}
        </ul>
      </aside>
      <section className="card pt-main">
        {!current ? <p className="pt-muted">เลือกตำแหน่งทางซ้ายเพื่อดูและจัดการเทสของตำแหน่งนั้น</p> : <>
          <h2>{current.name}</h2>
          <p className="pt-muted">Line Manager ที่ดูแลตำแหน่งนี้: {lms.length ? lms.map(m => m.display_name || m.email).join(', ') : 'ยังไม่มี (ผูกได้ที่เมนู Line managers)'}</p>
          <PositionTestsPanel positionId={current.id} toast={toast} onChanged={load} />
        </>}
      </section>
    </div>
  </>;
}
