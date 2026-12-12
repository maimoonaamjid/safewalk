'use strict';
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { openDb } = require('./db');

// Tiny .env loader (no extra package): lines like KEY=value
(function loadEnv() {
  try {
    const text = require('fs').readFileSync(path.join(__dirname, '.env'), 'utf8');
    text.split(/\r?\n/).forEach(line => {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  } catch (_) { /* no .env file: use defaults */ }
})();

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const TOKEN_DAYS = 7;

const TRIGGERS = ['SOS', 'Shake', 'Check-in', 'Test', 'Voice', 'Battery', 'Journey'];
const CATEGORIES = ['Harassment', 'Poor lighting', 'Suspicious activity', 'Unsafe road', 'Other'];
const HANDLED = ['open', 'acknowledged', 'resolved'];
const PHONE_RE = /^\+?[0-9]{7,15}$/;

// ---------- small helpers ----------
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });
const isEmail = s => typeof s === 'string' && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const clean = (s, max) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const cleanPhone = s => String(s == null ? '' : s).replace(/[\s\-()]/g, '');
const toNum = v => (v === null || v === undefined || v === '' ? null : Number(v));
const validLat = n => Number.isFinite(n) && n >= -90 && n <= 90;
const validLng = n => Number.isFinite(n) && n >= -180 && n <= 180;
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, created_at: u.created_at });

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = d => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const PLACE_TYPES = ['hospital', 'police', 'fire', 'pharmacy', 'other'];
const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const OVERPASS_TAGS = {
  hospital: [['amenity', 'hospital'], ['amenity', 'clinic']],
  police: [['amenity', 'police']],
  fire: [['amenity', 'fire_station']],
  pharmacy: [['amenity', 'pharmacy']],
};
const TYPE_LABEL = { hospital: 'Hospital', police: 'Police station', fire: 'Fire station', pharmacy: 'Pharmacy', other: 'Place' };
const OVERPASS_URL = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';

