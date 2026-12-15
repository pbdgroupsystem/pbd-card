/**
 * PBD Customer Card — Pos.gs  (เฟส 2: ดึงข้อมูลจาก PBD POS)
 * ---------------------------------------------------------------
 * อ่านอย่างเดียว (ไม่เขียน/แก้ชีตต้นทาง):
 *   - PBD STOCK data : POS_Bills, POS_BillLines, POS_Customers, POS_PricePlans, InventoryItems
 *   - LINE-Log       : PBD Users (หาหัวหน้าทีม / ผู้จัดการสาขา ตามทีมของบิล
 *                      ชื่อจริงจากคอลัมน์ "ชื่อพนักงาน (yunatt)" ในแถวเดียวกัน)
 * บิลที่ทำการ์ดแล้ว ดูจากคอลัมน์ "Bill ID" ในชีต Cards ของระบบการ์ด
 */

const POS = {
  STOCK_SHEET_ID: '1bWmnQD78KJXUSnHu__nfPqdflaVhmJHj7s7LKUKEUCM',   // PBD STOCK data
  USERS_SHEET_ID: '1mwpfhpViX1u4byMsEcn8atIfeMGXfgZhIMHerRhCBZw',   // LINE-Log บันทึกทุกข้อความ (แท็บ PBD Users)
  SINCE: '2026-12-01',            // แสดงเฉพาะบิลตั้งแต่วันนี้ (วันเริ่มใช้ POS)
  BRANCH_MAP: { HH: 'NT' },       // รหัสสาขาใน POS → รหัสสาขาของระบบการ์ด
  INACTIVE: /พ้นสภาพ|ลาออก|ระงับ|ปิด|inactive/i,
};

/* ======================= อ่านชีตแบบหัวคอลัมน์ ======================= */

function posTable_(ssId, tab) {
  const sh = SpreadsheetApp.openById(ssId).getSheetByName(tab);
  if (!sh) throw new Error('ไม่พบแท็บ ' + tab + ' ในชีต POS');
  const v = sh.getDataRange().getDisplayValues();
  const h = v.shift() || [];
  return v.filter(r => r.join('') !== '').map(r => {
    const o = {};
    h.forEach((k, i) => { if (k) o[k] = r[i]; });
    return o;
  });
}
function cardBranch_(posBranch) { const b = clean_(posBranch).toUpperCase(); return POS.BRANCH_MAP[b] || b; }
function posNum_(v) { const n = Number(String(v || '').replace(/[, ]/g, '')); return isNaN(n) ? 0 : n; }
function posDate_(d) {
  const s = clean_(d);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);                 // d/m/yyyy (ปี พ.ศ. ก็รองรับ)
  if (m) { let y = Number(m[3]); if (y > 2400) y -= 543; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return s;
}

/** Bill ID ที่ทำการ์ดแล้ว → เลขที่บัญชี */
function cardsByBill_() {
  const sh = getSheet_();
  const v = sh.getDataRange().getDisplayValues();
  const ib = v[0].indexOf('Bill ID'), ia = v[0].indexOf('เลขที่บัญชี');
  const map = {};
  if (ib < 0) return map;
  for (let i = 1; i < v.length; i++) if (v[i][ib]) map[v[i][ib]] = v[i][ia];
  return map;
}

/* ======================= รายการบิลรอทำการ์ด ======================= */

function posPending_(allowed, branch) {
  const b = clean_(branch).toUpperCase();
  const done = cardsByBill_();
  const custs = {};
  posTable_(POS.STOCK_SHEET_ID, 'POS_Customers').forEach(c => custs[c['Customer ID']] = c);

  const linesBy = {};
  posTable_(POS.STOCK_SHEET_ID, 'POS_BillLines').forEach(l => {
    if (clean_(l['Ref Bill'])) return;                 // ใบเก็บเงินต่อจากบิลเดิม ไม่ใช่การขายใหม่
    (linesBy[l['Bill ID']] = linesBy[l['Bill ID']] || []).push(l);
  });

  return posTable_(POS.STOCK_SHEET_ID, 'POS_Bills')
    .filter(x => {
      const br = cardBranch_(x['Branch ID']);
      return clean_(x['Customer ID']) &&
        String(x['Status']).toUpperCase() !== 'VOID' &&
        String(x['Bill Type'] || 'SALE').toUpperCase() === 'SALE' &&
        linesBy[x['Bill ID']] &&
        !done[x['Bill ID']] &&
        posDate_(x['Date']) >= POS.SINCE &&
        allowed.indexOf(br) > -1 && (!b || br === b);
    })
    .map(x => {
      const c = custs[x['Customer ID']] || {};
      const lines = linesBy[x['Bill ID']];
      return {
        billId: x['Bill ID'], date: posDate_(x['Date']), time: x['Time'], branch: cardBranch_(x['Branch ID']), team: x['Location ID'],
        seller: x['ชื่อผู้ขาย'], customerId: x['Customer ID'], name: c['ชื่อลูกค้า'] || x['ลูกค้า'], phone: c['โทรศัพท์'] || '',
        items: lines.map(l => l['Item Name'] + (posNum_(l['Qty']) > 1 ? ' ×' + l['Qty'] : '')).join(', '),
        types: Array.from(new Set(lines.map(l => l['ประเภทขาย']).filter(String))).join(' / '),
        total: posNum_(x['Total']), outstanding: posNum_(x['ค้างชำระรวม']),
      };
    })
    .sort((a, c) => ((a.date + a.time) < (c.date + c.time) ? 1 : -1));
}

