'use strict';
const Calc = require('../public/js/calc.js');
const BankakCalc = require('../public/js/bankak-calc.js');
const IbokCalc = require('../public/js/ibok-calc.js');
const auth = require('./auth');
const { buildXlsx } = require('./xlsx');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

/* ---------- أدوات التحقق ---------- */
const AR_DIGITS = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 };
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') {
    v = v.trim().replace(/[٠-٩]/g, (d) => AR_DIGITS[d]).replace(/٫/g, '.').replace(/,/g, '');
    if (v === '') return null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
function numField(v, label, { min = 0, max = 1e15, required = false } = {}) {
  const n = toNum(v);
  if (n === null) { if (required) throw bad(`${label}: مطلوب`); return null; }
  if (Number.isNaN(n)) throw bad(`${label}: قيمة غير صالحة`);
  if (n < min) throw bad(`${label}: يجب ألا تقل عن ${min}`);
  if (n > max) throw bad(`${label}: القيمة كبيرة جداً`);
  return n;
}
const str = (v, max = 500) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));

/** تنظيف بنود العينة (القراءات). الصفوف الفارغة تماماً تُتجاهل. */
function cleanItems(items) {
  if (!Array.isArray(items)) throw bad('بيانات القراءات غير صالحة');
  if (items.length > 300) throw bad('عدد القراءات كبير جداً');
  const out = [];
  items.forEach((it, i) => {
    const w = toNum(it && it.weight), s = toNum(it && it.sample_weight), c = toNum(it && it.caliber);
    if (w === null && s === null && c === null) return; // صف فارغ
    const label = `القراءة ${i + 1}`;
    out.push({
      weight: numField(w, `${label} - الوزن`, { min: 0, max: 1e7, required: true }),
      sample_weight: numField(s, `${label} - وزن العينة`, { min: 0, max: 1e7 }) ?? 0,
      caliber: numField(c, `${label} - العيار`, { min: 0.0001, max: 1000, required: true }),
    });
  });
  if (!out.length) throw bad('أضف قراءة واحدة على الأقل (الوزن والعيار)');
  return out;
}

/* ---------- الاستعلامات ---------- */
const STATUS_AR = { waiting: 'منتظرة', approved: 'معتمدة', rejected: 'مرفوضة' };

function hydrate(db, rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = db.all(
    `SELECT * FROM sample_items WHERE sample_id IN (${ids.map(() => '?').join(',')}) ORDER BY sample_id, position`, ...ids);
  const by = new Map();
  for (const it of items) {
    if (!by.has(it.sample_id)) by.set(it.sample_id, []);
    by.get(it.sample_id).push({
      position: it.position, weight: it.weight, sample_weight: it.sample_weight, caliber: it.caliber,
      net: Calc.itemNet(it.weight, it.sample_weight, it.caliber),
    });
  }
  return rows.map((r) => {
    const its = by.get(r.id) || [];
    const t = Calc.sampleTotals(its);
    return {
      id: r.id, number: r.id, status: r.status, price: r.price === null || r.price === undefined ? null : r.price,
      value: r.price === null || r.price === undefined ? null : t.net * r.price,
      status_ar_: undefined, status_ar: STATUS_AR[r.status], notes: r.notes || '',
      received_at: r.received_at, received_by: r.received_by_name || '',
      decided_at: r.decided_at, decided_by: r.decided_by_name || '', reject_reason: r.reject_reason || '',
      items: its, items_count: its.length, weight: t.weight, sample_weight: t.sample_weight, gross: t.gross, net: t.net,
    };
  });
}

const SAMPLE_SELECT = `SELECT s.*, ur.full_name AS received_by_name, ud.full_name AS decided_by_name
  FROM samples s LEFT JOIN users ur ON ur.id = s.received_by LEFT JOIN users ud ON ud.id = s.decided_by`;

function listSamples(db, { status, q, limit = 500, orderBy = 'received' } = {}) {
  const where = [], params = [];
  if (status && STATUS_AR[status]) { where.push('s.status = ?'); params.push(status); }
  if (q) {
    const n = toNum(q);
    if (n !== null && Number.isFinite(n)) { where.push('CAST(s.id AS TEXT) LIKE ?'); params.push(`%${Math.trunc(n)}%`); }
    else { where.push('(s.notes LIKE ?)'); params.push(`%${q}%`); }
  }
  const order = orderBy === 'decided' ? 's.decided_at DESC, s.id DESC' : 's.id DESC';
  const rows = db.all(`${SAMPLE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`, ...params, limit);
  return hydrate(db, rows);
}
function getSample(db, id) {
  const row = db.get(`${SAMPLE_SELECT} WHERE s.id = ?`, id);
  if (!row) throw new HttpError(404, 'العينة غير موجودة');
  return hydrate(db, [row])[0];
}

function treasuryData(db, q) {
  const samples = listSamples(db, { status: 'approved', q, limit: 5000, orderBy: 'decided' });
  const all = db.all(`SELECT id FROM samples WHERE status='approved'`).map((r) => r.id);
  // الإجماليات دائماً لكل المعتمد (وليس لنتيجة البحث فقط)
  const full = q ? hydrate(db, db.all(`${SAMPLE_SELECT} WHERE s.status='approved'`)) : samples;
  const gross = full.reduce((a, s) => a + s.gross, 0);
  const net = full.reduce((a, s) => a + s.net, 0);
  const bw = Calc.isSet(db.getSetting('burn_weight')) ? Number(db.getSetting('burn_weight')) : null;
  const bc = Calc.isSet(db.getSetting('burn_caliber')) ? Number(db.getSetting('burn_caliber')) : null;
  return {
    summary: { gross, net, count: all.length, items_count: full.reduce((a, x) => a + x.items_count, 0) },
    samples,
    burn: { inputs: { weight: bw, caliber: bc }, results: Calc.burn(gross, net, bw, bc) },
  };
}

