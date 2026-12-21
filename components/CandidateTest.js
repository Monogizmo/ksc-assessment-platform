'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock3, FileQuestion, Link2Off, Timer, TriangleAlert } from 'lucide-react';
import { createClient } from '../lib/supabase/client';
import DiscRunner from './DiscRunner';
import FileTaskRunner from './FileTaskRunner';
import { fmtClock, fmtLimit } from '../lib/files';
import '../app/candidate.css';

const supabase = createClient();
const mmss = fmtClock;

function Shell({ title, children, right, back }) {
  return (
    <div className="cd-page">
      <header className="cd-top"><div className="cd-brand"><span className="cd-mark" aria-hidden>A</span><div><b>Assessment Center</b>{title && <small>{title}</small>}</div></div>{right}</header>
      <main className="cd-main">{back && <a className="cd-back" href={back}>← กลับไปหน้ารายการเทสของฉัน</a>}{children}</main>
      <footer className="cd-foot">หากมีปัญหาในการทำแบบประเมิน กรุณาติดต่อเจ้าหน้าที่ HR ที่ส่งลิงก์ให้คุณ</footer>
    </div>
  );
}
const Notice = ({ icon: Icon, tone = 'neutral', title, children }) => (
  <div className={`cd-notice ${tone}`}><Icon size={30} aria-hidden /><h1>{title}</h1><p>{children}</p></div>
);

/**
 * mode "live": token from the personal link, everything is saved on the server.
 * mode "preview": nothing is saved; `preview` = { test, items } from preview_web_test.
 */
