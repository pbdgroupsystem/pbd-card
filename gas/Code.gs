/**
 * PBD Customer Card — Code.gs (Google Apps Script)  v2
 * ---------------------------------------------------------------
 * แอป (index.html / PWA) เรียกทุกอย่างผ่าน api() ด้วย {action, key, ...}
 *   whoami      ตรวจรหัสเข้าใช้งาน → สาขาที่เข้าถึงได้
 *   series      ดูพีเรียดปัจจุบันและเลขที่บัญชีถัดไปของสาขา
 *   saveSettings หน้าตั้งค่า: บันทึกพีเรียด เดือน ช่วงวันที่ และเลขการ์ดเริ่มต้นของสาขา (แยกแต่ละสาขา)
 *   startPeriod เริ่มพีเรียดใหม่ (แอปเวอร์ชันเก่า)
 *   checkAcc    ตรวจว่าเลขที่บัญชีที่แก้เองถูกใช้ไปแล้วหรือยัง
 *   submit      บันทึกการ์ด: ระบบจองเลขที่บัญชีถัดไปให้อัตโนมัติ (หรือใช้เลขที่แก้เอง customAccount ถ้าไม่ซ้ำ) → สร้างโฟลเดอร์/รูป/Slides/PDF → ลงชีต
 *   list        รายการการ์ดที่ทำแล้ว
 *   zip / pdf   ดาวน์โหลดโฟลเดอร์ลูกค้า (.zip) หรือไฟล์ PDF
 *
 * ตั้งค่าครั้งแรก
 *   1) ใส่ ID ไฟล์ Slides template ใน CFG.TEMPLATE_ID
 *   2) ตั้งรหัสเข้าใช้งานใน Script Properties (การตั้งค่าโปรเจกต์ › พร็อพเพอร์ตี้ของสคริปต์) แถวละ 1 รหัส
 *        พร็อพเพอร์ตี้ = KEY_<รหัส>   ค่า = สาขาที่เข้าถึงได้ คั่นด้วยจุลภาค หรือ * = ทุกสาขา
 *        เช่น  KEY_admin-9x7q = *     KEY_zh-4821 = ZH     KEY_sdls-3310 = SD,LS
 *      (รหัสไม่อยู่ในโค้ด จึงไม่หลุดขึ้น GitHub)
 *   3) รัน checkTemplate() หนึ่งครั้งเพื่ออนุญาตสิทธิ์ (รวมสิทธิ์ UrlFetch สำหรับสร้าง QR)
 *   4) Deploy > Web app (Execute as: Me, Who has access: Anyone) แล้วนำ URL /exec ไปใส่ใน index.html
 */

const CFG = {
  TEMPLATE_ID: {
    DEFAULT: '12dTUbEluaXC25zgDAbIB2rVdZx3G-hB4RmzWwWtbC-g',
    // ZH: '',
  },
  // รหัสเข้าใช้งานเก็บใน Script Properties: KEY_<รหัส> = ZH,APT หรือ *  (ดูคำอธิบายด้านบน)
  KEY_PREFIX: 'KEY_',
  BRANCHES: ['ZH', 'APT', 'SD', 'LS', 'JK', 'NT', 'TG', 'DLG'],
  ROOT_FOLDER_ID: '',      // ว่าง = สร้าง "PBD Customer Card" ใน My Drive
  SHEET_ID: '',            // ว่าง = สร้างให้อัตโนมัติ
  BRANCH_FOLDER_PREFIX: 'ข้อมูลการ์ด',
  TZ: 'Asia/Bangkok',
  MAX_ZIP_MB: 40,
};

const SLOTS = [
  { key: 'idcard',      no: 1, label: 'หลักฐาน',         crop: false },
  { key: 'order',       no: 2, label: 'ใบสั่งซื้อ',       crop: false },
  { key: 'custProduct', no: 3, label: 'ลูกค้าคู่สินค้า',  crop: true  },
  { key: 'house',       no: 4, label: 'บ้านลูกค้า',      crop: true  },
  { key: 'map',         no: 5, label: 'แผนที่',          crop: false },
  { key: 'qrCustomer',  no: 6, label: 'QRCustomer',     crop: false },
  { key: 'qrMap',       no: 7, label: 'QRMap',          crop: false },
];

function slotForPlaceholder_(t) {
  if (t.indexOf('map') > -1) return 'qrMap';
  if (t.indexOf('qr') > -1) return 'qrCustomer';
  if (t.indexOf('ลูกค้าคู่') > -1 || t.indexOf('คู่กับสินค้า') > -1) return 'custProduct';
  if (t.indexOf('บ้าน') > -1) return 'house';
  if (t.indexOf('ใบสั่งซื้อ') > -1 || t.indexOf('ออเดอร์') > -1) return 'order';
  if (t.indexOf('หลักฐาน') > -1 || t.indexOf('บัตร') > -1) return 'idcard';
  return null;
}

const SHEET_HEADERS = [
  'ประทับเวลา', 'สาขา', 'เลขที่บัญชี', 'พีเรียดที่', 'โซน', 'ชื่อเซลล์', 'ชื่อซุปเปอร์ไวเซอร์', 'ชื่อผู้จัดการ',
  'เลขประจำตัวประชาชน', 'ชื่อ-นามสกุล ลูกค้า', 'เบอร์โทรศัพท์', 'ที่อยู่ตามบัตร', 'ที่อยู่ปัจจุบัน', 'ลักษณะบ้าน',
  'ระยะทาง', 'จุดสังเกต', 'URL Google Map', 'สินค้า', 'รุ่น', 'พ้อย', 'เลขไอดีกล้อง',
  'ราคาเงินสด', 'ราคาเช่าซื้อ', 'ดาวน์แล้ว', 'เงื่อนไขการชำระ (เดือน)', 'ชำระเดือนละ', 'ค่าธรรมเนียมเช่าซื้อ/เดือน',
  'ลิงก์โฟลเดอร์', 'ลิงก์ PDF', 'ลิงก์ Slides', 'ผู้ส่ง', 'Bill ID', 'POS Customer ID', 'สถานะการ์ด', 'ข้อผิดพลาด', 'POS ชิ้น',
];
const SERIES_HEADERS = ['สาขา', 'พีเรียดที่', 'เลขเริ่มต้น', 'เลขล่าสุดที่ใช้', 'เลขถัดไป', 'จำนวนการ์ด', 'เริ่มเมื่อ', 'สถานะ',
  'เดือน', 'วันที่เริ่ม', 'วันที่สิ้นสุด', 'แก้ไขเมื่อ'];
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const ACTIVE = 'ใช้งาน', CLOSED = 'ปิดแล้ว';

/* ======================= Web endpoints ======================= */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('PBD Customer Card')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  let req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ ok: false, error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' }); }
  return json_(api(req));
}

