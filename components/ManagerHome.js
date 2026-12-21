'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '../lib/supabase/client';
import { useAuthInfo } from './RoleContext';
import '../app/v6-extras.css';
import '../app/v7-extras.css';
import '../app/v8-extras.css';
import '../app/v9-extras.css';
import PositionTestsPanel from './PositionTestsPanel';
import { DIM_INFO, fmtDateTime } from '../lib/disc';

// Reads a table whose columns we only partly rely on; a failure leaves suggestions empty instead of breaking the page.
const soft = async query => { const { data, error } = await query; return error ? [] : (data || []); };

export default function ManagerHome() {
  const { name, roles } = useAuthInfo();
  const isLM = roles.includes('LINE_MANAGER');
  const [tests, setTests] = useState([]);
  const [myPositions, setMyPositions] = useState([]);
  const [suggest, setSuggest] = useState({});
  const [activePos, setActivePos] = useState('');
  const [shared, setShared] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [requested, setRequested] = useState({});
  const [reqError, setReqError] = useState('');
  const [webTests, setWebTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: auth } = await supabase.auth.getUser();
        const me = auth?.user?.id;
        // Results HR shared with me, and web tests I can preview (both optional: ignore errors)
        const [sh, wt] = await Promise.all([supabase.rpc('lm_shared_results'), supabase.rpc('list_web_tests')]);
        if (!cancelled) { setShared(sh.data || []); setWebTests(wt.data || []); }

        // 1) Active tests (Line Managers only see tests that can actually be used)
        const { data: testRows, error: e1 } = await supabase
          .from('tests')
          .select('id, test_code, name, description, test_category, status, current_version_id')
          .eq('status', 'ACTIVE').order('name');
        if (e1) throw e1;
        const rows = testRows || [];
        const versionIds = [...new Set(rows.map(r => r.current_version_id).filter(Boolean))];
        let comps = [];
        if (versionIds.length) {
          const { data: c, error: e2 } = await supabase
            .from('test_components')
            .select('test_version_id, duration_minutes, question_count, scoring_method')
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

        // 2) My positions (assigned by HR) and what is suggested for each
        let positions = [];
        const sug = {};
        if (me) {
          const { data: links, error: e3 } = await supabase.from('lm_position_assignments').select('position_id').eq('user_id', me);
          if (e3 && e3.code !== 'PGRST205' && e3.code !== '42P01') throw e3;
          const ids = (links || []).map(l => l.position_id);
          if (ids.length) {
            const { data: pos, error: e4 } = await supabase.from('positions').select('id, name, code').in('id', ids).order('name');
            if (e4) throw e4;
            positions = pos || [];
            const [competencies, posComp, posFam, famComp, tvc, appl, vals] = await Promise.all([
              soft(supabase.from('competencies').select('id, code, name')),
              soft(supabase.from('position_competencies').select('*')),
              soft(supabase.from('position_job_families').select('*')),
              soft(supabase.from('job_family_competencies').select('*')),
              versionIds.length ? soft(supabase.from('test_version_competencies').select('test_version_id, competency_id').in('test_version_id', versionIds)) : [],
              soft(supabase.from('test_applicability').select('id, test_id')),
              soft(supabase.from('applicability_values').select('applicability_id, dimension, position_id, job_family_id')),
            ]);
            const compName = Object.fromEntries(competencies.map(c => [c.id, c.name]));
            const testByApp = Object.fromEntries(appl.map(a => [a.id, a.test_id]));
            for (const p of positions) {
              const fams = posFam.filter(r => r.position_id === p.id).map(r => r.job_family_id).filter(Boolean);
              const compIds = new Set([
                ...posComp.filter(r => r.position_id === p.id).map(r => r.competency_id),
                ...famComp.filter(r => fams.includes(r.job_family_id)).map(r => r.competency_id),
              ].filter(Boolean));
              const reasons = {};
              const add = (testId, kind, label) => {
                const r = (reasons[testId] ||= { applicable: false, comps: [] });
                if (kind === 'app') r.applicable = true; else if (!r.comps.includes(label)) r.comps.push(label);
              };
              for (const v of vals) {
                const testId = testByApp[v.applicability_id];
                if (!testId) continue;
                if ((v.dimension === 'POSITION' && v.position_id === p.id) || (v.dimension === 'JOB_FAMILY' && fams.includes(v.job_family_id))) add(testId, 'app');
              }
              for (const m of tvc) {
                if (!compIds.has(m.competency_id)) continue;
                const t = merged.find(x => x.current_version_id === m.test_version_id);
                if (t) add(t.id, 'comp', compName[m.competency_id] || 'Competency');
              }
              const list = merged
                .filter(t => reasons[t.id])
                .map(t => ({ ...t, reason: reasons[t.id] }))
                .sort((a, b) => (b.reason.applicable - a.reason.applicable) || (b.reason.comps.length - a.reason.comps.length));
              sug[p.id] = { competencies: [...compIds].map(id => compName[id]).filter(Boolean), tests: list };
            }
          }
        }
        if (!cancelled) { setTests(merged); setMyPositions(positions); setSuggest(sug); setActivePos(positions[0]?.id || ''); }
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
  const current = myPositions.find(p => p.id === activePos);
  const cur = suggest[activePos] || { competencies: [], tests: [] };

  const requestTest = async t => {
    setReqError('');
    const { data, error: e } = await createClient().rpc('add_position_test', { p_position_id: activePos, p_ref_type: 'LIBRARY', p_ref_id: t.id, p_note: 'ขอใช้เทสนี้จากรายการแนะนำ' });
    if (e) { setReqError(e.message); return; }
    setRequested(r => ({ ...r, [`${activePos}:${t.id}`]: data ? 'added' : 'exists' }));
    setRefreshKey(k => k + 1);
  };
  const TestCard = ({ t, reason, onRequest, state }) => (
    <article className="mgr-test">
      <div><span className="mgr-code">{t.test_code}</span><h3>{t.name}</h3>{t.description && <p>{t.description}</p>}
        {reason && <div className="mgr-reasons">
          {reason.applicable && <span>เหมาะกับตำแหน่งนี้</span>}
          {reason.comps.slice(0, 4).map(c => <span key={c}>วัด: {c}</span>)}
        </div>}
      </div>
      <div className="mgr-meta">
        {t.test_category && <span>{t.test_category}</span>}
        <span>{t.componentCount} องค์ประกอบ</span>
        {t.minutes > 0 && <span>{t.minutes} นาที</span>}
        {t.questions > 0 && <span>{t.questions} ข้อ</span>}
        {t.scoring && <span>{t.scoring}</span>}
        {onRequest && (state
          ? <span style={{ color: '#0f7b6c', fontWeight: 600 }}>{state === 'added' ? '✓ ขอใช้แล้ว' : '✓ มีในรายการแล้ว'}</span>
          : <button className="btn secondary small" onClick={onRequest}>ขอใช้เทสนี้สำหรับตำแหน่งนี้</button>)}
      </div>
    </article>
  );

  return (
    <div className="mgr-page">
      <div className="eyebrow">LINE MANAGER WORKSPACE</div>
      <h1>สวัสดี{name ? ` ${name}` : ''}</h1>
      <p className="mgr-sub">พื้นที่สำหรับ Line Manager: ดูตำแหน่งที่ HR ผูกให้คุณ เทสที่แนะนำสำหรับแต่ละตำแหน่ง และคลังเทสทั้งหมด</p>

      <div className="mgr-cards">
        <div className="mgr-card"><b>ใช้งานได้ตอนนี้</b><p>ตำแหน่งของฉัน, สมรรถนะและเทสแนะนำ, คลังเทส (ดูอย่างเดียว)</p></div>
        <div className="mgr-card soon"><b>กำลังพัฒนา</b><p>ส่งใบขอเทส (HR อนุมัติก่อนส่งผู้สมัคร) และประเมินผลอัตนัย</p></div>
        <div className="mgr-card"><b>ต้องการความช่วยเหลือ</b><p><Link href="/help">เปิดศูนย์ช่วยเหลือ</Link> หรือแจ้ง HR</p></div>
      </div>

      {isLM && <section className="mgr-section">
        <h2>ตำแหน่งของฉัน</h2>
        <p>ตำแหน่งที่ HR กำหนดให้คุณดูแล พร้อมสมรรถนะที่แนะนำและเทสที่เหมาะสม</p>
        {loading && <div className="mgr-empty">กำลังโหลด…</div>}
        {!loading && !error && myPositions.length === 0 && <div className="mgr-empty">HR ยังไม่ได้ผูกตำแหน่งให้คุณ กรุณาแจ้ง HR ให้เพิ่มตำแหน่งที่คุณต้องการหาคน</div>}
        {myPositions.length > 0 && <>
          <div className="mgr-pos-tabs">{myPositions.map(p => <button key={p.id} className={p.id === activePos ? 'active' : ''} onClick={() => setActivePos(p.id)}>{p.name}</button>)}</div>
          {current && <>
            <h3 style={{ margin: '4px 0 8px', fontSize: 15 }}>สมรรถนะที่แนะนำสำหรับ {current.name}</h3>
            {cur.competencies.length ? <div className="mgr-comps">{cur.competencies.map(c => <span key={c}>{c}</span>)}</div> : <div className="mgr-empty">ยังไม่มีสมรรถนะแนะนำสำหรับตำแหน่งนี้ HR สามารถกำหนดได้ในหน้า Settings</div>}
            <h3 style={{ margin: '18px 0 4px', fontSize: 15 }}>เทสที่ใช้กับตำแหน่ง {current.name}</h3>
            <p className="pt-muted" style={{ margin: '0 0 6px' }}>กดเพิ่มเทสที่คุณต้องการใช้กับตำแหน่งนี้ หรือเอาออกได้เสมอ HR เห็นรายการนี้ทันทีและใช้เป็นข้อมูลอ้างอิง ทุกการเปลี่ยนแปลงถูกบันทึกเป็นประวัติ ไม่ต้องรออนุมัติ</p>
            <PositionTestsPanel positionId={current.id} refreshKey={refreshKey} />
            <h3 style={{ margin: '18px 0 8px', fontSize: 15 }}>เทสแนะนำ ({cur.tests.length})</h3>
            {reqError && <div className="mgr-error" role="alert">{reqError}</div>}
            {cur.tests.length === 0 ? <div className="mgr-empty">ยังไม่มีเทสที่ผูกกับตำแหน่งหรือสมรรถนะนี้ ดูคลังเทสด้านล่างหรือแจ้ง HR</div>
              : <div className="mgr-list">{cur.tests.map(t => <TestCard key={t.id} t={t} reason={t.reason} onRequest={() => requestTest(t)} state={requested[`${activePos}:${t.id}`]} />)}</div>}
          </>}
        </>}
      </section>}

      {(isLM || shared.length > 0) && <section className="mgr-section">
        <h2>ผลแบบประเมินที่ HR ส่งต่อให้ฉัน</h2>
        <p>ผลของผู้สมัครที่ HR แชร์ให้คุณดู เห็นเฉพาะรายการที่ถูกส่งต่อให้คุณเท่านั้น</p>
        {shared.length === 0 ? <div className="mgr-empty">ยังไม่มีผลที่ถูกส่งต่อให้คุณ</div> : (
          <div className="mgr-list">{shared.map(r => (
            <article key={r.assignment_id} className="mgr-test">
              <div><span className="mgr-code">{r.test_name}</span><h3>{r.candidate_name}</h3>
                <p>{[r.position_name && `ตำแหน่ง ${r.position_name}`, `ส่งแล้ว ${fmtDateTime(r.submitted_at)}`, r.shared_by_name && `ส่งต่อโดย ${r.shared_by_name}`].filter(Boolean).join(' • ')}</p>
                {r.note && <p>“{r.note}”</p>}
              </div>
              <div className="mgr-meta">
                {r.scores?.primary && <span style={{ fontWeight: 700, color: DIM_INFO[r.scores.primary].color }}>{r.scores.primary}{r.scores.secondary}</span>}
                <Link href={`/results/${r.assignment_id}`}>เปิดดูผล</Link>
              </div>
            </article>))}</div>)}
      </section>}

      {webTests.length > 0 && <section className="mgr-section">
        <h2>ดูตัวอย่างเทสบนเว็บ</h2>
        <p>ดูหน้าตาเทสที่ผู้สมัครจะเห็น (โหมดตัวอย่าง ไม่บันทึกคำตอบ)</p>
        <div className="mgr-list">{webTests.map(t => (
          <article key={t.id} className="mgr-test">
            <div><span className="mgr-code">{t.code}</span><h3>{t.name}</h3>{t.description && <p>{t.description}</p>}</div>
            <div className="mgr-meta"><span>{t.item_count} ชุด</span><span>{t.time_limit_minutes} นาที</span><a href={`/preview/${t.id}`} target="_blank" rel="noreferrer">เปิดตัวอย่าง</a></div>
          </article>))}</div>
      </section>}

      <section className="mgr-explorer">
        <div className="mgr-explorer-head">
          <h2>Test explorer</h2>
          <div className="mgr-filters">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหาชื่อเทสหรือรหัส" aria-label="ค้นหาเทส" />
            <select value={cat} onChange={e => setCat(e.target.value)} aria-label="กรองตามหมวด">{categories.map(c => <option key={c} value={c}>{c === 'All' ? 'ทุกหมวด' : c}</option>)}</select>
          </div>
        </div>
        {loading && <div className="mgr-empty">กำลังโหลดคลังเทส…</div>}
        {error && !loading && <div className="mgr-error" role="alert">โหลดข้อมูลไม่สำเร็จ: {error}. ลองรีเฟรชหน้า หรือแจ้ง HR</div>}
        {!loading && !error && shown.length === 0 && <div className="mgr-empty">{tests.length === 0 ? 'ยังไม่มีเทสที่เปิดใช้งาน (Active) ในคลัง' : 'ไม่พบเทสที่ตรงกับตัวกรอง'}</div>}
        <div className="mgr-list">{shown.map(t => <TestCard key={t.id} t={t} />)}</div>
      </section>
    </div>
  );
}
