// Presentation data for the DISC-style behavioural questionnaire (text only; scoring happens in the database).
export const DIMS = ['D', 'I', 'S', 'C'];

export const DIM_INFO = {
  D: {
    name: 'Dominance', th: 'มุ่งผลลัพธ์', color: '#D64A2F', soft: '#FCEBE7',
    summary: 'ตัดสินใจเร็ว ตรงไปตรงมา ชอบความท้าทายและการเป็นผู้ผลักดันให้งานเดินหน้า',
    strengths: 'กล้าตัดสินใจ มีแรงขับสูง โฟกัสเป้าหมาย',
    watch: 'อาจรีบเร่งหรือรับฟังน้อยลงเมื่อกดดัน ควรสังเกตการให้พื้นที่ทีมและการใส่ใจรายละเอียด',
  },
  I: {
    name: 'Influence', th: 'สร้างสัมพันธ์', color: '#D99A00', soft: '#FFF4D1',
    summary: 'เปิดเผย กระตือรือร้น ชอบสื่อสารและสร้างแรงบันดาลใจให้คนรอบข้าง',
    strengths: 'สร้างความสัมพันธ์เร็ว โน้มน้าวและสร้างบรรยากาศเชิงบวก',
    watch: 'อาจให้น้ำหนักกับภาพรวมมากกว่ารายละเอียดและการติดตามงานต่อเนื่อง',
  },
  S: {
    name: 'Steadiness', th: 'มั่นคงและสนับสนุน', color: '#2E9B67', soft: '#E6F5EC',
    summary: 'ใจเย็น เป็นผู้ฟังที่ดี ทำงานสม่ำเสมอและสนับสนุนทีมให้ราบรื่น',
    strengths: 'พึ่งพาได้ อดทน รักษาความสามัคคีของทีม',
    watch: 'อาจปรับตัวต่อการเปลี่ยนแปลงเร็วๆ ได้ช้า หรือเลี่ยงการเผชิญหน้า',
  },
  C: {
    name: 'Conscientiousness', th: 'รอบคอบและมีมาตรฐาน', color: '#2F6CD6', soft: '#E7EFFD',
    summary: 'รอบคอบ วิเคราะห์ มีเหตุผล ให้ความสำคัญกับความถูกต้องและมาตรฐานของงาน',
    strengths: 'ละเอียด เป็นระบบ ตรวจสอบคุณภาพได้ดี',
    watch: 'อาจใช้เวลาตัดสินใจนานหรือเข้มงวดกับรายละเอียดเมื่อเวลาจำกัด',
  },
};

export const DISC_CAUTION =
  'แบบประเมินนี้เป็นการรายงานตนเอง (self-report) แบบเลือกข้อความที่ตรงมากที่สุด/น้อยที่สุด ผลบอกแนวโน้มพฤติกรรมในการทำงานเท่านั้น ไม่ใช่การวัดความสามารถ และยังไม่ได้ผ่านการตรวจสอบความเที่ยงตรงเชิงจิตมิติหรือการกำหนดเกณฑ์เทียบกลุ่มประชากร ควรใช้เป็นหัวข้อพูดคุยในการสัมภาษณ์ร่วมกับข้อมูลอื่น ไม่ควรใช้ตัดสินผู้สมัครด้วยผลนี้เพียงอย่างเดียว';

export const fmtDuration = seconds => {
  if (seconds == null) return '-';
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return `${m} นาที ${String(s).padStart(2, '0')} วินาที`;
};
export const fmtDateTime = v => v ? new Date(v).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