function suppliersData(db) {
  const sups = db.all('SELECT * FROM suppliers ORDER BY id');
  const rows = db.all('SELECT * FROM supplier_rows ORDER BY supplier_id, position');
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.supplier_id)) by.set(r.supplier_id, []);
    const c = Calc.supplierRow(r.check_amount, r.price, r.received);
    by.get(r.supplier_id).push({ check_amount: r.check_amount, price: r.price, received: r.received, ...c });
  }
  let totalOwed = 0;
  const list = sups.map((s) => {
    const rs = by.get(s.id) || [];
    const t = Calc.supplierTotal(rs);
    totalOwed += t.remaining;
    return { id: s.id, name: s.name, rows: rs, total_required: t.required, total_remaining: t.remaining };
  });
  const money = Calc.isSet(db.getSetting('sup_money_dropped')) ? Number(db.getSetting('sup_money_dropped')) : null;
  const price = Calc.isSet(db.getSetting('sup_price')) ? Number(db.getSetting('sup_price')) : null;
  const t = treasuryData(db);
  return {
    suppliers: list,
    total_owed: totalOwed,
    bottom: { money_dropped: money, price, ...Calc.suppliersBottom(money, price, totalOwed) },
    incoming: { gross: t.summary.gross, net: t.summary.net },
  };
}

function accountsData(db) {
  // «قروش نزلت» و«السعر» مشتركان مع قسم الموردين (نفس القيمة في الشاشتين)
  const pick = (...keys) => { for (const k of keys) { const v = db.getSetting(k); if (Calc.isSet(v)) return Number(v); } return null; };
  const inp = {
    money_dropped: pick('sup_money_dropped', 'acc_money_dropped'),
    price: pick('sup_price', 'acc_price'),
    expenses: pick('acc_expenses'),
  };
  const t = treasuryData(db);
  const res = Calc.accounts(inp, t.summary.net, t.burn.results.surplus);
  return { inputs: inp, results: res };
}

/* ---------- قائمة بنكك: القروش النزلت + التحويلات + جداول العملاء (تُحفظ كوحدة واحدة في الإعدادات) ---------- */
const BANKAK_COLS = ['date', 'desc', 'to', 'ref', 'amount', 'note'];   // أعمدة جدول العميل (+ عمود الرقم التلقائي = 7)
function bankakData(db) {
  let st = {};
  try { st = JSON.parse(db.getSetting('bankak_state') || '{}'); } catch (_) { st = {}; }
  const state = { money_dropped: st.money_dropped ?? null, transfers: st.transfers || [], customers: st.customers || [] };
  return { state, summary: BankakCalc.compute(state) };
}
function bankakClean(body) {
  const money = numField(body.money_dropped, 'القروش النزلت', { min: 0 });
  if (!Array.isArray(body.transfers) || body.transfers.length > 3000) throw bad('بيانات التحويلات غير صالحة');
  if (!Array.isArray(body.customers) || body.customers.length > 500) throw bad('بيانات العملاء غير صالحة');
  const transfers = body.transfers.map((t, i) => ({ amount: numField(t.amount, `مبلغ التحويل (صف ${i + 1})`, { min: 0 }), note: str(t.note, 200) }))
    .filter((t) => t.amount !== null || t.note);
  const customers = body.customers.map((c, ci) => {
    const name = str(c.name, 80);
    if (!name) throw bad(`اسم العميل رقم ${ci + 1} مطلوب`);
    if (!Array.isArray(c.rows) || c.rows.length > 3000) throw bad('بيانات جدول العميل غير صالحة');
    const rows = c.rows.map((r, i) => ({
      date: str(r.date, 10), desc: str(r.desc, 200), to: str(r.to, 120), ref: str(r.ref, 80),
      amount: numField(r.amount, `مبلغ العميل ${name} (صف ${i + 1})`, { min: 0 }), note: str(r.note, 200),
    })).filter((r) => BANKAK_COLS.some((k) => r[k] !== null && r[k] !== ''));
    const id = Number.isInteger(c.id) && c.id > 0 ? c.id : null;
    return { id, name, rows };
  });
  const seen = new Set();
  for (const c of customers) {
    if (c.id && !seen.has(c.id)) { seen.add(c.id); continue; }
    c.id = null;
  }
  let nextId = 1;
  for (const c of customers) if (!c.id) { while (seen.has(nextId)) nextId++; c.id = nextId; seen.add(nextId); }
  return { money_dropped: money, transfers, customers };
}

/* ---------- قائمة ibok: القروش النزلت + جدول تحويلات واحد ---------- */
function ibokData(db) {
  let st = {};
  try { st = JSON.parse(db.getSetting('ibok_state') || '{}'); } catch (_) { st = {}; }
  const state = { money_dropped: st.money_dropped ?? null, transfers: st.transfers || [] };
  return { state, summary: IbokCalc.compute(state) };
}
function ibokClean(body) {
  const money = numField(body.money_dropped, 'القروش النزلت', { min: 0 });
  if (!Array.isArray(body.transfers) || body.transfers.length > 5000) throw bad('بيانات التحويلات غير صالحة');
  const transfers = body.transfers.map((t, i) => ({ amount: numField(t.amount, `المبلغ (صف ${i + 1})`, { min: 0 }), note: str(t.note, 200) }))
    .filter((t) => t.amount !== null || t.note);
  return { money_dropped: money, transfers };
}

