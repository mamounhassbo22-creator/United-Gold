(function () {
  'use strict';
  const { h, fmt, icon } = App;

  App.pages.dashboard = {
    title: 'الرئيسية ', icon: 'home',
    async render(root) {
      const d = await App.api('GET', '/dashboard');
      const kd = d.kinds || null;
      const kindTxt = (k) => (kd && kd[k] ? `${kd[k].shishan} ششنة · ${kd[k].samples} عينة` : '');
      const stat = (ic, cls, label, value, href, sub) => h('a', { class: 'stat', href }, h('div', { class: 'ic ' + cls, html: icon(ic, 24) }),
        h('div', null, h('div', { class: 'v num' }, value), h('div', { class: 'l' }, label), sub ? h('div', { class: 'l' }, sub) : null));
      App.clear(root).append(
        h('div', { class: 'grid cols-6', style: 'margin-bottom:20px' },
          stat('inbox', 'teal', 'الششن المستلمة', d.items.received, '#/receive', [kindTxt('received'), ` ${d.received} `].filter(Boolean).join(' — ')),
          stat('clock', 'gold', 'الششن المنتظرة', d.items.waiting, '#/waiting', [kindTxt('waiting'), ` ${d.waiting} `].filter(Boolean).join(' — ')),
          stat('check', 'green', 'الششن المعتمدة', d.items.approved, '#/treasury', [kindTxt('approved'), ` ${d.approved} `].filter(Boolean).join(' — ')),
          stat('x', 'red', 'الششن المرفوضة', d.items.rejected, '#/receive', [kindTxt('rejected'), ` ${d.rejected} `].filter(Boolean).join(' — ')),
          stat('scale', 'teal', 'إجمالي وزن الخزنة', fmt(d.treasury_gross), '#/treasury'),
          stat('flask', 'gold', 'إجمالي الصافي', fmt(d.treasury_net), '#/treasury')),
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'آخر الششن'),
            App.can('receive') ? h('a', { class: 'btn', href: '#/receive' }, h('span', { html: icon('plus', 18) }), 'استلام عينة') : null),
          App.sampleTable(d.recent, { onOpen: (s) => App.showSample(s.number, () => App.route()), empty: 'لم تُستلم أي عينة بعد' })));
    },
  };
})();
