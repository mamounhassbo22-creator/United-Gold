(function () {
  'use strict';
  const { h, fmtDate } = App;
  const ACTIONS = {
    login: 'تسجيل دخول', sample_create: 'استلام عينة', sample_edit: 'تعديل عينة', sample_delete: 'حذف عينة', sample_approve: 'موافقة',
    sample_reject: 'رفض', sample_requeue: 'إعادة للانتظار', burn_update: 'تفاصيل الحريق', supplier_create: 'إضافة مورد', supplier_update: 'تعديل مورد',
    supplier_delete: 'حذف مورد', suppliers_settings: 'إعدادات الموردين', accounts_update: 'تحديث الحسابات', user_create: 'إنشاء مستخدم',
    user_update: 'تعديل مستخدم', user_delete: 'حذف مستخدم', audit_purge: 'حذف سجل مؤرشف', period_close: 'إغلاق اليوم', change_password: 'تغيير كلمة المرور',
  };

  App.pages.admin = {
    title: 'المستخدمون والسجل', icon: 'users', perm: 'admin',
    async render(root) {
      const [u, a] = await Promise.all([App.api('GET', '/users'), App.api('GET', '/audit?limit=150')]);
      const roleSel = (val, attrs) => h('select', attrs, Object.entries(u.roles).map(([k, v]) => h('option', { value: k, selected: k === val }, v)));

      const un = h('input', { type: 'text', placeholder: 'اسم المستخدم', dir: 'ltr', autocomplete: 'off' });
      const fn = h('input', { type: 'text', placeholder: 'الاسم الكامل' });
      const pw = h('input', { type: 'password', placeholder: 'كلمة المرور (6 أحرف فأكثر)', autocomplete: 'new-password' });
      const rl = roleSel('receiver');
      const add = App.btn('إضافة مستخدم', 'ok', async () => {
        try { const r = await App.api('POST', '/users', { username: un.value, full_name: fn.value, password: pw.value, role: rl.value }); App.toast(r.message); App.route(); }
        catch (e) { App.fail(e); }
      }, 'plus');

      const rows = u.users.map((x) => {
        const sel = roleSel(x.role, { 'aria-label': 'الدور', onchange: () => update({ role: sel.value }) });
        const update = async (body) => { try { const r = await App.api('PUT', `/users/${x.id}`, body); App.toast(r.message); App.route(); } catch (e) { App.fail(e); App.route(); } };
        return h('tr', null, h('td', null, h('b', null, x.username)), h('td', null, x.full_name), h('td', null, sel),
          h('td', null, x.active ? App.badge('approved', 'نشط') : App.badge('rejected', 'موقوف')),
          h('td', null, h('div', { style: 'display:flex;gap:6px' },
            App.btn(x.active ? 'إيقاف' : 'تفعيل', 'ghost sm', () => update({ active: !x.active })),
            x.id !== App.me.id ? App.btn('حذف', 'ghost sm', async () => {
              if (!(await App.confirm('حذف المستخدم', `سيُحذف المستخدم «${x.username}» نهائياً ولن يستطيع الدخول. تبقى العينات والأرشيف كما هي. متأكد؟`, 'حذف المستخدم'))) return;
              try { const r = await App.api('DELETE', `/users/${x.id}`); App.toast(r.message, 'info'); App.route(); } catch (e) { App.fail(e); }
            }, 'trash') : null,
            App.btn('كلمة مرور', 'ghost sm', () => {
              const p = h('input', { type: 'password', placeholder: 'كلمة المرور الجديدة', autocomplete: 'new-password' });
              const mod = App.modal(`إعادة تعيين كلمة مرور ${x.username}`, p, { footer: [App.btn('حفظ', 'ok', async () => { await update({ password: p.value }); mod.close(); }), App.btn('إلغاء', 'ghost', () => mod.close())] });
            }, 'key'))));
      });

      App.clear(root).append(
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'المستخدمون والصلاحيات')),
          h('p', { class: 'muted', style: 'margin-top:0' }, 'مدير النظام: كل شيء • موظف استلام: إضافة وتعديل العينات المنتظرة • مراجع: موافقة/رفض • محاسب: الموردين والحسابات والحريق • مشاهدة فقط.'),
          h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['المستخدم', 'الاسم', 'الدور', 'الحالة', 'إجراءات'].map((t) => h('th', null, t)))), h('tbody', null, rows))),
          h('h3', { style: 'margin:20px 0 10px;font-size:15px' }, 'إضافة مستخدم'),
          h('div', { class: 'field-row' }, un, fn, pw, rl), h('div', { class: 'toolbar', style: 'margin-top:12px' }, add)),
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'grow' }, 'سجل العمليات'),
          App.btn(`حذف السجل المؤرشف (${a.purgeable})`, 'ghost sm', async () => {
            if (!a.purgeable) return App.toast('لا يوجد سجل مؤرشف لحذفه — يُحذف فقط ما سبقت أرشفته', 'info');
            if (!(await App.confirm('حذف سجل العمليات المؤرشف', `سيُحذف ${a.purgeable} سجل عملية مرتبط بالحسابات تمت أرشفته سابقاً (نسخته محفوظة في الأرشيف). عمليات اليوم الحالي وسجل المستخدمين لا تُمَس.`, 'حذف'))) return;
            try { const r = await App.api('DELETE', '/audit/archived'); App.toast(r.message, 'info'); App.route(); } catch (e) { App.fail(e); }
          }, 'trash')),
          h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['الوقت', 'المستخدم', 'العملية', 'التفاصيل'].map((t) => h('th', null, t)))),
            h('tbody', null, a.log.map((l) => h('tr', null, h('td', null, fmtDate(l.ts)), h('td', null, l.username || '—'),
              h('td', null, ACTIONS[l.action] || l.action, l.entity === 'sample' && l.entity_id ? ` #${l.entity_id}` : ''), h('td', { style: 'white-space:normal' }, l.details || ''))))))));
    },
  };
})();
