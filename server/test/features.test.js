'use strict';
// Tests for live tracking, journey monitoring, medical profile and nearby places.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

// Fake OpenStreetMap answer (no real internet in tests).
let overpassCalls = 0, overpassFails = false;
const fakeFetch = async () => {
  overpassCalls++;
  if (overpassFails) throw new Error('offline');
  return {
    ok: true,
    json: async () => ({ elements: [
      { type: 'node', lat: 34.1500, lon: 73.2100, tags: { name: 'City Hospital', phone: '+92 992 123456' } },
      { type: 'way', center: { lat: 34.1420, lon: 73.2105 }, tags: { amenity: 'hospital' } },
      { type: 'relation', tags: { name: 'No coordinates' } },
    ] }),
  };
};

const { app, db } = createApp(':memory:', { fetchImpl: fakeFetch });
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api`; });
test.after(() => server.close());

async function call(method, path, body, token) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json };
}
async function register(email) {
  const r = await call('POST', '/auth/register', { name: 'Person ' + email.split('@')[0], email, password: 'secret1' });
  return r.body.token;
}

let alice, bob, admin, session;

test('setup users', async () => {
  alice = await register('alice@example.com');
  bob = await register('bob@example.com');
  admin = (await call('POST', '/auth/login', { email: 'admin@safewalk.local', password: 'Admin@123' })).body.token;
  assert.ok(alice && bob && admin);
});

test('start live sharing / journey and push locations', async () => {
  let r = await call('POST', '/tracking/start', { destination: 'Home', eta_minutes: 30, share_minutes: 60 }, alice);
  assert.equal(r.status, 201);
  session = r.body.session;
  assert.equal(session.status, 'active');
  assert.equal(session.destination, 'Home');
  assert.ok(session.token.length >= 40, 'token is long and unguessable');
  assert.ok(session.eta);

  r = await call('POST', '/tracking/start', { eta_minutes: 0 }, alice);
  assert.equal(r.status, 400);
  r = await call('POST', '/tracking/start', {}, undefined);
  assert.equal(r.status, 401);

  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 34.14, longitude: 73.21, battery: 55 }, alice);
  assert.equal(r.status, 200);
  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 999, longitude: 73.21 }, alice);
  assert.equal(r.status, 400);
  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 34.14, longitude: 73.21, battery: 150 }, alice);
  assert.equal(r.status, 400);
  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 34.141, longitude: 73.211, battery: 54 }, bob);
  assert.equal(r.status, 404, "another user cannot write to Alice's session");

  r = await call('GET', '/tracking/mine', undefined, alice);
  assert.equal(r.body.session.token, session.token);
  assert.equal(r.body.session.last_battery, 55);
});

test('the public link works without login and hides private data', async () => {
  const r = await call('GET', `/tracking/public/${session.token}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'active');
  assert.equal(r.body.last.battery, 55);
  assert.equal(r.body.last.latitude, 34.14);
  assert.equal(r.body.trail.length, 1);
  assert.equal(r.body.medical, null, 'medical info is private by default');
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes('alice@example.com'), 'email must not leak');
  assert.ok(!text.includes('password'));
  const bad = await call('GET', '/tracking/public/not-a-real-token');
  assert.equal(bad.status, 404);
});

test('medical profile is shared on the link only when the user allows it', async () => {
  let r = await call('PUT', '/medical', { blood_group: 'Z+' }, alice);
  assert.equal(r.status, 400);
  r = await call('PUT', '/medical', { blood_group: 'B+', allergies: 'Penicillin', doctor_phone: 'abc' }, alice);
  assert.equal(r.status, 400);
  r = await call('PUT', '/medical', { blood_group: 'B+', allergies: 'Penicillin', emergency_note: 'Asthma inhaler in bag', share_in_alerts: false }, alice);
  assert.equal(r.status, 200);
  r = await call('GET', '/medical', undefined, alice);
  assert.equal(r.body.medical.blood_group, 'B+');
  r = await call('GET', `/tracking/public/${session.token}`);
  assert.equal(r.body.medical, null);

  await call('PUT', '/medical', { blood_group: 'B+', allergies: 'Penicillin', emergency_note: 'Asthma inhaler in bag', share_in_alerts: true }, alice);
  r = await call('GET', `/tracking/public/${session.token}`);
  assert.equal(r.body.medical.blood_group, 'B+');
  assert.equal(r.body.medical.allergies, 'Penicillin');

  r = await call('GET', '/medical', undefined, bob);
  assert.equal(r.body.medical.blood_group, '', "Bob sees his own (empty) profile, not Alice's");
});

test('journey becomes overdue after the expected arrival time', async () => {
  db.prepare("UPDATE tracking_sessions SET eta = datetime('now', '-5 minutes') WHERE token = ?").run(session.token);
  let r = await call('GET', `/tracking/public/${session.token}`);
  assert.equal(r.body.status, 'overdue');
  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 34.14, longitude: 73.21 }, alice);
  assert.equal(r.status, 200, 'still tracking while overdue');

  r = await call('GET', '/admin/stats', undefined, admin);
  assert.equal(r.body.live_sessions, 1);
  assert.equal(r.body.journeys_overdue, 1);
  r = await call('GET', '/admin/tracking', undefined, admin);
  assert.equal(r.body.sessions.length, 1);
  assert.equal(r.body.sessions[0].status, 'overdue');
  assert.equal(r.body.sessions[0].token, undefined, 'admin list does not expose the link token');
  r = await call('GET', '/admin/tracking', undefined, alice);
  assert.equal(r.status, 403);
});

