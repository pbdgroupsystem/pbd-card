/**
 * PBD Customer Card — Pos.gs  (เฟส 2: ดึงข้อมูลจาก PBD POS)
 * ---------------------------------------------------------------
 * อ่านอย่างเดียว (ไม่เขียน/แก้ชีตต้นทาง):
 *   - PBD STOCK data : POS_Bills, POS_BillLines, POS_Customers, POS_PricePlans, InventoryItems
 *   - LINE-Log       : PBD Users (หาหัวหน้าทีม / ผู้จัดการสาขา ตามทีมของบิล
 *                      ชื่อจริงจากคอลัมน์ "ชื่อพนักงาน (yunatt)" ในแถวเดียวกัน)
 * การ์ด 1 ใบต่อสินค้า 1 ชิ้น: บิลผ่อนกล้อง 2 ตัว = การ์ด 2 ใบ (เลขที่บัญชีและเลขไอดีกล้องของแต่ละตัว)
 *   ชิ้นที่ทำการ์ดแล้ว ดูจากคอลัมน์ "Bill ID" + "POS ชิ้น" (เช่น L1-2 = รายการที่ 1 ชิ้นที่ 2) ในชีต Cards
 *   อุปกรณ์เสริม / อะไหล่ / ค่าบริการ และรายการราคา 0 (ของแถม) ไม่ต้องทำการ์ด
 *   บิลอยู่ในรายการรอทำจนกว่าจะทำการ์ดครบทุกชิ้น
 */

