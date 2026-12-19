# คู่มือ v7: สิทธิ์ HR เต็มรูปแบบ + HR เชิญ Line Manager + ผูกตำแหน่งให้ LM

ลำดับสำคัญ: **SQL ก่อน > Edge Function > โค้ด** (โค้ดใหม่เรียกฟังก์ชันที่ SQL สร้าง)

## สิ่งที่เปลี่ยน
| เรื่อง | รายละเอียด |
|---|---|
| HR ทำงานได้เท่า Admin | สร้าง/แก้เทส เวอร์ชัน Component Competency Applicability, Activate/Deactivate, แก้ Master Data (Settings), อัปโหลดไฟล์เทส |
| ยังเป็นของ Admin เท่านั้น | เพิ่ม/ลบสิทธิ์ Admin และ HR, หน้า User access, Audit log |
| เมนูใหม่ **Line managers** (Admin+HR) | เชิญ LM (ได้รหัสชั่วคราว), Reset password, Activate/Deactivate, ผูกตำแหน่ง (หนึ่งคนหลายตำแหน่ง) |
| HR จัดการผู้ใช้ได้แค่ไหน | เฉพาะบัญชีที่เป็น LM ล้วน บัญชีที่ถือ Admin/HR ด้วยจะโดนล็อก (ฝั่งฐานข้อมูลบังคับ ไม่ใช่แค่ซ่อนปุ่ม) |
| หน้า LM `/manager` | เห็นเฉพาะตำแหน่งที่ HR ผูกให้ + สมรรถนะแนะนำ + เทสแนะนำ (พร้อมเหตุผล) และ Test explorer (เฉพาะเทส Active) |
| ศูนย์ช่วยเหลือ | อัปเดตเนื้อหา HR/LM/Admin ให้ตรงกับของจริง |

## ขั้นที่ 1: SQL (Supabase > SQL Editor)
1. รัน `20261221_hr_permissions_lm_positions.sql` (ธุรกรรมเดียว ล้มแล้วย้อนทั้งชุด ไม่แก้/ลบข้อมูลเดิม)
2. รัน `verify_20261221_hr_permissions_lm_positions.sql` ควรเห็น: policy "HR staff manages ..." 16 แถว (15 ตาราง + lm_position_assignments), storage 4 แถว, ฟังก์ชัน 6 ตัว, links = 0
3. ย้อนกลับ (ถ้าจำเป็น): `rollback_20261221_...sql` (ตารางผูกตำแหน่งไม่ถูกลบ เพื่อกันข้อมูลหาย)

## ขั้นที่ 2: Edge Function (สำคัญ ไม่ทำ HR เชิญ LM ไม่ได้)
Supabase > Edge Functions > `admin-user-management` > วางโค้ดจาก `supabase/functions/admin-user-management/index.ts` ทับของเดิม > Deploy
(ถ้าตอน deploy มีตัวเลือก "Verify JWT" ให้คงค่าเดิมที่เคยใช้ใน v5)

## ขั้นที่ 3: โค้ด (Codespaces)
```bash
git checkout main && git pull
git checkout -b update-v7
# ลาก update-v7.zip เข้า Explorer แล้วรัน:
unzip -o update-v7.zip
# ลบไฟล์เก่าตกค้างที่รากโปรเจกต์ (ไม่ได้ใช้ ถ้ามีอยู่):
git rm -f --ignore-unmatch page.js MasterDataSettings.js ui-extras.css sidebar-fix.css
git status --short
git add -A && git commit -m "v7: HR permissions, Line managers page, LM positions" && git push -u origin update-v7
```
`git status --short` ควรเห็นเฉพาะ: app/v7-extras.css, app/workspace/page.js, components/{LineManagers,ManagerHome,MasterDataSettings}.js, lib/{user-admin,help-content,roles}.js, supabase/*

## เช็กลิสต์ทดสอบบน Preview
**HR** (anupong.kij@gmail.com)
1. Settings (Master Data) เปิดได้และบันทึกได้ (เดิมเป็นของ Admin อย่างเดียว)
2. Test library: Add new test สร้างได้ (ลองแนบไฟล์ด้วย), เปิดเทส > สร้าง Draft Version, ผูก Competency, บันทึก Applicability, Activate ได้
3. เมนู **Line managers** เห็น LM ทุกคน (ไม่เห็นบัญชี Admin ล้วน) > Invite Line Manager ด้วยอีเมลทดสอบ > ได้รหัสชั่วคราว
4. กด **Positions** ของ Bia LM ติ๊ก 1-2 ตำแหน่ง > Save > เห็นชิปตำแหน่งในแถว
5. ไม่เห็นเมนู User access และแถบบนเขียน HR
**Line Manager** (Bia LM): ล็อกอินไป `/manager` > เห็น "ตำแหน่งของฉัน" ตรงกับที่ HR ผูก > เห็นสมรรถนะ/เทสแนะนำ (ถ้าข้อมูลผูกไว้) > พิมพ์ `/workspace` เด้ง Unauthorized
**ความปลอดภัย (ควรลอง):** ให้ HR ลองไปแก้สิทธิ์ Admin/HR ไม่ได้ (หน้า Line managers ไม่เปิดให้) และ LM ใหม่ที่เพิ่งเชิญต้องถูกบังคับตั้งรหัสผ่านใหม่ตอนเข้าครั้งแรก
**Admin:** ทุกอย่างเดิมยังทำงาน, User access ใช้ได้, เปิด `/manager` ดูได้

## เรื่องที่ควรรู้
- **เทสแนะนำ** ดึงจาก (1) Applicability ของเทสที่ระบุตำแหน่งหรือกลุ่มงาน และ (2) Competency Mapping ของเทสที่ตรงกับสมรรถนะที่ตั้งไว้ให้ตำแหน่ง/กลุ่มงานใน Settings ถ้าข้อมูลสองส่วนนี้ยังว่าง หน้า LM จะบอกว่ายังไม่มีเทสแนะนำ (ไม่ใช่บั๊ก)
- ส่วนอ่านสมรรถนะของตำแหน่ง (`position_competencies`, `job_family_competencies`) ผมเขียนโดยอิงชื่อคอลัมน์ `position_id / job_family_id / competency_id` ถ้าตั้งข้อมูลแล้วแต่ยังไม่ขึ้น ให้ส่งผล `select column_name, table_name from information_schema.columns where table_schema='public' and table_name in ('position_competencies','job_family_competencies','test_requests','test_request_items')` มาให้ผมปรับ
- ถ้า HR อัปโหลดไฟล์เทสไม่ได้ (error ของ Storage) ส่งรายการ policy ของ `storage.objects` มาให้ดู
- ยังไม่ได้ทำ (รอบถัดไป ตามที่ตกลง): LM เลือกเทสแล้วส่ง **ใบขอเทสให้ HR อนุมัติก่อนส่งถึงผู้สมัคร**, มอบสิทธิ์เทสให้ผู้สมัครด้วยลิงก์เฉพาะตัว, ประเมินผลอัตนัย (ผลคิวรีคอลัมน์ข้างบนช่วยให้ผมเชื่อมกับตาราง test_requests เดิมได้ตรง)
