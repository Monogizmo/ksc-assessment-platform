'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Plus, Trash2 } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import '../app/v9-extras.css';

const supabase = createClient();
const dt = v => new Date(v).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const srcLabel = s => s === 'LM' ? 'Line Manager' : 'HR';
const friendly = e => /Could not find the function|does not exist/i.test(e?.message || '') ? 'ยังไม่ได้รัน migration v9 (20261223_candidate_portal_position_tests.sql)' : (e?.message || 'เกิดข้อผิดพลาด');

/** Tests set for one position. Anyone allowed (HR, or the Line Manager of that position) can add or remove; every change is kept in the history. */
export default function PositionTestsPanel({ positionId, refreshKey = 0, onChanged, toast = () => {} }) {
  const [current, setCurrent] = useState([]);
  const [history, setHistory] = useState([]);
  const [options, setOptions] = useState({ web: [], lib: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    if (!positionId) return;
    setLoading(true); setError('');
    const [c, h] = await Promise.all([
      supabase.rpc('position_tests', { p_position_id: positionId }),
      supabase.rpc('position_test_history', { p_position_id: positionId }),
    ]);
    if (c.error) { setError(friendly(c.error)); setCurrent([]); setHistory([]); }
    else { setCurrent(c.data || []); setHistory(h.data || []); }
    setLoading(false);
  }, [positionId]);
  useEffect(() => { load(); }, [load, refreshKey]);

  useEffect(() => {
    (async () => {
      const [w, l] = await Promise.all([
        supabase.rpc('list_web_tests'),
        supabase.from('tests').select('id, test_code, name').eq('status', 'ACTIVE').order('name'),
      ]);
      setOptions({ web: w.data || [], lib: l.data || [] });
    })();
  }, []);

  const currentKeys = useMemo(() => new Set(current.map(c => `${c.test_ref_type}:${c.test_ref_id}`)), [current]);
  const choices = useMemo(() => [
    ...options.web.map(t => ({ key: `WEB:${t.id}`, label: `${t.name} (${t.code}) • เทสบนเว็บ` })),
    ...options.lib.map(t => ({ key: `LIBRARY:${t.id}`, label: `${t.name} (${t.test_code || '-'}) • คลังเทส` })),
  ].filter(c => !currentKeys.has(c.key)), [options, currentKeys]);

  const add = async () => {
    if (!pick) return;
    const [type, id] = pick.split(':');
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('add_position_test', { p_position_id: positionId, p_ref_type: type, p_ref_id: id, p_note: note });
    setBusy(false);
    if (e) { setError(friendly(e)); return; }
    setPick(''); setNote(''); toast('เพิ่มเทสให้ตำแหน่งแล้ว'); await load(); onChanged?.();
  };
  const remove = async item => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('remove_position_test', { p_position_id: positionId, p_ref_type: item.test_ref_type, p_ref_id: item.test_ref_id, p_note: note });
    setBusy(false); setRemoving(null);
    if (e) { setError(friendly(e)); return; }
    setNote(''); toast('เอาเทสออกจากตำแหน่งแล้ว'); await load(); onChanged?.();
  };

  return (
    <div className="pt-panel">
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <p className="pt-muted">กำลังโหลด…</p> : (
        <ul className="pt-list">
          {current.length === 0 && <li className="pt-muted">ยังไม่มีเทสที่ตั้งไว้สำหรับตำแหน่งนี้ เลือกเพิ่มจากด้านล่าง</li>}
          {current.map(c => (
            <li key={`${c.test_ref_type}:${c.test_ref_id}`} className="pt-item">
              <div>
                <b>{c.test_name}</b> <span className="pt-tag">{c.test_ref_type === 'WEB' ? 'เทสบนเว็บ' : 'คลังเทส'}</span>
                <small>{c.test_code} • เพิ่มโดย {c.added_by_name || '—'} ({srcLabel(c.added_source)}) • {dt(c.added_at)}</small>
                {c.note && <em>“{c.note}”</em>}
              </div>
              {removing === `${c.test_ref_type}:${c.test_ref_id}`
                ? <span className="pt-confirm">เอาออก? <button className="btn primary small" disabled={busy} onClick={() => remove(c)}>ยืนยัน</button><button className="btn secondary small" onClick={() => setRemoving(null)}>ยกเลิก</button></span>
                : <button className="btn secondary small" disabled={busy} onClick={() => setRemoving(`${c.test_ref_type}:${c.test_ref_id}`)}><Trash2 size={13} /> เอาออก</button>}
            </li>
          ))}
        </ul>
      )}
      <div className="pt-add">
        <select value={pick} onChange={e => setPick(e.target.value)} aria-label="เลือกเทสที่จะเพิ่ม">
          <option value="">เพิ่มเทสให้ตำแหน่งนี้…</option>
          {choices.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="เหตุผล/หมายเหตุ (ไม่บังคับ)" aria-label="หมายเหตุ" />
        <button className="btn primary" disabled={!pick || busy} onClick={add}><Plus size={14} /> เพิ่ม</button>
      </div>
      <button className="text-btn" onClick={() => setShowHistory(v => !v)}><History size={13} /> {showHistory ? 'ซ่อนประวัติ' : `ดูประวัติทั้งหมด (${history.length})`}</button>
      {showHistory && (
        <ol className="pt-history">
          {history.length === 0 && <li className="pt-muted">ยังไม่มีประวัติ</li>}
          {history.map((h, i) => (
            <li key={i} className={h.action === 'ADD' ? 'add' : 'rem'}>
              <b>{h.action === 'ADD' ? 'เพิ่ม' : 'เอาออก'}</b> {h.test_name} <small>({h.test_code}) โดย {h.actor_name || '—'} ({srcLabel(h.source)}) • {dt(h.created_at)}</small>
              {h.note && <em>“{h.note}”</em>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
