'use client';
import { useEffect, useState } from 'react';
import { createClient } from '../lib/supabase/client';
import CandidateTest from './CandidateTest';
import '../app/candidate.css';

export default function TestPreview({ id }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    createClient().rpc('preview_web_test', { p_web_test_id: id }).then(({ data: res, error: e }) => {
      if (e) setError(e.message); else if (!res) setError('ไม่พบเทสนี้ หรือเทสถูกปิดใช้งานแล้ว'); else setData(res);
    });
  }, [id]);
  if (error) return <div className="cd-page"><main className="cd-main"><div className="cd-notice warn"><h1>เปิดตัวอย่างไม่ได้</h1><p>{error}</p></div></main></div>;
  if (!data) return <div className="cd-page"><div className="cd-loading" role="status">กำลังโหลด…</div></div>;
  return <CandidateTest preview={data} />;
}
