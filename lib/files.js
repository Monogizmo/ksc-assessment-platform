// Helpers shared by the file-test screens (v10)
export const SUBMISSION_BUCKET = 'candidate-submissions';

export const fileExt = name => {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
};

export const fmtBytes = n => {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
};

// 90 -> "1 ชั่วโมง 30 นาที", 1440 -> "1 วัน"
export const fmtLimit = minutes => {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '-';
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
  return [d && `${d} วัน`, h && `${h} ชั่วโมง`, r && `${r} นาที`].filter(Boolean).join(' ');
};

// seconds -> mm:ss, or h:mm:ss from one hour up, or "d วัน h:mm:ss" from one day up
export const fmtClock = seconds => {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = v => String(v).padStart(2, '0');
  if (d > 0) return `${d} วัน ${h}:${p(m)}:${p(sec)}`;
  if (h > 0) return `${h}:${p(m)}:${p(sec)}`;
  return `${p(m)}:${p(sec)}`;
};

// Messages for the error codes the database / Edge Function return
export const FILE_ERRORS = {
  NOT_OPEN: 'หมดเวลาหรือส่งงานไปแล้ว จึงอัปโหลดไม่ได้ กรุณารีเฟรชหน้านี้',
  BAD_NAME: 'ชื่อไฟล์ไม่ถูกต้อง (ยาวไม่เกิน 200 ตัวอักษร)',
  TYPE_NOT_ALLOWED: 'ไม่รองรับไฟล์ชนิดนี้',
  EMPTY: 'ไฟล์ว่างเปล่า',
  TOO_LARGE: 'ไฟล์ใหญ่เกินกำหนด',
  TOO_MANY: 'ส่งไฟล์ครบจำนวนสูงสุดแล้ว ลบไฟล์เดิมก่อนจึงเพิ่มไฟล์ใหม่ได้',
  NOT_UPLOADED: 'อัปโหลดไม่สมบูรณ์ กรุณาลองใหม่',
  NOT_FOUND: 'ไม่พบไฟล์นี้ กรุณารีเฟรชหน้า',
  SERVER_ERROR: 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่',
};
export const fileErrorText = code => FILE_ERRORS[code] || 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่';
