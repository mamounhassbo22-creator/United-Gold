(function () {
  'use strict';
  const { h, fmt, fmtDate } = App;

  App.pages.archive = {
    title: 'إغلاق اليوم والأرشيف', icon: 'list', perm: 'admin',
    async render(root) {
      const d = await App.api('GET', '/periods');
      const c = d.current;
      const label = h('input', { type: 'text', maxlength: '80', placeholder: 'اسم الفترة (اختياري) — مثال: 06-12-2026' });
      const purge = h('input', { type: 'checkbox', checked: true, id: 'purge', style: 'width:20px;height:20px;min-height:0;accent-color:#f7e400' });
      const empty = !c.samples && !c.supplier_rows && !c.settings;

      const close = App.btn('تصدير وبدء يوم جديد', 'bad', async () => {
        if (c.waiting) return App.toast(`يوجد ${c.waiting} عينة في الانتظار — أنهِ مراجعتها أولاً`, 'error');
        const ok = await App.confirm('إغلاق اليوم وبدء بيانات جديدة',
          'سيتم حفظ نسخة كاملة من كل البيانات الحالية في الأرشيف وتنزيلها كملف Excel، ثم تُفرَّغ العينات والخزنة والموردين والحسابات ويبدأ رقم العينة من 1. هل أنت متأكد؟',
          'نعم، صدّر وابدأ من جديد');
        if (!ok) return;
        close.disabled = true;
        try {
          const r = await App.api('POST', '/periods/close', { label: label.value, purge_log: purge.checked });
          await App.downloadPath(`/periods/${r.period_id}/download`);
          App.toast(r.message); App.refreshBadges(); App.route();
        } catch (e) { App.fail(e); close.disabled = false; }
      }, 'download');
      if (empty || c.waiting) close.disabled = !!empty;

      const rows = d.periods.map((p) => h('tr', null,
        h('td', null, h('b', null, p.label)), h('td', null, fmtDate(p.closed_at)), h('td', null, p.closed_by || '—'),
        h('td', { class: 'n' }, p.summary.readings ?? p.summary.samples), h('td', { class: 'n' }, p.summary.samples), h('td', { class: 'n' }, p.summary.approved_readings ?? p.summary.approved), h('td', { class: 'n' }, p.summary.rejected_readings ?? p.summary.rejected),
        h('td', { class: 'n' }, fmt(p.summary.gross)), h('td', { class: 'n' }, fmt(p.summary.net)),
        h('td', null, App.btn('تنزيل Excel', 'ghost sm', () => App.downloadPath(`/periods/${p.id}/download`), 'download'))));

      App.clear(root).append(
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', null, 'إنهاء اليوم وبدء بيانات جديدة')),
          h('p', { style: 'margin-top:0' }, 'عند الانتهاء من عمل اليوم، اضغط الزر: يُصدَّر كل شيء إلى Excel ويُحفَظ في الأرشيف أدناه، ثم تختفي البيانات القديمة من الشاشات وتبدأ بيانات جديدة (رقم العينة من 1). أسماء الموردين والمستخدمون تبقى كما هي.'),
          h('div', { class: 'grid cols-auto', style: 'margin-bottom:14px' },
            h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'عينات حالية'), h('div', { class: 'v num' }, c.readings), h('small', null, `في ${c.samples} قائمة`)),
            h('div', { class: 'kpi ' + (c.waiting ? 'bad' : '') }, h('div', { class: 'l' }, 'منتظرة (يجب إنهاؤها)'), h('div', { class: 'v num' }, c.waiting_readings), h('small', null, `في ${c.waiting} قائمة`))),
          c.waiting ? h('div', { class: 'err' }, 'لا يمكن الإغلاق قبل اعتماد أو رفض أو حذف العينات المنتظرة.') : null,
          h('div', { class: 'field-row', style: 'margin-top:12px' }, h('div', null, h('label', { class: 'f' }, 'اسم الفترة'), label)),
          h('label', { for: 'purge', style: 'display:flex;gap:10px;align-items:center;margin-top:12px;cursor:pointer' }, purge,
            h('span', null, 'حذف سجل عمليات هذه الفترة بعد الأرشفة (نسخته تبقى داخل الأرشيف وملف Excel؛ سجل المستخدمين لا يُحذف)')),
          h('div', { class: 'toolbar', style: 'margin-top:14px' }, close, empty ? h('span', { class: 'muted' }, 'لا توجد بيانات حالية.') : null)),
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', null, 'الأرشيف')),
          d.periods.length ? h('div', { class: 'table-wrap' }, h('table', null,
            h('thead', null, h('tr', null, ['الفترة', 'تاريخ الإغلاق', 'بواسطة', 'العينات', 'القوائم', 'المعتمدة', 'المرفوضة', 'الوزن القائم', 'الصافي', ''].map((t) => h('th', null, t)))),
            h('tbody', null, rows))) : h('div', { class: 'empty' }, 'لا توجد فترات مؤرشفة بعد')));
    },
  };
})();
