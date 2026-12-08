# PBD Customer Card

ระบบทำการ์ดลูกค้าเช่าซื้อ — กรอกฟอร์ม/ดึงบิลจาก PBD POS → GAS เติม template (Google Slides) → PDF และเก็บไฟล์ลงโฟลเดอร์ลูกค้าใน Google Drive

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | แอป PWA (บันทึกการ์ด, บิล POS รอทำการ์ด, การ์ดที่ทำแล้ว) |
| `manifest.json`, `sw.js`, `icons/` | ติดตั้งเป็นแอปและใช้งานออฟไลน์ |
| `gas/Code.gs` | Apps Script หลัก: เลขที่บัญชีอัตโนมัติ, พีเรียด, สร้างการ์ด, รายการ, ดาวน์โหลด |
| `gas/Pos.gs` | เฟส 2: อ่านบิล/ลูกค้าจาก PBD POS (อ่านอย่างเดียว) |

## ติดตั้ง
1. สร้างโปรเจกต์ Apps Script (บัญชี pbdgroup.system) แล้ววาง `gas/Code.gs` และ `gas/Pos.gs`
2. ใส่ `CFG.TEMPLATE_ID` และ `CFG.ACCESS_KEYS` ในเอดิเตอร์ — **ห้าม commit รหัสจริงขึ้น repo นี้**
3. รัน `setupSheet()` → `checkTemplate()` → `checkPos()` เพื่ออนุญาตสิทธิ์และตรวจระบบ
4. Deploy เป็น Web app (Execute as: Me, Access: Anyone) แล้วนำ URL `/exec` มาใส่ `GAS_URL` ใน `index.html`
5. เปิด GitHub Pages ของ repo นี้ (Settings → Pages → Branch `main` / root)

ทุกครั้งที่อัปเดตไฟล์หน้าเว็บ ให้เพิ่มเลข `VERSION` ใน `sw.js` เพื่อให้เครื่องผู้ใช้อัปเดต
