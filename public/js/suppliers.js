(function () {
  'use strict';
  const MIN_ROWS = 3;   // عدد صفوف الجدول عند البداية، والزيادة بزر «إضافة صف»
  const { h, fmt } = App;
  // سالب ⇒ «له»  |  موجب ⇒ «عليه»  (العرض فقط، الحساب كما هو)
  const owe = (v) => (v < 0 ? `له ${fmt(-v)}` : v > 0 ? `عليه ${fmt(v)}` : fmt(0));

  // تنسيق تبويبات الموردين — داخل الملف حتى لا يعتمد على ملف CSS
  if (!document.getElementById('sup-tabs-css')) {
    const st = document.createElement('style'); st.id = 'sup-tabs-css';
    st.textContent = `.sup-tabs{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.sup-tab{display:flex;flex-direction:column;align-items:center;min-width:92px;padding:8px 16px;border-radius:12px;border:1px solid rgba(247,228,0,.35);background:transparent;color:inherit;cursor:pointer;font:inherit}
.sup-tab small{opacity:.85;font-size:12px}
.sup-tab.on{background:#f7e400;color:#3a0c12;border-color:#f7e400;font-weight:700}
.sup-one{max-width:960px}
.sup-one table{table-layout:fixed;width:100%}
.sup-one th:first-child,.sup-one td:first-child{width:44px}
.sup-one input{min-width:0;width:100%}`;
    document.head.appendChild(st);
  }

  App.pages.suppliers = {
    title: 'الموردين', icon: 'truck',
    async render(root) {
      let data = await App.api('GET', '/suppliers');
      let selected = App.ctx.supplierId || (data.suppliers[0] && data.suppliers[0].id) || null;
      let dirty = false;
      const tabs = h('div', { class: 'sup-tabs' });
      const editor = h('div', { class: 'sup-one' });
      const bottom = h('div');
      const canEdit = App.can('finance');
      const drawTabs = () => {
        App.clear(tabs);
        data.suppliers.forEach((sp) => tabs.append(h('button', { type: 'button', class: 'sup-tab' + (sp.id === selected ? ' on' : ''),
          onclick: () => { selected = sp.id; App.ctx.supplierId = sp.id; drawTabs(); drawEditor(); } },
          h('span', null, sp.name), h('small', null, owe(sp.total_remaining)))));
        if (canEdit) tabs.append(App.btn('مورد جديد', 'gold sm', addSupplier, 'plus'));
        tabs.append(App.exportBtn('suppliers'), h('span', { class: 'muted' }, 'الإجمالي: '), h('b', { class: 'num' }, owe(data.total_owed)));
      };

      async function addSupplier() {
        const name = h('input', { type: 'text', placeholder: 'اسم المورد', maxlength: '80' });
        const mod = App.modal('إضافة مورد', h('div', null, h('label', { class: 'f' }, 'اسم المورد'), name), { footer: [
          App.btn('إضافة', 'ok', async () => {
            try { const r = await App.api('POST', '/suppliers', { name: name.value }); data = r; selected = r.created_id; App.ctx.supplierId = selected; dirty = false; App.toast(r.message); mod.close(); drawAll(); }
            catch (e) { App.fail(e); }
          }, 'plus'), App.btn('إلغاء', 'ghost', () => mod.close())] });
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') mod.el.querySelector('.btn.ok').click(); });
      }

      function drawEditor() {
        App.clear(editor);
        if (!data.suppliers.length) {
          return editor.append(h('div', { class: 'card empty' }, canEdit ? 'لا يوجد موردون بعد — اضغط «مورد جديد» للبدء' : 'لا يوجد موردون بعد'));
        }
        if (!data.suppliers.some((x) => x.id === selected)) selected = data.suppliers[0].id;
        editor.append(supplierCard(data.suppliers.find((x) => x.id === selected)));
      }

      function supplierCard(sup) {
        const rows = [];
        const tbody = h('tbody');
        const name = h('input', { type: 'text', value: sup.name, maxlength: '80', 'aria-label': 'اسم المورد', readonly: !canEdit, oninput: () => { dirty = true; } });
        const totalReq = h('td', { class: 'n c' }), totalRem = h('td', { class: 'n c' });
        const ro = !canEdit;

        function recalc() {
          let req = 0, rem = 0;
          rows.forEach((r) => {
            const c = Calc.supplierRow(App.readNum(r.chk), App.readNum(r.price), App.readNum(r.recv));
            r.req.textContent = fmt(c.required); r.left.textContent = owe(c.remaining);
            r.left.className = 'n c ' + (c.remaining > 0 ? 'neg' : c.remaining < 0 ? 'pos' : '');
            req += c.required; rem += c.remaining;
          });
          totalReq.textContent = fmt(req); totalRem.textContent = owe(rem);
        }
        function addRow(v) {
          const mk = (val, label) => App.numInput(val ? val : '', { 'aria-label': label, readonly: ro, oninput: () => { dirty = true; recalc(); } });
          const r = { chk: mk(v && v.check_amount, 'شيك'), price: mk(v && v.price, 'السعر'), recv: mk(v && v.received, 'استلام'), req: h('td', { class: 'n c' }), left: h('td', { class: 'n c' }) };
          r.tr = h('tr', null, h('td', { class: 'c muted' }, rows.length + 1), h('td', null, r.chk), h('td', null, r.price), r.req, h('td', null, r.recv), r.left);
          rows.push(r); tbody.append(r.tr);
        }
        // نعرض الصفوف المستعملة فقط (بدون الفارغة في الآخر) وبحد أدنى 3 صفوف
        let used = sup.rows.length;
        while (used > MIN_ROWS && !(sup.rows[used - 1].check_amount || sup.rows[used - 1].price || sup.rows[used - 1].received)) used--;
        sup.rows.slice(0, used).forEach(addRow);
        while (rows.length < MIN_ROWS) addRow();
        recalc();

        const save = App.btn('حفظ الجدول', 'ok', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try {
            const nm = name.value.trim();
            let sid = sup.id;
            if (sid == null) { const c = await App.api('POST', '/suppliers', { name: nm }); sid = c.created_id; }
            const r = await App.api('PUT', `/suppliers/${sid}`, { name: nm, rows: rows.map((x) => ({ check_amount: App.readNum(x.chk), price: App.readNum(x.price), received: App.readNum(x.recv) })) });
            data = r; dirty = false; selected = sid; App.toast(r.message); drawAll();
          } catch (er) { App.fail(er); } finally { b.disabled = false; }
        }, 'save');

        const card = h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('div', { class: 'grow' }, h('label', { class: 'f' }, 'اسم المورد'), name),
            App.can('admin') && sup.id != null ? App.btn('حذف المورد', 'ghost', async () => {
              if (!(await App.confirm('حذف المورد', `سيُحذف المورد «${sup.name}» وكل صفوفه نهائياً.`, 'حذف'))) return;
              try { const r = await App.api('DELETE', `/suppliers/${sup.id}`); data = r; dirty = false; selected = null; App.toast(r.message, 'info'); drawAll(); } catch (e) { App.fail(e); }
            }, 'trash') : null),
          h('div', { class: 'table-wrap entry auto' }, h('table', null,
            h('thead', null, h('tr', null, ['الرقم', 'شيك', 'السعر', 'مطلوب', 'استلام', 'له / عليه'].map((t) => h('th', { class: 'c' }, t)))), tbody,
            h('tfoot', null, h('tr', null, h('td', { class: 'c' }, 'جملة المطلوب'), h('td'), h('td'), totalReq, h('td'), totalRem)))),
          h('div', { class: 'toolbar', style: 'margin-top:12px' },
            canEdit ? App.btn('إضافة صف', 'ghost sm', () => { addRow(); dirty = true; rows[rows.length - 1].chk.focus(); }, 'plus') : null,
            canEdit ? save : null,
            h('span', { class: 'formula muted' }, 'مطلوب = شيك ÷ السعر   |   الباقي = مطلوب − استلام (سالب = له ، موجب = عليه)')),
          !canEdit ? h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.') : null);
        card.prepend(h('span', { class: 'supname hidden' }, sup.name));
        return card;
      }

      function drawBottom() {
        const b = data.bottom;
        const money = App.numInput(b.money_dropped, { readonly: !canEdit, 'aria-label': 'قروش نزلت' });
        const price = App.numInput(b.price, { readonly: !canEdit, 'aria-label': 'السعر' });
        const out = h('div', { class: 'grid cols-auto', style: 'margin-top:14px' });
        const k = (l, v, cls, f) => h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), f ? h('span', { class: 'formula' }, f) : null);
        const calc = () => {
          const r = Calc.suppliersBottom(App.readNum(money), App.readNum(price), data.total_owed);
          App.clear(out).append(k('بضاعة', fmt(r.goods), 'gold', 'قروش نزلت ÷ السعر'), k('إجمالي الموردين (له / عليه)', owe(data.total_owed), '', 'مجموع «جملة المطلوب» لكل الموردين'),
            k('متبقي خزنة', fmt(r.remainingTreasury), 'ok', 'بضاعة − إجمالي له'));
        };
        [money, price].forEach((i) => i.addEventListener('input', calc)); calc();
        const save = App.btn('حفظ', 'ok', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { const r = await App.api('PUT', '/suppliers-settings', { money_dropped: App.readNum(money), price: App.readNum(price)}); data = r; App.toast(r.message); drawTabs(); drawBottom(); }
          catch (er) { App.fail(er); } finally { b.disabled = false; }
        }, 'save');
        App.clear(bottom).append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'قروش نزلت / السعر / بضاعة / متبقي خزنة')),
          h('div', { class: 'field-row' }, h('div', null, h('label', { class: 'f' }, 'قروش نزلت'), money), h('div', null, h('label', { class: 'f' }, 'السعر'), price)),
          out,
          h('h3', { style: 'margin:18px 0 10px;font-size:15px' }, 'الوارد (من الخزنة)'),
          h('div', { class: 'grid cols-auto' }, k('الوزن (القائم)', fmt(data.incoming.gross), 'gold'), k('صافي الوزن', fmt(data.incoming.net), 'ok')),
          canEdit ? h('div', { class: 'toolbar', style: 'margin-top:14px' }, save) : null));
      }

      function drawAll() { drawTabs(); drawEditor(); drawBottom(); }
      App.clear(root).append(tabs, editor, bottom);
      drawAll();
    },
  };
})();
