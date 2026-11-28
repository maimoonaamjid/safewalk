'use strict';
// Run with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base;
const { app } = createApp(':memory:');

test.before(async () => {
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json };
}

const user = { name: 'Test User', email: 'test@example.com', password: 'secret1', phone: '03001234567' };
let userToken, adminToken, userId;

test('health check works', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
});

test('register, login and me', async () => {
  let r = await call('POST', '/auth/register', user);
  assert.equal(r.status, 201);
  assert.ok(r.body.token);
  assert.equal(r.body.user.role, 'user');
  assert.equal(r.body.user.password_hash, undefined, 'password hash must never be returned');
  userId = r.body.user.id;

  r = await call('POST', '/auth/register', user);
  assert.equal(r.status, 409, 'duplicate email rejected');

  r = await call('POST', '/auth/login', { email: user.email, password: user.password });
  assert.equal(r.status, 200);
  userToken = r.body.token;

  r = await call('GET', '/auth/me', undefined, userToken);
  assert.equal(r.status, 200);
  assert.equal(r.body.user.email, user.email);

  r = await call('POST', '/auth/login', { email: user.email, password: 'wrong' });
  assert.equal(r.status, 401);
});

test('validation rejects bad input', async () => {
  let r = await call('POST', '/auth/register', { ...user, email: 'x@y.com', password: '123' });
  assert.equal(r.status, 400);
  r = await call('POST', '/auth/register', { ...user, email: 'not-an-email' });
  assert.equal(r.status, 400);
  r = await call('GET', '/contacts');
  assert.equal(r.status, 401, 'protected route needs a token');
  r = await call('GET', '/contacts', undefined, 'garbage');
  assert.equal(r.status, 401);
});

test('contacts CRUD and sync', async () => {
  let r = await call('POST', '/contacts', { name: 'Amna', phone: '0341-9815630', priority: 1 }, userToken);
  assert.equal(r.status, 201);
  const id = r.body.contact.id;
  assert.equal(r.body.contact.phone, '03419815630', 'phone is cleaned');

  r = await call('POST', '/contacts', { name: 'Bad', phone: 'abc' }, userToken);
  assert.equal(r.status, 400);

  r = await call('PUT', `/contacts/${id}`, { name: 'Amna K', phone: '03419815630', priority: 0 }, userToken);
  assert.equal(r.status, 200);

  r = await call('PUT', '/contacts/sync', { contacts: [{ name: 'A', phone: '03001111111' }, { name: 'B', phone: '03002222222', priority: 1 }] }, userToken);
  assert.equal(r.status, 200);
  assert.equal(r.body.contacts.length, 2);
  assert.equal(r.body.contacts[0].name, 'B', 'priority contact comes first');

  r = await call('GET', '/contacts', undefined, userToken);
  assert.equal(r.body.contacts.length, 2);

  r = await call('DELETE', `/contacts/${r.body.contacts[0].id}`, undefined, userToken);
  assert.equal(r.status, 200);
  r = await call('DELETE', '/contacts/99999', undefined, userToken);
  assert.equal(r.status, 404);
});

test('alerts: create, validate, list with summary', async () => {
  let r = await call('POST', '/alerts', { trigger_type: 'SOS', status: 'sent', latitude: 34.14, longitude: 73.21, client_time: '2026-11-17T12:30:00Z' }, userToken);
  assert.equal(r.status, 201);
  r = await call('POST', '/alerts', { trigger_type: 'Shake', status: 'cancelled' }, userToken);
  assert.equal(r.status, 201);
  r = await call('POST', '/alerts', { trigger_type: 'Hack', status: 'sent' }, userToken);
  assert.equal(r.status, 400);
  r = await call('POST', '/alerts', { trigger_type: 'SOS', status: 'sent', latitude: 999, longitude: 0 }, userToken);
  assert.equal(r.status, 400);
  r = await call('GET', '/alerts', undefined, userToken);
  assert.equal(r.body.alerts.length, 2);
  assert.deepEqual(r.body.summary, { total: 2, sent: 1, cancelled: 1 });
});