/** จุดเดียวที่แอปเรียก (ทั้ง fetch และ google.script.run) */
function api(req) {
  req = req || {};
  try {
    const allowed = auth_(req.key);
    const action = req.action || 'submit';
    if (action === 'whoami') return { ok: true, branches: allowed };
    if (action === 'list') return { ok: true, rows: listCards_(allowed, req.branch), folders: branchFolders_(allowed) };
    if (action === 'zip') return zipFolder_(allowed, req.account);
    if (action === 'pdf') return pdfFile_(allowed, req.account);
    if (action === 'posPending') return Object.assign({ ok: true }, posPendingRange_(allowed, req.branch));   // Pos.gs
    if (action === 'settings') return { ok: true, settings: settingsAll_(allowed) };
    if (action === 'posBill') return posBill_(allowed, req.billId);                              // Pos.gs
    if (action === 'retry') return retryJob_(allowed, req.account);
    if (action === 'mapPos') return mapPos_(req.url);                                            // อ่านพิกัดหมุดจากลิงก์ Google Maps
    if (action === 'mapInfo') return mapInfo_(req.url, req.ll, req.near);                        // พิกัด + สถานที่ใกล้เคียงจากหมุด

    const branch = branchOf_(req, allowed);
    if (action === 'series') return { ok: true, series: publicSeries_(getActiveSeries_(branch)) };
    if (action === 'checkAcc') return checkAcc_(req.account);

    const lock = LockService.getScriptLock();
    lock.waitLock(90000);
    try {
      if (action === 'saveSettings') return saveSettings_(branch, req);
      if (action === 'startPeriod') return startPeriod_(branch, req.period, req.start);
      if (action === 'submit') return Object.assign({ ok: true }, createCard(req, branch));
    } finally { lock.releaseLock(); }
    throw new Error('ไม่รู้จักคำสั่ง: ' + action);
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

function auth_(key) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const hasAny = Object.keys(props).some(p => p.indexOf(CFG.KEY_PREFIX) === 0);
  if (!hasAny) throw new Error('ยังไม่ได้ตั้งรหัสเข้าใช้งาน (Script Properties: KEY_<รหัส>)');
  const k = clean_(key);
  const val = k ? props[CFG.KEY_PREFIX + k] : null;
  if (val == null) throw new Error('รหัสเข้าใช้งานไม่ถูกต้อง');
  const b = String(val).split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(String);
  if (!b.length) throw new Error('รหัสนี้ยังไม่ได้กำหนดสาขา');
  return b.indexOf('*') > -1 ? CFG.BRANCHES.slice() : b;
}

/** รันในเอดิเตอร์: ดูว่าตั้งรหัสไว้กี่รหัส และแต่ละรหัสเข้าสาขาไหน (ไม่แสดงตัวรหัสเต็ม) */
function listAccessKeys() {
  const props = PropertiesService.getScriptProperties().getProperties();
  const rows = Object.keys(props).filter(p => p.indexOf(CFG.KEY_PREFIX) === 0).map(p => {
    const k = p.slice(CFG.KEY_PREFIX.length);
    return (k.length > 4 ? k.slice(0, 2) + '***' + k.slice(-2) : '***') + ' → ' + props[p];
  });
  Logger.log(rows.length ? rows.join('\n') : 'ยังไม่มีรหัส: เพิ่มพร็อพเพอร์ตี้ KEY_<รหัส> = สาขา');
}

function branchOf_(req, allowed) {
  const b = clean_(req.branch || (req.fields && req.fields.branch)).toUpperCase();
  if (!b) throw new Error('ไม่ได้ระบุสาขา');
  if (allowed.indexOf(b) < 0) throw new Error('รหัสนี้ไม่มีสิทธิ์สาขา ' + b);
  return b;
}

/* ======================= เลขที่บัญชี / พีเรียด ======================= */

function parseAcc_(acc) {
  const m = clean_(acc).toUpperCase().replace(/\s+/g, '').match(/^([A-Z]+)(\d+)$/);
  if (!m) throw new Error('รูปแบบเลขที่บัญชีไม่ถูกต้อง (ตัวอักษรตามด้วยตัวเลข เช่น ZH2620221)');
  return { prefix: m[1], digits: m[2] };
}
function nextAcc_(acc) {
  const p = parseAcc_(acc);
  const n = String(Number(p.digits) + 1);
  return p.prefix + (n.length < p.digits.length ? ('0'.repeat(p.digits.length - n.length) + n) : n);
}

/** เลขที่บัญชีที่พนักงานแก้เอง → ตัวพิมพ์ใหญ่ ไม่มีช่องว่าง (ตัวอักษรตามด้วยตัวเลข) */
function customAcc_(v) {
  const p = parseAcc_(v);
  return p.prefix + p.digits;
}

/** แอปถามก่อนบันทึกว่าเลขที่แก้เองถูกใช้ไปแล้วหรือยัง */
function checkAcc_(v) {
  const acc = customAcc_(v);
  return { ok: true, account: acc, used: accountsUsed_().has(acc) };
}

function getSeriesSheet_() {
  const ss = getSheet_().getParent();
  let sh = ss.getSheetByName('Series');
  if (!sh) {
    sh = ss.insertSheet('Series');
    sh.appendRow(SERIES_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, SERIES_HEADERS.length).setFontWeight('bold').setBackground('#151515').setFontColor('#ffffff');
    sh.getRange('C:E').setNumberFormat('@');
  }
  if (sh.getLastColumn() < SERIES_HEADERS.length) {          // ชีตเดิม: เพิ่มคอลัมน์ เดือน / ช่วงวันที่
    sh.getRange(1, 1, 1, SERIES_HEADERS.length).setValues([SERIES_HEADERS])
      .setFontWeight('bold').setBackground('#151515').setFontColor('#ffffff');
  }
  sh.getRange('J:K').setNumberFormat('@');
  return sh;
}

function getActiveSeries_(branch) {
  const sh = getSeriesSheet_();
  const v = sh.getDataRange().getDisplayValues();
  for (let i = v.length - 1; i >= 1; i--) {
    if (v[i][0] === branch && v[i][7] === ACTIVE) {
      return { row: i + 1, branch: v[i][0], period: v[i][1], start: v[i][2], lastUsed: v[i][3],
               next: v[i][4], count: Number(v[i][5]) || 0, startedAt: v[i][6],
               month: v[i][8] || '', from: isoDate_(v[i][9]), to: isoDate_(v[i][10]), savedAt: v[i][11] || '' };
    }
  }
  return null;
}
function publicSeries_(s) { if (!s) return null; const o = Object.assign({}, s); delete o.row; return o; }

function startPeriod_(branch, period, start) {
  period = clean_(period);
  if (!period) throw new Error('กรุณาระบุพีเรียดที่');
  const p = parseAcc_(start);
  const acc = p.prefix + p.digits;
  if (accountsUsed_().has(acc)) throw new Error('เลขที่บัญชี ' + acc + ' ถูกใช้ไปแล้ว กรุณาใช้เลขอื่น');

  const sh = getSeriesSheet_();
  const old = getActiveSeries_(branch);
  if (old) sh.getRange(old.row, 8).setValue(CLOSED);
  sh.appendRow([branch, period, acc, '', acc, 0, now_(), ACTIVE].concat(old ? [old.month, old.from, old.to, now_()] : ['', '', '', now_()]));
  return { ok: true, series: publicSeries_(getActiveSeries_(branch)), closed: publicSeries_(old) };
}

/* ---------- หน้าตั้งค่า (แยกแต่ละสาขา) ---------- */

/** ค่าที่ตั้งไว้ของทุกสาขาที่รหัสนี้ดูแล { ZH: {...} | null } */
function settingsAll_(allowed) {
  const out = {};
  allowed.forEach(b => { out[b] = publicSeries_(getActiveSeries_(b)); });
  return out;
}

/**
 * บันทึกหน้าตั้งค่าของสาขา
 *   พีเรียดและเลขเริ่มต้นเดิม → แก้เดือน / ช่วงวันที่ในแถวเดิม (เลขรันต่อ)
 *   พีเรียดเดิม ยังไม่ได้ทำการ์ดสักใบ → แก้เลขเริ่มต้นในแถวเดิมได้
 *   นอกนั้น (พีเรียดใหม่ หรือเปลี่ยนเลขหลังทำการ์ดแล้ว) → ปิดชุดเดิม เริ่มรันเลขชุดใหม่
 */
function saveSettings_(branch, req) {
  const period = clean_(req.period);
  if (!period) throw new Error('กรุณาระบุพีเรียดที่');
  const month = clean_(req.month);
  if (TH_MONTHS.indexOf(month) < 0) throw new Error('กรุณาเลือกเดือน');
  const from = isoDate_(req.from), to = isoDate_(req.to);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('กรุณาระบุวันที่ ถึง วันที่');
  if (from > to) throw new Error('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด');
  const p = parseAcc_(req.start);
  const acc = p.prefix + p.digits;

  const sh = getSeriesSheet_();
  const old = getActiveSeries_(branch);
  const tail = [month, from, to, now_()];
  let mode;
  if (old && old.period === period && String(old.start).toUpperCase() === acc) {
    sh.getRange(old.row, 9, 1, 4).setValues([tail]);
    mode = 'updated';
  } else if (old && old.period === period && !old.count) {
    if (accountsUsed_().has(acc)) throw new Error('เลขการ์ด ' + acc + ' ถูกใช้ไปแล้ว กรุณาใช้เลขอื่น');
    sh.getRange(old.row, 3, 1, 3).setValues([[acc, '', acc]]);
    sh.getRange(old.row, 9, 1, 4).setValues([tail]);
    mode = 'updated';
  } else {
    if (accountsUsed_().has(acc)) throw new Error('เลขการ์ด ' + acc + ' ถูกใช้ไปแล้ว กรุณาใช้เลขอื่น');
    if (old) sh.getRange(old.row, 8).setValue(CLOSED);
    sh.appendRow([branch, period, acc, '', acc, 0, now_(), ACTIVE].concat(tail));
    mode = 'new';
  }
  return { ok: true, mode: mode, series: publicSeries_(getActiveSeries_(branch)), closed: mode === 'new' ? publicSeries_(old) : null };
}

/** วันที่จากชีต/แอป → yyyy-MM-dd (รับ yyyy-m-d และ d/m/yyyy ทั้ง ค.ศ. และ พ.ศ.) */
function isoDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd');
  const s = clean_(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { let y = Number(m[1]); if (y > 2400) y -= 543; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2); }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) { let y = Number(m[3]); if (y > 2400) y -= 543; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return s;
}