/* ======================= เติมฟอร์มจากบิล ======================= */

function posBill_(allowed, billId) {
  billId = clean_(billId);
  const bill = posTable_(POS.STOCK_SHEET_ID, 'POS_Bills').filter(x => x['Bill ID'] === billId)[0];
  if (!bill) throw new Error('ไม่พบบิล ' + billId + ' ใน POS');
  const branch = cardBranch_(bill['Branch ID']);
  if (allowed.indexOf(branch) < 0) throw new Error('รหัสนี้ไม่มีสิทธิ์สาขา ' + branch);
  if (String(bill['Status']).toUpperCase() === 'VOID') throw new Error('บิล ' + billId + ' ถูกยกเลิก (VOID) แล้ว');
  const used = cardsByBill_()[billId];
  if (used) throw new Error('บิลนี้ทำการ์ดไปแล้ว (เลขที่บัญชี ' + used + ')');

  const cust = posTable_(POS.STOCK_SHEET_ID, 'POS_Customers').filter(c => c['Customer ID'] === bill['Customer ID'])[0] || {};
  const plans = posTable_(POS.STOCK_SHEET_ID, 'POS_PricePlans');
  const items = {};
  posTable_(POS.STOCK_SHEET_ID, 'InventoryItems').forEach(i => items[i['Item ID']] = i);

  const lines = posTable_(POS.STOCK_SHEET_ID, 'POS_BillLines')
    .filter(l => l['Bill ID'] === billId && !clean_(l['Ref Bill']))
    .map(l => lineToFields_(l, plans, items));
  if (!lines.length) throw new Error('บิลนี้ไม่มีรายการสินค้า');
  // สินค้าหลัก = ยอดเต็มสูงสุด
  let main = 0;
  lines.forEach((l, i) => { if (l.full > lines[main].full) main = i; });

  const addr = [cust['ที่อยู่'], cust['เขต/อำเภอ'], cust['จังหวัด'], cust['รหัสไปรษณีย์']].map(clean_).filter(String).join(' ');
  const staff = teamStaff_(bill['Location ID'], branch);

  return {
    ok: true,
    bill: { billId: billId, date: posDate_(bill['Date']), time: bill['Time'], team: bill['Location ID'], branch: branch,
            customerId: bill['Customer ID'], total: posNum_(bill['Total']), outstanding: posNum_(bill['ค้างชำระรวม']), note: bill['Note'] },
    fields: {
      name: clean_(cust['ชื่อลูกค้า'] || bill['ลูกค้า']).replace(/^(นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*/, ''),
      phone: clean_(cust['โทรศัพท์']),
      address: addr,
      zone: clean_(cust['เขต/อำเภอ']),
      landmark: clean_(cust['หมายเหตุ']),
      saleName: clean_(bill['ชื่อผู้ขาย']),
      supName: staff.sup,
      bmName: staff.bm,
    },
    lines: lines,
    mainLine: main,
  };
}

function lineToFields_(l, plans, items) {
  const plan = plans.filter(p => p['Plan ID'] === l['Plan ID'])[0] || {};
  const item = items[l['Item ID']] || {};
  const type = clean_(l['ประเภทขาย'] || plan['ประเภท']);
  const isHp = type.indexOf('ผ่อน') > -1;
  const cashPlan = plans.filter(p => p['Item ID'] === l['Item ID'] && p['ประเภท'] === 'สด' && p['ใช้งาน'] !== 'N')[0];
  const full = posNum_(l['ราคาเต็ม']) || posNum_(plan['ราคารวม']) || posNum_(l['Line Total']);
  // สำรอง: อ่านจากชื่อแผน "ผ่อน 850 x 6 งวด · ดาวน์ 800 (รวม 5,900)"
  const pm = String(l['Plan'] || '').replace(/,/g, '').match(/ผ่อน\s*(\d+)\s*x\s*(\d+).*?ดาวน์\s*(\d+)/);
  const qty = posNum_(l['Qty']) || 1;
  return {
    line: l['Line'], itemId: l['Item ID'], itemName: l['Item Name'], qty: qty, plan: l['Plan'], option: l['ตัวเลือก'], type: type,
    full: full, paidToday: posNum_(l['ต้องชำระวันนี้']), outstanding: posNum_(l['ค้างชำระ']),
    fields: {
      product: clean_(item['Item Category'] || item['Item Type']),
      model: clean_(l['Item Name']) + (qty > 1 ? ' (' + qty + ' ชิ้น)' : ''),
      point: clean_(l['พ้อย']),
      cashPrice: isHp ? (cashPlan ? String(posNum_(cashPlan['ราคารวม']) * qty) : '') : String(full),
      hpPrice: isHp ? String(full) : '',
      down: isHp ? String(posNum_(l['ต้องชำระวันนี้']) || posNum_(plan['เงินดาวน์']) * qty || (pm ? pm[3] : '')) : '',
      term: isHp ? String(posNum_(plan['จำนวนงวด']) || (pm ? pm[2] : '')) : '',
      monthly: isHp ? String(posNum_(plan['ค่างวด']) * qty || (pm ? pm[1] : '')) : '',
    },
  };
}

/**
 * ชื่อจริงจากคอลัมน์ "ชื่อพนักงาน (yunatt)" ของ PBD Users
 * รูปแบบในชีต: "กฤษดา ศรีวิลัย - โน๊ต · NT" → "กฤษดา ศรีวิลัย"
 * แถวที่ขึ้นต้นด้วย ⚠ หรือ — (ยังไม่มีรหัส / พ้นสภาพ / ไม่อยู่ในระบบสแกนหน้า) ถือว่าไม่มีชื่อจริง
 */
function realName_(v) {
  let s = clean_(v);
  if (!s || /^[⚠—]/.test(s)) return '';
  s = s.split(' · ')[0].trim();                 // ตัด " · สาขา"
  const i = s.lastIndexOf('-');
  if (i > 0) s = s.slice(0, i).trim();          // ตัด "-ชื่อเล่น"
  return s.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '');
}

