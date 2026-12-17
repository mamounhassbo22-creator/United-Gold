'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const auth = require('./auth');
const { createRoutes, HttpError } = require('./api');

const PUBLIC = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};

function createServer(db) {
  const routes = createRoutes(db);

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY, ...headers });
    res.end(body);
  }
  const sendJson = (res, status, obj) =>
    send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > 1024 * 1024) { reject(new HttpError(413, 'حجم الطلب كبير جداً')); req.destroy(); }
        else chunks.push(c);
      });
      req.on('end', () => {
        if (!size) return resolve({});
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new HttpError(400, 'صيغة البيانات غير صالحة')); }
      });
      req.on('error', reject);
    });
  }

  async function handleApi(req, res, url) {
    const method = req.method;
    const r = routes.find((x) => x.method === method && x.re.test(url.pathname));
    if (!r) {
      if (routes.some((x) => x.re.test(url.pathname))) throw new HttpError(405, 'طريقة الطلب غير مسموحة');
      throw new HttpError(404, 'المسار غير موجود');
    }
    // حماية CSRF: الطلبات المُغيِّرة تتطلب هذا الرأس (المتصفح لا يرسله من موقع آخر دون موافقة CORS)
    if (method !== 'GET' && req.headers['x-requested-with'] !== 'uni') throw new HttpError(403, 'طلب غير مسموح');

    const cookies = auth.parseCookies(req.headers.cookie);
    const token = cookies.sid;
    const user = auth.userFromToken(db, token);
    if (r.perm) {
      if (!user) throw new HttpError(401, 'يجب تسجيل الدخول');
      if (r.perm !== 'auth' && !auth.can(user, r.perm)) throw new HttpError(403, 'لا تملك صلاحية تنفيذ هذه العملية');
    }
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setCookie = (t) => res.setHeader('Set-Cookie', `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`);
    res.clearCookie = () => res.setHeader('Set-Cookie', `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);

    const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req);
    const query = Object.fromEntries(url.searchParams);
    const params = { ...(url.pathname.match(r.re).groups || {}) };
    const result = await r.handler({ req, res, user, token, body, query, params, ip: req.socket.remoteAddress || '' });
    if (result && result.__download) {
      return send(res, 200, result.buffer, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="report.xlsx"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
        'Cache-Control': 'no-store',
      });
    }
    sendJson(res, 200, result);
  }

  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
      send(res, 200, data, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    });
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else send(res, 405, 'Method not allowed');
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message });
      console.error('خطأ غير متوقع:', e);
      sendJson(res, 500, { error: 'حدث خطأ غير متوقع في الخادم' });
    }
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const dbFile = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'uni.db');
  const db = openDb(dbFile);
  const created = auth.ensureAdmin(db);
  createServer(db).listen(port, host, () => {
    console.log(`\n✔ النظام يعمل:  http://localhost:${port}`);
    console.log(`  قاعدة البيانات: ${dbFile}`);
    if (created) {
      console.log(`  أُنشئ مدير النظام:  المستخدم: ${created.username}   كلمة المرور: ${created.password}`);
      if (created.isDefault) console.log('  ⚠ كلمة المرور افتراضية — غيّرها بعد أول دخول (أو شغّل بـ ADMIN_PASSWORD=...)');
    }
  });
  const shutdown = () => { try { db.close(); } catch (_) { /* ignore */ } process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
