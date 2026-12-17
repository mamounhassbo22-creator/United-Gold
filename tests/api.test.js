'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../server/db');
const auth = require('../server/auth');
const { createServer } = require('../server/index');
const Calc = require('../public/js/calc.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

let server, base, db;
test.before(async () => {
  db = openDb(':memory:');
  auth.ensureAdmin(db);
  server = createServer(db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); });

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'uni', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  login(u, p) { return this.req('POST', '/api/login', { username: u, password: p }); }
}
async function adminClient() { const c = new Client(); const r = await c.login('admin', 'admin123'); assert.equal(r.status, 200); return c; }
async function userClient(admin, username, role) {
  await admin.req('POST', '/api/users', { username, full_name: username, role, password: 'secret123' });
  const c = new Client(); const r = await c.login(username, 'secret123'); assert.equal(r.status, 200); return c;
}

test('معادلات Excel: الصافي = (الوزن + العينة) × العيار ÷ 875', () => {
  near(Calc.itemNet(84, 1, 875), 85);
  near(Calc.itemNet(100, 0, 900), 100 * 900 / 875);
  const t = Calc.sampleTotals([{ weight: 84, sample_weight: 1, caliber: 875 }, { weight: 100, sample_weight: 0, caliber: 900 }]);
  near(t.gross, 185); near(t.net, 85 + 102.857142857142857);
});
test('معادلات الموردين', () => {
  assert.deepEqual(Calc.supplierRow(1000, 0, 0), { required: 0, remaining: 0 });      // IFERROR(…,0)
  const r = Calc.supplierRow(1000, 50, 12); near(r.required, 20); near(r.remaining, 8);
});

test('الدخول والصلاحيات', async () => {
  const anon = new Client();
  assert.equal((await anon.req('GET', '/api/dashboard')).status, 401);
  assert.equal((await anon.login('admin', 'wrong')).status, 401);
  const admin = await adminClient();
  const me = await admin.req('GET', '/api/me');
  assert.equal(me.data.user.role, 'admin');
  assert.equal(me.data.default_password, true);
  // CSRF: بدون الرأس يُرفض
  const raw = await fetch(base + '/api/samples', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: '{}' });
  assert.equal(raw.status, 403);
});

