(function () {
  'use strict';
  const { h, fmt, icon } = App;

  App.pages.accounts = {
    title: 'الحسابات', icon: 'calc',
    async render(root) {
      const d = await App.api('GET', '/accounts');
      const canEdit = App.can('finance');
      const money = App.numInput(d.inputs.money_dropped, { readonly: !canEdit, 'aria-label': 'قروش نزلت' });
      const price = App.numInput(d.inputs.price, { readonly: !canEdit, 'aria-label': 'السعر' });
      const exp = App.numInput(d.inputs.expenses, { readonly: !canEdit, 'aria-label': 'منصرفات' });
      const out = h('div', { class: 'grid cols-auto' });
      const surplus = d.results.surplus_grams;

      const k = (l, v, f, cls) => h('div', { class: 'kpi ' + (cls || '') }, h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), f ? h('span', { class: 'formula' }, f) : null);
      const signCls = (v) => (v === null ? '' : v > 0 ? 'ok' : v < 0 ? 'bad' : '');
      function calc() {
        const r = Calc.accounts({ money_dropped: App.readNum(money), expenses: App.readNum(exp), price: App.readNum(price) }, d.results.treasury, surplus);
        App.clear(out).append(
          k('الباقي', fmt(r.rest), 'قروش نزلت − منصرفات'),
          k('المطلوب', fmt(r.required), 'الباقي ÷ السعر', 'gold'),
          k('الخزنة (الصافي)', fmt(r.treasury), 'من الخزنة مباشرة'),
          k('الزيادة بالجرام', fmt(r.surplus_grams), 'من تفاصيل الحريق في الخزنة', signCls(r.surplus_grams)),
          k('صافي الربح', fmt(r.net_profit), 'السعر × الزيادة بالجرام', signCls(r.net_profit)),
          k('باقي المطلوب', fmt(r.remaining_required), 'الخزنة − المطلوب', signCls(r.remaining_required)),
          k('المنصرف بالجرامات', fmt(r.spent_grams), 'منصرفات ÷ السعر'));
      }
      [money, price, exp].forEach((i) => i.addEventListener('input', calc));
      const save = App.btn('حفظ بيانات الحسابات', 'ok', async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { const r = await App.api('PUT', '/accounts', { money_dropped: App.readNum(money), expenses: App.readNum(exp), price: App.readNum(price) }); App.toast(r.message); }
        catch (er) { App.fail(er); } finally { b.disabled = false; }
      }, 'save');
      App.clear(root).append(
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'المدخلات'), App.exportBtn('accounts')),
          h('div', { class: 'field-row' }, h('div', null, h('label', { class: 'f' }, 'قروش نزلت'), money), h('div', null, h('label', { class: 'f' }, 'السعر'), price),
            h('div', null, h('label', { class: 'f' }, 'منصرفات'), exp)),
          canEdit ? h('div', { class: 'toolbar', style: 'margin-top:14px' }, save) : h('p', { class: 'muted' }, 'التعديل متاح للمحاسب والمدير فقط.')),
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'النتائج')), out));
      calc();
    },
  };
})();