function dashboardData(db) {
  const c = {};
  for (const r of db.all('SELECT status, COUNT(*) n FROM samples GROUP BY status')) c[r.status] = r.n;
  const it = {};   // عدد القراءات (الصفوف المُدخلة) لكل حالة
  for (const r of db.all('SELECT s.status, COUNT(i.id) n FROM samples s JOIN sample_items i ON i.sample_id = s.id GROUP BY s.status')) it[r.status] = r.n;
  // التصنيف: قراءة وزنها (الوزن) = 0 ⇒ «عينة»، وأي قراءة فيها وزن ⇒ «ششنة»
  const kd = { waiting: { shishan: 0, samples: 0 }, approved: { shishan: 0, samples: 0 }, rejected: { shishan: 0, samples: 0 } };
  for (const r of db.all('SELECT s.status, SUM(CASE WHEN i.weight > 0 THEN 1 ELSE 0 END) sh, SUM(CASE WHEN i.weight > 0 THEN 0 ELSE 1 END) sm FROM samples s JOIN sample_items i ON i.sample_id = s.id GROUP BY s.status')) {
    if (kd[r.status]) { kd[r.status].shishan = r.sh || 0; kd[r.status].samples = r.sm || 0; }
  }
  kd.received = { shishan: kd.waiting.shishan + kd.approved.shishan + kd.rejected.shishan, samples: kd.waiting.samples + kd.approved.samples + kd.rejected.samples };
  const t = treasuryData(db);
  const waiting = c.waiting || 0, approved = c.approved || 0, rejected = c.rejected || 0;
  return {
    kinds: kd,
    received: waiting + approved + rejected, waiting, approved, rejected,   // عدد القوائم
    items: { received: (it.waiting || 0) + (it.approved || 0) + (it.rejected || 0), waiting: it.waiting || 0, approved: it.approved || 0, rejected: it.rejected || 0 },   // عدد القراءات
    treasury_gross: t.summary.gross, treasury_net: t.summary.net,
    recent: listSamples(db, { limit: 8 }).map(({ items, ...s }) => s),
  };
}

/* سجل العمليات المرتبط بالحسابات/العينات (يُحذف عند الأرشفة). عمليات المستخدمين والدخول لا تُمَس. */
const RELATED_ENTITIES = ['sample', 'treasury', 'supplier', 'suppliers', 'accounts'];
const RELATED_SQL = `entity IN (${RELATED_ENTITIES.map((e) => `'${e}'`).join(',')})`;

/* ---------- التصدير إلى Excel ---------- */
const H = (v) => ({ v, fill: true });
const dt = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false }) : '');
const N = (v) => (v === null || v === undefined ? '' : v);

function sheetSamples(db, status, title) {
  const rows = [[H('رقم العينة'), H('الحالة'), H('تاريخ الاستلام'), H('عدد القراءات'), H('الوزن'), H('وزن العينة'), H('الوزن القائم'), H('الصافي'), H('السعر'), H('القيمة (الصافي × السعر)'), H('تاريخ القرار'), H('سبب الرفض'), H('ملاحظات')]];
  const list = listSamples(db, { status, limit: 100000 });
  let g = 0, n = 0;
  for (const s of list) {
    rows.push([s.number, s.status_ar, dt(s.received_at), s.items_count, s.weight, s.sample_weight, s.gross, s.net, N(s.price), N(s.value), dt(s.decided_at), s.reject_reason, s.notes]);
    g += s.gross; n += s.net;
  }
  rows.push([]);
  rows.push([{ v: 'الإجمالي', bold: true }, '', '', '', '', '', { v: g, bold: true, fmt: '#,##0.00' }, { v: n, bold: true, fmt: '#,##0.00' }]);
  return { name: title, widths: [12, 12, 22, 12, 12, 12, 14, 14, 14, 18, 22, 24, 30], rows };
}
function sheetDetails(db, status, title) {
  const rows = [[H('رقم العينة'), H('الحالة'), H('م'), H('الوزن'), H('وزن العينة'), H('العيار'), H('الصافي')]];
  for (const s of listSamples(db, { status, limit: 100000 }).reverse()) {
    s.items.forEach((it, i) => rows.push([s.number, s.status_ar, i + 1, it.weight, it.sample_weight, it.caliber, it.net]));
    rows.push([{ v: `إجمالي العينة ${s.number}`, bold: true }, '', '', { v: s.weight, bold: true, fmt: '#,##0.00' }, { v: s.sample_weight, bold: true, fmt: '#,##0.00' }, '', { v: s.net, bold: true, fmt: '#,##0.00' }]);
  }
  return { name: title, widths: [16, 12, 6, 14, 14, 12, 14], rows };
}
function sheetTreasury(db) {
  const t = treasuryData(db);
  const rows = [
    [H('إجمالي الوزن القائم'), H('إجمالي الصافي'), H('عدد العينات المعتمدة')],
    [{ v: t.summary.gross, bold: true, fmt: '#,##0.00' }, { v: t.summary.net, bold: true, fmt: '#,##0.00' }, { v: t.summary.count, bold: true, fmt: '0' }],
    [],
    [H('رقم العينة'), H('الوزن (القائم)'), H('الصافي'), H('تاريخ الاستلام'), H('تاريخ الاعتماد'), H('الحالة')],
  ];
  for (const s of t.samples) rows.push([s.number, s.gross, s.net, dt(s.received_at), dt(s.decided_at), s.status_ar]);
  const b = t.burn;
  rows.push([], [H('تفاصيل الحريق'), H('القيمة')],
    ['الوزن بعد الحريق', N(b.inputs.weight)], ['العيار بعد الحريق', N(b.inputs.caliber)],
    ['الصافي بعد الحريق', N(b.results.burn_net)], ['الزيادة', N(b.results.surplus)],
    ['فرقة النار', N(b.results.fire_loss)], ['العيار المتوقع', N(b.results.expected_caliber)],
    ['الزيادة في الأسهم', N(b.results.shares_surplus)]);
  return { name: 'الخزنة', widths: [22, 16, 16, 22, 22, 12], rows };
}
function sheetSuppliers(db) {
  const d = suppliersData(db);
  const rows = [[H('المورد'), H('الرقم'), H('شيك'), H('السعر'), H('مطلوب'), H('استلام'), H('له')]];
  for (const s of d.suppliers) {
    s.rows.forEach((r, i) => rows.push([s.name, i + 1, r.check_amount, r.price, r.required, r.received, r.remaining]));
    rows.push([{ v: `جملة المطلوب — ${s.name}`, bold: true }, '', '', '', '', '', { v: s.total_remaining, bold: true, fmt: '#,##0.00' }]);
  }
  rows.push([], [H('قروش نزلت'), H('السعر'), H('بضاعة'), H('إجمالي له للموردين'), H('متبقي خزنة')],
    [N(d.bottom.money_dropped), N(d.bottom.price), N(d.bottom.goods), d.total_owed, N(d.bottom.remainingTreasury)]);
  return { name: 'الموردين', widths: [24, 8, 14, 14, 14, 14, 14], rows };
}
function sheetAccounts(db) {
  const a = accountsData(db);
  const r = a.results, i = a.inputs;
  const rows = [[H('البند'), H('القيمة')],
    ['قروش نزلت', N(i.money_dropped)], ['السعر', N(i.price)], ['منصرفات', N(i.expenses)],
    ['الباقي', r.rest], ['المطلوب', N(r.required)], ['الخزنة (الصافي)', r.treasury],
    ['الزيادة بالجرام', N(r.surplus_grams)], ['صافي الربح', N(r.net_profit)],
    ['باقي المطلوب', N(r.remaining_required)], ['المنصرف بالجرامات', N(r.spent_grams)]];
  return { name: 'الحسابات', widths: [26, 18], rows };
}