test('دورة العينة: استلام ← انتظار ← موافقة ← خزنة، ولا تتكرر', async () => {
  const admin = await adminClient();
  const receiver = await userClient(admin, 'rec1', 'receiver');
  const reviewer = await userClient(admin, 'rev1', 'reviewer');
  const viewer = await userClient(admin, 'view1', 'viewer');

  // تحقق من المدخلات
  assert.equal((await receiver.req('POST', '/api/samples', { items: [] })).status, 400);
  assert.equal((await receiver.req('POST', '/api/samples', { items: [{ weight: -5, caliber: 875 }] })).status, 400);
  assert.equal((await receiver.req('POST', '/api/samples', { items: [{ weight: 5, caliber: 5000 }] })).status, 400);
  assert.equal((await receiver.req('POST', '/api/samples', { items: [{ weight: 'abc', caliber: 875 }] })).status, 400);
  assert.equal((await viewer.req('POST', '/api/samples', { items: [{ weight: 5, caliber: 875 }] })).status, 403);

  const a = await receiver.req('POST', '/api/samples', { items: [{ weight: 84, sample_weight: 1, caliber: 875 }, { weight: 100, caliber: 900 }, {}] });
  assert.equal(a.status, 200);
  const id = a.data.sample.number;
  assert.equal(a.data.sample.status, 'waiting');
  assert.equal(a.data.sample.items_count, 2);
  near(a.data.sample.net, 85 + 100 * 900 / 875);

  // لا تظهر في الخزنة قبل الموافقة
  let t = await admin.req('GET', '/api/treasury');
  assert.equal(t.data.summary.count, 0);
  assert.equal(t.data.samples.length, 0);

  // الاستلام لا يملك صلاحية الموافقة
  assert.equal((await receiver.req('POST', `/api/samples/${id}/approve`)).status, 403);
  assert.equal((await viewer.req('POST', `/api/samples/${id}/approve`)).status, 403);

  const ok = await reviewer.req('POST', `/api/samples/${id}/approve`);
  assert.equal(ok.status, 200);
  assert.match(ok.data.message, /الخزنة/);

  // موافقة ثانية → 409 ولا تتضاعف الأرقام
  const again = await reviewer.req('POST', `/api/samples/${id}/approve`);
  assert.equal(again.status, 409);
  t = await admin.req('GET', '/api/treasury');
  assert.equal(t.data.summary.count, 1);
  near(t.data.summary.gross, 185);
  near(t.data.summary.net, 85 + 100 * 900 / 875);
  assert.equal((await reviewer.req('POST', `/api/samples/${id}/reject`, { reason: 'x' })).status, 409);

  // رفض عينة أخرى
  const b = await receiver.req('POST', '/api/samples', { items: [{ weight: 50, caliber: 800 }] });
  const rej = await reviewer.req('POST', `/api/samples/${b.data.sample.number}/reject`, { reason: 'عيار غير مطابق' });
  assert.equal(rej.data.sample.status, 'rejected');
  assert.equal(rej.data.sample.reject_reason, 'عيار غير مطابق');
  // المرفوضة لا تُعتمد مباشرة
  assert.equal((await reviewer.req('POST', `/api/samples/${b.data.sample.number}/approve`)).status, 409);
  t = await admin.req('GET', '/api/treasury');
  assert.equal(t.data.summary.count, 1);

  // لوحة التحكم
  const d = (await admin.req('GET', '/api/dashboard')).data;
  assert.equal(d.received, 2); assert.equal(d.waiting, 0); assert.equal(d.approved, 1); assert.equal(d.rejected, 1);
  near(d.treasury_gross, 185);

  // إعادة المرفوضة إلى الانتظار ثم اعتمادها
  assert.equal((await reviewer.req('POST', `/api/samples/${b.data.sample.number}/requeue`)).status, 200);
  assert.equal((await reviewer.req('POST', `/api/samples/${b.data.sample.number}/approve`)).status, 200);
  t = await admin.req('GET', '/api/treasury');
  assert.equal(t.data.summary.count, 2);

  // بحث برقم العينة
  const s = await admin.req('GET', `/api/samples?q=${id}`);
  assert.ok(s.data.samples.some((x) => x.number === id));
  const tq = await admin.req('GET', `/api/treasury?q=${id}`);
  assert.equal(tq.data.samples.length >= 1, true);
  assert.equal(tq.data.summary.count, 2); // الإجمالي لا يتأثر بالبحث

  // التعديل: المعتمدة للمدير فقط، ويتحدث إجمالي الخزنة
  assert.equal((await receiver.req('PUT', `/api/samples/${id}`, { items: [{ weight: 10, caliber: 875 }] })).status, 403);
  const ed = await admin.req('PUT', `/api/samples/${id}`, { items: [{ weight: 10, caliber: 875 }] });
  assert.equal(ed.status, 200);
  t = await admin.req('GET', '/api/treasury');
  near(t.data.summary.gross, 10 + 50);
  // حذف المعتمدة ممنوع
  assert.equal((await admin.req('DELETE', `/api/samples/${id}`)).status, 409);
});

test('الموافقة المتزامنة لا تضيف العينة مرتين', async () => {
  const admin = await adminClient();
  const r = await admin.req('POST', '/api/samples', { items: [{ weight: 20, caliber: 875 }] });
  const id = r.data.sample.number;
  const before = (await admin.req('GET', '/api/treasury')).data.summary;
  const res = await Promise.all(Array.from({ length: 6 }, () => admin.req('POST', `/api/samples/${id}/approve`)));
  assert.equal(res.filter((x) => x.status === 200).length, 1);
  assert.equal(res.filter((x) => x.status === 409).length, 5);
  const after = (await admin.req('GET', '/api/treasury')).data.summary;
  near(after.gross - before.gross, 20); assert.equal(after.count - before.count, 1);
});