const POS = {
  STOCK_SHEET_ID: '1bWmnQD78KJXUSnHu__nfPqdflaVhmJHj7s7LKUKEUCM',   // PBD STOCK data
  USERS_SHEET_ID: '1mwpfhpViX1u4byMsEcn8atIfeMGXfgZhIMHerRhCBZw',   // LINE-Log บันทึกทุกข้อความ (แท็บ PBD Users)
  SINCE: '2026-12-01',            // แสดงเฉพาะบิลตั้งแต่วันนี้ (วันเริ่มใช้ POS)
  BRANCH_MAP: { HH: 'NT' },       // รหัสสาขาใน POS → รหัสสาขาของระบบการ์ด
  INACTIVE: /พ้นสภาพ|ลาออก|ระงับ|ปิด|inactive/i,
  // สินค้าที่ไม่ต้องทำการ์ด (ดูจาก InventoryItems: Item Type / Item Category หรือชื่อสินค้า)
  NO_CARD_TYPE: /อุปกรณ์เสริม|อะไหล่|ค่าบริการ/,
  NO_CARD_CAT: /เมมโมรี่|อแดปเตอร์|อะแดปเตอร์|เราเตอร์|ไส้กรอง|ค่าบริการ/,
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

/** Bill ID → การ์ดที่ทำแล้ว [{account, unit, model, product}] (การ์ดที่แก้ไขหลายรอบนับครั้งเดียว) */
function cardsByBill_() {
  const v = getSheet_().getDataRange().getDisplayValues();
  const h = v[0] || [];
  const ib = h.indexOf('Bill ID'), ia = h.indexOf('เลขที่บัญชี'), iu = h.indexOf('POS ชิ้น'), im = h.indexOf('รุ่น'), ip = h.indexOf('สินค้า');
  const map = {}, seen = {};
  if (ib < 0) return map;
  for (let i = 1; i < v.length; i++) {
    const b = clean_(v[i][ib]), acc = clean_(v[i][ia]).toUpperCase();
    if (!b || !acc || seen[acc]) continue;
    seen[acc] = 1;
    (map[b] = map[b] || []).push({ account: acc, unit: iu > -1 ? clean_(v[i][iu]) : '', model: im > -1 ? clean_(v[i][im]) : '',
                                     product: ip > -1 ? clean_(v[i][ip]) : '' });
  }
  return map;
}

/** รายการนี้ต้องทำการ์ดไหม (ไม่ทำ: อุปกรณ์เสริม อะไหล่ ค่าบริการ ของแถมราคา 0) */
function needsCard_(l, items) {
  const it = items[l['Item ID']] || {};
  if (POS.NO_CARD_TYPE.test(it['Item Type'] || '') || POS.NO_CARD_CAT.test(it['Item Category'] || '')) return false;
  if (!it['Item ID'] && /เมมโมรี่|อแดปเตอร์|อะแดปเตอร์|adapter|ค่าบริการ/i.test(l['Item Name'] || '')) return false;
  return (posNum_(l['ราคาเต็ม']) || posNum_(l['Line Total'])) > 0;
}

/**
 * จำนวนการ์ดของรายการนี้ = จำนวน "ชิ้นที่ขาย" (ตัวเดี่ยว หรือ ชุด)
 *   ซื้อกล้อง 4 ตัว (แผนชิ้นต่อชุด 1, Qty 4)           → 4 การ์ด
 *   ซื้อกล้องชุด 4 ตัว (แผนชิ้นต่อชุด 4, Qty 1)         → 1 การ์ด
 *   ชุด 4 ตัว 2 ชุด (Qty 2, ชิ้น (สต็อก) 8)              → 2 การ์ด
 *   กันพลาด: ถ้าบันทึกชุดเป็น Qty = จำนวนตัว (Qty 4 = ชิ้น (สต็อก) 4) → นับเป็นชุด
 */
function setsOf_(l, plansById) {
  const plan = (plansById || {})[l['Plan ID']] || {};
  const size = Math.max(1, Math.round(posNum_(plan['ชิ้นต่อชุด']) || 1));
  let sets = Math.max(1, Math.round(posNum_(l['Qty']) || 1));
  const stock = posNum_(l['ชิ้น (สต็อก)']);
  if (size > 1 && sets >= size && stock === sets && sets % size === 0) sets = sets / size;
  return { sets: sets, size: size };
}
function plansById_(plans) { const m = {}; (plans || []).forEach(p => m[p['Plan ID']] = p); return m; }

/**
 * แตกบิลเป็นชิ้นที่ต้องทำการ์ด: Qty 2 ในรายการเดียว = 2 ชิ้น · ชุด 4 ตัว = 1 ชิ้น
 * key = "L<Line>-<ชิ้นที่>"  ·  no/of = ตัวที่เท่าไรของสินค้ารุ่นเดียวกันในบิล
 * การ์ดเก่า (ก่อนมีคอลัมน์ POS ชิ้น) นับให้ชิ้นที่รุ่นตรงกัน หรือชิ้นราคาสูงสุดที่ยังว่าง
 */
function unitsOf_(billLines, items, cards, plansById) {
  const units = [];
  billLines.forEach(l => {
    if (!needsCard_(l, items)) return;
    const q = setsOf_(l, plansById).sets;
    for (let k = 1; k <= q; k++) units.push({ key: 'L' + clean_(l['Line']) + '-' + k, l: l, account: '' });
  });
  const cnt = {}, seen = {};
  units.forEach(u => { const id = u.l['Item ID'] || u.l['Item Name']; cnt[id] = (cnt[id] || 0) + 1; });
  units.forEach(u => { const id = u.l['Item ID'] || u.l['Item Name']; seen[id] = (seen[id] || 0) + 1; u.no = seen[id]; u.of = cnt[id]; });

  const legacy = [];
  (cards || []).forEach(c => {
    const u = c.unit ? units.filter(x => x.key === c.unit)[0] : null;
    if (u) { if (!u.account) u.account = c.account; }
    else if (!c.unit) legacy.push(c);
  });
  const full = u => posNum_(u.l['ราคาเต็ม']) || posNum_(u.l['Line Total']);
  legacy.forEach(c => {
    const free = units.filter(x => !x.account);
    if (!free.length) return;
    const byModel = free.filter(x => sameItem_(x.l, c.product) || sameItem_(x.l, c.model))[0];
    const u = byModel || free.slice().sort((a, b) => full(b) - full(a))[0];
    u.account = c.account;
  });
  return units;
}

/**
 * ข้อความในช่องสินค้า/รุ่นของการ์ดตรงกับรายการในบิลไหม
 * รองรับทั้งการ์ดเก่า (สินค้า = รหัสรุ่น, รุ่น = ชื่อเต็ม) และการ์ดใหม่ (สินค้า = ชื่อเต็ม, รุ่น = รหัสรุ่น)
 */
function sameItem_(l, text) {
  const t = clean_(text), name = clean_(l['Item Name']);
  if (!t || !name) return false;
  if (t.indexOf(name) === 0) return true;
  const code = modelCode_(name, l['Item ID']);
  return !!code && code !== name && (t === code || t.indexOf(code + ' ') === 0);
}

/** ใช้ตอนบันทึกการ์ด (Code.gs, อยู่ใน lock): ตรวจ/เลือกชิ้นของบิล คืน key ของชิ้นนั้น */
function claimPosUnit_(billId, unitKey, model, product) {
  const lines = posTable_(POS.STOCK_SHEET_ID, 'POS_BillLines').filter(l => l['Bill ID'] === billId && !clean_(l['Ref Bill']));
  if (!lines.length) throw new Error('ไม่พบรายการสินค้าของบิล POS ' + billId);
  const items = {};
  posTable_(POS.STOCK_SHEET_ID, 'InventoryItems').forEach(i => items[i['Item ID']] = i);
  const units = unitsOf_(lines, items, cardsByBill_()[billId], plansById_(posTable_(POS.STOCK_SHEET_ID, 'POS_PricePlans')));
  if (!units.length) throw new Error('บิล POS ' + billId + ' ไม่มีสินค้าที่ต้องทำการ์ด');
  if (unitKey) {
    const u = units.filter(x => x.key === unitKey)[0];
    if (!u) throw new Error('ไม่พบสินค้าชิ้นนี้ (' + unitKey + ') ในบิล POS ' + billId);
    if (u.account) throw new Error('สินค้าชิ้นนี้ของบิล POS ' + billId + ' ทำการ์ดไปแล้ว (เลขที่บัญชี ' + u.account + ')');
    return u.key;
  }
  // แอปเวอร์ชันเก่าไม่ส่งชิ้นมา → เลือกชิ้นที่รุ่นตรงกันและยังว่าง
  const free = units.filter(x => !x.account);
  if (!free.length) throw new Error('บิล POS ' + billId + ' ทำการ์ดครบทุกชิ้นแล้ว (' + units.map(x => x.account).join(', ') + ')');
  return (free.filter(x => sameItem_(x.l, product) || sameItem_(x.l, model))[0] || free[0]).key;
}

/* ======================= รายการบิลรอทำการ์ด ======================= */

/** บิลรอทำการ์ดตามช่วงวันที่ในหน้าตั้งค่าของสาขา (ยังไม่ตั้ง → ตั้งแต่วันเริ่มใช้ POS) */
function posPendingRange_(allowed, branch) {
  const b = clean_(branch).toUpperCase();
  const s = b ? getActiveSeries_(b) : null;
  const range = s && s.from && s.to ? { from: s.from, to: s.to, period: s.period, month: s.month } : null;
  return { rows: posPending_(allowed, b, range), range: range };
}

function posPending_(allowed, branch, range) {
  const b = clean_(branch).toUpperCase();
  const done = cardsByBill_();
  const items = {};
  posTable_(POS.STOCK_SHEET_ID, 'InventoryItems').forEach(i => items[i['Item ID']] = i);
  const pById = plansById_(posTable_(POS.STOCK_SHEET_ID, 'POS_PricePlans'));
  const custs = {};
  posTable_(POS.STOCK_SHEET_ID, 'POS_Customers').forEach(c => custs[c['Customer ID']] = c);

  const linesBy = {};
  posTable_(POS.STOCK_SHEET_ID, 'POS_BillLines').forEach(l => {
    if (clean_(l['Ref Bill'])) return;                 // ใบเก็บเงินต่อจากบิลเดิม ไม่ใช่การขายใหม่
    (linesBy[l['Bill ID']] = linesBy[l['Bill ID']] || []).push(l);
  });

  const unitsBy = {};
  return posTable_(POS.STOCK_SHEET_ID, 'POS_Bills')
    .filter(x => {
      const br = cardBranch_(x['Branch ID']);
      if (!(clean_(x['Customer ID']) &&
        String(x['Status']).toUpperCase() !== 'VOID' &&
        String(x['Bill Type'] || 'SALE').toUpperCase() === 'SALE' &&
        linesBy[x['Bill ID']] &&
        posDate_(x['Date']) >= POS.SINCE &&
        (!range || (posDate_(x['Date']) >= range.from && posDate_(x['Date']) <= range.to)) &&
        allowed.indexOf(br) > -1 && (!b || br === b))) return false;
      const units = unitsBy[x['Bill ID']] = unitsOf_(linesBy[x['Bill ID']], items, done[x['Bill ID']], pById);
      return units.some(u => !u.account);              // ยังมีชิ้นที่ยังไม่ได้ทำการ์ด
    })
    .map(x => {
      const c = custs[x['Customer ID']] || {};
      const lines = linesBy[x['Bill ID']];
      const units = unitsBy[x['Bill ID']];
      return {
        billId: x['Bill ID'], date: posDate_(x['Date']), time: x['Time'], branch: cardBranch_(x['Branch ID']), team: x['Location ID'],
        seller: x['ชื่อผู้ขาย'], customerId: x['Customer ID'], name: c['ชื่อลูกค้า'] || x['ลูกค้า'], phone: c['โทรศัพท์'] || '',
        items: lines.map(l => l['Item Name'] + (posNum_(l['Qty']) > 1 ? ' ×' + l['Qty'] : '')).join(', '),
        types: Array.from(new Set(lines.map(l => l['ประเภทขาย']).filter(String))).join(' / '),
        total: posNum_(x['Total']), outstanding: posNum_(x['ค้างชำระรวม']),
        cardsTotal: units.length, cardsDone: units.filter(u => u.account).length,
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
  const cust = posTable_(POS.STOCK_SHEET_ID, 'POS_Customers').filter(c => c['Customer ID'] === bill['Customer ID'])[0] || {};
  const plans = posTable_(POS.STOCK_SHEET_ID, 'POS_PricePlans');
  const items = {};
  posTable_(POS.STOCK_SHEET_ID, 'InventoryItems').forEach(i => items[i['Item ID']] = i);

  const raw = posTable_(POS.STOCK_SHEET_ID, 'POS_BillLines').filter(l => l['Bill ID'] === billId && !clean_(l['Ref Bill']));
  if (!raw.length) throw new Error('บิลนี้ไม่มีรายการสินค้า');
  const units = unitsOf_(raw, items, cardsByBill_()[billId], plansById_(plans)).map(u =>
    Object.assign(unitToFields_(u.l, plans, items), { key: u.key, no: u.no, of: u.of, account: u.account }));
  if (!units.length) throw new Error('บิลนี้ไม่มีสินค้าที่ต้องทำการ์ด (มีแต่อุปกรณ์เสริม / ค่าบริการ / ของแถม)');
  if (units.every(u => u.account)) throw new Error('บิลนี้ทำการ์ดครบทุกชิ้นแล้ว (เลขที่บัญชี ' + units.map(u => u.account).join(', ') + ')');
  // ชิ้นแรกที่เลือกให้ = ชิ้นที่ยังไม่ได้ทำ ราคาเต็มสูงสุด
  let main = -1;
  units.forEach((u, i) => { if (!u.account && (main < 0 || u.full > units[main].full)) main = i; });

  const addr = [cust['ที่อยู่'], cust['เขต/อำเภอ'], cust['จังหวัด'], cust['รหัสไปรษณีย์']].map(clean_).filter(String).join(' ');
  const staff = teamStaff_(bill['Location ID'], branch);

  return {
    ok: true,
    bill: { billId: billId, date: posDate_(bill['Date']), time: bill['Time'], team: bill['Location ID'], branch: branch,
            customerId: bill['Customer ID'], total: posNum_(bill['Total']), outstanding: posNum_(bill['ค้างชำระรวม']), note: bill['Note'] },
    fields: {
      name: clean_(cust['ชื่อลูกค้า'] || bill['ลูกค้า']).replace(/^(นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*/, ''),
      phone: clean_(cust['โทรศัพท์']),
      idNo: clean_(cust['เลขบัตรประชาชน']),
      address: addr,
      zone: clean_(cust['เขต/อำเภอ']),
      landmark: clean_(cust['หมายเหตุ']),
      saleName: clean_(bill['ชื่อผู้ขาย']),
      supName: staff.sup,
      bmName: staff.bm,
    },
    units: units, mainUnit: main,
    lines: units, mainLine: main,        // แอปเวอร์ชันเก่า
  };
}

/**
 * รุ่นสินค้าจากชื่อในบิล (ใส่ช่อง "รุ่น" ของการ์ด)
 *   "กล้อง PBD9888LB Alexander Silver 2 เลนส์" → "PBD9888LB"
 *   "ไฟโซลาร์เซลล์ PBD Nova X7" → "PBD Nova X7" · "เครื่องปั่น 9353" → "9353"
 *   ชื่อที่ไม่มีรุ่นเป็นภาษาอังกฤษ/ตัวเลข → ใช้ชื่อเต็ม
 */
function modelCode_(name, itemId) {
  const s = clean_(name).replace(/\(.*?\)/g, ' ').replace(/ชุด\s*\d*\s*ตัว?/g, ' ').replace(/\s+/g, ' ').trim();
  let m = s.match(/PBD\s*-?\s*(\d[\w-]*)/i);                          // PBD9888LB, PBD 9888, PBD 7799xs
  if (m) return 'PBD' + m[1];
  m = s.match(/PBD(?:\s+[A-Za-z0-9][\w+.-]*)+/i);                       // PBD Nova X7, PBD ECO PRO
  if (m) return m[0].trim();
  m = s.match(/[A-Za-z0-9][A-Za-z0-9 .+-]*[A-Za-z0-9]|[A-Za-z0-9]/);    // 9353, Mix
  if (m) return m[0].trim();
  return clean_(name) || clean_(itemId);
}
/** ขายเป็นชุด → ต่อท้าย " (ชุด N ตัว)" ให้ช่องรุ่นยังรู้ว่าเป็นชุด */
function setLabel_(name, size) {
  if (size > 1) return ' (ชุด ' + size + ' ตัว)';
  const m = clean_(name).match(/ชุด\s*\d+\s*ตัว/);
  return m ? ' (' + m[0] + ')' : (/ชุด/.test(clean_(name)) ? ' (ชุด)' : '');
}

/** ข้อมูลสินค้าและการเงินของ "สินค้า 1 ชิ้น" จากรายการในบิล (Qty > 1 → หารเป็นต่อชิ้น) */
function unitToFields_(l, plans, items) {
  const plan = plans.filter(p => p['Plan ID'] === l['Plan ID'])[0] || {};
  const item = items[l['Item ID']] || {};
  const type = clean_(l['ประเภทขาย'] || plan['ประเภท']);
  const isHp = type.indexOf('ผ่อน') > -1;
  const cashPlan = plans.filter(p => p['Item ID'] === l['Item ID'] && p['ประเภท'] === 'สด' && p['ใช้งาน'] !== 'N')[0];
  const so = setsOf_(l, plansById_(plans));
  const qty = so.sets;                                   // จำนวนการ์ดของรายการนี้ (ตัว หรือ ชุด)
  const full = posNum_(l['ราคาเต็ม']) || posNum_(plan['ราคารวม']) || posNum_(l['Line Total']) / qty;   // ราคาเต็มใน POS เป็นราคาต่อชิ้น
  // สำรอง: อ่านจากชื่อแผน "ผ่อน 850 x 6 งวด · ดาวน์ 800 (รวม 5,900)" หรือ "ผ่อน ฿1,300 × 2 งวด · ดาวน์ ฿1,300"
  const pm = String(l['Plan'] || '').replace(/,/g, '').match(/ผ่อน\s*฿?\s*(\d+)\s*[x×]\s*(\d+).*?ดาวน์\s*฿?\s*(\d+)/);
  const planDown = posNum_(plan['เงินดาวน์']) || (pm ? Number(pm[3]) : 0);
  const paidToday = posNum_(l['ต้องชำระวันนี้']);
  const pt = posNum_(l['พ้อย']);
  return {
    line: l['Line'], itemId: l['Item ID'], itemName: l['Item Name'], qty: 1, plan: l['Plan'], option: l['ตัวเลือก'], type: type,
    full: full, paidToday: paidToday, outstanding: posNum_(l['ค้างชำระ']),
    fields: {
      product: clean_(l['Item Name']) + (so.size > 1 && !/ชุด/.test(l['Item Name']) ? ' (ชุด ' + so.size + ' ตัว)' : ''),
      model: modelCode_(l['Item Name'], l['Item ID']) + setLabel_(l['Item Name'], so.size),
      point: qty > 1 && pt ? String(Math.round(pt / qty * 100) / 100) : clean_(l['พ้อย']),
      cashPrice: isHp ? (cashPlan ? String(posNum_(cashPlan['ราคารวม'])) : '') : String(full),
      hpPrice: isHp ? String(full) : '',
      down: isHp ? String(qty === 1 ? (paidToday || planDown || '') : (planDown || (paidToday ? paidToday / qty : ''))) : '',
      term: isHp ? String(posNum_(plan['จำนวนงวด']) || (pm ? pm[2] : '')) : '',
      monthly: isHp ? String(posNum_(plan['ค่างวด']) || (pm ? pm[1] : '')) : '',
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
  Logger.log('บิลรอทำการ์ด: ' + pend.length + ' บิล · การ์ดที่ยังต้องทำ ' +
    pend.reduce((n, p) => n + p.cardsTotal - p.cardsDone, 0) + ' ใบ (1 ใบต่อสินค้า 1 ชิ้น)');
  const by = {};
  pend.forEach(p => by[p.branch] = (by[p.branch] || 0) + 1);
  Logger.log('แยกสาขา: ' + JSON.stringify(by));
  posTable_(POS.STOCK_SHEET_ID, 'Locations').filter(l => l['Type'] === 'Team').forEach(l => {
    const s = teamStaff_(l['Location ID'], cardBranch_(l['Parent ID']));
    Logger.log(l['Location ID'] + ' → ซุป: ' + (s.sup || '-') + ' | ผู้จัดการ: ' + (s.bm || '-'));
  });
}
