'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','receiver','reviewer','accountant','viewer')),
    pass_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  -- رقم العينة = id (AUTOINCREMENT لا يعيد استخدام الأرقام أبداً)
  CREATE TABLE IF NOT EXISTS samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','approved','rejected')),
    notes TEXT,
    received_at TEXT NOT NULL,
    received_by INTEGER REFERENCES users(id),
    decided_at TEXT,
    decided_by INTEGER REFERENCES users(id),
    reject_reason TEXT
  );
  CREATE TABLE IF NOT EXISTS sample_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sample_id INTEGER NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    weight REAL NOT NULL CHECK (weight >= 0),
    sample_weight REAL NOT NULL DEFAULT 0 CHECK (sample_weight >= 0),
    caliber REAL NOT NULL CHECK (caliber >= 0)
  );
  CREATE INDEX IF NOT EXISTS idx_items_sample ON sample_items(sample_id);
  CREATE INDEX IF NOT EXISTS idx_samples_status ON samples(status);

  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS supplier_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    check_amount REAL NOT NULL DEFAULT 0,
    price REAL NOT NULL DEFAULT 0,
    received REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_srows_supplier ON supplier_rows(supplier_id);

  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

  -- الأرشيف: كل «يوم/فترة» مغلقة تُحفظ كاملة (ملف Excel + لقطة JSON) قبل تفريغ البيانات الحالية
  CREATE TABLE IF NOT EXISTS periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    closed_at TEXT NOT NULL,
    closed_by INTEGER REFERENCES users(id),
    summary TEXT NOT NULL,
    xlsx BLOB NOT NULL,
    snapshot TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    user_id INTEGER,
    username TEXT,
    action TEXT NOT NULL,
    entity TEXT,
    entity_id TEXT,
    details TEXT
  );
  `);

  // ترحيل: عمود سعر العينة (للقواعد المُنشأة قبل هذا التعديل)
  if (!db.prepare('PRAGMA table_info(samples)').all().some((c) => c.name === 'price')) db.exec('ALTER TABLE samples ADD COLUMN price REAL');
  db.exec(`DELETE FROM settings WHERE key = 'sup_avg_sale'`);   // «متوسط البيع» حُذف من الموردين

  const api = {
    raw: db,
    get: (sql, ...p) => db.prepare(sql).get(...p),
    all: (sql, ...p) => db.prepare(sql).all(...p),
    run: (sql, ...p) => db.prepare(sql).run(...p),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
        throw e;
      }
    },
    getSetting(key, def = null) {
      const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return r ? r.value : def;
    },
    setSetting(key, value) {
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(key, value === null || value === undefined ? null : String(value));
    },
    audit(user, action, entity, entityId, details) {
      db.prepare('INSERT INTO audit_log(ts,user_id,username,action,entity,entity_id,details) VALUES(?,?,?,?,?,?,?)')
        .run(new Date().toISOString(), user ? user.id : null, user ? user.username : null, action, entity || null,
          entityId === undefined || entityId === null ? null : String(entityId), details ? String(details) : null);
    },
    close: () => db.close(),
  };
  return api;
}

module.exports = { openDb };