test('الخزنة: تفاصيل الحريق والعيار المتوقع', async () => {
  const admin = await adminClient();
  const t0 = (await admin.req('GET', '/api/treasury')).data;
  const { gross, net } = t0.summary;
  const r = await admin.req('PUT', '/api/treasury/burn', { weight: gross - 3, caliber: 880 });
  assert.equal(r.status, 200);
  const b = r.data.burn.results;
  near(b.burn_net, (gross - 3) * 880 / 875);
  near(b.surplus, (gross - 3) * 880 / 875 - net);
  near(b.fire_loss, 3);
  near(b.expected_caliber, net * 875 / gross);
  near(b.shares_surplus, 880 - net * 875 / gross);
  const bad = await admin.req('PUT', '/api/treasury/burn', { weight: 'x', caliber: 880 });
  assert.equal(bad.status, 400);
});

test('الموردين: مطلوب = شيك ÷ سعر ، له = مطلوب − استلام ، وجملة المورد', async () => {
  const admin = await adminClient();
  const accountant = await userClient(admin, 'acc1', 'accountant');
  const viewer = await userClient(admin, 'view2', 'viewer');
  const c = await accountant.req('POST', '/api/suppliers', { name: 'مورد تجريبي' });
  assert.equal(c.status, 200);
  const id = c.data.created_id;
  const sup = c.data.suppliers.find((s) => s.id === id);
  assert.equal(sup.rows.length, 10);
  assert.equal((await viewer.req('PUT', `/api/suppliers/${id}`, { name: 'x', rows: [] })).status, 403);

  const rows = [{ check_amount: 1000, price: 50, received: 12 }, { check_amount: 500, price: 0, received: 0 }, { check_amount: 300, price: 30, received: 4 }];
  const u = await accountant.req('PUT', `/api/suppliers/${id}`, { name: 'مورد 1', rows });
  assert.equal(u.status, 200);
  const s = u.data.suppliers.find((x) => x.id === id);
  near(s.rows[0].required, 20); near(s.rows[0].remaining, 8);
  near(s.rows[1].required, 0);       // IFERROR → 0
  near(s.rows[2].required, 10); near(s.rows[2].remaining, 6);
  near(s.total_remaining, 14);
  near(u.data.total_owed, 14);

  // الجزء السفلي: بضاعة ومتبقي خزنة
  const st = await accountant.req('PUT', '/api/suppliers-settings', { money_dropped: 5000, price: 100, });
  near(st.data.bottom.goods, 50);
  near(st.data.bottom.remainingTreasury, 50 - 14);
  assert.equal((await accountant.req('PUT', `/api/suppliers/${id}`, { name: 'x', rows: [{ check_amount: -1 }] })).status, 400);
  assert.equal((await accountant.req('DELETE', `/api/suppliers/${id}`)).status, 403);
  assert.equal((await admin.req('DELETE', `/api/suppliers/${id}`)).status, 200);
});

test('الحسابات مرتبطة بالخزنة', async () => {
  const admin = await adminClient();
  const t = (await admin.req('GET', '/api/treasury')).data;
  const surplus = t.burn.results.surplus;
  const r = await admin.req('PUT', '/api/accounts', { money_dropped: 10000, expenses: 2000, price: 100 });
  assert.equal(r.status, 200);
  const x = r.data.results;
  near(x.rest, 8000); near(x.required, 80); near(x.spent_grams, 20);
  near(x.treasury, t.summary.net);
  near(x.remaining_required, t.summary.net - 80);
  near(x.surplus_grams, surplus); near(x.net_profit, 100 * surplus);
  // سعر صفر → IFERROR
  const z = await admin.req('PUT', '/api/accounts', { money_dropped: 10, expenses: 1, price: 0 });
  assert.equal(z.data.results.required, null); assert.equal(z.data.results.spent_grams, null);
});

