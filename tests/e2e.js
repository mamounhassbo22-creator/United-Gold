// اختبار شامل للواجهة عبر متصفح حقيقي:  node tests/e2e.js
const { chromium } = require('playwright');
const { openDb } = require('../server/db');
const auth = require('../server/auth');
const { createServer } = require('../server/index');
const assert = require('node:assert/strict');
const OUT = process.env.SHOTS || '/tmp/claude-0/shots';

(async () => {
  const db = openDb(':memory:'); auth.ensureAdmin(db);
  const srv = createServer(db); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, locale: 'ar-EG', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && errors.push(m.text()));

  await page.goto(url);
  await page.screenshot({ path: `${OUT}/01-login.png` });
  await page.fill('input[aria-label="اسم المستخدم"]', 'admin'); await page.fill('input[aria-label="كلمة المرور"]', 'wrong'); await page.click('button[type=submit]');
  await page.waitForSelector('.err:not(.hidden)');
  await page.fill('input[aria-label="كلمة المرور"]', 'admin123'); await page.click('button[type=submit]');
  await page.waitForSelector('.sidebar');

  // الاستلام
  await page.click('a[data-page=receive]');
  await page.waitForSelector('.entry input');
  const inputs = page.locator('.entry tbody tr').first().locator('input');
  await inputs.nth(0).fill('84'); await inputs.nth(1).fill('1'); await inputs.nth(2).fill('875');
  const r2 = page.locator('.entry tbody tr').nth(1).locator('input');
  await r2.nth(0).fill('100'); await r2.nth(2).fill('900');
  assert.equal((await page.locator('.entry tfoot td.n').nth(1).textContent()).trim(), '187.86');  // 85 + 102.857
  assert.equal((await page.locator('.entry tfoot td.n').nth(0).textContent()).trim(), '185.00');
  await page.fill('input[aria-label="السعر"]', '1000');
  assert.equal(await page.locator('.field-row .kpi .v').textContent(), '187,857.14');   // القيمة = الصافي × السعر
  // تحقق: عيار بدون وزن
  await page.locator('.entry tbody tr').nth(2).locator('input').nth(2).fill('875');
  await page.click('text=حفظ وإرسال إلى الانتظار');
  await page.waitForSelector('.err:not(.hidden)');
  assert.match(await page.textContent('.err'), /الوزن مطلوب/);
  await page.locator('.entry tbody tr').nth(2).locator('input').nth(2).fill('');
  assert.equal(await page.locator('.entry tbody tr').count(), 4, 'الصفوف = القراءات المدخلة + صف فارغ واحد');
  assert.equal((await page.evaluate(() => getComputedStyle(document.body).backgroundColor)), 'rgb(58, 12, 18)');   // الخلفية العنابية
  assert.equal((await page.evaluate(() => getComputedStyle(document.querySelector('.topbar h1')).color)), 'rgb(247, 228, 0)'); // عناوين ذهبية
  await page.screenshot({ path: `${OUT}/02-receive.png`, fullPage: true });
  await page.click('text=حفظ وإرسال إلى الانتظار');
  await page.waitForSelector('.toast');
  assert.match(await page.textContent('.toast'), /الانتظار/);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#wait-badge').textContent(), '2');

  // الانتظار → موافقة
  await page.click('a[data-page=waiting]');
  await page.waitForSelector('tr[data-id="1"]');
  await page.click('tr[data-id="1"] >> text=التفاصيل');
  await page.screenshot({ path: `${OUT}/03-waiting.png`, fullPage: true });
  await page.click('tr[data-id="1"] button:has-text("موافقة")');
  await page.waitForSelector('.toast:has-text("نقلها إلى الخزنة")');
  await page.waitForSelector('text=لا توجد عينات في الانتظار');

  // رفض عينة ثانية
  await page.click('a[data-page=receive]');
  await page.waitForSelector('.entry input');
  const q = page.locator('.entry tbody tr').first().locator('input');
  await q.nth(0).fill('50'); await q.nth(1).fill('0'); await q.nth(2).fill('800');   // وزن العينة = 0 مقبول
  await page.click('text=حفظ وإرسال إلى الانتظار'); await page.waitForSelector('.toast');
  await page.click('a[data-page=waiting]'); await page.waitForSelector('tr[data-id="2"]');
  await page.click('tr[data-id="2"] button:has-text("رفض")');
  await page.fill('.modal textarea', 'عيار غير مطابق'); await page.click('.modal button:has-text("تأكيد الرفض")');
  await page.waitForSelector('text=لا توجد عينات في الانتظار');

  // الخزنة
  await page.click('a[data-page=treasury]');
  await page.waitForSelector('.kpi');
  const kp = await page.locator('.kpi .v').allTextContents();
  assert.equal(kp[0].trim(), '185.00'); assert.equal(kp[1].trim(), '187.86'); assert.equal(kp[2].trim(), '2');   // قراءتان معتمدتان (في قائمة واحدة)
  assert.equal(await page.locator('tbody tr.row-link').count(), 1);
  await page.fill('input[aria-label="الوزن بعد الحريق"]', '182'); await page.fill('input[aria-label="العيار بعد الحريق"]', '900');
  await page.click('text=حفظ تفاصيل الحريق'); await page.waitForSelector('.toast:has-text("الحريق")');
  await page.screenshot({ path: `${OUT}/04-treasury.png`, fullPage: true });
  const dl = page.waitForEvent('download'); await page.click('button:has-text("تصدير Excel")'); const d = await dl;
  await d.saveAs(`${OUT}/treasury.xlsx`);

  // الموردين
  await page.click('a[data-page=suppliers]'); await page.waitForSelector('text=جدول جديد');
  await page.click('text=جدول جديد'); await page.fill('.modal input', 'مورد الأول'); await page.click('.modal button:has-text("إضافة")');
  await page.waitForSelector('.entry input');
  const sr = page.locator('.entry tbody tr').first().locator('input');
  await sr.nth(0).fill('1000'); await sr.nth(1).fill('50'); await sr.nth(2).fill('12');
  assert.equal((await page.locator('.entry tbody tr').first().locator('td').nth(3).textContent()).trim(), '20.00');
  assert.equal((await page.locator('.entry tfoot td.n').nth(1).textContent()).trim(), '8.00');
  await page.click('text=حفظ الجدول'); await page.waitForSelector('.toast:has-text("المورد")');
  await page.screenshot({ path: `${OUT}/05-suppliers.png`, fullPage: true });

  // الحسابات
  await page.click('a[data-page=accounts]'); await page.waitForSelector('h2:has-text("المدخلات")');
  const ins = page.locator('.field-row input');
  await ins.nth(0).pressSequentially('900000000000');
  assert.equal(await ins.nth(0).inputValue(), '900,000,000,000');          // فواصل تلقائية أثناء الكتابة
  await ins.nth(0).press('Home'); await ins.nth(0).press('Delete'); await ins.nth(0).press('Delete'); // 0,000,000,000 → تعديل وسط الرقم
  await ins.nth(0).fill(''); await ins.nth(0).pressSequentially('10000000000000');
  assert.equal(await ins.nth(0).inputValue(), '10,000,000,000,000');
  await ins.nth(1).fill('100'); await ins.nth(2).fill('2000');
  assert.equal(await page.evaluate(() => document.querySelectorAll('input[type=number]').length), 0, 'لا حقول بأسهم');
  await page.click('text=حفظ بيانات الحسابات'); await page.waitForSelector('.toast');
  await page.reload(); await page.waitForSelector('h2:has-text("المدخلات")');
  assert.equal(await page.locator('.field-row input').nth(0).inputValue(), '10,000,000,000,000');   // محفوظة بعد التحديث
  await page.screenshot({ path: `${OUT}/06-accounts.png`, fullPage: true });

  // لوحة التحكم + بحث عام + المستخدمون
  await page.click('a[data-page=dashboard]'); await page.waitForSelector('.stat');
  const st = (await page.locator('.stat .v').allTextContents()).map((x) => x.trim());
  assert.deepEqual(st.slice(0, 4), ['3', '0', '2', '1']);   // عدد القراءات لا عدد القوائم
  await page.screenshot({ path: `${OUT}/07-dashboard.png`, fullPage: true });
  await page.fill('.gsearch input', '2'); await page.press('.gsearch input', 'Enter');
  await page.waitForSelector('.modal:has-text("عيار غير مطابق")');
  await page.screenshot({ path: `${OUT}/08-detail.png` }); await page.keyboard.press('Escape');
  await page.click('a[data-page=admin]'); await page.waitForSelector('text=سجل العمليات');
  await page.evaluate(async () => fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'uni' }, body: JSON.stringify({ username: 'temp1', full_name: 'مؤقت', role: 'viewer', password: 'secret123' }) }));
  await page.click('a[data-page=dashboard]'); await page.click('a[data-page=admin]'); await page.waitForSelector('tr:has-text("temp1")');
  assert.equal(await page.locator('tr:has-text("admin") button:has-text("حذف")').count(), 0, 'لا زر حذف لحسابي');
  await page.click('tr:has-text("temp1") button:has-text("حذف")');
  await page.click('.modal button:has-text("حذف المستخدم")');
  await page.waitForSelector('.toast:has-text("تم حذف المستخدم")');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('table').first().locator('tr:has-text("temp1")').count(), 0);
  await page.screenshot({ path: `${OUT}/14-admin.png`, fullPage: true });

  // إغلاق اليوم: تصدير + تفريغ
  await page.click('a[data-page=archive]'); await page.waitForSelector('text=إنهاء اليوم وبدء بيانات جديدة');
  await page.screenshot({ path: `${OUT}/12-archive.png`, fullPage: true });
  const dl2 = page.waitForEvent('download');
  await page.click('button:has-text("تصدير وبدء يوم جديد")');
  await page.click('.modal button:has-text("نعم، صدّر وابدأ من جديد")');
  const file2 = await dl2; await file2.saveAs(`${OUT}/archive-day.xlsx`);
  await page.waitForSelector('text=لا توجد بيانات حالية');
  await page.waitForSelector('.toast:has-text("سجل عملية مؤرشف")');
  assert.equal(await page.locator('.nav a[data-page=archive]').count(), 1);
  await page.click('a[data-page=dashboard]'); await page.waitForSelector('.stat');
  assert.deepEqual((await page.locator('.stat .v').allTextContents()).map((x) => x.trim()).slice(0, 4), ['0', '0', '0', '0']);
  await page.click('a[data-page=archive]'); await page.waitForSelector('tbody tr');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.click('a[data-page=admin]'); await page.waitForSelector('text=سجل العمليات');
  assert.equal(await page.locator('td:has-text("استلام عينة")').count(), 0, 'سجل العينات حُذف بعد الأرشفة');
  assert.ok(await page.locator('td:has-text("إغلاق اليوم")').count() >= 1, 'أثر الأرشفة باقٍ');

  // الهاتف
  const m = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ar-EG' });
  const mp = await m.newPage(); await mp.goto(url);
  await mp.fill('input[aria-label="اسم المستخدم"]', 'admin'); await mp.fill('input[aria-label="كلمة المرور"]', 'admin123'); await mp.click('button[type=submit]');
  await mp.waitForSelector('.stat');
  await mp.screenshot({ path: `${OUT}/09-mobile-dash.png` });
  await mp.click('.menu-btn'); await mp.waitForTimeout(300); await mp.screenshot({ path: `${OUT}/10-mobile-nav.png` });
  await mp.click('a[data-page=receive]'); await mp.waitForSelector('.entry input'); await mp.waitForTimeout(300);
  await mp.screenshot({ path: `${OUT}/11-mobile-receive.png` });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflow, false, 'تمرير أفقي على الهاتف');

  assert.deepEqual(errors, [], 'أخطاء في المتصفح: ' + errors.join(' | '));
  console.log('E2E OK'); await browser.close(); srv.close();
})().catch((e) => { console.error('E2E FAIL:', e); process.exit(1); });
