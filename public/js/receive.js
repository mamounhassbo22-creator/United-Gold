(function () {
  'use strict';
  const { h, icon } = App;

  App.pages.receive = {
    title: 'المشتريات', icon: 'inbox',
    async render(root) {
      const listBox = h('div');
      const q = h('input', { type: 'search', placeholder: 'بحث برقم الششنة', 'aria-label': 'بحث برقم الششنة' });
      const st = h('select', { 'aria-label': 'تصفية بالحالة' }, h('option', { value: '' }, 'كل الحالات'),
        h('option', { value: 'waiting' }, 'منتظرة'), h('option', { value: 'approved' }, 'معتمدة'), h('option', { value: 'rejected' }, 'مرفوضة'));
      const nextBadge = h('span', { class: 'pill' });

      async function load() {
        const r = await App.api('GET', `/samples?status=${st.value}&q=${encodeURIComponent(q.value)}&limit=300`);
        nextBadge.textContent = 'رقم الجدول الحالي: ' + r.next_number;
        App.clear(listBox).append(App.sampleTable(r.samples, { onOpen: (s) => App.showSample(s.number, load), empty: 'لا توجد عينات مطابقة' }));
      }
      q.addEventListener('input', App.debounce(load)); st.addEventListener('change', load);

      const parts = [];
      if (App.can('receive')) {
        const form = App.sampleForm({
          submitLabel: ' إرسال إلى الانتظار',
          onSubmit: async (data) => {
            const r = await App.api('POST', '/samples', data);
            App.toast(r.message); form.reset(); App.refreshBadges(); load();
          },
        });
        parts.push(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'استلام ششنة جديدة'), nextBadge),
          h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'العمود بزيد تلقائي م تهبش  (لو داير تنزل عينة اكتب 0 ف محل السبيكة)؛ '),
          form));
      } else {
        parts.push(h('div', { class: 'hint' }, 'حسابك لا يملك صلاحية استلام عينات — يمكنك الاطلاع على السجل فقط.'));
      }
      parts.push(h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, '  سجل الششن'), App.exportBtn('samples')),
        h('div', { class: 'toolbar' }, q, st, App.btn('تحديث', 'ghost sm', load, 'refresh')), listBox));
      App.clear(root).append(...parts);
      await load();
    },
  };
})();