test('التصدير إلى Excel ينتج ملف xlsx صالحاً', async () => {
  const admin = await adminClient();
  for (const type of ['samples', 'treasury', 'suppliers', 'accounts', 'all']) {
    const r = await admin.req('GET', `/api/export/${type}`);
    assert.equal(r.status, 200, type);
    assert.equal(r.data.subarray(0, 2).toString(), 'PK');
    assert.match(r.headers.get('content-disposition'), /xlsx/);
  }
  assert.equal((await admin.req('GET', '/api/export/zzz')).status, 404);
});

test('المستخدمون: لا يمكن إزالة آخر مدير', async () => {
  const admin = await adminClient();
  const users = (await admin.req('GET', '/api/users')).data.users;
  const me = users.find((u) => u.username === 'admin');
  assert.equal((await admin.req('PUT', `/api/users/${me.id}`, { role: 'viewer' })).status, 409);
  assert.equal((await admin.req('PUT', `/api/users/${me.id}`, { active: false })).status, 409);
  assert.equal((await admin.req('POST', '/api/users', { username: 'rec1', role: 'viewer', password: 'secret123' })).status, 409);
  const a = (await admin.req('GET', '/api/audit')).data.log;
  assert.ok(a.some((x) => x.action === 'sample_approve'));
});

test('مبالغ ضخمة (أكثر من 900 مليار)', async () => {
  const admin = await adminClient();
  const r = await admin.req('PUT', '/api/accounts', { money_dropped: '900,000,000,000,000', expenses: 100000000000, price: 1000 });
  assert.equal(r.status, 200);
  near(r.data.results.rest, 900000000000000 - 100000000000);
  const s = await admin.req('POST', '/api/suppliers', { name: 'ضخم' });
  const id = s.data.created_id;
  const u = await admin.req('PUT', `/api/suppliers/${id}`, { name: 'ضخم', rows: [{ check_amount: 950000000000, price: 100, received: 0 }] });
  assert.equal(u.status, 200);
  near(u.data.suppliers.find((x) => x.id === id).rows[0].required, 9500000000);
  assert.equal((await admin.req('PUT', '/api/accounts', { money_dropped: 1e16, expenses: 0, price: 1 })).status, 400);
  await admin.req('DELETE', `/api/suppliers/${id}`);
});

test('إغلاق اليوم: أرشفة + تصدير + تفريغ + ترقيم جديد', async () => {
  const admin = await adminClient();
  const viewer = await userClient(admin, 'view9', 'viewer');
  const w = await admin.req('POST', '/api/samples', { items: [{ weight: 10, caliber: 875 }] });
  // لا إغلاق مع وجود منتظرة
  assert.equal((await admin.req('POST', '/api/periods/close', {})).status, 409);
  assert.equal((await viewer.req('POST', '/api/periods/close', {})).status, 403);
  await admin.req('POST', `/api/samples/${w.data.sample.number}/approve`);
  const before = (await admin.req('GET', '/api/treasury')).data.summary;
  assert.ok(before.count > 0);
  const c = await admin.req('POST', '/api/periods/close', { label: 'اختبار' });
  assert.equal(c.status, 200);
  assert.equal(c.data.summary.approved, before.count);
  // كل شيء فُرِّغ
  const t = (await admin.req('GET', '/api/treasury')).data;
  assert.equal(t.summary.count, 0); assert.equal(t.summary.net, 0);
  assert.equal((await admin.req('GET', '/api/dashboard')).data.received, 0);
  const acc = (await admin.req('GET', '/api/accounts')).data;
  assert.equal(acc.inputs.money_dropped, null);
  // الترقيم يبدأ من 1
  const n = await admin.req('POST', '/api/samples', { items: [{ weight: 5, caliber: 900 }] });
  assert.equal(n.data.sample.number, 1);
  // الأرشيف محفوظ وقابل للتنزيل
  const list = (await admin.req('GET', '/api/periods')).data.periods;
  assert.equal(list[0].label, 'اختبار');
  const dl = await admin.req('GET', `/api/periods/${list[0].id}/download`);
  assert.equal(dl.status, 200); assert.equal(dl.data.subarray(0, 2).toString(), 'PK');
  // لا شيء لإغلاقه الآن غير العينة المنتظرة
  assert.equal((await admin.req('POST', '/api/periods/close', {})).status, 409);
});