/** โฟลเดอร์การ์ดใน Drive ของแต่ละสาขา (ข้อมูลการ์ดZH, ...) — ไม่สร้างใหม่ ถ้ายังไม่มีให้ค่าว่าง */
function branchFolders_(allowed) {
  const out = {};
  try {
    const root = getRootFolder_();
    allowed.forEach(b => {
      const it = root.getFoldersByName(CFG.BRANCH_FOLDER_PREFIX + b);
      out[b] = it.hasNext() ? it.next().getUrl() : '';
    });
  } catch (e) { /* ไม่มีสิทธิ์ Drive ก็ยังแสดงรายการได้ */ }
  return out;
}

function accountsUsed_() {
  const sh = getSheet_();
  const n = sh.getLastRow();
  const set = new Set();
  if (n < 2) return set;
  sh.getRange(2, 3, n - 1, 1).getDisplayValues().forEach(r => r[0] && set.add(String(r[0]).toUpperCase()));
  return set;
}

/* ======================= สร้างการ์ด (2 ขั้น) ======================= */
/*
 * ขั้น 1  submit (เร็ว, อยู่ใน lock): จองเลขที่บัญชี → สร้างโฟลเดอร์ + เก็บรูป → ลงชีต Cards (สถานะ "กำลังสร้างการ์ด")
 *         → เพิ่มงานในแท็บ Jobs → ตอบแอปทันที
 * ขั้น 2  processJobs (เบื้องหลัง, trigger): คัดลอก template → ใส่ข้อความ/รูป → PDF → อัปเดตชีต Cards เป็น "เสร็จ"
 */
const JOB_HEADERS = ['เลขที่บัญชี', 'สาขา', 'สร้างเมื่อ', 'สถานะ', 'ครั้งที่ลอง', 'ข้อผิดพลาด', 'Folder ID', 'Client ID', 'เสร็จเมื่อ', 'ข้อมูล (JSON)'];
const JOB_WAIT = 'รอสร้าง', JOB_RUN = 'กำลังสร้าง', JOB_DONE = 'เสร็จ', JOB_FAIL = 'ผิดพลาด';
const CARD_PENDING = 'กำลังสร้างการ์ด', CARD_DONE = 'เสร็จ', CARD_FAIL = 'ผิดพลาด';
const JOB_MAX_TRIES = 3;

function createCard(req, branch) {
  const f = Object.assign({}, req.fields || {});
  const fullName = clean_(f.name);
  if (!fullName) throw new Error('กรุณากรอกชื่อ-นามสกุล ลูกค้า');

  // ส่งซ้ำ (เน็ตหลุดตอนรอคำตอบ) → คืนผลเดิม ไม่จองเลขใหม่
  const clientId = clean_(req.clientId);
  if (clientId) {
    const prev = findJobByClient_(clientId);
    if (prev) return { account: prev.account, name: prev.name, folderUrl: prev.folderUrl, status: prev.status, duplicate: true,
                       series: publicSeries_(getActiveSeries_(branch)) };
  }

  // บิล POS: การ์ด 1 ใบต่อสินค้า 1 ชิ้น — ชิ้นเดียวกันทำการ์ดได้ครั้งเดียว (Pos.gs)
  const billId = clean_(req.posBillId);
  const posUnit = billId ? claimPosUnit_(billId, clean_(req.posUnit), f.model, f.product) : '';

  // จองเลขที่บัญชี (อยู่ใน lock แล้ว จึงไม่ซ้ำกัน)
  //   พนักงานแก้เลขเองในฟอร์ม (customAccount) → ใช้เลขนั้น ถ้าซ้ำกับการ์ดที่มีอยู่จะไม่บันทึก
  //   ไม่ได้แก้ → เลขถัดไปของสาขา (ข้ามเลขที่ถูกใช้แล้ว)
  const series = getActiveSeries_(branch);
  if (!series) throw new Error('สาขา ' + branch + ' ยังไม่ได้ตั้งค่าพีเรียด กรุณาไปที่หน้า "ตั้งค่า" แล้วใส่พีเรียดและเลขการ์ดเริ่มต้น');
  const used = accountsUsed_();
  const custom = req.customAccount ? customAcc_(req.customAccount) : '';
  if (custom && used.has(custom)) throw new Error('เลขที่บัญชี ' + custom + ' ถูกใช้ไปแล้ว กรุณาใช้เลขอื่น');
  let acc = series.next, guard = 0;
  while (used.has(acc) && guard++ < 1000) acc = nextAcc_(acc);
  const isCustom = !!custom && custom !== acc;
  if (custom) acc = custom;
  f.account = acc;
  f.period = series.period;

  const custName = withKhun_(fullName);
  const baseName = safeName_(acc + '_' + custName);
  const pf = periodFolders_(branch, series);
  const folder = pf.customers.createFolder(baseName);

  // เก็บรูปลงโฟลเดอร์ทันที (QR ลูกค้าใช้ของแอปเฉพาะเมื่อสร้างจากเลขเดียวกัน)
  const imgs = req.images || {};
  const fileIds = {};
  SLOTS.forEach(s => {
    if (!imgs[s.key]) return;
    if (s.key === 'qrCustomer' && clean_(req.expectedAccount).toUpperCase() !== acc) return;
    fileIds[s.key] = folder.createFile(dataUrlToBlob_(imgs[s.key], s.no + '_' + s.label + '_' + custName)).getId();
  });

  // อัปเดตพีเรียด — เลขที่แก้เอง ไม่เลื่อนตัวรันของสาขา (เลขอัตโนมัติจะข้ามเลขที่ถูกใช้ไปแล้วเอง)
  const sr = getSeriesSheet_().getRange(series.row, 4, 1, 3);
  if (isCustom) sr.setValues([[acc, series.next, series.count + 1]]);
  else sr.setValues([[acc, nextAcc_(acc), series.count + 1]]);

  // ลงชีต Cards (ยังไม่มีลิงก์ PDF)
  const res = { folderUrl: folder.getUrl(), pdfUrl: '', slidesUrl: '', status: CARD_PENDING, error: '' };
  logRow_(branch, acc, custName, f, res, req.sender, billId, clean_(req.posCustomerId), posUnit);

  // เพิ่มงานสร้างการ์ด
  const job = { branch: branch, fields: f, fileIds: fileIds, baseName: baseName,
                pdfFolderId: pf.pdf.getId(), slideFolderId: pf.slide.getId() };
  getJobsSheet_().appendRow([acc, branch, now_(), JOB_WAIT, 0, '', folder.getId(), clientId, '', JSON.stringify(job)]);
  kickJobs_();

  return { account: acc, period: series.period, name: baseName, folderUrl: folder.getUrl(), status: CARD_PENDING,
           posBillId: billId, posUnit: posUnit, series: publicSeries_(getActiveSeries_(branch)) };
}