// opts.fetchImpl lets the tests replace the internet call to OpenStreetMap.
function createApp(dbFile, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const db = openDb(dbFile);
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const api = express.Router();
  const adminApi = express.Router();

  // ---------- auth middleware ----------
  const auth = (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return fail(res, 'Login required', 401);
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); } catch (_) { return fail(res, 'Invalid or expired token', 401); }
    const u = db.prepare('SELECT id,name,email,phone,role,is_blocked,created_at FROM users WHERE id = ?').get(payload.id);
    if (!u) return fail(res, 'Account no longer exists', 401);
    if (u.is_blocked) return fail(res, 'This account is blocked', 403);
    req.user = u;
    next();
  };
  const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : fail(res, 'Admin access only', 403));
  const tokenFor = u => jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: `${TOKEN_DAYS}d` });

  // simple brute-force protection: 5 wrong passwords => 5 minute lock per email
  const failures = new Map();
  const LOCK_MS = 5 * 60 * 1000;

  // ---------- health ----------
  api.get('/health', (req, res) => res.json({ ok: true, name: 'SafeWalk API', time: new Date().toISOString() }));

  // ---------- auth ----------
  api.post('/auth/register', (req, res) => {
    const name = clean(req.body.name, 60);
    const email = clean(req.body.email, 120).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const phone = cleanPhone(req.body.phone);
    if (name.length < 2) return fail(res, 'Name must be at least 2 characters');
    if (!isEmail(email)) return fail(res, 'Enter a valid email address');
    if (password.length < 6 || password.length > 72) return fail(res, 'Password must be 6 to 72 characters');
    if (phone && !PHONE_RE.test(phone)) return fail(res, 'Enter a valid phone number');
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return fail(res, 'This email is already registered', 409);
    const info = db.prepare('INSERT INTO users(name,email,phone,password_hash) VALUES(?,?,?,?)')
      .run(name, email, phone || null, bcrypt.hashSync(password, 10));
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ token: tokenFor(u), user: publicUser(u) });
  });

  api.post('/auth/login', (req, res) => {
    const email = clean(req.body.email, 120).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const f = failures.get(email);
    if (f && f.count >= 5 && Date.now() < f.until) return fail(res, 'Too many failed attempts. Try again in a few minutes.', 429);
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!u || !bcrypt.compareSync(password, u.password_hash)) {
      const cur = f && Date.now() < f.until ? f : { count: 0 };
      failures.set(email, { count: cur.count + 1, until: Date.now() + LOCK_MS });
      return fail(res, 'Wrong email or password', 401);
    }
    if (u.is_blocked) return fail(res, 'This account is blocked', 403);
    failures.delete(email);
    res.json({ token: tokenFor(u), user: publicUser(u) });
  });

  api.get('/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  api.put('/auth/me', auth, (req, res) => {
    const name = clean(req.body.name, 60);
    const phone = cleanPhone(req.body.phone);
    if (name.length < 2) return fail(res, 'Name must be at least 2 characters');
    if (phone && !PHONE_RE.test(phone)) return fail(res, 'Enter a valid phone number');
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone || null, req.user.id);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  });

  api.put('/auth/password', auth, (req, res) => {
    const oldPassword = typeof req.body.oldPassword === 'string' ? req.body.oldPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!bcrypt.compareSync(oldPassword, row.password_hash)) return fail(res, 'Current password is wrong', 400);
    if (newPassword.length < 6 || newPassword.length > 72) return fail(res, 'New password must be 6 to 72 characters');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), req.user.id);
    res.json({ ok: true });
  });

  // ---------- contacts ----------
  const parseContact = body => {
    const name = clean(body.name, 60);
    const phone = cleanPhone(body.phone);
    const priority = Number(body.priority) === 1 ? 1 : 0;
    if (!name) return { error: 'Contact name is required' };
    if (!PHONE_RE.test(phone)) return { error: 'Enter a valid phone number' };
    return { name, phone, priority };
  };
  const listContacts = uid => db.prepare('SELECT id,name,phone,priority FROM contacts WHERE user_id = ? ORDER BY priority DESC, name COLLATE NOCASE').all(uid);

  api.get('/contacts', auth, (req, res) => res.json({ contacts: listContacts(req.user.id) }));

  // Replace the whole list (used by the mobile app to sync from the phone).
  api.put('/contacts/sync', auth, (req, res) => {
    const list = Array.isArray(req.body.contacts) ? req.body.contacts : null;
    if (!list) return fail(res, 'contacts must be a list');
    if (list.length > 50) return fail(res, 'At most 50 contacts are allowed');
    const parsed = [];
    for (const c of list) {
      const p = parseContact(c || {});
      if (p.error) return fail(res, p.error);
      parsed.push(p);
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM contacts WHERE user_id = ?').run(req.user.id);
      const ins = db.prepare('INSERT INTO contacts(user_id,name,phone,priority) VALUES(?,?,?,?)');
      parsed.forEach(p => ins.run(req.user.id, p.name, p.phone, p.priority));
    });
    tx();
    res.json({ contacts: listContacts(req.user.id) });
  });

  api.post('/contacts', auth, (req, res) => {
    const p = parseContact(req.body);
    if (p.error) return fail(res, p.error);
    if (db.prepare('SELECT COUNT(*) c FROM contacts WHERE user_id = ?').get(req.user.id).c >= 50) return fail(res, 'At most 50 contacts are allowed');
    const info = db.prepare('INSERT INTO contacts(user_id,name,phone,priority) VALUES(?,?,?,?)').run(req.user.id, p.name, p.phone, p.priority);
    res.status(201).json({ contact: { id: info.lastInsertRowid, ...p } });
  });

  api.put('/contacts/:id', auth, (req, res) => {
    const p = parseContact(req.body);
    if (p.error) return fail(res, p.error);
    const info = db.prepare('UPDATE contacts SET name=?, phone=?, priority=? WHERE id=? AND user_id=?').run(p.name, p.phone, p.priority, req.params.id, req.user.id);
    if (!info.changes) return fail(res, 'Contact not found', 404);
    res.json({ contact: { id: Number(req.params.id), ...p } });
  });

  api.delete('/contacts/:id', auth, (req, res) => {
    const info = db.prepare('DELETE FROM contacts WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
    if (!info.changes) return fail(res, 'Contact not found', 404);
    res.json({ ok: true });
  });

  // ---------- alerts ----------
  api.post('/alerts', auth, (req, res) => {
    const trigger = clean(req.body.trigger_type, 20);
    const status = clean(req.body.status, 20);
    const lat = toNum(req.body.latitude), lng = toNum(req.body.longitude);
    const clientTime = clean(req.body.client_time, 40) || null;
    if (!TRIGGERS.includes(trigger)) return fail(res, `trigger_type must be one of: ${TRIGGERS.join(', ')}`);
    if (!['sent', 'cancelled'].includes(status)) return fail(res, "status must be 'sent' or 'cancelled'");
    if ((lat === null) !== (lng === null)) return fail(res, 'Send both latitude and longitude, or neither');
    if (lat !== null && (!validLat(lat) || !validLng(lng))) return fail(res, 'Invalid coordinates');
    const info = db.prepare('INSERT INTO alerts(user_id,trigger_type,status,latitude,longitude,client_time) VALUES(?,?,?,?,?,?)')
      .run(req.user.id, trigger, status, lat, lng, clientTime);
    res.status(201).json({ alert: db.prepare('SELECT * FROM alerts WHERE id = ?').get(info.lastInsertRowid) });
  });

  api.get('/alerts', auth, (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const alerts = db.prepare('SELECT id,trigger_type,status,latitude,longitude,client_time,created_at,handled_status,admin_note FROM alerts WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(req.user.id, limit);
    const s = db.prepare("SELECT COUNT(*) total, SUM(status='sent') sent, SUM(status='cancelled') cancelled FROM alerts WHERE user_id = ?").get(req.user.id);
    res.json({ alerts, summary: { total: s.total, sent: s.sent || 0, cancelled: s.cancelled || 0 } });
  });

  // ---------- community reports ----------
  api.post('/reports', auth, (req, res) => {
    const category = clean(req.body.category, 40);
    const description = clean(req.body.description, 500);
    const lat = toNum(req.body.latitude), lng = toNum(req.body.longitude);
    if (!CATEGORIES.includes(category)) return fail(res, `category must be one of: ${CATEGORIES.join(', ')}`);
    if (description.length < 5) return fail(res, 'Description must be at least 5 characters');
    if (!validLat(lat) || !validLng(lng)) return fail(res, 'A valid location is required');
    const info = db.prepare('INSERT INTO reports(user_id,category,description,latitude,longitude) VALUES(?,?,?,?,?)').run(req.user.id, category, description, lat, lng);
    res.status(201).json({ report: db.prepare('SELECT id,category,description,latitude,longitude,status,created_at FROM reports WHERE id = ?').get(info.lastInsertRowid) });
  });

  api.get('/reports/categories', (req, res) => res.json({ categories: CATEGORIES }));

  api.get('/reports/nearby', auth, (req, res) => {
    const lat = toNum(req.query.lat), lng = toNum(req.query.lng);
    if (!validLat(lat) || !validLng(lng)) return fail(res, 'lat and lng are required');
    const radius = Math.min(Math.max(Number(req.query.radius_km) || 5, 1), 50);
    const rows = db.prepare("SELECT id,category,description,latitude,longitude,created_at FROM reports WHERE status = 'approved'").all();
    const reports = rows
      .map(r => ({ ...r, distance_km: Math.round(haversineKm(lat, lng, r.latitude, r.longitude) * 100) / 100 }))
      .filter(r => r.distance_km <= radius)
      .sort((a, b) => a.distance_km - b.distance_km)
      .slice(0, 100);
    res.json({ reports, radius_km: radius });
  });

  api.get(['/reports', '/reports/mine'], auth, (req, res) => {
    res.json({ reports: db.prepare('SELECT id,category,description,latitude,longitude,status,created_at FROM reports WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id) });
  });

  api.delete('/reports/:id', auth, (req, res) => {
    const info = db.prepare('DELETE FROM reports WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    if (!info.changes) return fail(res, 'Report not found', 404);
    res.json({ ok: true });
  });


  // ---------- live location tracking + journey monitoring ----------
  // A session has a secret link token. Anyone who has the link can watch the
  // location (no login), but only while the owner keeps sharing.
  const SESSION_SQL = `SELECT t.*, u.name AS user_name,
      (datetime('now') > t.expires_at) AS expired,
      (t.eta IS NOT NULL AND datetime('now') > t.eta) AS past_eta
    FROM tracking_sessions t JOIN users u ON u.id = t.user_id`;
  const sessionStatus = s => {
    if (s.status === 'arrived') return 'arrived';
    if (s.status === 'stopped') return 'stopped';
    if (s.expired) return 'expired';
    if (s.past_eta) return 'overdue';
    return 'active';
  };
  const sessionJson = s => ({
    token: s.token, status: sessionStatus(s), destination: s.destination, eta: s.eta,
    started_at: s.started_at, expires_at: s.expires_at, last_update: s.last_update,
    last_latitude: s.last_lat, last_longitude: s.last_lng, last_battery: s.last_battery,
  });
  const addMinutes = n => db.prepare("SELECT datetime('now', ?) d").get(`+${Math.round(n)} minutes`).d;

  api.post(['/tracking/start', '/tracking'], auth, (req, res) => {
    const destination = clean(req.body.destination, 100) || null;
    const etaMin = toNum(req.body.eta_minutes);
    const shareMin = toNum(req.body.share_minutes) ?? 120;
    if (etaMin !== null && !(etaMin >= 1 && etaMin <= 1440)) return fail(res, 'eta_minutes must be between 1 and 1440');
    if (!(shareMin >= 5 && shareMin <= 1440)) return fail(res, 'share_minutes must be between 5 and 1440');
    // a journey stays visible for an hour after its expected arrival time
    const keepMin = Math.max(shareMin, etaMin !== null ? etaMin + 60 : 0);
    db.prepare("UPDATE tracking_sessions SET status = 'stopped' WHERE user_id = ? AND status = 'active'").run(req.user.id);
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO tracking_sessions(token,user_id,destination,eta,expires_at) VALUES(?,?,?,?,?)')
      .run(token, req.user.id, destination, etaMin === null ? null : addMinutes(etaMin), addMinutes(keepMin));
    const s = db.prepare(`${SESSION_SQL} WHERE t.token = ?`).get(token);
    res.status(201).json({ session: sessionJson(s) });
  });

  api.get(['/tracking/mine', '/tracking'], auth, (req, res) => {
    const s = db.prepare(`${SESSION_SQL} WHERE t.user_id = ? AND t.status = 'active' ORDER BY t.id DESC LIMIT 1`).get(req.user.id);
    res.json({ session: s && !s.expired ? sessionJson(s) : null });
  });

  api.post('/tracking/:token/location', auth, (req, res) => {
    const s = db.prepare(`${SESSION_SQL} WHERE t.token = ? AND t.user_id = ?`).get(req.params.token, req.user.id);
    if (!s) return fail(res, 'Sharing session not found', 404);
    if (['stopped', 'arrived', 'expired'].includes(sessionStatus(s))) return fail(res, 'This sharing session has ended', 410);
    const lat = toNum(req.body.latitude), lng = toNum(req.body.longitude), battery = toNum(req.body.battery);
    if (!validLat(lat) || !validLng(lng)) return fail(res, 'Invalid coordinates');
    if (battery !== null && !(Number.isInteger(battery) && battery >= 0 && battery <= 100)) return fail(res, 'battery must be 0 to 100');
    db.prepare("UPDATE tracking_sessions SET last_lat = ?, last_lng = ?, last_battery = ?, last_update = datetime('now') WHERE id = ?").run(lat, lng, battery, s.id);
    db.prepare('INSERT INTO tracking_points(session_id,latitude,longitude) VALUES(?,?,?)').run(s.id, lat, lng);
    db.prepare('DELETE FROM tracking_points WHERE session_id = ? AND id NOT IN (SELECT id FROM tracking_points WHERE session_id = ? ORDER BY id DESC LIMIT 300)').run(s.id, s.id);
    res.json({ ok: true, status: sessionStatus(s) });
  });

  const endSession = status => (req, res) => {
    const info = db.prepare('UPDATE tracking_sessions SET status = ? WHERE token = ? AND user_id = ?').run(status, req.params.token, req.user.id);
    if (!info.changes) return fail(res, 'Sharing session not found', 404);
    res.json({ ok: true, status });
  };
  api.post('/tracking/:token/arrived', auth, endSession('arrived'));
  api.post('/tracking/:token/stop', auth, endSession('stopped'));

  // Public page data for the people who received the link. No email or phone is shown.
  api.get('/tracking/public/:token', (req, res) => {
    const s = db.prepare(`${SESSION_SQL} WHERE t.token = ?`).get(req.params.token);
    if (!s) return fail(res, 'This link is not valid', 404);
    const trail = db.prepare('SELECT latitude, longitude, created_at FROM tracking_points WHERE session_id = ? ORDER BY id DESC LIMIT 60').all(s.id).reverse();
    const m = db.prepare('SELECT * FROM medical_profiles WHERE user_id = ? AND share_in_alerts = 1').get(s.user_id);
    res.json({
      name: s.user_name, status: sessionStatus(s), destination: s.destination, eta: s.eta,
      started_at: s.started_at, expires_at: s.expires_at,
      server_time: db.prepare("SELECT datetime('now') d").get().d,
      last: s.last_lat === null ? null : { latitude: s.last_lat, longitude: s.last_lng, battery: s.last_battery, time: s.last_update },
      trail,
      medical: m ? { blood_group: m.blood_group, allergies: m.allergies, conditions: m.conditions, medications: m.medications,
        emergency_note: m.emergency_note, doctor_name: m.doctor_name, doctor_phone: m.doctor_phone } : null,
    });
  });

  // ---------- emergency medical profile ----------
  const medicalRow = uid => db.prepare('SELECT * FROM medical_profiles WHERE user_id = ?').get(uid);
  const medicalJson = r => ({
    blood_group: r ? r.blood_group : '', allergies: r ? r.allergies : '', conditions: r ? r.conditions : '',
    medications: r ? r.medications : '', emergency_note: r ? r.emergency_note : '',
    doctor_name: r ? r.doctor_name : '', doctor_phone: r ? r.doctor_phone : '', share_in_alerts: r ? r.share_in_alerts : 0,
  });
  api.get('/medical', auth, (req, res) => res.json({ medical: medicalJson(medicalRow(req.user.id)) }));
  const saveMedical = (req, res) => {
    const b = req.body || {};
    const blood = clean(b.blood_group, 4);
    const doctorPhone = cleanPhone(b.doctor_phone);
    if (!BLOOD_GROUPS.includes(blood)) return fail(res, 'Invalid blood group');
    if (doctorPhone && !PHONE_RE.test(doctorPhone)) return fail(res, 'Enter a valid doctor phone number');
    const row = {
      blood_group: blood, allergies: clean(b.allergies, 300), conditions: clean(b.conditions, 300), medications: clean(b.medications, 300),
      emergency_note: clean(b.emergency_note, 300), doctor_name: clean(b.doctor_name, 60), doctor_phone: doctorPhone,
      share_in_alerts: b.share_in_alerts ? 1 : 0,
    };
    db.prepare(`INSERT INTO medical_profiles(user_id,blood_group,allergies,conditions,medications,emergency_note,doctor_name,doctor_phone,share_in_alerts,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET blood_group=excluded.blood_group, allergies=excluded.allergies, conditions=excluded.conditions,
        medications=excluded.medications, emergency_note=excluded.emergency_note, doctor_name=excluded.doctor_name,
        doctor_phone=excluded.doctor_phone, share_in_alerts=excluded.share_in_alerts, updated_at=excluded.updated_at`)
      .run(req.user.id, row.blood_group, row.allergies, row.conditions, row.medications, row.emergency_note, row.doctor_name, row.doctor_phone, row.share_in_alerts);
    res.json({ medical: medicalJson(medicalRow(req.user.id)) });
  };
  api.put('/medical', auth, saveMedical);
  api.post('/medical', auth, saveMedical);

  // ---------- nearby emergency services ----------
  // Real places come from OpenStreetMap (Overpass API, cached for 10 minutes).
  // Places added by the admin are always included, so the feature still works
  // when the online service is unreachable.
  const placeCache = new Map();
  async function overpass(type, lat, lng, radiusM) {
    const tags = OVERPASS_TAGS[type];
    if (!tags) return [];
    const key = `${type}:${lat.toFixed(2)}:${lng.toFixed(2)}:${radiusM}`;
    const hit = placeCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.items;
    const parts = tags.map(([k, v]) => `nwr["${k}"="${v}"](around:${radiusM},${lat},${lng});`).join('');
    const query = `[out:json][timeout:15];(${parts});out center tags 40;`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetchImpl(OVERPASS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'SafeWalk-student-project' },
        body: 'data=' + encodeURIComponent(query),
        signal: ctrl.signal,
      });
      if (!r.ok) throw new Error('Overpass answered ' + r.status);
      const data = await r.json();
      const items = (data.elements || []).map(e => {
        const la = e.lat !== undefined ? e.lat : e.center && e.center.lat;
        const lo = e.lon !== undefined ? e.lon : e.center && e.center.lon;
        if (la === undefined || lo === undefined) return null;
        const t = e.tags || {};
        return {
          source: 'osm', type, name: t.name || t['name:en'] || TYPE_LABEL[type],
          phone: t.phone || t['contact:phone'] || null,
          address: [t['addr:housenumber'], t['addr:street'], t['addr:city']].filter(Boolean).join(' ') || null,
          latitude: la, longitude: lo,
        };
      }).filter(Boolean);
      placeCache.set(key, { at: Date.now(), items });
      return items;
    } finally { clearTimeout(timer); }
  }

  api.get('/places/nearby', async (req, res, next) => {
    try {
      const lat = toNum(req.query.lat), lng = toNum(req.query.lng);
      const type = clean(req.query.type, 20) || 'hospital';
      if (!validLat(lat) || !validLng(lng)) return fail(res, 'lat and lng are required');
      if (!PLACE_TYPES.includes(type)) return fail(res, `type must be one of: ${PLACE_TYPES.join(', ')}`);
      const radius = Math.min(Math.max(Number(req.query.radius_km) || 5, 1), 25);
      const own = db.prepare('SELECT id,type,name,phone,address,latitude,longitude FROM places WHERE type = ?').all(type).map(p => ({ source: 'admin', ...p }));
      let online = [], warning = null;
      try { online = await overpass(type, lat, lng, Math.round(radius * 1000)); }
      catch (_) { warning = 'Online map data is not available right now. Showing places saved by the admin.'; }
      const places = [...own, ...online]
        .map(p => ({ ...p, distance_km: Math.round(haversineKm(lat, lng, p.latitude, p.longitude) * 100) / 100 }))
        .filter(p => p.distance_km <= radius)
        .sort((a, b) => a.distance_km - b.distance_km)
        .slice(0, 40);
      res.json({ places, radius_km: radius, warning });
    } catch (err) { next(err); }
  });

  // ---------- public content ----------
  api.get('/tips', (req, res) => res.json({ tips: db.prepare('SELECT id,title,body,category FROM tips ORDER BY id').all() }));
  api.get('/helplines', (req, res) => res.json({ helplines: db.prepare('SELECT id,name,number,description FROM helplines ORDER BY id').all() }));

  // ================= ADMIN =================
  adminApi.use(auth, adminOnly);

  adminApi.get('/stats', (req, res) => {
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const totalAlerts = one('SELECT COUNT(*) c FROM alerts').c;
    const cancelled = one("SELECT COUNT(*) c FROM alerts WHERE status = 'cancelled'").c;
    const perDay = [];
    for (let i = 6; i >= 0; i--) {
      const d = one("SELECT date('now', ?) d", `-${i} days`).d;
      perDay.push({ date: d, count: one('SELECT COUNT(*) c FROM alerts WHERE date(created_at) = ?', d).c });
    }
    res.json({
      users: one("SELECT COUNT(*) c FROM users WHERE role = 'user'").c,
      blocked_users: one('SELECT COUNT(*) c FROM users WHERE is_blocked = 1').c,
      alerts_total: totalAlerts,
      alerts_today: one("SELECT COUNT(*) c FROM alerts WHERE date(created_at) = date('now')").c,
      alerts_open: one("SELECT COUNT(*) c FROM alerts WHERE status = 'sent' AND handled_status = 'open'").c,
      alerts_cancelled: cancelled,
      false_alarm_rate: totalAlerts ? Math.round((cancelled / totalAlerts) * 1000) / 10 : 0,
      reports_pending: one("SELECT COUNT(*) c FROM reports WHERE status = 'pending'").c,
      reports_approved: one("SELECT COUNT(*) c FROM reports WHERE status = 'approved'").c,
      live_sessions: one("SELECT COUNT(*) c FROM tracking_sessions WHERE status = 'active' AND datetime('now') <= expires_at").c,
      journeys_overdue: one("SELECT COUNT(*) c FROM tracking_sessions WHERE status = 'active' AND datetime('now') <= expires_at AND eta IS NOT NULL AND datetime('now') > eta").c,
      alerts_per_day: perDay,
      by_trigger: db.prepare('SELECT trigger_type, COUNT(*) count FROM alerts GROUP BY trigger_type ORDER BY count DESC').all(),
    });
  });

  adminApi.get('/users', (req, res) => {
    const q = `%${clean(req.query.search, 60)}%`;
    const users = db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.role,u.is_blocked,u.created_at,
        (SELECT COUNT(*) FROM alerts a WHERE a.user_id = u.id) AS alert_count,
        (SELECT COUNT(*) FROM contacts c WHERE c.user_id = u.id) AS contact_count
      FROM users u WHERE u.name LIKE ? OR u.email LIKE ? ORDER BY u.id DESC LIMIT 200`).all(q, q);
    res.json({ users });
  });

  adminApi.patch('/users/:id', (req, res) => {
    const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
    if (!target) return fail(res, 'User not found', 404);
    if (target.role === 'admin') return fail(res, 'Admin accounts cannot be blocked', 400);
    db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(req.body.is_blocked ? 1 : 0, target.id);
    res.json({ ok: true, is_blocked: req.body.is_blocked ? 1 : 0 });
  });

  adminApi.delete('/users/:id', (req, res) => {
    const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
    if (!target) return fail(res, 'User not found', 404);
    if (target.role === 'admin') return fail(res, 'Admin accounts cannot be deleted', 400);
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    res.json({ ok: true });
  });

  adminApi.get('/alerts', (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const where = [], params = [];
    if (['sent', 'cancelled'].includes(req.query.status)) { where.push('a.status = ?'); params.push(req.query.status); }
    if (HANDLED.includes(req.query.handled)) { where.push('a.handled_status = ?'); params.push(req.query.handled); }
    const sql = `SELECT a.id,a.trigger_type,a.status,a.latitude,a.longitude,a.client_time,a.created_at,a.handled_status,a.admin_note,
        u.id AS user_id,u.name AS user_name,u.email AS user_email,u.phone AS user_phone
      FROM alerts a JOIN users u ON u.id = a.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY a.id DESC LIMIT ?`;
    res.json({ alerts: db.prepare(sql).all(...params, limit) });
  });

  adminApi.patch('/alerts/:id', (req, res) => {
    const handled = clean(req.body.handled_status, 20);
    if (!HANDLED.includes(handled)) return fail(res, `handled_status must be one of: ${HANDLED.join(', ')}`);
    const note = clean(req.body.admin_note, 300) || null;
    const info = db.prepare('UPDATE alerts SET handled_status = ?, admin_note = ? WHERE id = ?').run(handled, note, req.params.id);
    if (!info.changes) return fail(res, 'Alert not found', 404);
    res.json({ ok: true });
  });

  adminApi.delete('/alerts/:id', (req, res) => {
    const info = db.prepare('DELETE FROM alerts WHERE id = ?').run(req.params.id);
    if (!info.changes) return fail(res, 'Alert not found', 404);
    res.json({ ok: true });
  });

  adminApi.get('/reports', (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const sql = `SELECT r.id,r.category,r.description,r.latitude,r.longitude,r.status,r.created_at,u.name AS user_name,u.email AS user_email
      FROM reports r JOIN users u ON u.id = r.user_id ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.id DESC LIMIT 300`;
    res.json({ reports: status ? db.prepare(sql).all(status) : db.prepare(sql).all() });
  });

  adminApi.patch('/reports/:id', (req, res) => {
    const status = clean(req.body.status, 20);
    if (!['pending', 'approved', 'rejected'].includes(status)) return fail(res, 'status must be pending, approved or rejected');
    const info = db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, req.params.id);
    if (!info.changes) return fail(res, 'Report not found', 404);
    res.json({ ok: true });
  });

  adminApi.delete('/reports/:id', (req, res) => {
    const info = db.prepare('DELETE FROM reports WHERE id = ?').run(req.params.id);
    if (!info.changes) return fail(res, 'Report not found', 404);
    res.json({ ok: true });
  });

  // tips + helplines CRUD
  adminApi.post('/tips', (req, res) => {
    const title = clean(req.body.title, 80), body = clean(req.body.body, 500), category = clean(req.body.category, 30) || 'General';
    if (!title || !body) return fail(res, 'Title and text are required');
    const info = db.prepare('INSERT INTO tips(title,body,category) VALUES(?,?,?)').run(title, body, category);
    res.status(201).json({ tip: { id: info.lastInsertRowid, title, body, category } });
  });
  adminApi.put('/tips/:id', (req, res) => {
    const title = clean(req.body.title, 80), body = clean(req.body.body, 500), category = clean(req.body.category, 30) || 'General';
    if (!title || !body) return fail(res, 'Title and text are required');
    const info = db.prepare('UPDATE tips SET title=?, body=?, category=? WHERE id=?').run(title, body, category, req.params.id);
    if (!info.changes) return fail(res, 'Tip not found', 404);
    res.json({ tip: { id: Number(req.params.id), title, body, category } });
  });
  adminApi.delete('/tips/:id', (req, res) => {
    const info = db.prepare('DELETE FROM tips WHERE id = ?').run(req.params.id);
    if (!info.changes) return fail(res, 'Tip not found', 404);
    res.json({ ok: true });
  });

  const parseHelpline = b => ({ name: clean(b.name, 60), number: cleanPhone(b.number), description: clean(b.description, 200) });
  adminApi.post('/helplines', (req, res) => {
    const h = parseHelpline(req.body);
    if (!h.name || !/^\+?[0-9]{2,15}$/.test(h.number)) return fail(res, 'Name and a valid number are required');
    const info = db.prepare('INSERT INTO helplines(name,number,description) VALUES(?,?,?)').run(h.name, h.number, h.description);
    res.status(201).json({ helpline: { id: info.lastInsertRowid, ...h } });
  });
  adminApi.put('/helplines/:id', (req, res) => {
    const h = parseHelpline(req.body);
    if (!h.name || !/^\+?[0-9]{2,15}$/.test(h.number)) return fail(res, 'Name and a valid number are required');
    const info = db.prepare('UPDATE helplines SET name=?, number=?, description=? WHERE id=?').run(h.name, h.number, h.description, req.params.id);
    if (!info.changes) return fail(res, 'Helpline not found', 404);
    res.json({ helpline: { id: Number(req.params.id), ...h } });
  });
  adminApi.delete('/helplines/:id', (req, res) => {
    const info = db.prepare('DELETE FROM helplines WHERE id = ?').run(req.params.id);
    if (!info.changes) return fail(res, 'Helpline not found', 404);
    res.json({ ok: true });
  });


  // live sessions overview + places management
  adminApi.get('/tracking', (req, res) => {
    const rows = db.prepare(`${SESSION_SQL} WHERE t.status = 'active' AND datetime('now') <= t.expires_at ORDER BY t.id DESC LIMIT 200`).all();
    res.json({ sessions: rows.map(s => ({ ...sessionJson(s), user_name: s.user_name, token: undefined })) });
  });

  const parsePlace = b => ({
    type: clean(b.type, 20), name: clean(b.name, 80), phone: cleanPhone(b.phone) || null,
    address: clean(b.address, 150) || null, latitude: toNum(b.latitude), longitude: toNum(b.longitude),
  });
  const placeError = p => {
    if (!PLACE_TYPES.includes(p.type)) return `type must be one of: ${PLACE_TYPES.join(', ')}`;
    if (!p.name) return 'Name is required';
    if (p.phone && !/^\+?[0-9]{2,15}$/.test(p.phone)) return 'Enter a valid phone number';
    if (!validLat(p.latitude) || !validLng(p.longitude)) return 'A valid latitude and longitude are required';
    return null;
  };
  adminApi.get('/places', (req, res) => res.json({ places: db.prepare('SELECT id,type,name,phone,address,latitude,longitude FROM places ORDER BY id DESC').all() }));
  adminApi.post('/places', (req, res) => {
    const p = parsePlace(req.body), e = placeError(p);
    if (e) return fail(res, e);
    const info = db.prepare('INSERT INTO places(type,name,phone,address,latitude,longitude) VALUES(?,?,?,?,?,?)').run(p.type, p.name, p.phone, p.address, p.latitude, p.longitude);
    res.status(201).json({ place: { id: info.lastInsertRowid, ...p } });
  });
  adminApi.put('/places/:id', (req, res) => {
    const p = parsePlace(req.body), e = placeError(p);
    if (e) return fail(res, e);
    const info = db.prepare('UPDATE places SET type=?, name=?, phone=?, address=?, latitude=?, longitude=? WHERE id=?').run(p.type, p.name, p.phone, p.address, p.latitude, p.longitude, req.params.id);
    if (!info.changes) return fail(res, 'Place not found', 404);
    res.json({ place: { id: Number(req.params.id), ...p } });
  });
  adminApi.delete('/places/:id', (req, res) => {
    const info = db.prepare('DELETE FROM places WHERE id = ?').run(req.params.id);
    if (!info.changes) return fail(res, 'Place not found', 404);
    res.json({ ok: true });
  });

  api.use('/admin', adminApi);
  app.use('/api', api);
  app.use('/api', (req, res) => fail(res, 'Not found', 404));

  // JSON error handler (bad JSON, unexpected errors)
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err && err.type === 'entity.parse.failed') return fail(res, 'Invalid JSON body', 400);
    console.error(err);
    fail(res, 'Server error', 500);
  });

  return { app, db };
}

module.exports = { createApp };

// ---------- start the server ----------
if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const { app } = createApp(process.env.DB_FILE || path.join(__dirname, 'data.db'));
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SafeWalk server running on port ${PORT}`);
    console.log(`  Website / admin panel : http://localhost:${PORT}`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log(`  Phone should use      : http://${n.address}:${PORT}`);
    }
    if (JWT_SECRET === 'dev-secret-change-me') console.log('  WARNING: set JWT_SECRET in a .env or environment before real use.');
    console.log(`  Admin login           : ${process.env.ADMIN_EMAIL || 'admin@safewalk.local'} / ${process.env.ADMIN_PASSWORD ? '(from ADMIN_PASSWORD)' : 'Admin@123'}`);
  });
}
