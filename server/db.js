'use strict';
/* Two SQLite engines are supported, so installation never needs a C++ compiler:
 *  1. better-sqlite3 (optional dependency) if npm could install it
 *  2. the SQLite built into Node.js 22.5+ (node:sqlite) otherwise
 * Both are wrapped to look the same to the rest of the server. */
function connect(file) {
  try {
    if (process.env.SAFEWALK_SQLITE === 'node') throw new Error('forced built-in engine');
    const Database = require('better-sqlite3');
    return new Database(file);
  } catch (_) { /* not installed: use the built-in engine */ }
  let DatabaseSync;
  try {
    ({ DatabaseSync } = require('node:sqlite'));
  } catch (_) {
    throw new Error('No SQLite engine found. Install the newest Node.js LTS (22.5 or newer) from nodejs.org, then run npm install again.');
  }
  const raw = new DatabaseSync(file);
  return {
    exec: sql => raw.exec(sql),
    pragma: text => { raw.exec(`PRAGMA ${text}`); },
    prepare: sql => raw.prepare(sql),
    transaction: fn => (...args) => {
      raw.exec('BEGIN');
      try { const result = fn(...args); raw.exec('COMMIT'); return result; }
      catch (err) { raw.exec('ROLLBACK'); throw err; }
    },
  };
}
const bcrypt = require('bcryptjs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
  is_blocked    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contacts(
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name     TEXT    NOT NULL,
  phone    TEXT    NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS alerts(
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trigger_type   TEXT    NOT NULL,
  status         TEXT    NOT NULL CHECK(status IN ('sent','cancelled')),
  latitude       REAL,
  longitude      REAL,
  client_time    TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  handled_status TEXT    NOT NULL DEFAULT 'open' CHECK(handled_status IN ('open','acknowledged','resolved')),
  admin_note     TEXT
);
CREATE TABLE IF NOT EXISTS reports(
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category    TEXT    NOT NULL,
  description TEXT    NOT NULL,
  latitude    REAL    NOT NULL,
  longitude   REAL    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tips(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT 'General',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS helplines(
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  number      TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tracking_sessions(
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token        TEXT    NOT NULL UNIQUE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  destination  TEXT,
  eta          TEXT,
  status       TEXT    NOT NULL DEFAULT 'active' CHECK(status IN ('active','arrived','stopped')),
  started_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT    NOT NULL,
  last_lat     REAL,
  last_lng     REAL,
  last_battery INTEGER,
  last_update  TEXT
);
CREATE TABLE IF NOT EXISTS tracking_points(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES tracking_sessions(id) ON DELETE CASCADE,
  latitude   REAL NOT NULL,
  longitude  REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS medical_profiles(
  user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  blood_group     TEXT NOT NULL DEFAULT '',
  allergies       TEXT NOT NULL DEFAULT '',
  conditions      TEXT NOT NULL DEFAULT '',
  medications     TEXT NOT NULL DEFAULT '',
  emergency_note  TEXT NOT NULL DEFAULT '',
  doctor_name     TEXT NOT NULL DEFAULT '',
  doctor_phone    TEXT NOT NULL DEFAULT '',
  share_in_alerts INTEGER NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS places(
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  type      TEXT NOT NULL CHECK(type IN ('hospital','police','fire','pharmacy','other')),
  name      TEXT NOT NULL,
  phone     TEXT,
  address   TEXT,
  latitude  REAL NOT NULL,
  longitude REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracking_user ON tracking_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_points_session ON tracking_points(session_id);
CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_alerts_user   ON alerts(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
`;

// Pakistan helplines. Admins can edit these from the web panel.
const DEFAULT_HELPLINES = [
  ['Rescue 1122', '1122', 'Emergency rescue and ambulance service'],
  ['Police', '15', 'Police emergency helpline'],
  ['Edhi Ambulance', '115', 'Edhi Foundation ambulance service'],
  ['Fire Brigade', '16', 'Fire emergencies'],
  ['Motorway Police', '130', 'Help for travellers on motorways'],
];

const DEFAULT_TIPS = [
  ['Share your plans', 'Tell a trusted person where you are going and when you expect to arrive.', 'Planning'],
  ['Choose well-lit routes', 'At night prefer busy, well-lit roads even if they take a little longer.', 'Planning'],
  ['Stay aware', 'Keep your phone within reach and avoid wearing both earphones in unfamiliar places.', 'Awareness'],
  ['Trust your instincts', 'If a place or a person feels wrong, leave and move towards other people. You do not have to explain yourself.', 'Awareness'],
  ['Test your SOS', 'Run a test alert once a week so you know the app works and your contacts know what to expect.', 'App'],
  ['Keep your battery charged', 'Carry a power bank on long trips. A phone with no battery cannot send an alert.', 'App'],
];

function openDb(file) {
  const db = connect(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

function seed(db) {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@safewalk.local').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123';
  const hasAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!hasAdmin) {
    db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?, 'admin')")
      .run('Administrator', adminEmail, bcrypt.hashSync(adminPassword, 10));
  }
  if (db.prepare('SELECT COUNT(*) c FROM helplines').get().c === 0) {
    const ins = db.prepare('INSERT INTO helplines(name,number,description) VALUES(?,?,?)');
    DEFAULT_HELPLINES.forEach(r => ins.run(...r));
  }
  if (db.prepare('SELECT COUNT(*) c FROM tips').get().c === 0) {
    const ins = db.prepare('INSERT INTO tips(title,body,category) VALUES(?,?,?)');
    DEFAULT_TIPS.forEach(r => ins.run(...r));
  }
}

module.exports = { openDb };
