# คู่มือติดตั้ง v6: ศูนย์ช่วยเหลือ + หน้า Line Manager + เมนูใช้ง่ายขึ้น

รอบนี้ **ไม่มี SQL และไม่ต้องแตะ Supabase** เปลี่ยนเฉพาะโค้ดหน้าเว็บ (ย้อนกลับได้ด้วยการไม่ merge หรือ revert)

## สิ่งที่เปลี่ยน
| เรื่อง | รายละเอียด |
|---|---|
| ศูนย์ช่วยเหลือ `/help` | คู่มือภาษาไทย 4 กลุ่ม (Admin, HR, Line Manager, ผู้สมัคร) ค้นหาได้ มีป้ายบอกว่าฟังก์ชันไหนใช้งานได้จริง/ตัวอย่าง/กำลังพัฒนา และคำถามที่พบบ่อย ปุ่ม Help & guide และลิงก์ Help ในแถบบนเปิดหน้านี้ |
| หน้า Line Manager `/manager` | LM ล็อกอินแล้วเข้าได้ มี Test explorer (ดูเทสอย่างเดียว) Admin/HR เปิดดูได้ด้วย |
| หน้า Unauthorized | อธิบายว่าเกิดอะไร บอกบทบาทปัจจุบัน มีปุ่ม "ไปหน้าของฉัน", Help, Sign out |
| ชื่อบทบาทบนจอ | HR_ADMIN แสดงเป็น **Admin**, RECRUITER เป็น **HR**, LINE_MANAGER เป็น **Line Manager** (รหัสในฐานข้อมูลไม่เปลี่ยน) |
| เมนู | หน้าข้อมูลตัวอย่างมีป้าย **Demo**; HR ไม่เห็นเมนู User access; หน้าแรกของ workspace เปลี่ยนเป็น Test library (ข้อมูลจริง); ชื่อและตัวย่อผู้ใช้จริงแทน "AP" |

## ไฟล์ (วางตาม path นี้ที่รากของ repo)
ใหม่: `app/v6-extras.css`, `app/help/page.js`, `app/manager/layout.js`, `app/manager/page.js`, `components/HelpCenter.js`, `components/ManagerHome.js`, `components/RoleContext.js`, `lib/roles.js`, `lib/help-content.js`
แทนที่: `app/workspace/layout.js`, `app/workspace/page.js`, `app/unauthorized/page.js`, `components/UserAccess.js`
(`app/manager/*` และ `app/unauthorized/page.js` ถ้ามีไฟล์เดิม จะถูกแทนที่)

## ขั้นตอนใน Codespaces
```bash
git checkout main && git pull
git checkout -b update-v6
# ลาก update-v6.zip เข้า Explorer ของ Codespaces แล้วรัน:
unzip -o update-v6.zip
git status --short
git add -A
git commit -m "v6: help center, line manager page, clearer menu and role labels"
git push -u origin update-v6
```
`git status --short` ควรเห็นไฟล์ตามรายการข้างบน (ไม่มีไฟล์อื่นนอกจากนี้) แล้วรอ Vercel สร้าง Preview ของ branch `update-v6`

## เช็กลิสต์ทดสอบบน Preview
1. **Admin:** ล็อกอินแล้วเข้าหน้า Test library เป็นหน้าแรก, เห็นป้าย Demo ที่ Overview/Candidates/Test assignments/Results/Job mapping/Reports, เห็นเมนู User access, แถบบนเขียนว่า Admin
2. กด **Help & guide** ต้องเปิด `/help`; ลองค้น "รีเซ็ต" ต้องเจอหัวข้อรีเซ็ตรหัสผ่าน; เปลี่ยนแท็บทั้ง 4 กลุ่มได้
3. **HR** (บัญชีที่มีบทบาท HR/Recruiter): เข้า workspace ได้, **ไม่เห็นเมนู User access**, แถบบนเขียนว่า HR
4. **Line Manager** (บัญชีที่มีบทบาท LM อย่างเดียว): ล็อกอินแล้วต้องไปหน้า `/manager` เห็นคำทักทายและ Test explorer
   - ถ้า Test explorer ขึ้นว่าไม่พบเทส/โหลดไม่สำเร็จ แปลว่าฐานข้อมูลยังไม่เปิดสิทธิ์ดูเทสให้ LM (แก้ในรอบ SQL ถัดไป) ไม่ใช่บั๊กของหน้า
   - พิมพ์ `/workspace` ต่อท้ายลิงก์ ต้องเด้งไปหน้า Unauthorized ที่มีปุ่ม "ไปหน้าของฉัน" กดแล้วกลับ `/manager`
5. **Admin เปิด `/manager`** ได้ (ไว้ดูว่า LM เห็นอะไร) และมีลิงก์ HR workspace ในแถบบน
6. หน้า User access: ป้ายบทบาทเป็น Admin / HR / Line Manager, ปุ่ม Invite user และ Reset password ยังทำงานเหมือนเดิม

## ยังไม่ได้ทำในรอบนี้ (ต้องใช้ข้อมูลจากฐานข้อมูลก่อน)
- ให้ HR (Recruiter) สร้าง/แก้เทสและข้อมูลหลักได้เหมือน Admin (ต้องแก้ RLS และฟังก์ชัน)
- LM เห็นเฉพาะตำแหน่งที่ HR ผูกให้ และเลือกเทสแนะนำ
- มอบสิทธิ์เทสให้ผู้สมัคร (ลิงก์เฉพาะตัว) และหน้าผู้สมัครจริง