test('admin login works and normal user is blocked from admin routes', async () => {
  let r = await call('POST', '/auth/login', { email: 'admin@safewalk.local', password: 'Admin@123' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, 'admin');
  adminToken = r.body.token;

  r = await call('GET', '/admin/stats', undefined, userToken);
  assert.equal(r.status, 403);
  r = await call('GET', '/admin/stats');
  assert.equal(r.status, 401);

  r = await call('GET', '/admin/stats', undefined, adminToken);
  assert.equal(r.status, 200);
  assert.equal(r.body.users, 1);
  assert.equal(r.body.alerts_total, 2);
  assert.equal(r.body.alerts_cancelled, 1);
  assert.equal(r.body.false_alarm_rate, 50);
  assert.equal(r.body.alerts_per_day.length, 7);
});

test('community reports: moderation controls visibility', async () => {
  let r = await call('POST', '/reports', { category: 'Poor lighting', description: 'Street light broken near the park', latitude: 34.1400, longitude: 73.2100 }, userToken);
  assert.equal(r.status, 201);
  assert.equal(r.body.report.status, 'pending');
  const rid = r.body.report.id;

  r = await call('POST', '/reports', { category: 'Nope', description: 'Something here', latitude: 1, longitude: 1 }, userToken);
  assert.equal(r.status, 400);

  r = await call('GET', '/reports/nearby?lat=34.14&lng=73.21&radius_km=5', undefined, userToken);
  assert.equal(r.body.reports.length, 0, 'pending reports are not public');

  r = await call('PATCH', `/admin/reports/${rid}`, { status: 'approved' }, userToken);
  assert.equal(r.status, 403, 'users cannot moderate');
  r = await call('PATCH', `/admin/reports/${rid}`, { status: 'approved' }, adminToken);
  assert.equal(r.status, 200);

  r = await call('GET', '/reports/nearby?lat=34.141&lng=73.211&radius_km=5', undefined, userToken);
  assert.equal(r.body.reports.length, 1);
  assert.ok(r.body.reports[0].distance_km < 1);

  r = await call('GET', '/reports/nearby?lat=30&lng=70&radius_km=5', undefined, userToken);
  assert.equal(r.body.reports.length, 0, 'far away reports are filtered out');

  r = await call('GET', '/reports/mine', undefined, userToken);
  assert.equal(r.body.reports[0].status, 'approved');
});

test('admin can handle alerts and see them with user details', async () => {
  let r = await call('GET', '/admin/alerts?status=sent', undefined, adminToken);
  assert.equal(r.status, 200);
  assert.equal(r.body.alerts.length, 1);
  assert.equal(r.body.alerts[0].user_email, user.email);
  const id = r.body.alerts[0].id;
  r = await call('PATCH', `/admin/alerts/${id}`, { handled_status: 'resolved', admin_note: 'Called the user' }, adminToken);
  assert.equal(r.status, 200);
  r = await call('PATCH', `/admin/alerts/${id}`, { handled_status: 'bogus' }, adminToken);
  assert.equal(r.status, 400);
  r = await call('GET', '/alerts', undefined, userToken);
  assert.equal(r.body.alerts.find(a => a.id === id).handled_status, 'resolved');
});

test('tips and helplines: public read, admin write', async () => {
  let r = await call('GET', '/tips');
  assert.equal(r.status, 200);
  assert.ok(r.body.tips.length >= 5);
  r = await call('GET', '/helplines');
  assert.ok(r.body.helplines.some(h => h.number === '1122'));

  r = await call('POST', '/admin/tips', { title: 'T', body: 'B' }, userToken);
  assert.equal(r.status, 403);
  r = await call('POST', '/admin/tips', { title: 'New tip', body: 'Some advice', category: 'Planning' }, adminToken);
  assert.equal(r.status, 201);
  const tipId = r.body.tip.id;
  r = await call('PUT', `/admin/tips/${tipId}`, { title: 'Edited', body: 'Some advice' }, adminToken);
  assert.equal(r.status, 200);
  r = await call('DELETE', `/admin/tips/${tipId}`, undefined, adminToken);
  assert.equal(r.status, 200);

  r = await call('POST', '/admin/helplines', { name: 'Test line', number: 'abc', description: 'x' }, adminToken);
  assert.equal(r.status, 400);
  r = await call('POST', '/admin/helplines', { name: 'Test line', number: '1234', description: 'x' }, adminToken);
  assert.equal(r.status, 201);
});

test('admin can block a user: login and existing token both stop working', async () => {
  let r = await call('GET', '/admin/users?search=test', undefined, adminToken);
  assert.equal(r.body.users.length, 1);
  assert.equal(r.body.users[0].alert_count, 2);

  r = await call('PATCH', `/admin/users/${userId}`, { is_blocked: true }, adminToken);
  assert.equal(r.status, 200);
  r = await call('GET', '/auth/me', undefined, userToken);
  assert.equal(r.status, 403);
  r = await call('POST', '/auth/login', { email: user.email, password: user.password });
  assert.equal(r.status, 403);

  r = await call('PATCH', `/admin/users/${userId}`, { is_blocked: false }, adminToken);
  r = await call('GET', '/auth/me', undefined, userToken);
  assert.equal(r.status, 200);

  const adminList = await call('GET', '/admin/users?search=admin', undefined, adminToken);
  r = await call('PATCH', `/admin/users/${adminList.body.users[0].id}`, { is_blocked: true }, adminToken);
  assert.equal(r.status, 400, 'admins cannot be blocked');
});

test('password change and login lockout', async () => {
  let r = await call('PUT', '/auth/password', { oldPassword: 'wrong', newPassword: 'newsecret' }, userToken);
  assert.equal(r.status, 400);
  r = await call('PUT', '/auth/password', { oldPassword: user.password, newPassword: 'newsecret' }, userToken);
  assert.equal(r.status, 200);
  r = await call('POST', '/auth/login', { email: user.email, password: 'newsecret' });
  assert.equal(r.status, 200);

  for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { email: 'victim@example.com', password: 'bad' + i });
  r = await call('POST', '/auth/login', { email: 'victim@example.com', password: 'bad6' });
  assert.equal(r.status, 429, 'locked after 5 failures');
});

test('unknown routes and bad JSON return JSON errors', async () => {
  let r = await call('GET', '/nothing-here');
  assert.equal(r.status, 404);
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  assert.equal(res.status, 400);
});
