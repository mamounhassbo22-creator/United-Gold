/* reports.js — قائمة «التقارير» تحت الحسابات: فرعان (بنكك) و (ibok) */
(function () {
  'use strict';
  const { h, fmt, icon } = App;
  const REPORTS = [{ key: 'bankak', title: 'بنكك' }, { key: 'ibok', title: 'ibok' }];
  const MIN_ROWS = 8;

  const st = document.createElement('style');
  st.textContent = `.nav .grp{margin:2px 0}.nav .grp>button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:12px;width:100%;padding:11px 14px;border-radius:10px;cursor:pointer;opacity:.85}
.nav .grp>button:hover{background:rgba(247,228,0,.10);opacity:1}.nav .grp>button .chev{margin-inline-start:auto;transition:transform .2s}.nav .grp.open>button .chev{transform:rotate(90deg)}
.nav .grp .subs{display:none;margin:2px 0 4px;padding-inline-start:26px;border-inline-start:1px solid var(--line)}.nav .grp.open .subs{display:block}
.nav .grp .subs a{padding:9px 14px;font-size:14px}`;
  document.head.append(st);

  // المجموعة الفرعية في القائمة الجانبية
  App.reportsGroup = function () {
    const open = REPORTS.some((r) => location.hash === '#/' + r.key);
    const grp = h('div', { class: 'grp' + (open ? ' open' : '') });
    const btn = h('button', { type: 'button', 'aria-expanded': String(open) }, h('span', { html: icon('calc', 20) }), h('span', null, 'التقارير'), h('span', { class: 'chev', html: '‹' }));
    btn.addEventListener('click', () => { const o = grp.classList.toggle('open'); btn.setAttribute('aria-expanded', String(o)); });
    const subs = h('div', { class: 'subs' }, ...REPORTS.map((r) => h('a', { href: '#/' + r.key, 'data-page': r.key }, h('span', null, r.title))));
    window.addEventListener('hashchange', () => { if (REPORTS.some((r) => location.hash === '#/' + r.key)) grp.classList.add('open'); });
    grp.append(btn, subs);
    return grp;
  };

  function report(key, title) {
    return {
      title: 'التقارير — ' + title, icon: 'calc',
      async render(root) {
        const canEdit = App.can('finance');
        const data = await App.api('GET', '/reports/' + key);
        const rows = []; const tbody = h('tbody'); const foot = h('tfoot');
        const mk = (v, label) => App.numInput(v, { readonly: !canEdit, 'aria-label': label });

        function totals() {
          let inn = 0, out = 0, bal = 0;
          rows.forEach((r) => {
            const i = App.readNum(r.inflow) || 0, o = App.readNum(r.outflow) || 0;
            inn += i; out += o; bal += i - o;
            App.clear(r.bal).append(fmt(bal));
          });
          App.clear(foot).append(h('tr', null, h('td', { colspan: 3 }, 'الإجمالي'), h('td', { class: 'n' }, fmt(inn)), h('td', { class: 'n' }, fmt(out)), h('td', { class: 'n' }, fmt(inn - out))));
        }
        function addRow(v) {
          v = v || {};
          const r = {
            date: h('input', { type: 'date', value: v.date || '', disabled: !canEdit, 'aria-label': 'التاريخ' }),
            note: h('input', { type: 'text', value: v.note || '', maxlength: 200, disabled: !canEdit, 'aria-label': 'البيان' }),
            inflow: mk(v.inflow, 'وارد'), outflow: mk(v.outflow, 'منصرف'), bal: h('td', { class: 'n c' }),
          };
          [r.inflow, r.outflow].forEach((i) => i.addEventListener('input', totals));
          r.tr = h('tr', null, h('td', { class: 'c muted' }, rows.length + 1), h('td', null, r.date), h('td', null, r.note), h('td', null, r.inflow), h('td', null, r.outflow), r.bal);
          rows.push(r); tbody.append(r.tr);
        }
        (data.rows.length ? data.rows : []).forEach(addRow);
        while (rows.length < MIN_ROWS) addRow();
        totals();

        const save = App.btn('حفظ التقرير', 'ok', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try {
            const r = await App.api('PUT', '/reports/' + key, { rows: rows.map((x) => ({ date: x.date.value, note: x.note.value, inflow: App.readNum(x.inflow), outflow: App.readNum(x.outflow) })) });
            App.toast(r.message);
          } catch (er) { App.fail(er); } finally { b.disabled = false; }
        }, 'save');
        App.clear(root).append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'تقرير ' + title)),
          h('div', { class: 'table-wrap' }, h('table', { class: 'entry' },
            h('thead', null, h('tr', null, ['#', 'التاريخ', 'البيان', 'وارد', 'منصرف', 'الرصيد'].map((t) => h('th', { class: 'c' }, t)))), tbody, foot)),
          canEdit ? h('div', { class: 'toolbar', style: 'margin-top:14px' }, App.btn('إضافة صف', 'ghost', () => { addRow(); totals(); }, 'plus'), save)
            : h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.')));
      },
    };
  }
  REPORTS.forEach((r) => { App.pages[r.key] = report(r.key, r.title); });
})();
