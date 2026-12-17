/* sample-ui.js — نموذج العينة (قراءات متعددة)، جدول العينات، نافذة التفاصيل */
(function () {
  'use strict';
  const { h, fmt, fmtDate, icon } = App;

  /* ---------- نموذج الاستلام / التعديل ---------- */
  App.sampleForm = function ({ initial, submitLabel, onSubmit, onCancel, minRows = 1 }) {
    const rows = [];
    const tbody = h('tbody');
    const tWeight = h('td', { class: 'n c' }), tNet = h('td', { class: 'n c' });
    const errBox = h('div', { class: 'err hidden', role: 'alert' });
    const price = App.numInput(initial && initial.price !== null && initial.price !== undefined ? initial.price : '', { 'aria-label': 'السعر', oninput: () => recalc() });
    const valueOut = h('div', { class: 'v num' }, '—');
    const notes = h('textarea', { placeholder: 'ملاحظات (اختياري)', maxlength: '500', value: initial ? initial.notes : '' });
    let submitting = false;

    function recalc() {
      const items = rows.map(readRow).filter((r) => r.any);
      const t = Calc.sampleTotals(items.map((r) => ({ weight: r.w, sample_weight: r.s, caliber: r.c })));
      tWeight.textContent = fmt(t.gross);
      tNet.textContent = fmt(t.net);
      const pr = App.readNum(price);
      valueOut.textContent = pr === null || Number.isNaN(pr) ? '—' : fmt(t.net * pr);   // القيمة = إجمالي الصافي × السعر
      rows.forEach((r) => { const v = readRow(r); r.net.textContent = v.any ? fmt(Calc.itemNet(v.w, v.s, v.c)) : '—'; });
    }
    function readRow(r) {
      const w = App.readNum(r.w), s = App.readNum(r.s), c = App.readNum(r.c);
      return { w, s, c, any: w !== null || s !== null || c !== null, raw: { weight: w, sample_weight: s, caliber: c } };
    }
    function addRow(vals) {
      const mk = (v, label) => App.numInput(v, { 'aria-label': label, oninput: () => { recalc(); ensureTrailing(); }, onkeydown: nav });
      const r = {
        w: mk(vals && vals.weight, 'الوزن'), s: mk(vals && vals.sample_weight, 'وزن العينة'), c: mk(vals && vals.caliber, 'العيار'),
        net: h('td', { class: 'n c' }, '—'),
      };
      r.w.setAttribute('max', '10000000'); r.c.setAttribute('max', '1000');
      r.tr = h('tr', null, h('td', { class: 'c muted' }, String(rows.length + 1)), h('td', null, r.w), h('td', null, r.s), h('td', null, r.c), r.net,
        h('td', { class: 'c' }, h('button', {
          type: 'button', class: 'btn ghost icon sm', 'aria-label': 'حذف القراءة', title: 'حذف القراءة',
          html: icon('trash', 16), onclick: () => { if (rows.length > 1) { rows.splice(rows.indexOf(r), 1); r.tr.remove(); renumber(); recalc(); } },
        })));
      rows.push(r); tbody.append(r.tr); return r;
    }
    // عدد الصفوف يتبع القراءات الفعلية: عند الكتابة في آخر صف يُضاف صف فارغ جديد تلقائياً
    function ensureTrailing() {
      const last = rows[rows.length - 1];
      if (last && readRow(last).any) { addRow(); renumber(); }
    }
    function renumber() { rows.forEach((r, i) => { r.tr.firstChild.textContent = String(i + 1); }); }
    function nav(e) { // Enter ينتقل للحقل التالي، وفي آخر حقل يضيف قراءة جديدة
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const all = rows.flatMap((r) => [r.w, r.s, r.c]);
      const i = all.indexOf(e.target);
      if (i === all.length - 1) { const r = addRow(); renumber(); r.w.focus(); } else all[i + 1].focus();
    }
    const src = initial && initial.items && initial.items.length ? initial.items : [];
    src.forEach((it) => addRow(it));
    while (rows.length < minRows) addRow();
    ensureTrailing();
    recalc();

    async function submit() {
      if (submitting) return;
      errBox.classList.add('hidden');
      const items = rows.map((r) => readRow(r)).filter((r) => r.any).map((r) => r.raw);
      if (!items.length) return showErr('أضف قراءة واحدة على الأقل (الوزن والعيار)');
      for (let i = 0; i < items.length; i++) {
        if (items[i].weight === null) return showErr(`القراءة ${i + 1}: الوزن مطلوب (اكتب 0 إن كان صفراً)`);
        if (items[i].caliber === null || items[i].caliber <= 0) return showErr(`القراءة ${i + 1}: العيار مطلوب (أكبر من صفر)`);
        if (items[i].caliber > 1000) return showErr(`القراءة ${i + 1}: العيار لا يزيد عن 1000`);
        if (items[i].weight < 0 || (items[i].sample_weight !== null && items[i].sample_weight < 0)) return showErr(`القراءة ${i + 1}: لا يُسمح بقيم سالبة`);
      }
      submitting = true; saveBtn.disabled = true;
      try { await onSubmit({ items, notes: notes.value.trim(), price: App.readNum(price) }); }
      catch (e) { showErr(e.message); }
      finally { submitting = false; saveBtn.disabled = false; }
    }
    function showErr(m) { errBox.textContent = m; errBox.classList.remove('hidden'); }

    const saveBtn = App.btn(submitLabel || 'حفظ', 'ok', submit, 'save');
    const el = h('div', null,
      h('div', { class: 'table-wrap entry' },
        h('table', null,
          h('thead', null, h('tr', null, h('th', { class: 'c' }, 'N'), h('th', { class: 'c' }, 'الوزن'), h('th', { class: 'c' }, 'عينة'), h('th', { class: 'c' }, 'العيار'), h('th', { class: 'c' }, 'الصافي'), h('th'))),
          tbody,
          h('tfoot', null,
            h('tr', null, h('td', { colspan: '4', class: 'c' }, 'الوزن القائم (الوزن + العينة)'), tWeight, h('td')),
            h('tr', null, h('td', { colspan: '4', class: 'c' }, 'TOTAL — إجمالي الصافي'), tNet, h('td'))))),
      h('div', { class: 'toolbar', style: 'margin-top:12px' },
        App.btn('إضافة قراءة', 'ghost sm', () => { const r = addRow(); renumber(); r.w.focus(); }, 'plus'),
        h('span', { class: 'muted formula' }, 'الصافي = (الوزن + العينة) × العيار ÷ 875')),
      h('div', { class: 'field-row', style: 'margin-top:14px' },
        h('div', null, h('label', { class: 'f' }, 'السعر (يُضرب في إجمالي الصافي — اختياري)'), price),
        h('div', { class: 'kpi gold' }, h('div', { class: 'l' }, 'القيمة = إجمالي الصافي × السعر'), valueOut)),
      h('div', { style: 'margin-top:8px' }, h('label', { class: 'f' }, 'ملاحظات'), notes),
      errBox,
      h('div', { class: 'toolbar', style: 'margin-top:16px' }, saveBtn, onCancel ? App.btn('إلغاء', 'ghost', onCancel) : null));
    el.reset = () => { rows.splice(0).forEach((r) => r.tr.remove()); while (rows.length < minRows) addRow(); notes.value = ''; price.value = ''; errBox.classList.add('hidden'); recalc(); rows[0].w.focus(); };
    return el;
  };

  /* ---------- جدول القراءات (عرض فقط) ---------- */
  App.itemsTable = (s) => h('div', { class: 'table-wrap' }, h('table', null,
    h('thead', null, h('tr', null, ['N', 'الوزن', 'عينة', 'العيار', 'الصافي'].map((t) => h('th', { class: 'c' }, t)))),
    h('tbody', null, s.items.map((it, i) => h('tr', null, h('td', { class: 'c' }, i + 1), h('td', { class: 'c n' }, fmt(it.weight)),
      h('td', { class: 'c n' }, fmt(it.sample_weight)), h('td', { class: 'c n' }, fmt(it.caliber, 0 + (Number.isInteger(it.caliber) ? 0 : 2))), h('td', { class: 'c n' }, fmt(it.net))))),
    h('tfoot', null, h('tr', null, h('td', { class: 'c' }, 'TOTAL'), h('td', { class: 'c n' }, fmt(s.weight)), h('td', { class: 'c n' }, fmt(s.sample_weight)), h('td'), h('td', { class: 'c n' }, fmt(s.net))))));

  /* ---------- جدول العينات ---------- */
  App.sampleTable = (list, { actions, onOpen, empty = 'لا توجد عينات' } = {}) => {
    if (!list.length) return h('div', { class: 'empty card' }, empty);
    const hasPrice = list.some((s) => s.price !== null && s.price !== undefined);
    return h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['رقم العينة', 'تاريخ الاستلام', 'القراءات', 'الوزن القائم', 'الصافي', hasPrice ? 'السعر' : null, hasPrice ? 'القيمة' : null, 'الحالة', actions ? 'إجراءات' : null].filter(Boolean).map((t) => h('th', null, t)))),
      h('tbody', null, list.map((s) => h('tr', { class: onOpen ? 'row-link' : '', onclick: onOpen ? () => onOpen(s) : null },
        h('td', null, h('b', null, '#' + s.number)), h('td', null, fmtDate(s.received_at)), h('td', { class: 'n' }, s.items_count),
        h('td', { class: 'n' }, fmt(s.gross)), h('td', { class: 'n' }, fmt(s.net)),
        hasPrice ? h('td', { class: 'n' }, s.price === null ? '—' : fmt(s.price)) : null, hasPrice ? h('td', { class: 'n' }, s.value === null ? '—' : fmt(s.value)) : null,
        h('td', null, App.statusBadge(s.status), s.status === 'rejected' && s.reject_reason ? h('span', { class: 'muted', style: 'margin-inline-start:6px;font-size:12px' }, s.reject_reason) : null),
        actions ? h('td', { onclick: (e) => e.stopPropagation() }, actions(s)) : null)))));
  };

  /* ---------- الموافقة / الرفض (مشتركة بين الانتظار والتفاصيل) ---------- */
  App.approveSample = async (s) => {
    try {
      const r = await App.api('POST', `/samples/${s.number}/approve`);
      App.toast('✔ ' + r.message); App.refreshBadges(); return true;
    } catch (e) { App.fail(e); App.refreshBadges(); return false; }
  };
  App.rejectSample = (s) => new Promise((resolve) => {
    const reason = h('textarea', { placeholder: 'سبب الرفض (اختياري)', maxlength: '500' });
    let result = false;
    const mod = App.modal(`رفض الششنة رقم ${s.number}`, h('div', null,
      h('p', { class: 'muted', style: 'margin-top:0' }, 'لن تنتقل العينة إلى الخزنة، وستُسجَّل كمرفوضة.'), h('label', { class: 'f' }, 'سبب الرفض'), reason), {
      onClose: () => resolve(result),
      footer: [App.btn('تأكيد الرفض', 'bad', async (ev) => {
        ev.currentTarget.disabled = true;
        try { const r = await App.api('POST', `/samples/${s.number}/reject`, { reason: reason.value }); App.toast(r.message, 'info'); result = true; App.refreshBadges(); mod.close(); }
        catch (e) { App.fail(e); mod.close(); App.refreshBadges(); }
      }, 'x'), App.btn('إلغاء', 'ghost', () => mod.close())],
    });
  });

  /* ---------- نافذة تفاصيل العينة ---------- */
  App.showSample = async function (number, onChange) {
    let s;
    try { s = (await App.api('GET', `/samples/${number}`)).sample; } catch (e) { return App.fail(e); }
    const body = h('div', null,
      h('div', { class: 'grid cols-auto', style: 'margin-bottom:14px' },
        h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'الحالة'), h('div', { class: 'v' }, App.statusBadge(s.status))),
        h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'الوزن القائم'), h('div', { class: 'v num' }, fmt(s.gross))),
        h('div', { class: 'kpi gold' }, h('div', { class: 'l' }, 'الصافي'), h('div', { class: 'v num' }, fmt(s.net))),
        s.price !== null ? h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'السعر'), h('div', { class: 'v num' }, fmt(s.price))) : null,
        s.price !== null ? h('div', { class: 'kpi gold' }, h('div', { class: 'l' }, 'القيمة = الصافي × السعر'), h('div', { class: 'v num' }, fmt(s.value))) : null),
      h('p', { class: 'muted', style: 'margin:0 0 10px;font-size:13px' },
        `الاستلام: ${fmtDate(s.received_at)}${s.received_by ? ' — ' + s.received_by : ''}`,
        s.decided_at ? h('br') : null, s.decided_at ? `${s.status === 'approved' ? 'الاعتماد' : 'القرار'}: ${fmtDate(s.decided_at)}${s.decided_by ? ' — ' + s.decided_by : ''}` : null),
      s.status === 'rejected' ? h('div', { class: 'err' }, 'سبب الرفض: ' + (s.reject_reason || 'لم يُذكر سبب')) : null,
      App.itemsTable(s),
      s.notes ? h('p', null, h('b', null, 'ملاحظات: '), s.notes) : null);
    const done = () => { mod.close(); if (onChange) onChange(); App.refreshBadges(); };
    const foot = [];
    if (s.status === 'waiting' && App.can('review')) {
      foot.push(App.btn('استلام', 'ok', async () => { if (await App.approveSample(s)) done(); }, 'check')); //شاشة العرض البتجي ف القائمة
      foot.push(App.btn('رفض', 'bad', async () => { if (await App.rejectSample(s)) done(); }, 'x'));
    }
    if (s.status === 'rejected' && App.can('review'))
      foot.push(App.btn('إعادة إلى الانتظار', 'ghost', async () => { try { const r = await App.api('POST', `/samples/${s.number}/requeue`); App.toast(r.message, 'info'); done(); } catch (e) { App.fail(e); } }, 'undo'));
    const canEdit = s.status === 'waiting' ? App.can('receive') : App.can('admin');
    if (canEdit) foot.push(App.btn('تعديل', 'ghost', () => { mod.close(); App.editSample(s, onChange); }, 'edit'));
    if (App.can('admin') && s.status !== 'approved')
      foot.push(App.btn('حذف', 'ghost', async () => {
        if (!(await App.confirm('حذف الششنة', `هل تريد حذف الششنة رقم ${s.number} نهائياً؟`, 'حذف'))) return;
        try { const r = await App.api('DELETE', `/samples/${s.number}`); App.toast(r.message, 'info'); done(); } catch (e) { App.fail(e); }
      }, 'trash'));
    const mod = App.modal(`الجدول رقم ${s.number}`, body, { footer: foot, wide: true });
  };

  App.editSample = (s, onChange) => {
    const form = App.sampleForm({
      initial: s, submitLabel: 'حفظ التعديلات', minRows: 1,
      onCancel: () => mod.close(),
      onSubmit: async (data) => {
        const r = await App.api('PUT', `/samples/${s.number}`, data);
        App.toast(r.message); mod.close(); App.refreshBadges(); if (onChange) onChange();
      },
    });
    const note = s.status === 'approved' ? h('div', { class: 'hint' }, 'هذه العينة معتمدة داخل الخزنة؛ تعديلها سيحدّث إجماليات الخزنة والحسابات وسيُسجَّل في سجل العمليات.') : null;
    const mod = App.modal(`تعديل العينة رقم ${s.number}`, h('div', null, note, form), { wide: true });
  };
})();
