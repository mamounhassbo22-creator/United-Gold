'use strict';
const crypto = require('node:crypto');

const ROLES = {
  admin: 'مدير النظام',
  receiver: 'موظف استلام',
  reviewer: 'مراجع',
  accountant: 'محاسب',
  viewer: 'مشاهدة فقط',
};

// الصلاحيات: من يستطيع تنفيذ ماذا
const PERMS = {
  receive: ['admin', 'receiver'],          // إضافة/تعديل عينة منتظرة
  review: ['admin', 'reviewer'],           // موافقة / رفض
  finance: ['admin', 'accountant'],        // الموردين + الحسابات + تفاصيل الحريق
  admin: ['admin'],                        // المستخدمون + تعديل المعتمد + الحذف
};
const can = (user, perm) => !!user && PERMS[perm].includes(user.role);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}
function verifyPassword(password, hash, salt) {
  const h = crypto.scryptSync(password, salt, 64);
  const b = Buffer.from(hash, 'hex');
  return b.length === h.length && crypto.timingSafeEqual(h, b);
}

const SESSION_MS = 12 * 60 * 60 * 1000;

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.run('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', token, userId, Date.now() + SESSION_MS);
  db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  return token;
}
function userFromToken(db, token) {
  if (!token) return null;
  const r = db.get(
    `SELECT u.id,u.username,u.full_name,u.role,u.active,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?`,
    token);
  if (!r || !r.active || r.expires_at < Date.now()) return null;
  return { id: r.id, username: r.username, full_name: r.full_name, role: r.role };
}
function destroySession(db, token) { if (token) db.run('DELETE FROM sessions WHERE token=?', token); }

function parseCookies(header) {
  const out = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// حماية بسيطة ضد تخمين كلمة المرور
const fails = new Map();
function loginThrottled(key) {
  const f = fails.get(key);
  return !!f && f.count >= 8 && Date.now() - f.first < 5 * 60 * 1000;
}
function loginFailed(key) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > 5 * 60 * 1000) fails.set(key, { count: 1, first: Date.now() });
  else f.count++;
}
function loginOk(key) { fails.delete(key); }

/** ينشئ مدير النظام الأول إن لم يوجد أي مستخدم. */
function ensureAdmin(db) {
  const n = db.get('SELECT COUNT(*) c FROM users').c;
  if (n > 0) return null;
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const { hash, salt } = hashPassword(password);
  db.run('INSERT INTO users(username,full_name,role,pass_hash,salt,created_at) VALUES(?,?,?,?,?,?)',
    'admin', 'مدير النظام', 'admin', hash, salt, new Date().toISOString());
  return { username: 'admin', password, isDefault: !process.env.ADMIN_PASSWORD };
}

module.exports = {
  ROLES, PERMS, can, hashPassword, verifyPassword, createSession, userFromToken, destroySession,
  parseCookies, loginThrottled, loginFailed, loginOk, ensureAdmin,
};