function sheetAudit(db) {
  const rows = [[H('الوقت'), H('المستخدم'), H('العملية'), H('الكيان'), H('الرقم'), H('التفاصيل')]];
  for (const l of db.all(`SELECT * FROM audit_log WHERE ${RELATED_SQL} ORDER BY id`))
    rows.push([dt(l.ts), l.username || '', l.action, l.entity || '', l.entity_id || '', l.details || '']);
  return { name: 'سجل العمليات', widths: [22, 16, 20, 12, 8, 50], rows };
}

function buildExport(db, type, status) {
  switch (type) {
    case 'samples': return { file: 'العينات', sheets: [sheetSamples(db, status, 'العينات'), sheetDetails(db, status, 'تفاصيل القراءات')] };
    case 'treasury': return { file: 'الخزنة', sheets: [sheetTreasury(db), sheetDetails(db, 'approved', 'تفاصيل القراءات')] };
    case 'suppliers': return { file: 'الموردين', sheets: [sheetSuppliers(db)] };
    case 'accounts': return { file: 'الحسابات', sheets: [sheetAccounts(db)] };
    case 'all': return {
      file: 'تقرير-كامل',
      sheets: [sheetSamples(db, null, 'كل العينات'), sheetDetails(db, null, 'تفاصيل القراءات'), sheetTreasury(db), sheetSuppliers(db), sheetAccounts(db)],
    };
    default: throw new HttpError(404, 'نوع التقرير غير معروف');
  }
}