test('arrived ends the session; a new session replaces the old one', async () => {
  let r = await call('POST', `/tracking/${session.token}/arrived`, undefined, bob);
  assert.equal(r.status, 404);
  r = await call('POST', `/tracking/${session.token}/arrived`, undefined, alice);
  assert.equal(r.status, 200);
  r = await call('GET', `/tracking/public/${session.token}`);
  assert.equal(r.body.status, 'arrived');
  r = await call('POST', `/tracking/${session.token}/location`, { latitude: 34.14, longitude: 73.21 }, alice);
  assert.equal(r.status, 410);
  r = await call('GET', '/tracking/mine', undefined, alice);
  assert.equal(r.body.session, null);

  const first = (await call('POST', '/tracking/start', { share_minutes: 30 }, alice)).body.session;
  const second = (await call('POST', '/tracking/start', { share_minutes: 30 }, alice)).body.session;
  assert.notEqual(first.token, second.token);
  r = await call('GET', `/tracking/public/${first.token}`);
  assert.equal(r.body.status, 'stopped');
  db.prepare("UPDATE tracking_sessions SET expires_at = datetime('now', '-1 minutes') WHERE token = ?").run(second.token);
  r = await call('GET', `/tracking/public/${second.token}`);
  assert.equal(r.body.status, 'expired');
  r = await call('POST', `/tracking/${second.token}/stop`, undefined, alice);
  assert.equal(r.status, 200);
});

test('nearby places: OpenStreetMap + admin places, sorted, cached, with fallback', async () => {
  let r = await call('POST', '/admin/places', { type: 'hospital', name: 'Admin Clinic', phone: '0992-111222', latitude: 34.1405, longitude: 73.2101 }, admin);
  assert.equal(r.status, 201);
  r = await call('POST', '/admin/places', { type: 'bank', name: 'x', latitude: 1, longitude: 1 }, admin);
  assert.equal(r.status, 400);
  r = await call('POST', '/admin/places', { type: 'hospital', name: 'x', latitude: 1, longitude: 1 }, alice);
  assert.equal(r.status, 403);

  r = await call('GET', '/places/nearby?lat=34.14&lng=73.21&radius_km=5&type=hospital');
  assert.equal(r.status, 200, 'public: guests can use it too');
  assert.equal(r.body.warning, null);
  assert.equal(r.body.places.length, 3, '2 usable OSM results + 1 admin place');
  assert.equal(r.body.places[0].name, 'Admin Clinic', 'closest first');
  assert.ok(r.body.places[0].distance_km <= r.body.places[1].distance_km);
  assert.ok(r.body.places.some(p => p.name === 'City Hospital' && p.source === 'osm'));
  assert.ok(r.body.places.some(p => p.name === 'Hospital'), 'unnamed places get a default name');

  const before = overpassCalls;
  await call('GET', '/places/nearby?lat=34.14&lng=73.21&radius_km=5&type=hospital');
  assert.equal(overpassCalls, before, 'second request is served from the cache');

  r = await call('GET', '/places/nearby?lat=34.14&lng=73.21&radius_km=1&type=hospital');
  assert.ok(r.body.places.every(p => p.distance_km <= 1), 'radius is respected');

  overpassFails = true;
  r = await call('GET', '/places/nearby?lat=35.5&lng=74.5&radius_km=5&type=police');
  assert.equal(r.status, 200);
  assert.ok(r.body.warning, 'warns when the online service is down');
  overpassFails = false;

  r = await call('GET', '/places/nearby?lat=34.14&lng=73.21&type=casino');
  assert.equal(r.status, 400);
  r = await call('GET', '/places/nearby?lat=abc&lng=73.21');
  assert.equal(r.status, 400);
});

test('new alert trigger types are accepted', async () => {
  for (const t of ['Voice', 'Battery', 'Journey']) {
    const r = await call('POST', '/alerts', { trigger_type: t, status: 'sent', latitude: 34.1, longitude: 73.2 }, alice);
    assert.equal(r.status, 201, t);
  }
});

test('one URL for read and send (GET + POST) in every module', async () => {
  const u = await register('modules@example.com');
  // M1 /medical
  let r = await call('POST', '/medical', { blood_group: 'O+', allergies: 'Dust' }, u);
  assert.equal(r.status, 200);
  r = await call('GET', '/medical', undefined, u);
  assert.equal(r.body.medical.blood_group, 'O+');
  // M4 /tracking
  r = await call('POST', '/tracking', { destination: 'Home', share_minutes: 30 }, u);
  assert.equal(r.status, 201);
  r = await call('GET', '/tracking', undefined, u);
  assert.equal(r.body.session.destination, 'Home');
  // M5 /reports
  r = await call('POST', '/reports', { category: 'Other', description: 'Dark alley behind the shop', latitude: 34.1, longitude: 73.2 }, u);
  assert.equal(r.status, 201);
  r = await call('GET', '/reports', undefined, u);
  assert.equal(r.body.reports.length, 1);
  // M2 /contacts and M3 /alerts already had both
  r = await call('POST', '/contacts', { name: 'Amna', phone: '03419815630' }, u);
  assert.equal(r.status, 201);
  r = await call('GET', '/contacts', undefined, u);
  assert.equal(r.body.contacts.length, 1);
});
