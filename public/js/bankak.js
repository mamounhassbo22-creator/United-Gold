/* bankak.js — قائمة بنكك: ملخص + تحويلات اليوم + جداول العملاء (حفظ تلقائي) */
(function () {
  'use strict';
  const { h, fmt } = App;
  const MIN_ROWS = 3;
  // أعمدة جدول العميل (غير عمود الرقم التلقائي). عدّل الأسماء هنا فقط: key هو اسم الحقل، amount هو العمود الذي يُجمع.
  const COLS = [{ key: 'amount', label: 'المبلغ', num: true }];

  if (!document.getElementById('bk-css')) {
    const st = document.createElement('style'); st.id = 'bk-css';
    st.textContent = `.bk-tabs{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.bk-tab{display:flex;flex-direction:column;align-items:center;min-width:92px;padding:8px 16px;border-radius:12px;border:1px solid rgba(247,228,0,.35);background:transparent;color:inherit;cursor:pointer;font:inherit}
.bk-tab small{opacity:.85;font-size:12px}.bk-tab.on{background:#f7e400;color:#3a0c12;border-color:#f7e400;font-weight:700}
.entry.auto.bk-t table{width:100%;table-layout:fixed;min-width:0}.entry.auto.bk-t input{min-width:0;width:100%;font-size:14px;padding:6px 4px}.entry.auto.bk-t td,.entry.auto.bk-t th{padding:5px 4px}.bk-t th:first-child,.bk-t td:first-child{width:44px}
.bk-t td.x,.bk-t th.x{width:48px;text-align:center}.bk-sv{font-size:13px;margin-inline-start:auto}
.bk-stamp{font-size:13px;opacity:.9}
.bk-one{max-width:850px}.entry.auto.bk-wide table{min-width:0}`;
    document.head.appendChild(st);
  }

  App.pages.bankak = {
    title: 'بنكك', icon: 'calc',
    async render(root) {
      const canEdit = App.can('finance');
      const init = await App.api('GET', '/bankak');
      const S = { money_dropped: init.state.money_dropped, transfers: [], customers: init.state.customers.map((c) => ({ ...c, rows: c.rows.filter((r) => r.amount !== null && r.amount !== undefined).map((r) => ({ amount: r.amount })) })) };
            let sel = (App.ctx.bankakCustomer && S.customers.some((c) => c.id === App.ctx.bankakCustomer)) ? App.ctx.bankakCustomer : (S.customers[0] && S.customers[0].id) || null;

      const status = h('span', { class: 'bk-sv muted' }, '');
      const summaryBox = h('div'), cTabs = h('div', { class: 'bk-tabs' }), cEditor = h('div', { class: 'bk-one' }), cTotal = h('div');

      /* ---------- الحفظ التلقائي ---------- */
      let timer = null, saving = false, again = false;
      const stateToSend = () => ({
        money_dropped: S.money_dropped, transfers: S.transfers,
        customers: S.customers.map((c) => ({ id: c.id, name: c.name, rows: c.rows })),
      });
      async function doSave() {
        if (saving) { again = true; return; }
        saving = true; status.textContent = 'جارٍ الحفظ…';
        try { await App.api('PUT', '/bankak', stateToSend()); status.textContent = 'تم الحفظ ✓'; }
        catch (e) { status.textContent = 'لم يُحفظ!'; App.fail(e); }
        finally { saving = false; if (again) { again = false; doSave(); } }
      }
      const queue = () => { if (!canEdit) return; status.textContent = 'تعديلات غير محفوظة…'; clearTimeout(timer); timer = setTimeout(doSave, 700); };
      const flush = () => { if (timer) { clearTimeout(timer); timer = null; doSave(); } };
      window.addEventListener('hashchange', flush, { once: true });

      const calc = () => BankakCalc.compute(S);

      /* ---------- الملخص ---------- */
      const money = App.numInput(S.money_dropped, { readonly: !canEdit, 'aria-label': 'القروش النزلت' });
      money.addEventListener('input', () => { S.money_dropped = App.readNum(money); refresh(); queue(); });
      const k = (l, v, cls, f) => h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), f ? h('span', { class: 'formula' }, f) : null);
      const signCls = (v) => (v > 0 ? 'ok' : v < 0 ? 'bad' : '');
      function drawSummary() {
        const r = calc();
        App.clear(summaryBox).append(h('div', { class: 'grid cols-auto' },
          k('إجمالي العملاء', fmt(r.customersTotal), '', 'مجموع كل جداول العملاء'),
          k('المتاح للتحويل', fmt(r.available), 'gold ' + signCls(r.available), 'القروش النزلت − إجمالي العملاء'),
          k('عدد السقوفات', String(r.ceilings), 'gold', 'المتاح ÷ 15,000,000 (للأدنى)'),
          k('الدمغات', fmt(r.stampsTotal), ' ', `${r.stampsCount} عدد المعاملات  `)));
      }

      /* ---------- العملاء ---------- */
      const custTotal = (c) => c.rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
      function drawTabs() {
        App.clear(cTabs);
        S.customers.forEach((c) => cTabs.append(h('button', { type: 'button', class: 'bk-tab' + (c.id === sel ? ' on' : ''),
          onclick: () => { sel = c.id; App.ctx.bankakCustomer = c.id; drawTabs(); drawEditor(); } }, h('span', null, c.name || 'عميل'), h('small', null, fmt(custTotal(c))))));
        if (canEdit) cTabs.append(App.btn('إضافة عميل', 'gold sm', addCustomer, 'plus'));
        cTabs.append(h('span', { class: 'muted' }, 'إجمالي العملاء: '), h('b', { class: 'num' }, fmt(calc().customersTotal)));
      }
      function addCustomer() {
        const name = h('input', { type: 'text', placeholder: 'اسم العميل', maxlength: '80' });
        const mod = App.modal('إضافة عميل', h('div', null, h('label', { class: 'f' }, 'اسم العميل'), name), { footer: [
          App.btn('إضافة', 'ok', () => {
            const nm = name.value.trim(); if (!nm) return App.toast('اسم العميل مطلوب', 'error');
            const id = S.customers.reduce((m, c) => Math.max(m, c.id || 0), 0) + 1;
            S.customers.push({ id, name: nm, rows: [] }); sel = id; App.ctx.bankakCustomer = id; mod.close(); drawCustomers(); refresh(); queue();
          }, 'plus'), App.btn('إلغاء', 'ghost', () => mod.close())] });
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') mod.el.querySelector('.btn.ok').click(); });
        name.focus();
      }
      function drawEditor() {
        App.clear(cEditor);
        const c = S.customers.find((x) => x.id === sel);
        if (!c) return cEditor.append(h('div', { class: 'card empty' }, canEdit ? 'لا يوجد عملاء بعد — اضغط «إضافة عميل» للبدء' : 'لا يوجد عملاء بعد'));
        while (c.rows.length < MIN_ROWS) c.rows.push({});
        const tbody = h('tbody'), totalCell = h('td', { class: 'n c' });
        const updTotal = () => { App.clear(totalCell).append(fmt(custTotal(c))); };
        c.rows.forEach((r, i) => {
          const tds = COLS.map((col) => {
            let el;
            if (col.num) { el = App.numInput(r[col.key], { readonly: !canEdit, 'aria-label': col.label }); el.addEventListener('input', () => { r[col.key] = App.readNum(el); updTotal(); refresh(); queue(); }); }
            else { el = h('input', { type: col.type || 'text', value: r[col.key] || '', maxlength: '200', readonly: !canEdit, disabled: !canEdit && col.type === 'date', 'aria-label': col.label, oninput: () => { r[col.key] = el.value; queue(); } }); }
            return h('td', null, el);
          });
          tbody.append(h('tr', null, h('td', { class: 'c muted' }, i + 1), ...tds,
            h('td', { class: 'x' }, canEdit ? h('button', { type: 'button', class: 'btn ghost sm icon', 'aria-label': 'حذف الصف', html: App.icon('trash', 16),
              onclick: () => { c.rows.splice(i, 1); drawEditor(); drawTabs(); refresh(); queue(); } }) : null)));
        });
        updTotal();
        const name = h('input', { type: 'text', value: c.name, maxlength: '80', readonly: !canEdit, 'aria-label': 'اسم العميل', oninput: () => { c.name = name.value; queue(); } });
        name.addEventListener('change', drawTabs);
        const amountIdx = COLS.findIndex((x) => x.num);
        const foot = h('tr', null, h('td', { class: 'c' }, 'الإجمالي'), ...COLS.map((_, i) => (i === amountIdx ? totalCell : h('td'))), h('td'));
        cEditor.append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('div', { class: 'grow' }, h('label', { class: 'f' }, 'اسم العميل'), name),
            canEdit ? App.btn('حذف العميل', 'ghost', async () => {
              if (!(await App.confirm('حذف العميل', `سيُحذف العميل «${c.name}» وكل صفوف جدوله نهائياً.`, 'حذف'))) return;
              S.customers = S.customers.filter((x) => x.id !== c.id); sel = S.customers[0] ? S.customers[0].id : null; drawCustomers(); refresh(); queue();
            }, 'trash') : null),
          h('div', { class: 'table-wrap entry auto bk-t bk-wide' }, h('table', null,
            h('thead', null, h('tr', null, h('th', { class: 'c' }, 'الرقم'), ...COLS.map((x) => h('th', { class: 'c' }, x.label)), h('th', { class: 'x' }))), tbody, h('tfoot', null, foot))),
          canEdit ? h('div', { class: 'toolbar', style: 'margin-top:12px' }, App.btn('إضافة صف', 'ghost sm', () => { c.rows.push({}); drawEditor(); queue(); }, 'plus')) : null));
      }
      function drawCustomers() { drawTabs(); drawEditor(); }

      function refresh() {
        drawSummary(); drawTabs();
        App.clear(cTotal).append(h('div', { class: 'card' }, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap' },
          h('b', null, 'إجمالي جميع العملاء'), h('b', { class: 'num', style: 'font-size:22px' }, fmt(calc().customersTotal)),
          h('span', { class: 'muted' }, 'يُخصم من المتاح للتحويل'))));
      }

      App.clear(root).append(
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'ملخص بنكك'), status),
          h('div', { class: 'field-row' }, h('div', null, h('label', { class: 'f' }, 'القروش النزلت'), money)),
          h('div', { style: 'height:14px' }), summaryBox),
        h('h2', { style: 'margin:22px 0 12px;font-size:18px' }, 'العملاء'), cTabs, cEditor, cTotal);
      if (!canEdit) root.append(h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.'));
      drawCustomers(); refresh();
    },
  };
})();
