(function () {
  'use strict';
  const { h, fmt, fmtDate, icon } = App;

  App.pages.waiting = {
    title: 'الانتظار', icon: 'clock',
    async render(root) {
      const box = h('div');
      const q = h('input', { type: 'search', placeholder: 'بحث برقم العينة', 'aria-label': 'بحث برقم العينة' });
      const count = h('span', { class: 'pill' });
      const open = new Set();

      async function load() {
        const r = await App.api('GET', `/samples?status=waiting&q=${encodeURIComponent(q.value)}&limit=500`);
        count.textContent = `بانتظار المراجعة: ${r.samples.reduce((a, x) => a + x.items_count, 0)} عينة في ${r.samples.length} قائمة`;
        render(r.samples);
      }

      function render(list) {
        if (!list.length) return App.clear(box).append(h('div', { class: 'empty' }, 'لا توجد عينات في الانتظار 🎉'));
        const reviewer = App.can('review');
        const tbody = h('tbody');
        for (const s of list) {
          const tr = h('tr', { 'data-id': s.number });
          const detail = h('tr', { class: 'detail' + (open.has(s.number) ? '' : ' hidden') }, h('td', { colspan: '7' },
            App.itemsTable(s), s.notes ? h('p', { style: 'margin:8px 0 0' }, h('b', null, 'ملاحظات: '), s.notes) : null));
          const toggle = h('button', { type: 'button', class: 'btn ghost sm', onclick: () => {
            if (open.has(s.number)) open.delete(s.number); else open.add(s.number);
            detail.classList.toggle('hidden');
          } }, h('span', { html: icon('eye', 16) }), 'التفاصيل');

          let busy = false;
          const lock = (v) => { busy = v; tr.querySelectorAll('button.act').forEach((b) => { b.disabled = v; }); };
          const okBtn = App.btn('موافقة', 'ok sm act', async () => {
            if (busy) return; lock(true);
            if (await App.approveSample(s)) { tr.classList.add('removing'); detail.remove(); setTimeout(() => { tr.remove(); load(); }, 350); }
            else { lock(false); load(); }
          }, 'check', { title: 'اعتماد العينة ونقلها إلى الخزنة' });
          const noBtn = App.btn('رفض', 'bad sm act', async () => {
            if (busy) return; lock(true);
            if (await App.rejectSample(s)) { tr.classList.add('removing'); detail.remove(); setTimeout(() => { tr.remove(); load(); }, 350); }
            else lock(false);
          }, 'x', { title: 'رفض العينة' });

          tr.append(h('td', null, h('b', null, '#' + s.number)), h('td', null, fmtDate(s.received_at)), h('td', { class: 'n' }, s.items_count),
            h('td', { class: 'n' }, fmt(s.gross)), h('td', { class: 'n' }, fmt(s.net)), h('td', null, s.received_by || '—'),
            h('td', null, h('div', { style: 'display:flex;gap:6px' }, toggle, reviewer ? [okBtn, noBtn] : h('span', { class: 'muted' }, 'للمراجع فقط'))));
          tbody.append(tr, detail);
        }
        App.clear(box).append(h('div', { class: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, ['رقم العينة', 'تاريخ الاستلام', 'القراءات', 'الوزن القائم', 'الصافي', 'المستلم', 'القرار'].map((t) => h('th', null, t)))), tbody)));
      }

      q.addEventListener('input', App.debounce(load));
      App.clear(root).append(h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'عينات بانتظار المراجعة'), count),
        h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'راجع تفاصيل كل عينة ثم اضغط «موافقة» لنقلها إلى الخزنة، أو «رفض» لتسجيلها كمرفوضة.'),
        h('div', { class: 'toolbar' }, q, App.btn('تحديث', 'ghost sm', load, 'refresh')), box));
      await load();
      App.every(() => { if (!document.querySelector('.modal-back')) load().catch(() => {}); }, 20000);
    },
  };
})();