/* ---------- งานเบื้องหลัง ---------- */

/** trigger เรียกฟังก์ชันนี้ (ห้ามเปลี่ยนชื่อ) */
function processJobs() {
  const cache = CacheService.getScriptCache();
  if (cache.get('JOBS_RUNNING')) return;
  cache.put('JOBS_RUNNING', '1', 360);
  try {
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'processJobs').forEach(t => ScriptApp.deleteTrigger(t));
  } catch (e) { /* ยังไม่ได้อนุญาตสิทธิ์ trigger */ }
  PropertiesService.getScriptProperties().deleteProperty('KICK_AT');
  const t0 = Date.now();
  try {
    let job;
    while (Date.now() - t0 < 4.5 * 60 * 1000 && (job = nextJob_())) runJob_(job);
  } finally {
    cache.remove('JOBS_RUNNING');
  }
  if (nextJob_()) kickJobs_();
}

/** trigger สำรองทุก 10 นาที (ติดตั้งด้วย installTriggers) */
function processJobsSafety() { processJobs(); }

function kickJobs_() {
  const p = PropertiesService.getScriptProperties();
  const at = Number(p.getProperty('KICK_AT') || 0);
  if (Date.now() - at < 3 * 60 * 1000) return;
  try {
    ScriptApp.newTrigger('processJobs').timeBased().after(5 * 1000).create();
    p.setProperty('KICK_AT', String(Date.now()));
  } catch (e) { /* ไม่มีสิทธิ์สร้าง trigger → trigger สำรองจะมาทำ */ }
}

function getJobsSheet_() {
  const ss = getSheet_().getParent();
  let sh = ss.getSheetByName('Jobs');
  if (!sh) {
    sh = ss.insertSheet('Jobs');
    sh.appendRow(JOB_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, JOB_HEADERS.length).setFontWeight('bold').setBackground('#151515').setFontColor('#ffffff');
  }
  return sh;
}

function nextJob_() {
  const v = getJobsSheet_().getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (v[i][3] === JOB_WAIT) return { row: i + 1, account: String(v[i][0]), tries: Number(v[i][4]) || 0, folderId: v[i][6], data: v[i][9] };
  }
  return null;
}

function findJobByClient_(clientId) {
  const sh = getJobsSheet_();
  const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i >= 1; i--) {
    if (String(v[i][7]) === clientId) {
      let name = '';
      try { name = JSON.parse(v[i][9]).baseName; } catch (e) {}
      const folderUrl = v[i][6] ? 'https://drive.google.com/drive/folders/' + v[i][6] : '';
      return { account: String(v[i][0]), name: name, folderUrl: folderUrl, status: v[i][3] === JOB_DONE ? CARD_DONE : CARD_PENDING };
    }
  }
  return null;
}

function runJob_(job) {
  const js = getJobsSheet_();
  js.getRange(job.row, 4).setValue(JOB_RUN);
  SpreadsheetApp.flush();
  let copy = null;
  try {
    const d = JSON.parse(job.data);
    const out = renderCard_(d, job.folderId, c => { copy = c; });
    js.getRange(job.row, 4, 1, 3).setValues([[JOB_DONE, job.tries + 1, '']]);
    js.getRange(job.row, 9).setValue(now_());
    updateCardRow_(job.account, { 'ลิงก์ PDF': out.pdfUrl, 'ลิงก์ Slides': out.slidesUrl, 'สถานะการ์ด': CARD_DONE, 'ข้อผิดพลาด': '' });
  } catch (err) {
    if (copy) { try { copy.setTrashed(true); } catch (e) {} }   // Slides ที่ทำไม่เสร็จ → ถังขยะ
    const tries = job.tries + 1, msg = String(err && err.message || err);
    const fail = tries >= JOB_MAX_TRIES;
    js.getRange(job.row, 4, 1, 3).setValues([[fail ? JOB_FAIL : JOB_WAIT, tries, msg]]);
    updateCardRow_(job.account, { 'สถานะการ์ด': fail ? CARD_FAIL : CARD_PENDING, 'ข้อผิดพลาด': msg });
  }
  SpreadsheetApp.flush();
}

function renderCard_(d, folderId, onCopy) {
  const f = d.fields, branch = d.branch, acc = f.account;
  const custName = withKhun_(clean_(f.name));
  const folder = DriveApp.getFolderById(folderId);

  const blobs = {};
  Object.keys(d.fileIds || {}).forEach(k => { blobs[k] = DriveApp.getFileById(d.fileIds[k]).getBlob(); });
  if (!blobs.qrCustomer) {
    const q = qrDataUrl_(acc);
    if (q) { const b = dataUrlToBlob_(q, '6_QRCustomer_' + custName); folder.createFile(b); blobs.qrCustomer = b; }
  }

  // PDF / Slides เก็บรวมในโฟลเดอร์ของพีเรียด (งานเก่าที่ไม่มีค่านี้ → เก็บในโฟลเดอร์ลูกค้าเหมือนเดิม)
  const pdfFolder = d.pdfFolderId ? DriveApp.getFolderById(d.pdfFolderId) : folder;
  const slideFolder = d.slideFolderId ? DriveApp.getFolderById(d.slideFolderId) : folder;

  const baseName = d.baseName;
  const ver = nextVersion_(pdfFolder, baseName);
  const cardName = ver > 1 ? baseName + ' (แก้ไข' + ver + ')' : baseName;
  const tplId = CFG.TEMPLATE_ID[branch] || CFG.TEMPLATE_ID.DEFAULT;
  if (!tplId || /ใส่_ID/.test(tplId)) throw new Error('ยังไม่ได้ตั้งค่า TEMPLATE_ID ใน Code.gs');
  const copy = DriveApp.getFileById(tplId).makeCopy(cardName, slideFolder);
  onCopy(copy);
  const pres = SlidesApp.openById(copy.getId());

  const address = f.sameAddress ? clean_(f.address) : (clean_(f.currentAddress) || clean_(f.address));
  const text = {
    'เลขที่บัญชี': acc, 'พีเรียดที่': clean_(f.period), 'โซน': clean_(f.zone),
    'ชื่อเซลล์': clean_(f.saleName), 'ชื่อซุปเปอร์ไวเซอร์': clean_(f.supName), 'ชื่อผู้จัดการ': clean_(f.bmName),
    'ชื่อ-นามสกุล ลูกค้า': custName, 'ที่อยู่': address, 'โทรศัพท์': clean_(f.phone),
    'สินค้า': clean_(f.product), 'รุ่น': clean_(f.model), 'พ้อย': clean_(f.point), 'เลขไอดีกล้อง': clean_(f.cameraId),
    'ราคาเงินสด': money_(f.cashPrice), 'ราคาเช่าซื้อ': money_(f.hpPrice), 'ดาวน์แล้ว': money_(f.down),
    'ชำระเดือนละ': money_(f.monthly), 'เงื่อนไขการชำระ': clean_(f.term), 'ค่าธรรมเนียมเช่าซื้อ': money_(f.fee),
  };
  Object.keys(text).forEach(k => pres.replaceAllText('<<' + k + '>>', text[k] || ''));

  pres.getSlides().forEach(slide => {
    allElements_(slide.getPageElements()).forEach(el => {
      if (el.getPageElementType() !== SlidesApp.PageElementType.SHAPE) return;
      const shape = el.asShape();
      const raw = shape.getText().asString();
      if (raw.indexOf('<<') < 0 || raw.indexOf('แนบ') < 0) return;
      const key = slotForPlaceholder_(raw.replace(/\s+/g, '').toLowerCase());
      const slot = SLOTS.filter(s => s.key === key)[0];
      if (slot && blobs[key]) shape.replaceWithImage(blobs[key], slot.crop);
      else shape.getText().setText('');
    });
  });
  pres.saveAndClose();

  const pdf = pdfFolder.createFile(copy.getAs(MimeType.PDF).setName(cardName + '.pdf'));
  return { pdfUrl: pdf.getUrl(), slidesUrl: copy.getUrl(), name: cardName };
}