test('وزن العينة صفر وعينات وزنها صفر تُقبل وتُحسب بشكل صحيح', async () => {
  const admin = await adminClient();
  const a = await admin.req('POST', '/api/samples', { items: [{ weight: 84, sample_weight: 0, caliber: 875 }] });
  assert.equal(a.status, 200); near(a.data.sample.net, 84); near(a.data.sample.gross, 84);
  const b = await admin.req('POST', '/api/samples', { items: [{ weight: 0, sample_weight: 0, caliber: 875 }] });   // عينة وزنها صفر
  assert.equal(b.status, 200); near(b.data.sample.net, 0); near(b.data.sample.gross, 0);
  const c = await admin.req('POST', '/api/samples', { items: [{ weight: 0, sample_weight: 5, caliber: 900 }] });
  assert.equal(c.status, 200); near(c.data.sample.net, 5 * 900 / 875);
  for (const x of [a, b, c]) assert.equal((await admin.req('POST', `/api/samples/${x.data.sample.number}/approve`)).status, 200);
  const t = (await admin.req('GET', '/api/treasury')).data;
  for (const v of [t.summary.gross, t.summary.net]) assert.ok(Number.isFinite(v));
  // تفاصيل الحريق مع قيم صفرية لا تنتج NaN
  const z = await admin.req('PUT', '/api/treasury/burn', { weight: 0, caliber: 0 });
  assert.equal(z.status, 200); assert.equal(z.data.burn.results.surplus, null);
  assert.equal(JSON.stringify(z.data).includes('NaN'), false);
  assert.equal((await admin.req('POST', '/api/samples', { items: [{ weight: 5, sample_weight: -1, caliber: 875 }] })).status, 400);
});

test('الحسابات لا تحتوي بيانات الأقسام الأخرى الإضافية', async () => {
  const admin = await adminClient();
  const r = await admin.req('GET', '/api/accounts');
  assert.deepEqual(Object.keys(r.data).sort(), ['inputs', 'results']);
  assert.ok('treasury' in r.data.results);  // معادلة Excel الأصلية (الخزنة) باقية
});

test('حذف المستخدمين', async () => {
  const admin = await adminClient();
  const rec = await userClient(admin, 'todelete', 'receiver');
  const s = await rec.req('POST', '/api/samples', { items: [{ weight: 3, caliber: 875 }] });   // عينة مرتبطة بالمستخدم
  const users = (await admin.req('GET', '/api/users')).data.users;
  const me = users.find((u) => u.username === 'admin'), tgt = users.find((u) => u.username === 'todelete');
  assert.equal((await rec.req('DELETE', `/api/users/${tgt.id}`)).status, 403);
  assert.equal((await admin.req('DELETE', `/api/users/${me.id}`)).status, 409);          // لا يحذف نفسه
  assert.equal((await admin.req('DELETE', `/api/users/${tgt.id}`)).status, 200);
  assert.equal((await rec.req('GET', '/api/dashboard')).status, 401);                    // جلسته انتهت
  assert.equal((await new Client().login('todelete', 'secret123')).status, 401);
  assert.equal((await admin.req('GET', `/api/samples/${s.data.sample.number}`)).status, 200);  // العينة باقية
  assert.equal((await admin.req('DELETE', `/api/users/${tgt.id}`)).status, 404);
});