export default function CandidateTest({ token, portalToken, assignmentId, preview }) {
  const isPreview = !!preview;
  const portal = !!assignmentId;
  const back = portal && !isPreview ? `/c/${portalToken}` : null;
  // One adapter for both entry points: a personal test link (token) or the candidate's portal (portalToken + assignmentId)
  const call = useCallback((kind, extra = {}) => {
    const fn = portal
      ? { get: 'portal_get_assignment', start: 'portal_start', save: 'portal_save_progress', submit: 'portal_submit' }
      : { get: 'candidate_get_assignment', start: 'candidate_start', save: 'candidate_save_progress', submit: 'candidate_submit' };
    const base = portal ? { p_token: portalToken, p_assignment_id: assignmentId } : { p_token: token };
    return supabase.rpc(fn[kind], { ...base, ...extra });
  }, [portal, portalToken, assignmentId, token]);
  const [data, setData] = useState(isPreview ? { state: 'ASSIGNED', candidate_name: 'ผู้สมัคร (ตัวอย่าง)', test: preview.test, items: preview.items } : null);
  const [loadError, setLoadError] = useState('');
  const [answers, setAnswers] = useState({});
  const [saveState, setSaveState] = useState('idle');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [remaining, setRemaining] = useState(null);
  const [previewStarted, setPreviewStarted] = useState(false);
  const [previewDone, setPreviewDone] = useState(false);
  const offset = useRef(0);
  const answersRef = useRef({});
  const submittedRef = useRef(false);
  const saveTimer = useRef(null);

  const apply = useCallback(res => {
    if (res?.server_now) offset.current = new Date(res.server_now).getTime() - Date.now();
    if (res?.state === 'IN_PROGRESS' && res.saved_answers && Object.keys(answersRef.current).length === 0) {
      answersRef.current = res.saved_answers; setAnswers(res.saved_answers);
    }
    setData(res);
  }, []);

  const load = useCallback(async () => {
    setLoadError('');
    const { data: res, error } = await call('get');
    if (error) { setLoadError('เชื่อมต่อไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); return; }
    apply(res);
  }, [call, apply]);
  useEffect(() => { if (!isPreview) load(); }, [isPreview, load]);

  const deadlineMs = data?.deadline_at ? new Date(data.deadline_at).getTime() : null;
  const isFile = data?.test?.kind === 'FILE';
  const inProgress = isPreview ? previewStarted && !previewDone : data?.state === 'IN_PROGRESS';

  const doSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    if (isPreview) { setPreviewDone(true); return; }
    setSubmitting(true); setSubmitError('');
    const { data: res, error } = await call('submit', { p_answers: answersRef.current });
    setSubmitting(false); setConfirmOpen(false);
    if (error || !res) { setSubmitError('ส่งคำตอบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วกดส่งอีกครั้ง (คำตอบของคุณยังอยู่ในหน้านี้)'); return; }
    submittedRef.current = true; apply(res);
  }, [isPreview, call, apply]);

  // Countdown from the server's deadline (corrected for clock difference). Auto-submit at zero.
  useEffect(() => {
    if (!inProgress || isPreview || deadlineMs == null) return undefined;
    const tick = () => {
      const left = Math.ceil((deadlineMs - (Date.now() + offset.current)) / 1000);
      setRemaining(left);
      if (left <= 0) doSubmit();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [inProgress, isPreview, deadlineMs, doSubmit]);

  useEffect(() => {
    if (!inProgress || isPreview) return undefined;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inProgress, isPreview]);

  const onChange = (itemId, value) => {
    const next = { ...answersRef.current, [itemId]: value };
    answersRef.current = next; setAnswers(next);
    if (isPreview) return;
    setSaveState('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const { data: res, error } = await call('save', { p_answers: answersRef.current });
      setSaveState(error || !res?.ok ? 'error' : 'saved');
    }, 900);
  };

  const start = async () => {
    if (isPreview) { setPreviewStarted(true); return; }
    setSubmitError('');
    const { data: res, error } = await call('start');
    if (error || !res) { setSubmitError('เริ่มทำแบบประเมินไม่สำเร็จ กรุณาลองใหม่'); return; }
    apply(res);
  };

  const unanswered = useMemo(() => (data?.items || []).filter(i => !(answers[i.id]?.most && answers[i.id]?.least)).length, [data, answers]);
  const requestSubmit = () => { if (unanswered > 0) setConfirmOpen(true); else doSubmit(); };

  if (loadError) return <Shell back={back}><Notice icon={TriangleAlert} tone="warn" title="เชื่อมต่อไม่สำเร็จ">{loadError}<br /><button className="cd-btn primary" style={{ marginTop: 16 }} onClick={load}>ลองใหม่</button></Notice></Shell>;
  if (!data) return <Shell back={back}><div className="cd-loading" role="status">กำลังโหลด…</div></Shell>;

  const st = isPreview ? (previewDone ? 'SUBMITTED' : previewStarted ? 'IN_PROGRESS' : 'ASSIGNED') : data.state;
  const t = data.test || {};

  if (st === 'INVALID') return <Shell back={back}><Notice icon={Link2Off} tone="warn" title="ไม่พบลิงก์นี้">ลิงก์อาจพิมพ์ไม่ครบหรือไม่ถูกต้อง กรุณาเปิดจากลิงก์ที่ได้รับ หรือติดต่อ HR เพื่อขอลิงก์ใหม่</Notice></Shell>;
  if (st === 'REVOKED') return <Shell back={back}><Notice icon={Link2Off} tone="warn" title="ลิงก์นี้ถูกยกเลิกแล้ว">กรุณาติดต่อ HR หากคิดว่าเกิดความผิดพลาด</Notice></Shell>;
  if (st === 'EXPIRED') return <Shell back={back}><Notice icon={Clock3} tone="warn" title="ลิงก์นี้หมดอายุแล้ว">กรุณาติดต่อ HR เพื่อขอลิงก์ใหม่</Notice></Shell>;
  if (st === 'SUBMITTED') return (
    <Shell back={back} title={t.name}>
      <Notice icon={CheckCircle2} tone="ok" title={isPreview ? 'จบตัวอย่างแล้ว' : 'ส่งคำตอบเรียบร้อยแล้ว'}>
        {isPreview ? 'นี่คือหน้าที่ผู้สมัครจะเห็นหลังกดส่ง ในโหมดตัวอย่างไม่มีการบันทึกคำตอบ' : isFile ? `ขอบคุณ ${data.candidate_name} ระบบได้รับงานของคุณ ${(data.files || []).length} ไฟล์แล้ว ทีม HR จะติดต่อกลับหากมีขั้นตอนต่อไป คุณปิดหน้านี้ได้เลย` : `ขอบคุณ ${data.candidate_name} ที่ทำแบบประเมิน ทีม HR จะติดต่อกลับหากมีขั้นตอนต่อไป คุณปิดหน้านี้ได้เลย`}
      </Notice>
      {back && <p style={{ textAlign: 'center', marginTop: 16 }}><a className="cd-btn primary" href={back}>กลับไปหน้ารายการเทสของฉัน</a></p>}
    </Shell>
  );

  if (st === 'ASSIGNED') return (
    <Shell back={back} title={t.name}>
      {isPreview && <div className="cd-banner">โหมดตัวอย่าง: นี่คือสิ่งที่ผู้สมัครเห็น ไม่มีการบันทึกคำตอบและไม่จับเวลา</div>}
      <section className="cd-intro">
        <p className="cd-hello">สวัสดี {data.candidate_name}</p>
        <h1>{t.name}</h1>
        {t.description && <p className="cd-desc">{t.description}</p>}
        <dl className="cd-facts">
          {isFile
            ? <div><dt>รูปแบบ</dt><dd>ดาวน์โหลดโจทย์ แล้วอัปโหลดงาน</dd></div>
            : <div><dt>จำนวน</dt><dd>{t.item_count} ชุด</dd></div>}
          <div><dt>เวลาที่มี</dt><dd>{isFile ? fmtLimit(t.time_limit_minutes) : `${t.time_limit_minutes} นาที`}</dd></div>
          {isFile && <div><dt>ไฟล์โจทย์</dt><dd>{t.material_count} ไฟล์</dd></div>}
          {!isPreview && data.expires_at && <div><dt>ลิงก์ใช้ได้ถึง</dt><dd>{new Date(data.expires_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}</dd></div>}
        </dl>
        {isFile
          ? <div className="cd-instr"><p>เมื่อกดเริ่ม ระบบจะจับเวลา และเปิดให้ดาวน์โหลดไฟล์โจทย์กับอัปโหลดงานได้ ขอให้เตรียมโปรแกรมที่ใช้ทำงานและอินเทอร์เน็ตให้พร้อมก่อนกดเริ่ม</p></div>
          : <div className="cd-instr">{(t.instructions || '').split('\n').map((l, i) => <p key={i}>{l}</p>)}</div>}
        {submitError && <p className="cd-error" role="alert">{submitError}</p>}
        <button className="cd-btn primary large" onClick={start}><Timer size={18} /> {isFile ? 'เริ่มทำงาน' : 'เริ่มทำแบบประเมิน'}</button>
        <p className="cd-fineprint">เมื่อกดเริ่ม ระบบจะจับเวลา {isFile ? fmtLimit(t.time_limit_minutes) : `${t.time_limit_minutes} นาที`}ทันที และทำได้เพียงครั้งเดียว</p>
      </section>
    </Shell>
  );

  // IN_PROGRESS
  const low = remaining != null && remaining <= 120;
  const timer = isPreview
    ? <span className="cd-timer"><Timer size={15} aria-hidden /> ตัวอย่าง</span>
    : <span className={`cd-timer ${low ? 'low' : ''}`} role="timer" aria-live={low ? 'polite' : 'off'}><Timer size={15} aria-hidden /> เหลือ {remaining == null ? '--:--' : mmss(remaining)}</span>;
  return (
    <Shell back={back} title={t.name} right={<div className="cd-right">{!isPreview && !isFile && <span className={`cd-save ${saveState}`}>{saveState === 'saving' ? 'กำลังบันทึก…' : saveState === 'error' ? 'บันทึกไม่สำเร็จ (จะลองใหม่เมื่อตอบข้อถัดไป)' : saveState === 'saved' ? 'บันทึกอัตโนมัติแล้ว' : ''}</span>}{timer}</div>}>
      {isPreview && <div className="cd-banner">โหมดตัวอย่าง: ไม่บันทึกคำตอบและไม่จับเวลา</div>}
      {!isPreview && remaining != null && remaining <= 0 && <div className="cd-banner warn">หมดเวลาแล้ว กำลังส่ง{isFile ? 'ไฟล์ที่อัปโหลดไว้' : 'คำตอบที่ตอบไว้'}…</div>}
      {isFile
        ? <FileTaskRunner data={data} portalToken={portalToken} assignmentId={assignmentId} onState={apply} onSubmit={doSubmit} submitting={submitting} disabled={remaining != null && remaining <= 0} />
        : <DiscRunner items={data.items} prompt={t.prompt} answers={answers} onChange={onChange} onSubmit={requestSubmit} submitting={submitting} disabled={!isPreview && remaining != null && remaining <= 0} />}
      {submitError && <p className="cd-error" role="alert">{submitError}</p>}
      {confirmOpen && !isFile && (
        <div className="cd-modal" role="dialog" aria-modal="true" aria-labelledby="cd-confirm-title">
          <div className="cd-modal-card">
            <FileQuestion size={26} aria-hidden />
            <h2 id="cd-confirm-title">ยังตอบไม่ครบ {unanswered} ชุด</h2>
            <p>ชุดที่ยังไม่ได้ตอบจะไม่ถูกนำมาคิดคะแนน ต้องการส่งตอนนี้เลยหรือกลับไปตอบต่อ</p>
            <div className="cd-modal-actions">
              <button className="cd-btn ghost" onClick={() => setConfirmOpen(false)}>กลับไปตอบต่อ</button>
              <button className="cd-btn primary" onClick={doSubmit} disabled={submitting}>{submitting ? 'กำลังส่ง…' : 'ส่งเลย'}</button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
