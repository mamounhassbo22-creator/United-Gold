/* main.js — الدخول، الهيكل، التنقل */
(function () {
  'use strict';
  const { h, icon } = App;
  const root = document.getElementById('app');
  const ORDER = ['dashboard', 'receive', 'waiting', 'treasury', 'suppliers', 'accounts', 'archive', 'admin'];

  // شعار U مبسّط بألوان United Gold
  const LOGO = `<svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 5c3 0 5 2 5 5v8c0 3 2 5 5 5s5-2 5-5V8c0-2 1-4 4-4" fill="none" stroke="#f7e400" stroke-width="5" stroke-linecap="round"/><path d="M16 27c4 0 8-2 10-5" fill="none" stroke="#e8604a" stroke-width="2.4" stroke-linecap="round"/></svg>`;

  function loginScreen(msg) {
    const user = h('input', { type: 'text', autocomplete: 'username', dir: 'ltr', 'aria-label': 'اسم المستخدم', placeholder: 'اسم المستخدم' });
    const pass = h('input', { type: 'password', autocomplete: 'current-password', dir: 'ltr', 'aria-label': 'كلمة المرور', placeholder: 'كلمة المرور' });
    const err = h('div', { class: 'err' + (msg ? '' : ' hidden'), role: 'alert' }, msg || '');
    const go = async (e) => {
      e.preventDefault(); err.classList.add('hidden');
      try { await App.api('POST', '/login', { username: user.value, password: pass.value }); await start(); }
      catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    };
    App.clear(root).append(h('div', { class: 'login-wrap' }, h('form', { class: 'login-card', onsubmit: go },
      h('div', { class: 'logo', html: LOGO.replace('width="26" height="26"', 'width="40" height="40"') }),
      h('h1', null, 'UNITED GOLD'), h('p', { class: 'muted' }, 'نظام العينات والخزنة — تسجيل الدخول'),
      h('label', { class: 'f' }, 'اسم المستخدم'), user, h('div', { style: 'height:12px' }), h('label', { class: 'f' }, 'كلمة المرور'), pass, err,
      h('button', { class: 'btn gold', type: 'submit' }, 'دخول'))));
    user.focus();
  }
  App.onUnauthorized = () => { if (App.me) { App.me = null; loginScreen('انتهت الجلسة، سجّل الدخول مرة أخرى'); } };

  function visiblePages() { return ORDER.filter((k) => !App.pages[k].perm || App.can(App.pages[k].perm)); }

  function shell() {
    const nav = h('nav', { class: 'nav', 'aria-label': 'التنقل الرئيسي' });
    visiblePages().forEach((k, i) => {
      const p = App.pages[k];
      if (k === 'archive') nav.append(h('div', { class: 'sep' }));
      nav.append(h('a', { href: '#/' + k, 'data-page': k }, h('span', { html: icon(p.icon, 20) }), h('span', null, p.title),
        k === 'waiting' ? h('span', { class: 'badge-count hidden', id: 'wait-badge' }, '0') : null));
    });
    const search = h('input', { type: 'search', placeholder: 'بحث برقم العينة…', 'aria-label': 'بحث برقم العينة', inputmode: 'numeric' });
    const sbox = h('div', { class: 'gsearch' }, h('span', { html: icon('search', 16) }), search);
    search.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !search.value.trim()) return;
      const n = parseInt(search.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10);
      if (!n) return App.toast('أدخل رقم عينة صحيحاً', 'error');
      await App.showSample(n, () => App.route()); search.value = '';
    });
    App.clear(root).append(h('div', { class: 'shell' },
      h('aside', { class: 'sidebar' },
        h('div', { class: 'brand' }, h('div', { class: 'logo', html: LOGO }), h('div', null, h('b', { html: 'UNITED <i>GOLD</i>' }), h('small', null, 'نظام العينات والخزنة'))),
        nav,
        h('div', { class: 'me' }, h('b', null, App.me.full_name), h('span', null, App.me.role_ar),
          h('div', { class: 'row' }, h('button', { type: 'button', onclick: changePassword }, 'كلمة المرور'),
            h('button', { type: 'button', onclick: async () => { await App.api('POST', '/logout').catch(() => {}); App.me = null; App.stopTimers(); loginScreen(); } }, 'خروج')))),
      h('div', { class: 'scrim', onclick: () => document.body.classList.remove('nav-open') }),
      h('div', { class: 'main' },
        h('header', { class: 'topbar' },
          h('button', { class: 'menu-btn', type: 'button', 'aria-label': 'القائمة', html: icon('menu', 22), onclick: () => document.body.classList.toggle('nav-open') }),
          h('h1', { id: 'page-title' }), sbox),
        h('main', { class: 'content', id: 'content' }))));
  }

  function changePassword() {
    const cur = h('input', { type: 'password', autocomplete: 'current-password' }), np = h('input', { type: 'password', autocomplete: 'new-password' });
    const mod = App.modal('تغيير كلمة المرور', h('div', null, h('label', { class: 'f' }, 'كلمة المرور الحالية'), cur, h('div', { style: 'height:10px' }),
      h('label', { class: 'f' }, 'كلمة المرور الجديدة (6 أحرف فأكثر)'), np), { footer: [
      App.btn('حفظ', 'ok', async () => { try { await App.api('POST', '/change-password', { current: cur.value, password: np.value }); App.toast('تم تغيير كلمة المرور'); App.me.default_password = false; mod.close(); App.route(); } catch (e) { App.fail(e); } }),
      App.btn('إلغاء', 'ghost', () => mod.close())] });
  }

  App.refreshBadges = async () => {
    try {
      const d = await App.api('GET', '/dashboard');
      const b = document.getElementById('wait-badge');
      if (b) { b.textContent = d.items.waiting; b.classList.toggle('hidden', !d.items.waiting); }
    } catch (_) { /* ignore */ }
  };

  let seq = 0;
  App.route = async function () {
    if (!App.me) return;
    const key = (location.hash.replace(/^#\//, '') || 'dashboard').split('?')[0];
    const page = visiblePages().includes(key) ? App.pages[key] : App.pages.dashboard;
    const pk = visiblePages().includes(key) ? key : 'dashboard';
    const my = ++seq;
    App.stopTimers();
    document.body.classList.remove('nav-open');
    document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === pk));
    document.getElementById('page-title').textContent = page.title;
    document.title = page.title + ' — UNITED GOLD';
    const content = document.getElementById('content');
    if (!content.firstChild) content.append(h('div', { class: 'empty' }, 'جارٍ التحميل…'));
    const holder = h('div');
    try {
      await page.render(holder);
      if (my !== seq) return;
      App.clear(content).append(holder);
    } catch (e) { if (my === seq) { App.clear(content).append(h('div', { class: 'err' }, e.message)); App.fail(e); } }
    App.refreshBadges();
  };
  window.addEventListener('hashchange', () => { document.getElementById('content') && (document.getElementById('content').innerHTML = ''); App.route(); });

  async function start() {
    try {
      const me = await App.api('GET', '/me');
      App.me = { ...me.user, default_password: me.default_password }; App.perms = me.perms;
    } catch (e) { return loginScreen(); }
    shell();
    if (App.me.default_password) setTimeout(() => App.toast('⚠ كلمة المرور الافتراضية قيد الاستخدام — غيّرها من زر «كلمة المرور»', 'info'), 600);
    App.route();
  }
  start();
})();