test('حذف سجل العمليات المؤرشف دون المساس بالنشط أو بسجل المستخدمين', async () => {
  const admin = await adminClient();
  const cnt = (where) => db.get(`SELECT COUNT(*) c FROM audit_log WHERE ${where}`).c;
  // لا أرشفة بعد؟ ننظّف الحالة ثم نجري أرشفة مع حذف السجل
  const w = await admin.req('GET', '/api/samples?status=waiting');
  for (const x of w.data.samples) await admin.req('DELETE', `/api/samples/${x.number}`);
  const s1 = await admin.req('POST', '/api/samples', { items: [{ weight: 9, caliber: 875 }] });
  await admin.req('POST', `/api/samples/${s1.data.sample.number}/approve`);
  const userLogBefore = cnt("entity='user'");
  assert.ok(cnt("entity='sample'") > 0);
  const c = await admin.req('POST', '/api/periods/close', { label: 'مع حذف السجل', purge_log: true });
  assert.equal(c.status, 200); assert.ok(c.data.purged > 0);
  assert.equal(cnt("entity='sample'"), 0);                    // سجل العينات حُذف
  assert.equal(cnt("entity='user'"), userLogBefore);          // سجل المستخدمين كما هو
  assert.equal(cnt("action='period_close'") >= 1, true);       // أثر الأرشفة نفسه باقٍ
  // الأرشيف احتفظ بنسخة من السجل داخل ملف Excel
  const id = c.data.period_id;
  const row = db.get('SELECT snapshot FROM periods WHERE id=?', id);
  assert.ok(JSON.parse(row.snapshot).audit.length > 0);
  // عملية جديدة بعد الأرشفة (حساب نشط) لا تُحذف بزر حذف المؤرشف
  const s2 = await admin.req('POST', '/api/samples', { items: [{ weight: 4, caliber: 875 }] });
  const before = cnt("entity='sample'"); assert.ok(before > 0);
  const lc = await admin.req('GET', '/api/audit');
  const d = await admin.req('DELETE', '/api/audit/archived');
  assert.equal(d.status, 200);
  assert.equal(cnt("entity='sample'") >= 1, true);
  assert.equal((await admin.req('GET', `/api/samples/${s2.data.sample.number}`)).status, 200);
  assert.ok('purgeable' in lc.data);
});

test('السعر × إجمالي الجدول، والعدّ بعدد القراءات لا القوائم', async () => {
  const admin = await adminClient();
  const d0 = (await admin.req('GET', '/api/dashboard')).data;
  // قائمة واحدة فيها 10 قراءات
  const items = Array.from({ length: 10 }, (_, i) => ({ weight: 10 + i, sample_weight: 0, caliber: 875 }));
  const r = await admin.req('POST', '/api/samples', { items, price: '1,500' });
  assert.equal(r.status, 200);
  near(r.data.sample.price, 1500);
  near(r.data.sample.net, 145);                         // 10+11+...+19 = 145
  near(r.data.sample.value, 145 * 1500);                // القيمة = الصافي × السعر
  const d1 = (await admin.req('GET', '/api/dashboard')).data;
  assert.equal(d1.received - d0.received, 1);           // قائمة واحدة
  assert.equal(d1.items.received - d0.items.received, 10);   // عشر قراءات
  assert.equal(d1.items.waiting - d0.items.waiting, 10);
  // بدون سعر: القيمة فارغة
  const n = await admin.req('POST', '/api/samples', { items: [{ weight: 1, caliber: 875 }] });
  assert.equal(n.data.sample.price, null); assert.equal(n.data.sample.value, null);
  // تعديل السعر + رفض القيم السالبة
  const e = await admin.req('PUT', `/api/samples/${r.data.sample.number}`, { items, price: 2000 });
  near(e.data.sample.value, 145 * 2000);
  assert.equal((await admin.req('POST', '/api/samples', { items, price: -5 })).status, 400);
  // الموافقة تنقل القراءات إلى الخزنة
  const t0 = (await admin.req('GET', '/api/treasury')).data.summary;
  await admin.req('POST', `/api/samples/${r.data.sample.number}/approve`);
  const t1 = (await admin.req('GET', '/api/treasury')).data.summary;
  assert.equal(t1.items_count - t0.items_count, 10); assert.equal(t1.count - t0.count, 1);
  await admin.req('DELETE', `/api/samples/${n.data.sample.number}`);
});

test('متوسط البيع حُذف من الموردين', async () => {
  const admin = await adminClient();
  const r = await admin.req('PUT', '/api/suppliers-settings', { money_dropped: 100, price: 10, avg_sale: 5 });
  assert.equal('avg_sale' in r.data.bottom, false);
});
