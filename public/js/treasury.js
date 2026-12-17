(function () {
  'use strict';
  const { h, fmt, fmtDate } = App;

  App.pages.treasury = {
    title: 'الخزنة', icon: 'vault',
    async render(root) {
      const q = h('input', { type: 'search', placeholder: 'بحث برقم العينة', 'aria-label': 'بحث برقم العينة' });
      const sumBox = h('div', { class: 'grid cols-3', style: 'margin-bottom:20px' });
      const tableBox = h('div');
      const burnBox = h('div');
      let state = null;

      function kpi(l, v, cls, sub) { return h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), sub ? h('small', null, sub) : null); }

      function drawSummary() {
        App.clear(sumBox).append(kpi('إجمالي الوزن القائم', fmt(state.summary.gross), 'gold'), kpi('إجمالي الصافي', fmt(state.summary.net), 'ok'),
          kpi('عدد العينات المعتمدة', state.summary.items_count, '', `في ${state.summary.count} قائمة`));
      }
      function drawTable() {
        App.clear(tableBox).append(App.sampleTable(state.samples.map((s) => s), {
          onOpen: (s) => App.showSample(s.number, load), empty: q.value ? 'لا توجد نتيجة لهذا الرقم' : 'لا توجد عينات معتمدة بعد — تظهر هنا بعد الموافقة عليها من قسم الانتظار',
        }));
        // عمود تاريخ الاعتماد: نضيفه كسطر معلومات تحت الجدول عبر العنوان
      }

      function drawBurn() {
        const canEdit = App.can('finance');
        const w = App.numInput(state.burn.inputs.weight, { 'aria-label': 'الوزن بعد الحريق', readonly: !canEdit });
        const c = App.numInput(state.burn.inputs.caliber, { 'aria-label': 'العيار بعد الحريق', max: '1000', readonly: !canEdit });
        const out = h('div', { class: 'grid cols-auto', style: 'margin-top:16px' });
        const { gross, net } = state.summary;
        const cell = (label, val, formula, cls) => h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, label), h('div', { class: 'v num' }, val),
          h('span', { class: 'formula' }, formula));
        function calc() {
          const r = Calc.burn(gross, net, App.readNum(w), App.readNum(c));
          App.clear(out).append(
            cell('الصافي بعد الحريق', r.burn_net === null || !r.has_inputs ? '—' : fmt(r.burn_net), 'الوزن × العيار ÷ 875'),
            cell('الزيادة', fmt(r.surplus), 'صافي الحريق − صافي الخزنة', r.surplus > 0 ? 'ok' : r.surplus < 0 ? 'bad' : ''),
            cell('فرقة النار', fmt(r.fire_loss), 'الوزن القائم − الوزن بعد الحريق', 'gold'),
            cell('العيار المتوقع', fmt(r.expected_caliber), 'الصافي × 875 ÷ الوزن القائم'),
            cell('الزيادة في الأسهم', fmt(r.shares_surplus), 'العيار بعد الحريق − العيار المتوقع'));
        }
        w.addEventListener('input', calc); c.addEventListener('input', calc);
        const save = App.btn('حفظ تفاصيل الحريق', 'ok', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { const r = await App.api('PUT', '/treasury/burn', { weight: App.readNum(w), caliber: App.readNum(c) }); state = { ...state, burn: r.burn }; App.toast(r.message); }
          catch (er) { App.fail(er); } finally { b.disabled = false; }
        }, 'save');
        App.clear(burnBox).append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'تفاصيل الحريق'),
            h('span', { class: 'muted' }, `الوزن القائم: ${fmt(gross)} — الصافي: ${fmt(net)}`)),
          h('div', { class: 'field-row' }, h('div', null, h('label', { class: 'f' }, 'الوزن بعد الحريق'), w), h('div', null, h('label', { class: 'f' }, 'العيار بعد الحريق'), c)),
          out, canEdit ? h('div', { class: 'toolbar', style: 'margin-top:14px' }, save) : h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.')));
        calc();
      }

      async function load() {
        state = await App.api('GET', `/treasury?q=${encodeURIComponent(q.value)}`);
        drawSummary(); drawTable();
        if (!burnBox.firstChild || !q.value) drawBurn();
      }
      q.addEventListener('input', App.debounce(load));

      App.clear(root).append(sumBox,
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'سجل الخزنة (العينات المعتمدة فقط)'), App.exportBtn('treasury')),
          h('div', { class: 'toolbar' }, q, App.btn('تحديث', 'ghost sm', load, 'refresh')), tableBox), burnBox);
      await load();
    },
  };
})();