/** อัปเดตแถวล่าสุดของเลขที่บัญชีในชีต Cards ตามชื่อหัวคอลัมน์ */
function updateCardRow_(acc, values) {
  const sh = getSheet_();
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const accs = sh.getRange(1, 3, sh.getLastRow(), 1).getDisplayValues();
  for (let i = accs.length - 1; i >= 1; i--) {
    if (String(accs[i][0]).toUpperCase() === acc) {
      Object.keys(values).forEach(k => { const c = h.indexOf(k); if (c > -1) sh.getRange(i + 1, c + 1).setValue(values[k]); });
      return;
    }
  }
}

/** แอดมินกด "ลองใหม่" สำหรับการ์ดที่สร้างไม่สำเร็จ */
function retryJob_(allowed, account) {
  const r = findCard_(allowed, account);
  const sh = getJobsSheet_();
  const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i >= 1; i--) {
    if (String(v[i][0]).toUpperCase() === r.account) {
      sh.getRange(i + 1, 4, 1, 3).setValues([[JOB_WAIT, 0, '']]);
      updateCardRow_(r.account, { 'สถานะการ์ด': CARD_PENDING, 'ข้อผิดพลาด': '' });
      kickJobs_();
      return { ok: true };
    }
  }
  throw new Error('ไม่พบงานสร้างการ์ดของเลขที่บัญชี ' + r.account);
}


