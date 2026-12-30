/* ibok.js — قائمة ibok: ملخص + جدول تحويلات واحد (الرقم، المبلغ، التعليق) — حفظ تلقائي */
(function () {
  'use strict';
  const { h, fmt } = App;
  const MIN_ROWS = 3;

  if (!document.getElementById('ik-css')) {
    const st = document.createElement('style'); st.id = 'ik-css';
    st.textContent = `.ik-one{max-width:760px}.ik-sv{font-size:13px;margin-inline-start:auto}
.entry.auto.ik-t table{width:100%;table-layout:fixed;min-width:0}.entry.auto.ik-t input{min-width:0;width:100%;font-size:15px;padding:8px 6px}
.entry.auto.ik-t td,.entry.auto.ik-t th{padding:5px 4px}.ik-t th:first-child,.ik-t td:first-child{width:52px}.ik-t td.x,.ik-t th.x{width:52px;text-align:center}
.ik-t th:nth-child(2),.ik-t td:nth-child(2){width:36%}`;
    document.head.appendChild(st);
  }

  App.pages.ibok = {
    title: 'ibok', icon: 'calc',
    async render(root) {
      const canEdit = App.can('finance');
      const init = await App.api('GET', '/ibok');
      const S = { money_dropped: init.state.money_dropped, transfers: init.state.transfers.map((t) => ({ amount: t.amount, note: t.note || '' })) };
      while (S.transfers.length < MIN_ROWS) S.transfers.push({ amount: null, note: '' });

      const status = h('span', { class: 'ik-sv muted' }, '');
      const summaryBox = h('div'), tBox = h('div', { class: 'ik-one' });

      let timer = null, saving = false, again = false;
      async function doSave() {
        if (saving) { again = true; return; }
        saving = true; status.textContent = 'جارٍ الحفظ…';
        try { await App.api('PUT', '/ibok', { money_dropped: S.money_dropped, transfers: S.transfers }); status.textContent = 'تم الحفظ ✓'; }
        catch (e) { status.textContent = 'لم يُحفظ!'; App.fail(e); }
        finally { saving = false; if (again) { again = false; doSave(); } }
      }
      const queue = () => { if (!canEdit) return; status.textContent = 'تعديلات غير محفوظة…'; clearTimeout(timer); timer = setTimeout(doSave, 700); };
      window.addEventListener('hashchange', () => { if (timer) { clearTimeout(timer); timer = null; doSave(); } }, { once: true });

      const calc = () => IbokCalc.compute(S);
      const money = App.numInput(S.money_dropped, { readonly: !canEdit, 'aria-label': 'القروش النزلت' });
      money.addEventListener('input', () => { S.money_dropped = App.readNum(money); drawSummary(); drawTotal(); queue(); });
      const k = (l, v, cls, f) => h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), f ? h('span', { class: 'formula' }, f) : null);
      const signCls = (v) => (v > 0 ? 'ok' : v < 0 ? 'bad' : '');
      function drawSummary() {
        const r = calc();
        App.clear(summaryBox).append(h('div', { class: 'grid cols-auto' },
          k('إجمالي التحويلات', fmt(r.transfersTotal), '', 'مجموع مبالغ الجدول'),
          k('الباقي', fmt(r.remaining), 'gold ' + signCls(r.remaining), 'القروش النزلت − إجمالي التحويلات'),
          k('عدد المعاملات', String(r.count), '', 'كل تحويل بمبلغ = معاملة'),
          k('الدمغات', fmt(r.stampsTotal), '', `${r.count}    = عدد المعاملات  `)));
      }
      const totalCell = h('td', { class: 'n c' });
      const drawTotal = () => { App.clear(totalCell).append(fmt(calc().transfersTotal)); };

      function drawTable() {
        const tbody = h('tbody');
        S.transfers.forEach((t, i) => {
          const amt = App.numInput(t.amount, { readonly: !canEdit, 'aria-label': 'المبلغ' });
          amt.addEventListener('input', () => { t.amount = App.readNum(amt); drawSummary(); drawTotal(); queue(); });
          const note = h('input', { type: 'text', value: t.note || '', maxlength: '200', readonly: !canEdit, 'aria-label': 'التعليق', oninput: () => { t.note = note.value; queue(); } });
          tbody.append(h('tr', null, h('td', { class: 'c muted' }, i + 1), h('td', null, amt), h('td', null, note),
            h('td', { class: 'x' }, canEdit ? h('button', { type: 'button', class: 'btn ghost sm icon', 'aria-label': 'حذف الصف', html: App.icon('trash', 16),
              onclick: () => { S.transfers.splice(i, 1); while (S.transfers.length < MIN_ROWS) S.transfers.push({ amount: null, note: '' }); drawTable(); drawSummary(); queue(); } }) : null)));
        });
        drawTotal();
        App.clear(tBox).append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'التحويلات')),
          h('div', { class: 'table-wrap entry auto ik-t' }, h('table', null,
            h('thead', null, h('tr', null, h('th', { class: 'c' }, 'الرقم'), h('th', { class: 'c' }, 'المبلغ'), h('th', { class: 'c' }, 'التعليق'), h('th', { class: 'x' }))),
            tbody, h('tfoot', null, h('tr', null, h('td', { class: 'c' }, 'الإجمالي'), totalCell, h('td'), h('td'))))),
          canEdit ? h('div', { class: 'toolbar', style: 'margin-top:12px' }, App.btn('إضافة صف', 'ghost sm', () => { S.transfers.push({ amount: null, note: '' }); drawTable(); queue(); }, 'plus')) : null));
      }

      App.clear(root).append(
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'ملخص ibok'), status),
          h('div', { class: 'field-row' }, h('div', null, h('label', { class: 'f' }, 'القروش النزلت'), money)),
          h('div', { style: 'height:14px' }), summaryBox),
        tBox);
      if (!canEdit) root.append(h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.'));
      drawTable(); drawSummary();
    },
  };
})();
