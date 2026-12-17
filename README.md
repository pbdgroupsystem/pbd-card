# PBD Customer Card

ระบบทำการ์ดลูกค้าเช่าซื้อ — กรอกฟอร์ม/ดึงบิลจาก PBD POS → GAS เติม template (Google Slides) → PDF และเก็บไฟล์ลงโฟลเดอร์ลูกค้าใน Google Drive

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | แอป PWA (แบบฟอร์มการ์ด, บิล POS รอทำการ์ด, การ์ดที่ทำแล้ว แยกโฟลเดอร์ตามสาขา, ตั้งค่าพีเรียดแยกสาขา) |
| `manifest.json`, `sw.js`, `icons/` | ติดตั้งเป็นแอปและใช้งานออฟไลน์ |
| `gas/Code.gs` | Apps Script หลัก: เลขที่บัญชีอัตโนมัติ, พีเรียด, สร้างการ์ด, รายการ, ดาวน์โหลด |
| `gas/Pos.gs` | เฟส 2: อ่านบิล/ลูกค้าจาก PBD POS (อ่านอย่างเดียว) |

## ติดตั้ง
1. สร้างโปรเจกต์ Apps Script (บัญชี pbdgroup.system) แล้ววาง `gas/Code.gs` และ `gas/Pos.gs`
2. ใส่ `CFG.TEMPLATE_ID` ในเอดิเตอร์ และตั้งรหัสเข้าใช้งานใน **Script Properties** (การตั้งค่าโปรเจกต์ › พร็อพเพอร์ตี้ของสคริปต์) แถวละ 1 รหัส:
   | พร็อพเพอร์ตี้ | ค่า |
   |---|---|
   | `KEY_<รหัสผู้ดูแล>` | `*` (ทุกสาขา) |
   | `KEY_<รหัสสาขา ZH>` | `ZH` |
   | `KEY_<รหัสแอดมิน SD+LS>` | `SD,LS` |

   รัน `listAccessKeys()` เพื่อตรวจ (แสดงรหัสแบบปิดบางส่วน)
   ช่อง "สถานที่ใกล้เคียง" หาสถานที่ที่มีชื่อในรัศมี 3 กม. จากหมุดด้วย Google Places: เพิ่มพร็อพเพอร์ตี้ `PLACES_API_KEY` = คีย์ Google Places API (เปิด Places API (New) ในโปรเจกต์ Google Cloud ของคีย์) แล้วรัน `testPlaces()` เพื่อตรวจ ถ้าไม่ตั้งคีย์ ช่องจะได้แค่ชื่อจากลิงก์หรือ ต.อ.จ.
3. รัน `setupSheet()` → `checkTemplate()` → `checkPos()` เพื่ออนุญาตสิทธิ์และตรวจระบบ
4. Deploy เป็น Web app (Execute as: Me, Access: Anyone) แล้วนำ URL `/exec` มาใส่ `GAS_URL` ใน `index.html`
5. เปิด GitHub Pages ของ repo นี้ (Settings → Pages → Branch `main` / root)

ทุกครั้งที่อัปเดตไฟล์หน้าเว็บ ให้เพิ่มเลข `VERSION` ใน `sw.js` เพื่อให้เครื่องผู้ใช้อัปเดต
