# คู่มือติดตั้ง: หน้า User Access จริง (v5)

ทำตามลำดับ **1 → 2 → 3 → 4** (ลำดับสำคัญ)

## ขั้น 1: รัน SQL บน Supabase
1. Supabase > SQL Editor > New query
2. เปิดไฟล์ `supabase/migrations/20261218_user_access.sql` ก๊อปทั้งไฟล์ไปวาง กด Run ต้องขึ้น `Success. No rows returned`
3. ตรวจผล: เปิด `verify_20261218_user_access.sql` แล้วรัน **ทีละคำสั่ง**
   - สามคำสั่งแรกต้องได้ 2 แถว (trigger), 6 แถว (function), 1 แถว (คอลัมน์ must_change_password)
   - บล็อก `do $$ ... end $$;` สุดท้าย ถ้าขึ้น `Success. No rows returned` = ผ่าน (ถ้ามี error ที่ขึ้นต้นด้วย TEST FAILED = ไม่ผ่าน ให้บอกผม)
4. ย้อนกลับได้ด้วย `rollback_20261218_user_access.sql` (ไม่กระทบข้อมูลผู้ใช้)

## ขั้น 2: สร้าง Edge Function (ตัวที่ใช้สร้างบัญชีและรีเซ็ตรหัสผ่าน)
ฟังก์ชันนี้ทำงานบนเซิร์ฟเวอร์ของ Supabase เพราะการสร้างบัญชีต้องใช้คีย์สิทธิ์สูงที่ห้ามอยู่ในหน้าเว็บ
1. Supabase > **Edge Functions** > **Deploy a new function** > **Via Editor**
2. ตั้งชื่อฟังก์ชันให้ตรงเป๊ะ: `admin-user-management`
3. ลบโค้ดตัวอย่างทั้งหมด แล้ววางเนื้อหาไฟล์ `supabase/functions/admin-user-management/index.ts`
4. กด **Deploy function**
5. เปิดหน้าฟังก์ชันที่เพิ่งสร้าง > แท็บ **Details** (หรือ Settings) > ปิดสวิตช์ **Verify JWT with legacy secret** แล้วบันทึก
   - เหตุผล: ฟังก์ชันตรวจสิทธิ์เองอยู่แล้ว (ต้องล็อกอินและเป็น HR Admin ที่ Active เท่านั้น) และสวิตช์นี้อาจปฏิเสธคำขอเมื่อโปรเจกต์ใช้คีย์รุ่นใหม่
6. ไม่ต้องตั้ง Secret เพิ่ม ค่า SUPABASE_URL / SERVICE_ROLE_KEY มีให้อัตโนมัติ

## ขั้น 3: อัปโหลดโค้ด (แนะนำ Codespaces)
ไฟล์ที่เพิ่มหรือแทนที่ (วางตาม path นี้):

| ไฟล์ | สถานะ |
|---|---|
| `components/UserAccess.js` | ใหม่ |
| `app/change-password/page.js` | ใหม่ (ต้องสร้างโฟลเดอร์ `change-password` ใน `app`) |
| `app/workspace/page.js` | แทนที่ |
| `app/workspace/layout.js` | แทนที่ |
| `app/page.js` | แทนที่ |
| `app/ui-extras.css` | แทนที่ |
| `lib/auth.js` | แทนที่ |
| `supabase/functions/...` และ `supabase/migrations/...` | ใหม่ (เก็บไว้เป็นเอกสาร ไม่กระทบเว็บ) |

ใน Codespaces: ลาก ZIP เข้า Explorer > คลิกขวา > **Extract** (หรือใน Terminal พิมพ์ `unzip -o ชื่อไฟล์.zip` ที่โฟลเดอร์รากของ repo) แล้วสร้าง branch ใหม่ commit และ publish ตามที่ทำรอบก่อน ดู Preview ที่ Vercel

## ขั้น 4: ทดสอบบน Preview
1. เข้าเมนู **User access** ต้องเห็นบัญชีของคุณ มีบทบาท HR Admin และไม่มีแถบ Demo data
2. ปุ่ม Deactivate / Reset password ของแถวคุณเองต้องกดไม่ได้ และชิป HR Admin ของคุณถอนไม่ได้ (กันล็อกตัวเอง)
3. **Create user** ด้วยอีเมลทดสอบ (เช่นอีเมลส่วนตัวอีกอัน) เลือก Recruiter จะได้รหัสผ่านชั่วคราวแสดง **ครั้งเดียว** ให้ก๊อปไว้
4. เปิดหน้าต่าง Incognito ล็อกอินด้วยบัญชีใหม่ ต้องถูกพาไปหน้า "Choose a new password" ตั้งรหัสใหม่แล้วเข้า Workspace ได้
5. กลับมาที่บัญชีคุณ: กด Deactivate บัญชีทดสอบ แล้วลองล็อกอินใหม่ ต้องเข้าไม่ได้ (ขึ้นหน้า Pending)
6. กด Reset password บัญชีทดสอบ ต้องได้รหัสชั่วคราวใหม่ (Activate กลับก่อนถ้าจะลองล็อกอิน)
7. ตรวจ Audit: Supabase > Table Editor > `audit_logs` ต้องเห็น CREATE_USER, SET_USER_STATUS, RESET_PASSWORD ฯลฯ

## ข้อควรรู้
- ระบบ **ไม่ส่งอีเมล** HR Admin ส่งรหัสชั่วคราวให้ผู้ใช้เอง (แชตส่วนตัว/โทร) ไม่ควรโพสต์ในกลุ่ม
- รหัสผ่านเดิมของผู้ใช้ไม่สามารถดูย้อนหลังได้ ถ้าลืมให้กด Reset password
- ผู้ใช้ที่มีบทบาท **Line Manager อย่างเดียว** ยังเข้า Workspace ไม่ได้ (หน้าของ Line Manager ยังไม่ได้สร้าง) จะถูกพาไปหน้า /manager ที่ยังว่างอยู่
- ผู้ใช้ Recruiter เปิดหน้า User access ได้แต่จะเห็นข้อความว่าสงวนไว้สำหรับ HR Admin
- ฐานข้อมูลบังคับให้มี HR Admin ที่ Active อย่างน้อย 1 คนเสมอ แม้เรียก API ตรงๆ ก็ข้ามไม่ได้