/* ---------- المسارات ---------- */
function createRoutes(db) {
  const routes = [];
  const route = (method, path, perm, handler) => routes.push({
    method, perm, handler, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'),
  });
  const idParam = (p) => { const n = Number(p.id); if (!Number.isInteger(n) || n < 1) throw bad('معرّف غير صالح'); return n; };

  /* --- الدخول --- */
  route('POST', '/api/login', null, ({ body, ip, res }) => {
    const username = str(body.username, 60).toLowerCase();
    const key = ip + '|' + username;
    if (auth.loginThrottled(key)) throw new HttpError(429, 'محاولات كثيرة. حاول بعد بضع دقائق');
    const u = db.get('SELECT * FROM users WHERE lower(username) = ?', username);
    if (!u || !u.active || !auth.verifyPassword(String(body.password || ''), u.pass_hash, u.salt)) {
      auth.loginFailed(key);
      throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    auth.loginOk(key);
    const token = auth.createSession(db, u.id);
    db.audit(u, 'login', 'user', u.id);
    res.setCookie(token);
    return { user: { id: u.id, username: u.username, full_name: u.full_name, role: u.role, role_ar: auth.ROLES[u.role] } };
  });
  route('POST', '/api/logout', null, ({ token, res }) => { auth.destroySession(db, token); res.clearCookie(); return { ok: true }; });
  route('GET', '/api/me', 'auth', ({ user }) => ({
    user: { ...user, role_ar: auth.ROLES[user.role] },
    perms: Object.fromEntries(Object.keys(auth.PERMS).map((k) => [k, auth.can(user, k)])),
    default_password: user.role === 'admin' && (() => {
      const u = db.get('SELECT * FROM users WHERE id=?', user.id);
      return auth.verifyPassword('admin123', u.pass_hash, u.salt);
    })(),
  }));
  route('POST', '/api/change-password', 'auth', ({ user, body }) => {
    const u = db.get('SELECT * FROM users WHERE id=?', user.id);
    if (!auth.verifyPassword(String(body.current || ''), u.pass_hash, u.salt)) throw bad('كلمة المرور الحالية غير صحيحة');
    const np = String(body.password || '');
    if (np.length < 6) throw bad('كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف');
    const { hash, salt } = auth.hashPassword(np);
    db.run('UPDATE users SET pass_hash=?, salt=? WHERE id=?', hash, salt, user.id);
    db.audit(user, 'change_password', 'user', user.id);
    return { ok: true };
  });

  /* --- لوحة التحكم --- */
  route('GET', '/api/dashboard', 'auth', () => dashboardData(db));

  /* --- العينات --- */
  route('GET', '/api/samples', 'auth', ({ query }) =>
    ({ samples: listSamples(db, { status: query.status, q: str(query.q, 50), limit: Math.min(Number(query.limit) || 300, 5000) }),
       next_number: (db.get(`SELECT seq FROM sqlite_sequence WHERE name='samples'`) || { seq: 0 }).seq + 1 }));
  route('GET', '/api/samples/:id', 'auth', ({ params }) => ({ sample: getSample(db, idParam(params)) }));

  route('POST', '/api/samples', 'receive', ({ user, body }) => {
    const items = cleanItems(body.items);
    const notes = str(body.notes);
    const price = numField(body.price, 'السعر', { min: 0 });
    const id = db.tx(() => {
      const r = db.run('INSERT INTO samples(status,notes,received_at,received_by,price) VALUES(?,?,?,?,?)',
        'waiting', notes, new Date().toISOString(), user.id, price);
      const sid = Number(r.lastInsertRowid);
      items.forEach((it, i) => db.run('INSERT INTO sample_items(sample_id,position,weight,sample_weight,caliber) VALUES(?,?,?,?,?)',
        sid, i + 1, it.weight, it.sample_weight, it.caliber));
      return sid;
    });
    const s = getSample(db, id);
    db.audit(user, 'sample_create', 'sample', id, `الوزن القائم ${s.gross.toFixed(2)} / الصافي ${s.net.toFixed(2)}`);
    return { sample: s, message: `تم حفظ العينة رقم ${id} ونقلها إلى قسم الانتظار` };
  });

  route('PUT', '/api/samples/:id', 'auth', ({ user, params, body }) => {
    const id = idParam(params);
    const cur = getSample(db, id);
    // العينة المنتظرة: موظف الاستلام أو المدير. المعتمدة/المرفوضة: المدير فقط.
    const allowed = cur.status === 'waiting' ? auth.can(user, 'receive') : auth.can(user, 'admin');
    if (!allowed) throw new HttpError(403, cur.status === 'waiting' ? 'لا تملك صلاحية تعديل العينات' : 'تعديل عينة بعد قرار المراجعة للمدير فقط');
    const items = cleanItems(body.items);
    const notes = str(body.notes);
    const price = numField(body.price, 'السعر', { min: 0 });
    db.tx(() => {
      db.run('UPDATE samples SET notes=?, price=? WHERE id=?', notes, price, id);
      db.run('DELETE FROM sample_items WHERE sample_id=?', id);
      items.forEach((it, i) => db.run('INSERT INTO sample_items(sample_id,position,weight,sample_weight,caliber) VALUES(?,?,?,?,?)',
        id, i + 1, it.weight, it.sample_weight, it.caliber));
    });
    const s = getSample(db, id);
    db.audit(user, 'sample_edit', 'sample', id,
      `${cur.status_ar}: الصافي ${cur.net.toFixed(2)} ← ${s.net.toFixed(2)} / القائم ${cur.gross.toFixed(2)} ← ${s.gross.toFixed(2)}`);
    return { sample: s, message: `تم تعديل العينة رقم ${id}` };
  });

  route('DELETE', '/api/samples/:id', 'admin', ({ user, params }) => {
    const id = idParam(params);
    const cur = getSample(db, id);
    if (cur.status === 'approved') throw new HttpError(409, 'لا يمكن حذف عينة معتمدة داخل الخزنة');
    db.run('DELETE FROM samples WHERE id=?', id);
    db.audit(user, 'sample_delete', 'sample', id, cur.status_ar);
    return { ok: true, message: `تم حذف العينة رقم ${id}` };
  });

  // موافقة — انتقال ذري: يحدث فقط إن كانت الحالة "منتظرة"، فلا يمكن إضافتها للخزنة مرتين
  route('POST', '/api/samples/:id/approve', 'review', ({ user, params }) => {
    const id = idParam(params);
    const r = db.run(`UPDATE samples SET status='approved', decided_at=?, decided_by=?, reject_reason=NULL WHERE id=? AND status='waiting'`,
      new Date().toISOString(), user.id, id);
    if (r.changes !== 1) {
      const cur = getSample(db, id);
      throw new HttpError(409, cur.status === 'approved'
        ? `العينة رقم ${id} معتمدة بالفعل وموجودة في الخزنة`
        : `العينة رقم ${id} مرفوضة، أعدها إلى الانتظار أولاً قبل اعتمادها`);
    }
    const s = getSample(db, id);
    db.audit(user, 'sample_approve', 'sample', id, `القائم ${s.gross.toFixed(2)} / الصافي ${s.net.toFixed(2)}`);
    return { sample: s, message: `تمت الموافقة على العينة رقم ${id} ونقلها إلى الخزنة` };
  });

  route('POST', '/api/samples/:id/reject', 'review', ({ user, params, body }) => {
    const id = idParam(params);
    const reason = str(body.reason);
    const r = db.run(`UPDATE samples SET status='rejected', decided_at=?, decided_by=?, reject_reason=? WHERE id=? AND status='waiting'`,
      new Date().toISOString(), user.id, reason, id);
    if (r.changes !== 1) {
      const cur = getSample(db, id);
      throw new HttpError(409, cur.status === 'approved' ? `العينة رقم ${id} معتمدة بالفعل ولا يمكن رفضها` : `العينة رقم ${id} مرفوضة بالفعل`);
    }
    db.audit(user, 'sample_reject', 'sample', id, reason);
    return { sample: getSample(db, id), message: `تم رفض العينة رقم ${id}` };
  });

  route('POST', '/api/samples/:id/requeue', 'review', ({ user, params }) => {
    const id = idParam(params);
    const r = db.run(`UPDATE samples SET status='waiting', decided_at=NULL, decided_by=NULL, reject_reason=NULL WHERE id=? AND status='rejected'`, id);
    if (r.changes !== 1) throw new HttpError(409, 'يمكن إعادة العينات المرفوضة فقط إلى الانتظار');
    db.audit(user, 'sample_requeue', 'sample', id);
    return { sample: getSample(db, id), message: `أُعيدت العينة رقم ${id} إلى الانتظار` };
  });

  /* --- الخزنة --- */
  route('GET', '/api/treasury', 'auth', ({ query }) => treasuryData(db, str(query.q, 50)));
  route('PUT', '/api/treasury/burn', 'finance', ({ user, body }) => {
    const w = numField(body.weight, 'الوزن بعد الحريق', { min: 0, max: 1e8 });
    const c = numField(body.caliber, 'العيار بعد الحريق', { min: 0, max: 1000 });
    db.setSetting('burn_weight', w); db.setSetting('burn_caliber', c);
    db.audit(user, 'burn_update', 'treasury', null, `وزن ${w} / عيار ${c}`);
    return { ...treasuryData(db), message: 'تم حفظ تفاصيل الحريق' };
  });

  /* --- الموردين --- */
  route('GET', '/api/suppliers', 'auth', () => suppliersData(db));
  route('POST', '/api/suppliers', 'finance', ({ user, body }) => {
    const n = db.get('SELECT COUNT(*) c FROM suppliers').c;
    const name = str(body.name, 80) || `مورد ${n + 1}`;
    const id = db.tx(() => {
      const r = db.run('INSERT INTO suppliers(name,created_at) VALUES(?,?)', name, new Date().toISOString());
      const sid = Number(r.lastInsertRowid);
      for (let i = 1; i <= 10; i++) db.run('INSERT INTO supplier_rows(supplier_id,position) VALUES(?,?)', sid, i); // 10 صفوف كما في Excel
      return sid;
    });
    db.audit(user, 'supplier_create', 'supplier', id, name);
    return { ...suppliersData(db), created_id: id, message: `تمت إضافة المورد: ${name}` };
  });
  route('PUT', '/api/suppliers-settings', 'finance', ({ user, body }) => {
    const m = numField(body.money_dropped, 'قروش نزلت', { min: 0 });
    const p = numField(body.price, 'السعر', { min: 0 });
    db.setSetting('sup_money_dropped', m); db.setSetting('sup_price', p);
    db.audit(user, 'suppliers_settings', 'suppliers', null, `قروش ${m} / سعر ${p}`);
    return { ...suppliersData(db), message: 'تم الحفظ' };
  });
  route('PUT', '/api/suppliers/:id', 'finance', ({ user, params, body }) => {
    const id = idParam(params);
    if (!db.get('SELECT id FROM suppliers WHERE id=?', id)) throw new HttpError(404, 'المورد غير موجود');
    const name = str(body.name, 80);
    if (!name) throw bad('اسم المورد مطلوب');
    if (!Array.isArray(body.rows) || body.rows.length > 500) throw bad('بيانات الصفوف غير صالحة');
    const rows = body.rows.map((r, i) => ({
      check_amount: numField(r.check_amount, `الصف ${i + 1} - شيك`, { min: 0 }) ?? 0,
      price: numField(r.price, `الصف ${i + 1} - السعر`, { min: 0 }) ?? 0,
      received: numField(r.received, `الصف ${i + 1} - استلام`, { min: 0 }) ?? 0,
    }));
    db.tx(() => {
      db.run('UPDATE suppliers SET name=? WHERE id=?', name, id);
      db.run('DELETE FROM supplier_rows WHERE supplier_id=?', id);
      rows.forEach((r, i) => db.run('INSERT INTO supplier_rows(supplier_id,position,check_amount,price,received) VALUES(?,?,?,?,?)',
        id, i + 1, r.check_amount, r.price, r.received));
    });
    db.audit(user, 'supplier_update', 'supplier', id, name);
    return { ...suppliersData(db), message: `تم حفظ بيانات المورد: ${name}` };
  });
  route('DELETE', '/api/suppliers/:id', 'admin', ({ user, params }) => {
    const id = idParam(params);
    const s = db.get('SELECT * FROM suppliers WHERE id=?', id);
    if (!s) throw new HttpError(404, 'المورد غير موجود');
    db.run('DELETE FROM suppliers WHERE id=?', id);
    db.audit(user, 'supplier_delete', 'supplier', id, s.name);
    return { ...suppliersData(db), message: `تم حذف المورد: ${s.name}` };
  });

  /* --- بنكك --- */
  route('GET', '/api/bankak', 'auth', () => bankakData(db));
  route('PUT', '/api/bankak', 'finance', ({ user, body }) => {
    const st = bankakClean(body);
    db.setSetting('bankak_state', JSON.stringify(st));
    const sm = BankakCalc.compute(st);
    db.audit(user, 'bankak_update', 'bankak', null, `قروش ${st.money_dropped} / تحويلات ${sm.transfersTotal} / عملاء ${sm.customersTotal}`);
    return { ...bankakData(db), message: 'تم حفظ بنكك' };
  });

  /* --- ibok --- */
  route('GET', '/api/ibok', 'auth', () => ibokData(db));
  route('PUT', '/api/ibok', 'finance', ({ user, body }) => {
    const st = ibokClean(body);
    db.setSetting('ibok_state', JSON.stringify(st));
    const sm = IbokCalc.compute(st);
    db.audit(user, 'ibok_update', 'ibok', null, `قروش ${st.money_dropped} / تحويلات ${sm.transfersTotal} / معاملات ${sm.count}`);
    return { ...ibokData(db), message: 'تم حفظ ibok' };
  });

  /* --- التقارير: بنكك / ibok --- */
  const REPORTS = { bankak: 'بنكك', ibok: 'ibok' };
  const reportName = (n) => { if (!REPORTS[n]) throw new HttpError(404, 'تقرير غير موجود'); return n; };
  const reportRows = (n) => { try { return JSON.parse(db.getSetting('report_' + n) || '[]'); } catch (_) { return []; } };
  route('GET', '/api/reports/:name', 'auth', ({ params }) => ({ name: params.name, title: REPORTS[reportName(params.name)], rows: reportRows(params.name) }));
  route('PUT', '/api/reports/:name', 'finance', ({ user, params, body }) => {
    const n = reportName(params.name);
    if (!Array.isArray(body.rows) || body.rows.length > 1000) throw bad('بيانات التقرير غير صالحة');
    const rows = body.rows.map((r, i) => ({
      date: String(r.date || '').slice(0, 10), note: String(r.note || '').slice(0, 200),
      inflow: numField(r.inflow, `وارد (صف ${i + 1})`, { min: 0 }), outflow: numField(r.outflow, `منصرف (صف ${i + 1})`, { min: 0 }),
    })).filter((r) => r.date || r.note || r.inflow || r.outflow);
    db.setSetting('report_' + n, JSON.stringify(rows));
    db.audit(user, 'report_update', 'report', null, `${REPORTS[n]}: ${rows.length} صف`);
    return { name: n, title: REPORTS[n], rows, message: 'تم حفظ التقرير' };
  });

  /* --- الحسابات --- */
  route('GET', '/api/accounts', 'auth', () => accountsData(db));
  route('PUT', '/api/accounts', 'finance', ({ user, body }) => {
    const m = numField(body.money_dropped, 'قروش نزلت', { min: 0 });
    const e = numField(body.expenses, 'منصرفات', { min: 0 });
    const p = numField(body.price, 'السعر', { min: 0 });
    db.setSetting('sup_money_dropped', m); db.setSetting('sup_price', p); db.setSetting('acc_expenses', e);   // مشتركة مع الموردين
    db.audit(user, 'accounts_update', 'accounts', null, `قروش ${m} / منصرفات ${e} / سعر ${p}`);
    return { ...accountsData(db), message: 'تم حفظ بيانات الحسابات' };
  });

  /* --- المستخدمون والسجل (للمدير) --- */
  route('GET', '/api/users', 'admin', () => ({
    users: db.all('SELECT id,username,full_name,role,active,created_at FROM users ORDER BY id').map((u) => ({ ...u, role_ar: auth.ROLES[u.role] })),
    roles: auth.ROLES,
  }));
  route('POST', '/api/users', 'admin', ({ user, body }) => {
    const username = str(body.username, 30).toLowerCase();
    if (!/^[\p{L}\p{N}_.-]{3,30}$/u.test(username)) throw bad('اسم المستخدم: 3-30 حرفاً (حروف وأرقام و . _ -)');
    if (!auth.ROLES[body.role]) throw bad('الدور غير صالح');
    const fullName = str(body.full_name, 80) || username;
    const pw = String(body.password || '');
    if (pw.length < 6) throw bad('كلمة المرور يجب ألا تقل عن 6 أحرف');
    if (db.get('SELECT id FROM users WHERE lower(username)=?', username)) throw new HttpError(409, 'اسم المستخدم موجود بالفعل');
    const { hash, salt } = auth.hashPassword(pw);
    const r = db.run('INSERT INTO users(username,full_name,role,pass_hash,salt,created_at) VALUES(?,?,?,?,?,?)',
      username, fullName, body.role, hash, salt, new Date().toISOString());
    db.audit(user, 'user_create', 'user', r.lastInsertRowid, `${username} / ${body.role}`);
    return { ok: true, message: `تم إنشاء المستخدم ${username}` };
  });
  route('DELETE', '/api/users/:id', 'admin', ({ user, params }) => {
    const id = idParam(params);
    const u = db.get('SELECT * FROM users WHERE id=?', id);
    if (!u) throw new HttpError(404, 'المستخدم غير موجود');
    if (id === user.id) throw new HttpError(409, 'لا يمكنك حذف حسابك أنت');
    if (u.role === 'admin' && u.active && !db.get(`SELECT COUNT(*) c FROM users WHERE role='admin' AND active=1 AND id<>?`, id).c)
      throw new HttpError(409, 'لا يمكن حذف آخر مدير نشط في النظام');
    db.tx(() => {
      // العينات والأرشيف تبقى؛ فقط يُفك ارتباطها بالحساب المحذوف (اسمه يبقى في سجل العمليات)
      db.run('UPDATE samples SET received_by=NULL WHERE received_by=?', id);
      db.run('UPDATE samples SET decided_by=NULL WHERE decided_by=?', id);
      db.run('UPDATE periods SET closed_by=NULL WHERE closed_by=?', id);
      db.run('DELETE FROM users WHERE id=?', id);   // الجلسات تُحذف تلقائياً
    });
    db.audit(user, 'user_delete', 'user', id, `${u.username} / ${u.role}`);
    return { ok: true, message: `تم حذف المستخدم ${u.username}` };
  });
  route('PUT', '/api/users/:id', 'admin', ({ user, params, body }) => {
    const id = idParam(params);
    const u = db.get('SELECT * FROM users WHERE id=?', id);
    if (!u) throw new HttpError(404, 'المستخدم غير موجود');
    const role = body.role === undefined ? u.role : body.role;
    const active = body.active === undefined ? u.active : (body.active ? 1 : 0);
    if (!auth.ROLES[role]) throw bad('الدور غير صالح');
    const fullName = body.full_name === undefined ? u.full_name : (str(body.full_name, 80) || u.full_name);
    const wasAdmin = u.role === 'admin' && u.active;
    if (wasAdmin && (role !== 'admin' || !active)) {
      const others = db.get(`SELECT COUNT(*) c FROM users WHERE role='admin' AND active=1 AND id<>?`, id).c;
      if (!others) throw new HttpError(409, 'لا يمكن إزالة آخر مدير نشط في النظام');
    }
    db.run('UPDATE users SET full_name=?, role=?, active=? WHERE id=?', fullName, role, active, id);
    if (body.password) {
      if (String(body.password).length < 6) throw bad('كلمة المرور يجب ألا تقل عن 6 أحرف');
      const { hash, salt } = auth.hashPassword(String(body.password));
      db.run('UPDATE users SET pass_hash=?, salt=? WHERE id=?', hash, salt, id);
    }
    if (!active) db.run('DELETE FROM sessions WHERE user_id=?', id);
    db.audit(user, 'user_update', 'user', id, `${u.username} / ${role} / ${active ? 'نشط' : 'موقوف'}`);
    return { ok: true, message: 'تم تحديث المستخدم' };
  });
  const lastClose = () => (db.get('SELECT MAX(closed_at) m FROM periods') || {}).m || null;
  route('GET', '/api/audit', 'admin', ({ query }) => {
    const lc = lastClose();
    return {
      log: db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', Math.min(Number(query.limit) || 100, 1000)),
      purgeable: lc ? db.get(`SELECT COUNT(*) c FROM audit_log WHERE ${RELATED_SQL} AND ts <= ?`, lc).c : 0,
    };
  });
  // حذف سجل العمليات المرتبط بالحسابات والذي سبقت أرشفته فقط؛ ما بعد آخر أرشفة (الحسابات النشطة) لا يُمَس
  route('DELETE', '/api/audit/archived', 'admin', ({ user }) => {
    const lc = lastClose();
    if (!lc) throw new HttpError(409, 'لا توجد أرشفة سابقة؛ لا يوجد سجل مؤرشف لحذفه');
    const n = Number(db.run(`DELETE FROM audit_log WHERE ${RELATED_SQL} AND ts <= ?`, lc).changes);
    db.audit(user, 'audit_purge', 'audit', null, `حُذف ${n} سجل مؤرشف`);
    return { deleted: n, message: n ? `تم حذف ${n} سجل عملية مؤرشف` : 'لا يوجد سجل مؤرشف لحذفه' };
  });


  /* --- الأرشيف وإغلاق اليوم --- */
  const currentCounts = () => ({
    samples: db.get('SELECT COUNT(*) c FROM samples').c,
    readings: db.get('SELECT COUNT(*) c FROM sample_items').c,
    waiting_readings: db.get(`SELECT COUNT(*) c FROM sample_items i JOIN samples s ON s.id=i.sample_id WHERE s.status='waiting'`).c,
    waiting: db.get(`SELECT COUNT(*) c FROM samples WHERE status='waiting'`).c,
    supplier_rows: db.get('SELECT COUNT(*) c FROM supplier_rows WHERE check_amount<>0 OR price<>0 OR received<>0').c,
    settings: db.get('SELECT COUNT(*) c FROM settings').c,
  });
  route('GET', '/api/periods', 'admin', () => ({
    current: currentCounts(),
    periods: db.all(`SELECT p.id,p.label,p.closed_at,p.summary,u.full_name AS closed_by FROM periods p LEFT JOIN users u ON u.id=p.closed_by ORDER BY p.id DESC`)
      .map((r) => ({ ...r, summary: JSON.parse(r.summary) })),
  }));
  route('GET', '/api/periods/:id/download', 'admin', ({ params }) => {
    const r = db.get('SELECT label, closed_at, xlsx FROM periods WHERE id=?', idParam(params));
    if (!r) throw new HttpError(404, 'الأرشيف غير موجود');
    return { __download: true, filename: `${r.label}.xlsx`.replace(/[\\/:*?"<>|]/g, '-'), buffer: Buffer.from(r.xlsx) };
  });
  // تصدير الكل ثم أرشفة ثم تفريغ البيانات الحالية وبدء ترقيم جديد
  route('POST', '/api/periods/close', 'admin', ({ user, body }) => {
    const label = str(body.label, 80) || `يوم ${new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo' }).replace(/\//g, '-')}`;
    const out = db.tx(() => {
      const c = currentCounts();
      if (c.waiting) throw new HttpError(409, `يوجد ${c.waiting} عينة ما زالت في الانتظار. اعتمدها أو ارفضها أو احذفها أولاً ثم أغلق اليوم`);
      if (!c.samples && !c.supplier_rows && !c.settings) throw bad('لا توجد بيانات لإغلاقها');
      const t = treasuryData(db);
      const all = listSamples(db, { limit: 100000 });
      const sup = suppliersData(db);
      const summary = {
        samples: all.length, readings: all.reduce((a, x) => a + x.items_count, 0), approved: t.summary.count, approved_readings: t.summary.items_count, rejected: all.filter((s) => s.status === 'rejected').length, rejected_readings: all.filter((s) => s.status === 'rejected').reduce((a, x) => a + x.items_count, 0),
        gross: t.summary.gross, net: t.summary.net, suppliers_owed: sup.total_owed,
      };
      const xlsx = buildXlsx([sheetSamples(db, null, 'كل العينات'), sheetDetails(db, null, 'تفاصيل القراءات'), sheetTreasury(db), sheetSuppliers(db), sheetAccounts(db), sheetAudit(db)]);
      const auditRows = db.all(`SELECT * FROM audit_log WHERE ${RELATED_SQL} ORDER BY id`);
      const snapshot = JSON.stringify({ samples: all, suppliers: sup, treasury_burn: t.burn, accounts: accountsData(db),
        settings: db.all('SELECT key,value FROM settings'), audit: auditRows });
      const r = db.run('INSERT INTO periods(label,closed_at,closed_by,summary,xlsx,snapshot) VALUES(?,?,?,?,?,?)',
        label, new Date().toISOString(), user.id, JSON.stringify(summary), xlsx, snapshot);
      // تفريغ البيانات الحالية
      db.run('DELETE FROM samples');                               // البنود تُحذف تلقائياً
      db.run(`DELETE FROM sqlite_sequence WHERE name='samples'`);  // الترقيم يبدأ من 1
      db.run('DELETE FROM supplier_rows');
      for (const s of db.all('SELECT id FROM suppliers')) for (let i = 1; i <= 10; i++) db.run('INSERT INTO supplier_rows(supplier_id,position) VALUES(?,?)', s.id, i);
      const bk = bankakData(db).state;
      db.run('DELETE FROM settings');
      if (bk.customers.length) db.setSetting('bankak_state', JSON.stringify({ money_dropped: null, transfers: [], customers: bk.customers.map((c) => ({ id: c.id, name: c.name, rows: [] })) }));   // أسماء العملاء تبقى مثل الموردين
      // حذف سجل العمليات المرتبط بالأرشيف (محفوظ داخل الأرشيف وملف Excel) — لا يمس سجل المستخدمين
      let purged = 0;
      if (body.purge_log) purged = Number(db.run(`DELETE FROM audit_log WHERE ${RELATED_SQL}`).changes);
      return { id: Number(r.lastInsertRowid), summary, purged };
    });
    db.audit(user, 'period_close', 'period', out.id, `${label}: ${out.summary.samples} عينة / صافي ${out.summary.net.toFixed(2)}`);
    return { period_id: out.id, summary: out.summary, purged: out.purged,
      message: `تم تصدير «${label}» وحفظه في الأرشيف وبدء بيانات جديدة${out.purged ? ` (حُذف ${out.purged} سجل عملية مؤرشف)` : ''}` };
  });

  /* --- التصدير --- */
  route('GET', '/api/export/:type', 'auth', ({ params, query }) => {
    const { file, sheets } = buildExport(db, params.type, STATUS_AR[query.status] ? query.status : null);
    return { __download: true, filename: `${file}-${new Date().toISOString().slice(0, 10)}.xlsx`, buffer: buildXlsx(sheets) };
  });

  return routes;
}

module.exports = { createRoutes, HttpError, cleanItems, toNum };
