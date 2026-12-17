(function () {
  'use strict';
  const { h, fmt, icon } = App;

  App.pages.dashboard = {
    title: 'لوحة التحكم', icon: 'home',
    async render(root) {
      const d = await App.api('GET', '/dashboard');
      const stat = (ic, cls, label, value, href, sub) => h('a', { class: 'stat', href }, h('div', { class: 'ic ' + cls, html: icon(ic, 24) }),
        h('div', null, h('div', { class: 'v num' }, value), h('div', { class: 'l' }, label), sub ? h('div', { class: 'l' }, sub) : null));
      App.clear(root).append(
        h('div', { class: 'grid cols-6', style: 'margin-bottom:20px' },
          stat('inbox', 'teal', 'العينات المستلمة', d.items.received, '#/receive', `في ${d.received} قائمة`),
          stat('clock', 'gold', 'العينات المنتظرة', d.items.waiting, '#/waiting', `في ${d.waiting} قائمة`),
          stat('check', 'green', 'العينات المعتمدة', d.items.approved, '#/treasury', `في ${d.approved} قائمة`),
          stat('x', 'red', 'العينات المرفوضة', d.items.rejected, '#/receive', `في ${d.rejected} قائمة`),
          stat('scale', 'teal', 'إجمالي وزن الخزنة', fmt(d.treasury_gross), '#/treasury'),
          stat('flask', 'gold', 'إجمالي الصافي', fmt(d.treasury_net), '#/treasury')),
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'آخر العينات'),
            App.can('receive') ? h('a', { class: 'btn', href: '#/receive' }, h('span', { html: icon('plus', 18) }), 'استلام عينة') : null),
          App.sampleTable(d.recent, { onOpen: (s) => App.showSample(s.number, () => App.route()), empty: 'لم تُستلم أي عينة بعد' })));
    },
  };
})();