/** หัวหน้าทีมของทีมนี้ และผู้จัดการสาขา จาก PBD Users → ชื่อจริงจากคอลัมน์ "ชื่อพนักงาน (yunatt)" */
function teamStaff_(team, branch) {
  const out = { sup: '', bm: '' };
  try {
    const users = posTable_(POS.USERS_SHEET_ID, 'PBD Users').filter(u => !POS.INACTIVE.test(u['สถานะ'] || ''));
    // ไม่มีชื่อจริงใน yunatt → ใช้ชื่อเล่น แล้วค่อยชื่อ LINE (แอดมินแก้ในฟอร์มได้)
    const nameOf = u => realName_(u['ชื่อพนักงาน (yunatt)']) || clean_(u['ชื่อเล่น']) || clean_(u['LINE Name']);
    const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const t = clean_(team).toUpperCase(), b = clean_(branch).toUpperCase();
    const reSup = new RegExp('หัวหน้าทีม\\s*' + esc(t) + '(?![\\w.])', 'i');
    const reBm = new RegExp('ผู้จัดการสาขา\\s*' + esc(b) + '(?![\\w.])', 'i');
    const sup = t && users.filter(u => reSup.test(u['ตำแหน่ง'] || ''))[0];
    const bm = b && users.filter(u => reBm.test(u['ตำแหน่ง'] || ''))[0];
    if (sup) out.sup = nameOf(sup);
    if (bm) out.bm = nameOf(bm);
  } catch (e) { /* อ่าน PBD Users ไม่ได้ → ให้แอดมินกรอกเอง */ }
  return out;
}

/** รันในเอดิเตอร์: ตรวจว่าอ่านชีต POS ได้และดูตัวอย่างการจับคู่หัวหน้าทีม/ผู้จัดการ (ไม่แสดงข้อมูลลูกค้า) */
function checkPos() {
  const all = CFG.BRANCHES;
  const pend = posPending_(all, '');
  Logger.log('บิลรอทำการ์ด: ' + pend.length + ' บิล');
  const by = {};
  pend.forEach(p => by[p.branch] = (by[p.branch] || 0) + 1);
  Logger.log('แยกสาขา: ' + JSON.stringify(by));
  posTable_(POS.STOCK_SHEET_ID, 'Locations').filter(l => l['Type'] === 'Team').forEach(l => {
    const s = teamStaff_(l['Location ID'], cardBranch_(l['Parent ID']));
    Logger.log(l['Location ID'] + ' → ซุป: ' + (s.sup || '-') + ' | ผู้จัดการ: ' + (s.bm || '-'));
  });
}