/* ================= แผนที่: อ่านพิกัดจากลิงก์ Google Maps (รวมลิงก์สั้น maps.app.goo.gl) ================= */
function mapPos_(url) {
  let u = mapLink_(url);
  if (!/^https?:\/\//i.test(u)) return { ok: true, ll: mapLatLng_(u), url: u };
  let ll = mapLatLng_(u);
  for (let hop = 0; !ll && hop < 6; hop++) {
    const host = (u.match(/^https?:\/\/([^\/?#:]+)/i) || [])[1] || '';
    if (!/(^|\.)(goo\.gl|g\.co|google\.[a-z]{2,3}(\.[a-z]{2})?)$/i.test(host)) throw new Error('ลิงก์นี้ไม่ใช่ลิงก์ Google Maps');
    if (/^consent\./i.test(host)) {   // หน้ายินยอมคุกกี้ → ไปลิงก์จริงใน continue=
      const c = u.match(/[?&]continue=([^&]+)/);
      if (!c) break;
      u = decodeURIComponent(c[1]); ll = mapLatLng_(u); continue;
    }
    const r = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true, headers: { 'Accept-Language': 'th,en;q=0.8' } });
    const code = r.getResponseCode(), h = r.getAllHeaders();
    let loc = h.Location || h.location;
    if (Array.isArray(loc)) loc = loc[0];
    if (code >= 300 && code < 400 && loc) {
      loc = String(loc);
      if (loc.charAt(0) === '/') loc = (u.match(/^https?:\/\/[^\/]+/i) || [''])[0] + loc;
      u = loc; ll = mapLatLng_(u); continue;
    }
    if (code === 200) {   // หน้าสถานที่: หมุดอยู่ในรูปแผนที่ย่อ (markers= / center=)
      const html = r.getContentText();
      const m = html.match(/markers=(-?\d{1,3}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i) || html.match(/center=(-?\d{1,3}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i);
      ll = m ? mapLatLng_(m[1] + ',' + m[2]) : mapLatLng_(html.slice(0, 20000).match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s<>\\]+/) || '');
    }
    break;
  }
  return { ok: true, ll: ll, url: u };
}

/** พิกัดหมุด + ข้อความ "สถานที่ใกล้เคียง (จุดสังเกต)" จากลิงก์ Google Maps
 *  จุดสังเกต = ชื่อสถานที่ในลิงก์ (ถ้ามี) หรือสถานที่ตรงหมุด หรือสถานที่ที่มีชื่อใกล้สุดในรัศมี 3 กม. (Google Places) แล้วตามด้วย (ต. อ. จ.) */
function mapInfo_(url, ll, near) {
  let p;
  try { p = mapPos_(url); } catch (e) { if (!mapLatLng_(ll)) throw e; p = { ok: true, ll: null, url: mapLink_(url) }; }
  const pin = mapLatLng_(ll) || p.ll;
  const out = { ok: true, ll: pin, url: p.url, landmark: '' };
  if (near === false || !pin) return out;
  const named = mapPlaceName_(p.url) || mapPlaceName_(url);
  const g = nearPlace_(pin);
  let spot = named || g.spot;
  if (!spot) {                                   // ไม่มีสถานที่ตรงหมุด → สถานที่ที่มีชื่อใกล้ที่สุดในรัศมี 3 กม. (Google Places)
    const o = placesNear_(pin, NEAR_RADIUS_M);
    if (o) spot = o.name + ' ห่าง ' + (o.km < 1 ? Math.max(10, Math.round(o.km * 100) * 10) + ' ม.' : o.km.toFixed(1) + ' กม.');
  }
  spot = spot || g.weak;
  out.landmark = (spot && g.area ? spot + ' (' + g.area + ')' : spot || g.area).slice(0, 120);
  return out;
}

const NEAR_RADIUS_M = 3000;                 // รัศมีหาสถานที่ใกล้เคียงจากหมุด (เมตร)
const PLACES_KEY_PROP = 'PLACES_API_KEY';  // Script Properties: คีย์ Google Places API (ไม่เก็บคีย์ไว้ในโค้ด)

/** สถานที่ที่มีชื่อใกล้หมุดที่สุดในรัศมี (Google Places API · Nearby Search) → { name, km } หรือ null
 *  ยังไม่ตั้งคีย์ / เรียกไม่สำเร็จ → null (ช่องยังได้ ต.อ.จ. ตามเดิม) · แคช 6 ชม. ต่อหมุด เพื่อประหยัดโควตา */
function placesNear_(ll, radius) {
  const key = PropertiesService.getScriptProperties().getProperty(PLACES_KEY_PROP);
  if (!key) return null;
  const a = String(ll).split(',').map(Number);
  const cache = CacheService.getScriptCache(), ck = placesCacheKey_(a, radius);
  const hit = cache.get(ck);
  if (hit) { const h = JSON.parse(hit); return h.name ? h : null; }
  let r;
  try {
    r = UrlFetchApp.fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.location,places.types' },
      payload: JSON.stringify({ languageCode: 'th', regionCode: 'TH', maxResultCount: 20, rankPreference: 'DISTANCE',
        locationRestriction: { circle: { center: { latitude: a[0], longitude: a[1] }, radius: radius } } })
    });
  } catch (e) { console.warn('places: ' + e.message); return null; }
  if (r.getResponseCode() !== 200) { console.warn('places ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300)); return null; }
  const best = placesPick_(JSON.parse(r.getContentText()).places || [], a[0], a[1]);
  cache.put(ck, JSON.stringify(best || {}), 21600);
  return best;
}

function placesCacheKey_(a, radius) { return 'plc1:' + a[0].toFixed(4) + ',' + a[1].toFixed(4) + ':' + radius; }

/** เลือกจุดสังเกตจากผล Places: ใกล้ที่สุด แต่ให้น้ำหนักที่คนรู้จัก (วัด โรงเรียน รพ. ร้านสะดวกซื้อ ปั๊ม ตลาด) ก่อนร้านทั่วไป */
function placesPick_(places, lat, lng) {
  const KEY = /^(buddhist_temple|place_of_worship|church|mosque|hindu_temple|school|primary_school|secondary_school|preschool|university|hospital|police|city_hall|local_government_office|courthouse|post_office|market|gas_station|convenience_store|supermarket|shopping_mall|department_store|bank|train_station|bus_station|tourist_attraction)$/;
  const WEAK = /^(atm|parking|lodging|apartment_building|housing_complex|real_estate_agency|corporate_office)$/;
  const rad = x => x * Math.PI / 180;
  let best = null;
  places.forEach(p => {
    const name = String(p.displayName && p.displayName.text || '').replace(/\s+/g, ' ').trim();
    const t = p.types || [], loc = p.location || {};
    if (!name || loc.latitude == null || loc.longitude == null || /^\d+$/.test(name) || /^[A-Z0-9]{4,}\+[A-Z0-9]{2,}/i.test(name)) return;
    if (t.some(x => WEAK.test(x))) return;                        // ตู้ ATM ที่จอดรถ ฯลฯ ไม่ใช่จุดสังเกต
    const w = t.some(x => KEY.test(x)) ? 0 : 0.3;                    // ร้านทั่วไปต้องใกล้กว่าจุดสังเกตหลักเกิน 300 ม. ถึงจะได้
    const d = 6371 * 2 * Math.asin(Math.sqrt(Math.pow(Math.sin(rad(loc.latitude - lat) / 2), 2) +
              Math.cos(rad(lat)) * Math.cos(rad(loc.latitude)) * Math.pow(Math.sin(rad(loc.longitude - lng) / 2), 2)));
    if (!best || d + w < best.score) best = { name: name.slice(0, 60), km: Math.round(d * 100) / 100, score: d + w };
  });
  if (best) delete best.score;
  return best;
}

/** ชื่อสถานที่ที่ติดมากับลิงก์ เช่น /maps/place/ร้านป้าแดง/@… หรือ ?q=ร้านป้าแดง (ไม่เอาพิกัด/ที่อยู่ล้วน) */
function mapPlaceName_(url) {
  const s = String(url || '');
  const m = s.match(/\/maps\/place\/([^\/@?#]+)/) || s.match(/[?&](?:q|query)=([^&#]+)/);
  if (!m) return '';
  let n = m[1];
  try { n = decodeURIComponent(n.replace(/\+/g, ' ')); } catch (e) { n = n.replace(/\+/g, ' '); }
  n = n.replace(/\s+/g, ' ').trim();
  if (!n || mapLatLng_(n) || /\d°|^[\d\s.,+-]+$|^[A-Z0-9]{4,}\+[A-Z0-9]{2,}/i.test(n)) return '';   // พิกัด / plus code
  return n.split(',')[0].trim().slice(0, 80);   // "ชื่อ, ที่อยู่…" → เอาแต่ชื่อ
}

/** หาสถานที่ใกล้หมุดด้วย Maps service (reverse geocode ภาษาไทย) → { spot, area } (เก็บแคช 6 ชม.) */
function nearPlace_(ll) {
  const cache = CacheService.getScriptCache(), ck = 'near2:' + ll;
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const out = { spot: '', weak: '', area: '' };
  let res;
  try {
    const a = ll.split(',').map(Number);
    res = Maps.newGeocoder().setLanguage('th').setRegion('th').reverseGeocode(a[0], a[1]);
  } catch (e) { return out; }
  if (!res || res.status !== 'OK') return out;
  const first = {};       // ชนิด → ชื่อ (ผลแรกที่ละเอียดที่สุดก่อน)
  const named = n => n && /[A-Za-z\u0E01-\u0E2E]/.test(n) && !/unnamed|ไม่มีชื่อ|^\S{4,}\+\S{2,}/i.test(n);
  (res.results || []).forEach(r => (r.address_components || []).forEach(c => (c.types || []).forEach(t => {
    if (!(t in first) && named(c.long_name)) first[t] = String(c.long_name).trim();
  })));
  out.spot = first.point_of_interest || first.establishment || first.premise || first.natural_feature || first.park || '';
  out.weak = first.neighborhood || first.route || '';   // ใช้เมื่อหาสถานที่ในรัศมีไม่เจอ
  const cut = (s, re) => String(s || '').replace(re, '').trim();
  const prov = cut(first.administrative_area_level_1, /^(จังหวัด|จ\.)\s*/);
  const bkk = /กรุงเทพ/.test(prov);
  const tam = cut(first.sublocality_level_2 || (/^เทศบาล/.test(first.locality || '') ? '' : first.locality), /^(ตำบล|ต\.|แขวง)\s*/);
  const amp = cut(first.administrative_area_level_2 || first.sublocality_level_1, /^(อำเภอ|อ\.|เขต)\s*/);
  out.area = (bkk
    ? [tam && 'แขวง' + tam, amp && 'เขต' + amp, 'กรุงเทพฯ']
    : [tam && tam !== amp && 'ต.' + tam, amp && 'อ.' + amp, prov && 'จ.' + prov]).filter(String).join(' ');
  if (out.spot === tam || out.spot === amp) out.spot = '';
  if (out.weak === tam || out.weak === amp) out.weak = '';
  cache.put(ck, JSON.stringify(out), 21600);
  return out;
}

/** ทดสอบในเอดิเตอร์: ตั้งคีย์ Google Places แล้วหรือยัง และหมุดนี้ได้สถานที่อะไร (ไม่แสดงตัวคีย์) */
function testPlaces(ll) {
  const has = !!PropertiesService.getScriptProperties().getProperty(PLACES_KEY_PROP);
  Logger.log('คีย์ Google Places: ' + (has ? 'ตั้งแล้ว' : 'ยังไม่ได้ตั้ง (Script Properties: ' + PLACES_KEY_PROP + ')'));
  if (!has) return null;
  const pin = ll || '9.0412,99.2833';
  CacheService.getScriptCache().remove(placesCacheKey_(String(pin).split(',').map(Number), NEAR_RADIUS_M));
  const r = placesNear_(pin, NEAR_RADIUS_M);
  Logger.log(JSON.stringify(r));
  return r;
}

/** ทดสอบในเอดิเตอร์: วางลิงก์ Google Maps แล้วดูพิกัด + จุดสังเกตที่จะเติม */
function testMapInfo(url) {
  const r = mapInfo_(url || 'https://www.google.com/maps/place/9.0412,99.2833', null, true);
  Logger.log(JSON.stringify(r));
  return r;
}

/** อ่านพิกัดหมุด "lat,lng" จากลิงก์/ข้อความ Google Maps — ตรงกับ mapLatLng ใน index.html */
function mapLatLng_(text) {
  let s = String(text == null ? '' : text);
  try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { s = s.replace(/\+/g, ' ').replace(/%2C/gi, ','); }
  const N = '(-?\\d{1,3}\\.\\d+)';
  const fix = (a, b) => { const la = Number(a), ln = Number(b);
    return isFinite(la) && isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && (la || ln) ? la + ',' + ln : null; };
  let m, r;
  const last = re => { let x, y = null; re.lastIndex = 0; while ((x = re.exec(s))) y = x; return y; };
  // 1) หมุดของสถานที่ (!3d…!4d…) — ตัวสุดท้ายคือปลายทาง
  m = last(new RegExp('!3d' + N + '!4d' + N, 'g'));
  if (m && (r = fix(m[1], m[2]))) return r;
  // 2) องศา ลิปดา ฟิลิปดา เช่น 7°59'12.3"N 99°23'01.0"E
  m = s.match(/(\d{1,2})°\s*(\d{1,2})['′]\s*([\d.]+)["″]\s*([NS])[\s,]*(\d{1,3})°\s*(\d{1,2})['′]\s*([\d.]+)["″]\s*([EW])/i);
  if (m) { const d = (a, b, c, h) => (Number(a) + Number(b) / 60 + Number(c) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
    if ((r = fix(d(m[1], m[2], m[3], m[4]).toFixed(6), d(m[5], m[6], m[7], m[8]).toFixed(6)))) return r; }
  // 3) พารามิเตอร์ q= / query= / ll= / daddr= / destination= / center= …
  m = s.match(new RegExp('[?&;](?:q|query|ll|sll|daddr|destination|center|markers|cbll)=\\s*(?:loc:)?\\s*' + N + '(?:\\s*,\\s*|\\s+)' + N));
  if (m && (r = fix(m[1], m[2]))) return r;
  // 4) /maps/search/lat,lng หรือ /maps/place/lat,lng (หมุดที่ปักเอง)
  m = s.match(new RegExp('/maps/(?:search|place)/\\s*' + N + '\\s*,\\s*' + N));
  if (m && (r = fix(m[1], m[2]))) return r;
  // 4.1) ปลายทางของลิงก์เส้นทาง (!2m2!1d<lng>!2d<lat>)
  m = last(new RegExp('!2m2!1d' + N + '!2d' + N, 'g'));
  if (m && (r = fix(m[2], m[1]))) return r;
  // 5) @lat,lng = กลางจอแผนที่ (ใช้เมื่อไม่มีหมุดอื่น)
  m = s.match(new RegExp('@' + N + ',' + N));
  if (m && (r = fix(m[1], m[2]))) return r;
  // 6) พิมพ์พิกัดตรงๆ "lat, lng"
  m = s.match(new RegExp('^\\s*' + N + '\\s*,\\s*' + N + '\\s*$'));
  if (m && (r = fix(m[1], m[2]))) return r;
  return null;
}
function mapLink_(text) { const t = String(text == null ? '' : text).trim(); const m = t.match(/https?:\/\/[^\s"'<>]+/); return m ? m[0] : t; }

function qrDataUrl_(text) {
  try {
    const r = UrlFetchApp.fetch('https://quickchart.io/qr?size=600&margin=2&ecLevel=M&text=' + encodeURIComponent(text), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return null;
    return 'data:image/png;base64,' + Utilities.base64Encode(r.getContent());
  } catch (e) { return null; }
}

/* ======================= รายการการ์ด / ดาวน์โหลด ======================= */

function readCards_() {
  const sh = getSheet_();
  const v = sh.getDataRange().getDisplayValues();
  if (v.length < 2) return [];
  const h = v[0], ix = name => h.indexOf(name);
  const I = {
    t: ix('ประทับเวลา'), b: ix('สาขา'), acc: ix('เลขที่บัญชี'), per: ix('พีเรียดที่'), zone: ix('โซน'),
    sale: ix('ชื่อเซลล์'), name: ix('ชื่อ-นามสกุล ลูกค้า'), phone: ix('เบอร์โทรศัพท์'),
    prod: ix('สินค้า'), model: ix('รุ่น'), cam: ix('เลขไอดีกล้อง'), hp: ix('ราคาเช่าซื้อ'),
    folder: ix('ลิงก์โฟลเดอร์'), pdf: ix('ลิงก์ PDF'), bill: ix('Bill ID'), unit: ix('POS ชิ้น'), st: ix('สถานะการ์ด'), err: ix('ข้อผิดพลาด'),
  };
  const latest = {};
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const acc = String(r[I.acc] || '').toUpperCase();
    if (!acc) continue;
    latest[acc] = {
      time: r[I.t], branch: r[I.b], account: acc, period: r[I.per], zone: r[I.zone], sale: r[I.sale],
      name: r[I.name], phone: r[I.phone], product: r[I.prod], model: r[I.model], cameraId: r[I.cam],
      hpPrice: r[I.hp], folderUrl: r[I.folder], pdfUrl: r[I.pdf], billId: I.bill > -1 ? r[I.bill] : '', posUnit: I.unit > -1 ? r[I.unit] : '',
      status: (I.st > -1 && r[I.st]) || (r[I.pdf] ? CARD_DONE : CARD_PENDING), error: I.err > -1 ? r[I.err] : '',
      versions: (latest[acc] ? latest[acc].versions : 0) + 1,
    };
  }
  return Object.keys(latest).map(k => latest[k]);
}

function listCards_(allowed, branch) {
  const b = clean_(branch).toUpperCase();
  return readCards_()
    .filter(r => allowed.indexOf(r.branch) > -1 && (!b || r.branch === b))
    .sort((a, c) => (a.time < c.time ? 1 : -1));
}

function findCard_(allowed, account) {
  const acc = clean_(account).toUpperCase();
  const r = readCards_().filter(x => x.account === acc)[0];
  if (!r) throw new Error('ไม่พบการ์ดเลขที่บัญชี ' + acc);
  if (allowed.indexOf(r.branch) < 0) throw new Error('รหัสนี้ไม่มีสิทธิ์สาขา ' + r.branch);
  return r;
}
function idFromUrl_(u) { const m = String(u || '').match(/(?:folders\/|\/d\/|id=)([\w-]{20,})/); return m ? m[1] : ''; }

function zipFolder_(allowed, account) {
  const r = findCard_(allowed, account);
  const folder = DriveApp.getFolderById(idFromUrl_(r.folderUrl));
  const blobs = [];
  let size = 0;
  const it = folder.getFiles();
  while (it.hasNext()) {
    const file = it.next();
    if (file.getMimeType().indexOf('application/vnd.google-apps') === 0) continue;   // ข้าม Slides (มี PDF แล้ว)
    size += file.getSize();
    if (size > CFG.MAX_ZIP_MB * 1024 * 1024) throw new Error('โฟลเดอร์ใหญ่เกิน ' + CFG.MAX_ZIP_MB + ' MB กรุณาดาวน์โหลดจาก Google Drive');
    blobs.push(file.getBlob().setName(file.getName()));
  }
  // การ์ดใหม่เก็บ PDF ไว้ในโฟลเดอร์ "ข้อมูลลูกค้าPDF" → ใส่ PDF ลงใน zip ด้วยเหมือนเดิม
  const pdfId = idFromUrl_(r.pdfUrl);
  if (pdfId) {
    try {
      const pf = DriveApp.getFileById(pdfId);
      const inFolder = pf.getParents().hasNext() && pf.getParents().next().getId() === folder.getId();
      if (!inFolder) { size += pf.getSize(); blobs.push(pf.getBlob().setName(pf.getName())); }
    } catch (e) { /* ไม่พบไฟล์ PDF ก็ zip เฉพาะรูป */ }
  }
  if (size > CFG.MAX_ZIP_MB * 1024 * 1024) throw new Error('โฟลเดอร์ใหญ่เกิน ' + CFG.MAX_ZIP_MB + ' MB กรุณาดาวน์โหลดจาก Google Drive');
  if (!blobs.length) throw new Error('โฟลเดอร์นี้ไม่มีไฟล์');
  const name = folder.getName() + '.zip';
  return { ok: true, name: name, mime: 'application/zip', b64: Utilities.base64Encode(Utilities.zip(blobs, name).getBytes()) };
}

function pdfFile_(allowed, account) {
  const r = findCard_(allowed, account);
  if (!r.pdfUrl) throw new Error(r.status === CARD_FAIL ? 'การ์ดนี้สร้างไม่สำเร็จ กด "ลองใหม่" ในหน้ารายการ' : 'การ์ดยังสร้างไม่เสร็จ กรุณารอสักครู่');
  const file = DriveApp.getFileById(idFromUrl_(r.pdfUrl));
  return { ok: true, name: file.getName(), mime: 'application/pdf', b64: Utilities.base64Encode(file.getBlob().getBytes()) };
}

/* ======================= เฟส 2: เชื่อม POS ======================= */

/** POS (ฝั่งเซิร์ฟเวอร์) ส่ง {key, branch, fields, images} แบบเดียวกับแอป แล้วได้เลขที่บัญชีและลิงก์กลับไป */
function createCardFromPos(posRecord) {
  return api(Object.assign({ action: 'submit' }, posRecord));
}

/* ======================= Tools ======================= */

/** รันครั้งเดียว: ติดตั้ง trigger สำรอง (ทุก 10 นาที) ให้สร้างการ์ดที่ค้างอยู่ และอนุญาตสิทธิ์สร้าง trigger */
function installTriggers() {
  const has = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'processJobsSafety');
  if (!has) ScriptApp.newTrigger('processJobsSafety').timeBased().everyMinutes(10).create();
  Logger.log('trigger สำรอง: ' + (has ? 'มีอยู่แล้ว' : 'ติดตั้งแล้ว'));
}

/** รันครั้งแรก: สร้างโฟลเดอร์ "PBD Customer Card" และชีต "PBD Customer Card data" (ไม่ต้องมี template) */
function setupSheet() {
  getSeriesSheet_();
  getJobsSheet_();
  installTriggers();
  Logger.log('ชีตข้อมูล: ' + getSheet_().getParent().getUrl());
  Logger.log('โฟลเดอร์หลัก: ' + getRootFolder_().getUrl());
}

function checkTemplate() {
  const pres = SlidesApp.openById(CFG.TEMPLATE_ID.DEFAULT);
  const found = { text: [], images: [] };
  pres.getSlides().forEach(slide => allElements_(slide.getPageElements()).forEach(el => {
    if (el.getPageElementType() !== SlidesApp.PageElementType.SHAPE) return;
    const t = el.asShape().getText().asString();
    (t.match(/<<[^>]+>>/g) || []).forEach(m => {
      if (m.indexOf('แนบ') > -1) found.images.push(m.replace(/\s+/g, ' ') + ' → ' + slotForPlaceholder_(m.replace(/\s+/g, '').toLowerCase()));
      else found.text.push(m);
    });
  }));
  Logger.log('ช่องข้อความ: \n' + found.text.join('\n'));
  Logger.log('กล่องรูป: \n' + found.images.join('\n'));
  Logger.log('ทดสอบสร้าง QR: ' + (qrDataUrl_('TEST') ? 'ได้' : 'ไม่ได้'));
  Logger.log('โฟลเดอร์หลัก: ' + getRootFolder_().getUrl());
  getSeriesSheet_();
  Logger.log('ชีตข้อมูล: ' + getSheet_().getParent().getUrl());
}

/* ======================= Helpers ======================= */

function getRootFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = CFG.ROOT_FOLDER_ID || props.getProperty('ROOT_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  const f = DriveApp.createFolder('PBD Customer Card');
  props.setProperty('ROOT_FOLDER_ID', f.getId());
  return f;
}
/** ชื่อโฟลเดอร์พีเรียด เช่น "พีเรียดที่ 2 เดือนธันวาคม" (จากหน้าตั้งค่าของสาขา) */
function periodFolderName_(series) {
  const per = clean_(series && series.period).replace(/^พีเรียด\s*(ที่)?\s*/, '');
  const month = clean_(series && series.month).replace(/^เดือน\s*/, '');
  return safeName_('พีเรียดที่ ' + (per || '-') + (month ? ' เดือน' + month : ''));
}

/**
 * ข้อมูลการ์ดZH / พีเรียดที่ 2 เดือนธันวาคม / ข้อมูลลูกค้า      (โฟลเดอร์ย่อยตามชื่อลูกค้า เก็บรูป)
 *                                           / ข้อมูลลูกค้าPDF   (PDF ทุกใบรวมกัน)
 *                                           / ข้อมูลลูกค้าSlide (Google Slides แก้ไขได้ รวมกัน)
 */
function periodFolders_(branch, series) {
  const branchFolder = getOrCreateFolder_(getRootFolder_(), CFG.BRANCH_FOLDER_PREFIX + branch);
  const per = getOrCreateFolder_(branchFolder, periodFolderName_(series));
  return {
    period: per,
    customers: getOrCreateFolder_(per, 'ข้อมูลลูกค้า'),
    pdf: getOrCreateFolder_(per, 'ข้อมูลลูกค้าPDF'),
    slide: getOrCreateFolder_(per, 'ข้อมูลลูกค้าSlide'),
  };
}

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function findCustomerFolder_(parent, acc) {
  const it = parent.getFolders();
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf(acc + '_') === 0) return f; }
  return null;
}
function nextVersion_(folder, baseName) {
  let n = 0;
  const it = folder.getFilesByType(MimeType.PDF);
  while (it.hasNext()) if (it.next().getName().indexOf(baseName) === 0) n++;
  return n + 1;
}
function allElements_(els) {
  let out = [];
  els.forEach(el => {
    if (el.getPageElementType() === SlidesApp.PageElementType.GROUP) out = out.concat(allElements_(el.asGroup().getChildren()));
    else out.push(el);
  });
  return out;
}
function getSheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = CFG.SHEET_ID || props.getProperty('SHEET_ID');
  let ss = null;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    // โปรเจกต์ที่ผูกกับชีต (ส่วนขยาย › Apps Script) → ใช้ชีตนั้นเลย
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
    if (ss) props.setProperty('SHEET_ID', ss.getId());
  }
  if (!ss) {
    ss = SpreadsheetApp.create('PBD Customer Card data');
    DriveApp.getFileById(ss.getId()).moveTo(getRootFolder_());
    props.setProperty('SHEET_ID', ss.getId());
  }
  let sh = ss.getSheetByName('Cards');
  if (!sh) {
    sh = ss.getSheets()[0].setName('Cards');
    sh.appendRow(SHEET_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, SHEET_HEADERS.length).setFontWeight('bold').setBackground('#E3242B').setFontColor('#ffffff');
  } else if (sh.getLastColumn() < SHEET_HEADERS.length) {
    // ชีตจากเวอร์ชันก่อน: เติมหัวคอลัมน์ใหม่ (Bill ID, POS Customer ID, POS ชิ้น) ต่อท้าย
    const n = sh.getLastColumn();
    sh.getRange(1, n + 1, 1, SHEET_HEADERS.length - n).setValues([SHEET_HEADERS.slice(n)])
      .setFontWeight('bold').setBackground('#E3242B').setFontColor('#ffffff');
  }
  return sh;
}
function logRow_(branch, acc, custName, f, res, sender, billId, posCustomerId, posUnit) {
  getSheet_().appendRow([
    now_(), branch, acc, clean_(f.period), clean_(f.zone), clean_(f.saleName), clean_(f.supName), clean_(f.bmName),
    "'" + clean_(f.idNo), custName, "'" + clean_(f.phone), clean_(f.address),
    f.sameAddress ? clean_(f.address) : clean_(f.currentAddress), clean_(f.houseType),
    clean_(f.distance), clean_(f.landmark), clean_(f.mapUrl), clean_(f.product), clean_(f.model), clean_(f.point),
    "'" + clean_(f.cameraId), num_(f.cashPrice), num_(f.hpPrice), num_(f.down), clean_(f.term), num_(f.monthly), num_(f.fee),
    res.folderUrl, res.pdfUrl, res.slidesUrl, clean_(sender), clean_(billId), clean_(posCustomerId),
    res.status || CARD_DONE, res.error || '', clean_(posUnit),
  ]);
}
function dataUrlToBlob_(dataUrl, name) {
  const m = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);
  if (!m) throw new Error('รูปภาพไม่ถูกต้อง: ' + name);
  const ext = m[1].indexOf('png') > -1 ? '.png' : '.jpg';
  return Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], safeName_(name) + ext);
}
function withKhun_(name) { return 'คุณ' + name.replace(/^(นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*/, '').trim(); }
function digitsTail_(v, n) { const d = String(v || '').replace(/\D/g, ''); return d ? d.slice(-n) : ''; }
function safeName_(s) { return String(s).replace(/[\\/:*?"<>|#]/g, '').replace(/\s+/g, ' ').trim(); }
function clean_(v) { return v == null ? '' : String(v).trim(); }
function num_(v) { const n = Number(String(v || '').replace(/[, ]/g, '')); return isNaN(n) || v === '' || v == null ? '' : n; }
function money_(v) {
  const n = num_(v);
  if (n === '') return clean_(v);
  const p = n.toFixed(2).split('.');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p[1] === '00' ? '' : '.' + p[1]);
}
function now_() { return Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd HH:mm:ss'); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
