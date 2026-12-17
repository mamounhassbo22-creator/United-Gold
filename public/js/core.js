/* core.js — أدوات مشتركة: الاتصال بالخادم، بناء العناصر، الإشعارات، النوافذ، التنسيق */
(function () {
  'use strict';
  const App = (window.App = { pages: {}, me: null, perms: {}, timers: [], ctx: {} });

  /* ---------- الأيقونات ---------- */
  const P = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    vault: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5v-1M12 16.5v-1M8.5 12h-1M16.5 12h1"/>',
    truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h5l3 3v4h-8"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h2M14 11h2M8 15h2M14 15h2M8 19h2M14 19h2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.2.6 3.5 2.6 3.5 5.5"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    save: '<path d="M5 3h11l4 4v14H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    download: '<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    scale: '<path d="M12 3v18M5 21h14M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
    flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.3 21h11.4a2 2 0 0 0 1.8-2.5L14 9V3"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4M20 20v-4h-4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  };
  const icon = (name, size = 20) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  App.icon = icon;

  /* ---------- بناء العناصر بأمان (بدون innerHTML للنصوص) ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  App.h = h;
  App.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  App.btn = (label, cls, onclick, ic, attrs) =>
    h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick, ...(attrs || {}) }, ic ? h('span', { html: icon(ic, 18) }) : null, label ? h('span', null, label) : null);

  /* ---------- التنسيق ---------- */
  const fmt = (n, d = 2) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '—'
    : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const dtf = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
  const fmtDate = (iso) => (iso ? dtf.format(new Date(iso)) : '—');
  App.fmt = fmt; App.fmtDate = fmtDate;
  App.numEl = (v, d = 2) => h('span', { class: 'num' }, fmt(v, d));
  App.badge = (status, text) => h('span', { class: 'badge ' + status }, text);
  const STATUS_AR = { waiting: 'منتظرة', approved: 'معتمدة', rejected: 'مرفوضة' };
  App.statusBadge = (s) => App.badge(s, STATUS_AR[s] || s);

  /* ---------- الاتصال بالخادم ---------- */
  async function api(method, path, body) {
    let res;
    try {
      res = await fetch('/api' + path, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'uni' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      const err = new Error('تعذر الاتصال بالخادم. تحقق من الاتصال وحاول مرة أخرى');
      err.network = true; throw err;
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* غير JSON */ }
    if (!res.ok) {
      if (res.status === 401 && path !== '/login' && App.onUnauthorized) App.onUnauthorized();
      const err = new Error(data.error || 'حدث خطأ غير متوقع');
      err.status = res.status; throw err;
    }
    return data;
  }
  App.api = api;

  /* ---------- الإشعارات ---------- */
  App.toast = (msg, type = 'ok') => {
    const t = h('div', { class: 'toast ' + (type === 'ok' ? '' : type), role: 'status' },
      h('span', { html: icon(type === 'error' ? 'x' : 'check', 18) }), h('span', null, msg));
    document.getElementById('toasts').append(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, type === 'error' ? 6000 : 3800);
  };
  App.fail = (e) => { if (e && e.status !== 401) App.toast(e.message || String(e), 'error'); };

  /* ---------- النوافذ ---------- */
  App.modal = (title, body, { footer, wide, onClose } = {}) => {
    const back = h('div', { class: 'modal-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    const m = h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('div', { class: 'modal-head' }, h('h2', null, title),
        h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'إغلاق', onclick: close, html: icon('x', 18) })),
      h('div', { class: 'modal-body' }, body),
      footer ? h('div', { class: 'modal-foot' }, footer) : null);
    back.append(m); document.body.append(back);
    const first = m.querySelector('input,textarea,select'); if (first) setTimeout(() => first.focus(), 30);
    return { close, el: m };
  };
  App.confirm = (title, text, okLabel = 'تأكيد', cls = 'bad') => new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const mod = App.modal(title, h('p', { style: 'margin:0' }, text), {
      onClose: () => fin(false),
      footer: [App.btn(okLabel, cls, () => { fin(true); mod.close(); }), App.btn('إلغاء', 'ghost', () => mod.close())],
    });
  });

  /* ---------- أدوات عامة ---------- */
  App.every = (fn, ms) => { const id = setInterval(() => { if (!document.hidden) fn(); }, ms); App.timers.push(id); };
  App.stopTimers = () => { App.timers.forEach(clearInterval); App.timers = []; };
  App.debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  App.can = (p) => !!App.perms[p];

  App.download = (type, status) => App.downloadPath(`/export/${type}${status ? '?status=' + status : ''}`);
  App.downloadPath = async (path) => {
    try {
      const res = await fetch('/api' + path, { credentials: 'same-origin', headers: { 'X-Requested-With': 'uni' } });
      if (!res.ok) throw new Error((await res.json()).error || 'فشل التصدير');
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      const name = m ? decodeURIComponent(m[1]) : 'report.xlsx';
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      App.toast('تم تصدير التقرير إلى Excel', 'ok');
    } catch (e) { App.fail(e); }
  };
  App.exportBtn = (type, status, label = 'تصدير Excel') => App.btn(label, 'ghost', () => App.download(type, status), 'download');

  /* ---------- الحقول الرقمية: فواصل آلاف تلقائية، بدون أسهم، أرقام عربية مقبولة ---------- */
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const cleanNum = (t) => String(t).replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/٫/g, '.').replace(/[,،\s]/g, '');
  function groupStr(raw) {
    let [i, f] = raw.split('.');
    i = i.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return f === undefined ? i : i + '.' + f;
  }
  function attachFormatter(el) {
    el.addEventListener('input', () => {
      const v = el.value, pos = el.selectionStart === null ? v.length : el.selectionStart;
      const digitsBefore = cleanNum(v.slice(0, pos)).replace(/[^\d.]/g, '').length;
      let raw = cleanNum(v).replace(/[^\d.]/g, '');
      const k = raw.indexOf('.');
      if (k >= 0) raw = raw.slice(0, k + 1) + raw.slice(k + 1).replace(/\./g, '');
      const out = groupStr(raw);
      if (out === v) return;
      el.value = out;
      let cnt = 0, i = 0;
      for (; i < out.length && cnt < digitsBefore; i++) if (out[i] !== ',') cnt++;
      try { el.setSelectionRange(i, i); } catch (_) { /* ignore */ }
    });
  }
  App.numInput = (value, attrs = {}) => {
    const handlers = {}, rest = {};
    for (const [k, v] of Object.entries(attrs)) (k.startsWith('on') && typeof v === 'function' ? handlers : rest)[k] = v;
    const init = value === null || value === undefined || value === '' ? '' : groupStr(String(value).replace(/e.*/i, ''));
    const el = h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', autocomplete: 'off', class: 'numf', value: init, ...rest });
    attachFormatter(el);                      // المُنسِّق أولاً ثم بقية المعالجات (الحساب الفوري)
    for (const [k, fn] of Object.entries(handlers)) el.addEventListener(k.slice(2), fn);
    return el;
  };
  App.readNum = (input) => {
    const v = cleanNum(input.value);
    return v === '' ? null : Number(v);
  };
})();
