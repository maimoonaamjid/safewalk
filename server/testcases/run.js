'use strict';
/* SafeWalk written test cases, executed against the real API.
   Run:  npm run testcases
   Every case has an ID, a module, the API used, test data, the expected result,
   and the ACTUAL result measured by this script. Output: testcases/results.json */
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server');

const MODULES = {
  M1: 'Account and Medical ID',
  M2: 'Emergency Contacts',
  M3: 'SOS Alerts',
  M4: 'Live Tracking, Journey and Nearby Help',
  M5: 'Community Reports, Tips and Admin',
};

// Fake OpenStreetMap answer, so the nearby-places cases do not need the internet.
let onlineDown = false;
const fakeFetch = async () => {
  if (onlineDown) throw new Error('offline');
  return { ok: true, json: async () => ({ elements: [
    { type: 'node', lat: 34.1500, lon: 73.2100, tags: { name: 'City Hospital', phone: '+92 992 123456' } },
    { type: 'node', lat: 34.1420, lon: 73.2105, tags: { name: 'Mercy Clinic' } },
  ] }) };
};

const { app, db } = createApp(':memory:', { fetchImpl: fakeFetch });
let base;
async function call(method, p, body, token) {
  const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json };
}

const S = {};                      // shared state between cases (tokens, ids)
const CASES = [];
function T(id, title, api, auth, pre, data, expected, run) {
  CASES.push({ id, module: id.split('-')[0], title, api, auth, pre, data, expected, run });
}
// helper: compare the status code and an optional extra check
const ck = (r, code, note, extra) => {
  const ok = r.status === code && (extra ? !!extra(r) : true);
  return { ok, actual: `HTTP ${r.status}. ${typeof note === 'function' ? note(r) : note}` };
};

// ================= M1  Account and Medical ID =================
const U = { name: 'Ayesha Khan', email: 'ayesha@example.com', password: 'secret1', phone: '03001234567' };
T('M1-01', 'Register a new user', 'POST /api/auth/register', 'none', 'Email not registered yet', JSON.stringify(U), 'HTTP 201, token returned, role = user, password hash never returned',
  async () => { const r = await call('POST', '/auth/register', U); S.A = r.body && r.body.token; S.Aid = r.body && r.body.user && r.body.user.id;
    return ck(r, 201, 'Token received, role user, no password hash', x => x.body.token && x.body.user.role === 'user' && !('password_hash' in x.body.user)); });
T('M1-02', 'Register with an email that already exists', 'POST /api/auth/register', 'none', 'M1-01 done', JSON.stringify(U), 'HTTP 409 (email already registered)',
  async () => ck(await call('POST', '/auth/register', U), 409, 'Duplicate rejected'));
T('M1-03', 'Register with a too-short password', 'POST /api/auth/register', 'none', 'None', '{"name":"Sara","email":"sara@example.com","password":"123"}', 'HTTP 400 (password must be 6 to 72 characters)',
  async () => ck(await call('POST', '/auth/register', { name: 'Sara', email: 'sara@example.com', password: '123' }), 400, 'Weak password rejected'));
T('M1-04', 'Register with an invalid email', 'POST /api/auth/register', 'none', 'None', '{"name":"Sara","email":"not-an-email","password":"secret1"}', 'HTTP 400 (invalid email)',
  async () => ck(await call('POST', '/auth/register', { name: 'Sara', email: 'not-an-email', password: 'secret1' }), 400, 'Bad email rejected'));
T('M1-05', 'Login with correct details', 'POST /api/auth/login', 'none', 'M1-01 done', '{"email":"ayesha@example.com","password":"secret1"}', 'HTTP 200 and a token',
  async () => { const r = await call('POST', '/auth/login', { email: U.email, password: U.password }); S.A = (r.body && r.body.token) || S.A; return ck(r, 200, 'Token received', x => x.body.token); });
T('M1-06', 'Login with a wrong password', 'POST /api/auth/login', 'none', 'M1-01 done', '{"email":"ayesha@example.com","password":"wrong"}', 'HTTP 401',
  async () => ck(await call('POST', '/auth/login', { email: U.email, password: 'wrong' }), 401, 'Wrong password rejected'));
T('M1-07', 'Read my profile with a token', 'GET /api/auth/me', 'user', 'Logged in', '-', 'HTTP 200 and my email',
  async () => ck(await call('GET', '/auth/me', undefined, S.A), 200, r => `Email ${r.body.user && r.body.user.email}`, x => x.body.user.email === U.email));
T('M1-08', 'Read my profile without a token', 'GET /api/auth/me', 'none', 'None', '-', 'HTTP 401 (login required)',
  async () => ck(await call('GET', '/auth/me'), 401, 'Protected route refused'));
T('M1-09', 'Read an empty medical profile (READ)', 'GET /api/medical', 'user', 'New user, nothing saved', '-', 'HTTP 200 with empty fields',
  async () => ck(await call('GET', '/medical', undefined, S.A), 200, 'Empty profile returned', x => x.body.medical.blood_group === '' && x.body.medical.share_in_alerts === 0));
T('M1-10', 'Save a medical profile (SEND)', 'POST /api/medical', 'user', 'Logged in', '{"blood_group":"B+","allergies":"Penicillin","emergency_note":"Asthma inhaler in bag","share_in_alerts":true}', 'HTTP 200 and the saved values',
  async () => ck(await call('POST', '/medical', { blood_group: 'B+', allergies: 'Penicillin', emergency_note: 'Asthma inhaler in bag', share_in_alerts: true }, S.A), 200, 'Saved', x => x.body.medical.blood_group === 'B+' && x.body.medical.share_in_alerts === 1));
T('M1-11', 'Read the saved medical profile (READ)', 'GET /api/medical', 'user', 'M1-10 done', '-', 'HTTP 200 with blood group B+ and allergy Penicillin',
  async () => ck(await call('GET', '/medical', undefined, S.A), 200, r => `Blood group ${r.body.medical.blood_group}`, x => x.body.medical.blood_group === 'B+' && x.body.medical.allergies === 'Penicillin'));
T('M1-12', 'Save a medical profile with an invalid blood group', 'POST /api/medical', 'user', 'Logged in', '{"blood_group":"Z+"}', 'HTTP 400',
  async () => ck(await call('POST', '/medical', { blood_group: 'Z+' }, S.A), 400, 'Invalid blood group rejected'));
T('M1-13', 'Save a medical profile with an invalid doctor phone', 'POST /api/medical', 'user', 'Logged in', '{"blood_group":"B+","doctor_phone":"abc"}', 'HTTP 400',
  async () => ck(await call('POST', '/medical', { blood_group: 'B+', doctor_phone: 'abc' }, S.A), 400, 'Invalid phone rejected'));
T('M1-14', 'Change password with a wrong current password', 'PUT /api/auth/password', 'user', 'Logged in', '{"oldPassword":"wrong","newPassword":"newsecret"}', 'HTTP 400 (current password is wrong)',
  async () => ck(await call('PUT', '/auth/password', { oldPassword: 'wrong', newPassword: 'newsecret' }, S.A), 400, 'Refused'));
T('M1-15', 'Change password correctly, then login with the new one', 'PUT /api/auth/password', 'user', 'Logged in', '{"oldPassword":"secret1","newPassword":"newsecret"}', 'HTTP 200, then login with the new password gives HTTP 200',
  async () => { const r = await call('PUT', '/auth/password', { oldPassword: 'secret1', newPassword: 'newsecret' }, S.A);
    const l = await call('POST', '/auth/login', { email: U.email, password: 'newsecret' }); S.A = (l.body && l.body.token) || S.A;
    return { ok: r.status === 200 && l.status === 200, actual: `Change HTTP ${r.status}, login with new password HTTP ${l.status}` }; });

// ================= M2  Emergency Contacts =================
T('M2-01', 'Read contacts when none exist (READ)', 'GET /api/contacts', 'user', 'New user', '-', 'HTTP 200 and an empty list',
  async () => ck(await call('GET', '/contacts', undefined, S.A), 200, 'Empty list', x => x.body.contacts.length === 0));
T('M2-02', 'Add a contact (SEND)', 'POST /api/contacts', 'user', 'Logged in', '{"name":"Amna","phone":"0341-9815630","priority":1}', 'HTTP 201, phone cleaned to 03419815630',
  async () => { const r = await call('POST', '/contacts', { name: 'Amna', phone: '0341-9815630', priority: 1 }, S.A); S.cid = r.body && r.body.contact && r.body.contact.id;
    return ck(r, 201, r2 => `Saved phone ${r2.body.contact && r2.body.contact.phone}`, x => x.body.contact.phone === '03419815630'); });
T('M2-03', 'Add a contact with an invalid phone number', 'POST /api/contacts', 'user', 'Logged in', '{"name":"Bad","phone":"abc"}', 'HTTP 400',
  async () => ck(await call('POST', '/contacts', { name: 'Bad', phone: 'abc' }, S.A), 400, 'Invalid phone rejected'));
T('M2-04', 'Add a contact with an empty name', 'POST /api/contacts', 'user', 'Logged in', '{"name":"","phone":"03001234567"}', 'HTTP 400',
  async () => ck(await call('POST', '/contacts', { name: '', phone: '03001234567' }, S.A), 400, 'Empty name rejected'));
T('M2-05', 'Add a contact without logging in', 'POST /api/contacts', 'none', 'None', '{"name":"Amna","phone":"03419815630"}', 'HTTP 401',
  async () => ck(await call('POST', '/contacts', { name: 'Amna', phone: '03419815630' }), 401, 'Protected route refused'));
T('M2-06', 'Read contacts after adding one (READ)', 'GET /api/contacts', 'user', 'M2-02 done', '-', 'HTTP 200 and 1 contact named Amna',
  async () => ck(await call('GET', '/contacts', undefined, S.A), 200, r => `${r.body.contacts.length} contact(s)`, x => x.body.contacts.length === 1 && x.body.contacts[0].name === 'Amna'));
T('M2-07', 'Edit a contact', 'PUT /api/contacts/:id', 'user', 'M2-02 done', '{"name":"Amna K","phone":"03419815630","priority":0}', 'HTTP 200',
  async () => ck(await call('PUT', `/contacts/${S.cid}`, { name: 'Amna K', phone: '03419815630', priority: 0 }, S.A), 200, 'Contact updated'));
T('M2-08', 'Replace all contacts from the phone (sync)', 'PUT /api/contacts/sync', 'user', 'Logged in', '{"contacts":[{"name":"A","phone":"03001111111"},{"name":"B","phone":"03002222222","priority":1}]}', 'HTTP 200, 2 contacts, the priority contact first',
  async () => { const r = await call('PUT', '/contacts/sync', { contacts: [{ name: 'A', phone: '03001111111' }, { name: 'B', phone: '03002222222', priority: 1 }] }, S.A); S.cid = r.body && r.body.contacts && r.body.contacts[0].id;
    return ck(r, 200, x => `${x.body.contacts.length} contacts, first is ${x.body.contacts[0].name}`, x => x.body.contacts.length === 2 && x.body.contacts[0].name === 'B'); });
T('M2-09', 'Delete a contact', 'DELETE /api/contacts/:id', 'user', 'M2-08 done', '-', 'HTTP 200',
  async () => ck(await call('DELETE', `/contacts/${S.cid}`, undefined, S.A), 200, 'Contact deleted'));
T('M2-10', 'Delete a contact that does not exist', 'DELETE /api/contacts/99999', 'user', 'Logged in', '-', 'HTTP 404',
  async () => ck(await call('DELETE', '/contacts/99999', undefined, S.A), 404, 'Not found'));
T('M2-11', "Another user cannot see my contacts", 'GET /api/contacts', 'user (second user)', 'First user has 1 contact', '-', 'HTTP 200 and an empty list for the second user',
  async () => { const r = await call('POST', '/auth/register', { name: 'Bilal Ahmed', email: 'bilal@example.com', password: 'secret1' }); S.B = r.body.token;
    return ck(await call('GET', '/contacts', undefined, S.B), 200, 'Second user sees no contacts', x => x.body.contacts.length === 0); });
T('M2-12', 'Sync with more than 50 contacts', 'PUT /api/contacts/sync', 'user', 'Logged in', '51 contacts', 'HTTP 400',
  async () => ck(await call('PUT', '/contacts/sync', { contacts: Array.from({ length: 51 }, (_, i) => ({ name: 'C' + i, phone: '03001111111' })) }, S.A), 400, 'Limit enforced'));

// ================= M3  SOS Alerts =================
const A_ = (extra) => Object.assign({ trigger_type: 'SOS', status: 'sent', latitude: 34.14, longitude: 73.21 }, extra);
T('M3-01', 'Send an SOS alert with location (SEND)', 'POST /api/alerts', 'user', 'Logged in', JSON.stringify(A_()), 'HTTP 201 and the saved alert',
  async () => { const r = await call('POST', '/alerts', A_(), S.A); S.alertId = r.body && r.body.alert && r.body.alert.id; return ck(r, 201, 'Alert stored', x => x.body.alert.status === 'sent'); });
T('M3-02', 'Send a cancelled shake alert without location', 'POST /api/alerts', 'user', 'Logged in', '{"trigger_type":"Shake","status":"cancelled"}', 'HTTP 201',
  async () => ck(await call('POST', '/alerts', { trigger_type: 'Shake', status: 'cancelled' }, S.A), 201, 'Alert stored'));
T('M3-03', 'Send a voice-triggered alert', 'POST /api/alerts', 'user', 'Logged in', JSON.stringify(A_({ trigger_type: 'Voice' })), 'HTTP 201',
  async () => ck(await call('POST', '/alerts', A_({ trigger_type: 'Voice' }), S.A), 201, 'Alert stored'));
T('M3-04', 'Send a low-battery alert', 'POST /api/alerts', 'user', 'Logged in', JSON.stringify(A_({ trigger_type: 'Battery' })), 'HTTP 201',
  async () => ck(await call('POST', '/alerts', A_({ trigger_type: 'Battery' }), S.A), 201, 'Alert stored'));
T('M3-05', 'Send a journey-overdue alert', 'POST /api/alerts', 'user', 'Logged in', JSON.stringify(A_({ trigger_type: 'Journey' })), 'HTTP 201',
  async () => ck(await call('POST', '/alerts', A_({ trigger_type: 'Journey' }), S.A), 201, 'Alert stored'));
T('M3-06', 'Send an alert with an unknown trigger type', 'POST /api/alerts', 'user', 'Logged in', '{"trigger_type":"Hack","status":"sent"}', 'HTTP 400',
  async () => ck(await call('POST', '/alerts', { trigger_type: 'Hack', status: 'sent' }, S.A), 400, 'Unknown trigger rejected'));
T('M3-07', 'Send an alert with an unknown status', 'POST /api/alerts', 'user', 'Logged in', '{"trigger_type":"SOS","status":"done"}', 'HTTP 400',
  async () => ck(await call('POST', '/alerts', { trigger_type: 'SOS', status: 'done' }, S.A), 400, 'Unknown status rejected'));
T('M3-08', 'Send an alert with latitude out of range', 'POST /api/alerts', 'user', 'Logged in', JSON.stringify(A_({ latitude: 999 })), 'HTTP 400',
  async () => ck(await call('POST', '/alerts', A_({ latitude: 999 }), S.A), 400, 'Invalid coordinates rejected'));
T('M3-09', 'Send an alert with latitude but no longitude', 'POST /api/alerts', 'user', 'Logged in', '{"trigger_type":"SOS","status":"sent","latitude":34.1}', 'HTTP 400',
  async () => ck(await call('POST', '/alerts', { trigger_type: 'SOS', status: 'sent', latitude: 34.1 }, S.A), 400, 'Incomplete location rejected'));
T('M3-10', 'Read my alert history and summary (READ)', 'GET /api/alerts', 'user', 'M3-01 to M3-05 done', '-', 'HTTP 200, 5 alerts: 4 sent and 1 cancelled',
  async () => ck(await call('GET', '/alerts', undefined, S.A), 200, r => `Summary ${JSON.stringify(r.body.summary)}`, x => x.body.summary.total === 5 && x.body.summary.sent === 4 && x.body.summary.cancelled === 1));
T('M3-11', 'Read alerts without logging in', 'GET /api/alerts', 'none', 'None', '-', 'HTTP 401',
  async () => ck(await call('GET', '/alerts'), 401, 'Protected route refused'));
T('M3-12', 'Admin reads all alerts with user details', 'GET /api/admin/alerts', 'admin', 'Admin logged in', '-', 'HTTP 200 and the alert shows the user email',
  async () => { const l = await call('POST', '/auth/login', { email: 'admin@safewalk.local', password: 'Admin@123' }); S.admin = l.body.token;
    return ck(await call('GET', '/admin/alerts', undefined, S.admin), 200, r => `${r.body.alerts.length} alerts listed`, x => x.body.alerts.some(a => a.user_email === U.email)); });
T('M3-13', 'A normal user cannot read the admin alert list', 'GET /api/admin/alerts', 'user', 'Logged in as a normal user', '-', 'HTTP 403',
  async () => ck(await call('GET', '/admin/alerts', undefined, S.A), 403, 'Admin-only route refused'));
T('M3-14', 'Admin marks an alert as resolved with a note', 'PATCH /api/admin/alerts/:id', 'admin', 'M3-01 done', '{"handled_status":"resolved","admin_note":"Called the user"}', 'HTTP 200 and the user sees status resolved',
  async () => { const r = await call('PATCH', `/admin/alerts/${S.alertId}`, { handled_status: 'resolved', admin_note: 'Called the user' }, S.admin);
    const u = await call('GET', '/alerts', undefined, S.A); const a = u.body.alerts.find(x => x.id === S.alertId);
    return { ok: r.status === 200 && a && a.handled_status === 'resolved', actual: `HTTP ${r.status}. User sees: ${a && a.handled_status}` }; });
T('M3-15', 'Admin dashboard false-alarm rate', 'GET /api/admin/stats', 'admin', 'M3-01 to M3-05 done', '-', 'HTTP 200, false_alarm_rate = 20 (1 cancelled of 5)',
  async () => ck(await call('GET', '/admin/stats', undefined, S.admin), 200, r => `Rate ${r.body.false_alarm_rate}%`, x => x.body.false_alarm_rate === 20));

// ================= M4  Live Tracking, Journey and Nearby Help =================
T('M4-01', 'Start a monitored journey (SEND)', 'POST /api/tracking', 'user', 'Logged in', '{"destination":"Home","eta_minutes":30,"share_minutes":60}', 'HTTP 201, long secret token, status active',
  async () => { const r = await call('POST', '/tracking', { destination: 'Home', eta_minutes: 30, share_minutes: 60 }, S.A); S.tok = r.body && r.body.session && r.body.session.token;
    return ck(r, 201, x => `Token length ${x.body.session.token.length}, status ${x.body.session.status}`, x => x.body.session.token.length >= 40 && x.body.session.status === 'active'); });
T('M4-02', 'Read my running session (READ)', 'GET /api/tracking', 'user', 'M4-01 done', '-', 'HTTP 200 and the same token',
  async () => ck(await call('GET', '/tracking', undefined, S.A), 200, 'Session returned', x => x.body.session && x.body.session.token === S.tok));
T('M4-03', 'Send my location with battery level', 'POST /api/tracking/:token/location', 'user', 'M4-01 done', '{"latitude":34.14,"longitude":73.21,"battery":55}', 'HTTP 200',
  async () => ck(await call('POST', `/tracking/${S.tok}/location`, { latitude: 34.14, longitude: 73.21, battery: 55 }, S.A), 200, 'Location stored'));
T('M4-04', 'Send an invalid location', 'POST /api/tracking/:token/location', 'user', 'M4-01 done', '{"latitude":999,"longitude":73.21}', 'HTTP 400',
  async () => ck(await call('POST', `/tracking/${S.tok}/location`, { latitude: 999, longitude: 73.21 }, S.A), 400, 'Invalid coordinates rejected'));
T('M4-05', 'Send an invalid battery level', 'POST /api/tracking/:token/location', 'user', 'M4-01 done', '{"latitude":34.14,"longitude":73.21,"battery":150}', 'HTTP 400',
  async () => ck(await call('POST', `/tracking/${S.tok}/location`, { latitude: 34.14, longitude: 73.21, battery: 150 }, S.A), 400, 'Invalid battery rejected'));
T('M4-06', "Another user cannot send locations into my session", 'POST /api/tracking/:token/location', 'user (second user)', 'M4-01 done', '{"latitude":34.1,"longitude":73.2}', 'HTTP 404',
  async () => ck(await call('POST', `/tracking/${S.tok}/location`, { latitude: 34.1, longitude: 73.2 }, S.B), 404, 'Refused'));
T('M4-07', 'Open the public link without logging in', 'GET /api/tracking/public/:token', 'none', 'M4-03 done', '-', 'HTTP 200, last location and battery 55, no email or password in the data',
  async () => { const r = await call('GET', `/tracking/public/${S.tok}`); const text = JSON.stringify(r.body);
    return ck(r, 200, x => `Status ${x.body.status}, battery ${x.body.last && x.body.last.battery}`, x => x.body.last.battery === 55 && !text.includes(U.email) && !text.includes('password')); });
T('M4-08', 'Open a public link with a wrong token', 'GET /api/tracking/public/not-a-real-token', 'none', 'None', '-', 'HTTP 404',
  async () => ck(await call('GET', '/tracking/public/not-a-real-token'), 404, 'Invalid link refused'));
T('M4-09', 'Medical info is shown on the link when the user shared it', 'GET /api/tracking/public/:token', 'none', 'M1-10 saved share_in_alerts = true', '-', 'HTTP 200 and medical.blood_group = B+',
  async () => ck(await call('GET', `/tracking/public/${S.tok}`), 200, r => `Medical ${r.body.medical ? r.body.medical.blood_group : 'hidden'}`, x => x.body.medical && x.body.medical.blood_group === 'B+'));
T('M4-10', 'Medical info is hidden when sharing is switched off', 'GET /api/tracking/public/:token', 'none', 'Set share_in_alerts = false first', '{"blood_group":"B+","share_in_alerts":false}', 'HTTP 200 and medical = null',
  async () => { await call('POST', '/medical', { blood_group: 'B+', allergies: 'Penicillin', share_in_alerts: false }, S.A);
    return ck(await call('GET', `/tracking/public/${S.tok}`), 200, r => `Medical ${r.body.medical === null ? 'hidden' : 'visible'}`, x => x.body.medical === null); });
T('M4-11', 'Journey becomes OVERDUE after the expected arrival time', 'GET /api/tracking/public/:token', 'none', 'Expected arrival time moved into the past in the database', '-', 'HTTP 200 and status = overdue',
  async () => { db.prepare("UPDATE tracking_sessions SET eta = datetime('now', '-5 minutes') WHERE token = ?").run(S.tok);
    return ck(await call('GET', `/tracking/public/${S.tok}`), 200, r => `Status ${r.body.status}`, x => x.body.status === 'overdue'); });
T('M4-12', 'Admin sees the overdue journey (token not exposed)', 'GET /api/admin/tracking', 'admin', 'M4-11 done', '-', 'HTTP 200, one overdue session, no token in the data',
  async () => ck(await call('GET', '/admin/tracking', undefined, S.admin), 200, r => `${r.body.sessions.length} session(s), first is ${r.body.sessions[0] && r.body.sessions[0].status}`, x => x.body.sessions.length === 1 && x.body.sessions[0].status === 'overdue' && x.body.sessions[0].token === undefined));
T('M4-13', 'Mark the journey as arrived safely', 'POST /api/tracking/:token/arrived', 'user', 'M4-01 done', '-', 'HTTP 200 and the public link shows arrived',
  async () => { const r = await call('POST', `/tracking/${S.tok}/arrived`, undefined, S.A); const p = await call('GET', `/tracking/public/${S.tok}`);
    return { ok: r.status === 200 && p.body.status === 'arrived', actual: `HTTP ${r.status}. Public status: ${p.body.status}` }; });
T('M4-14', 'Send a location after the journey has ended', 'POST /api/tracking/:token/location', 'user', 'M4-13 done', '{"latitude":34.14,"longitude":73.21}', 'HTTP 410 (session ended)',
  async () => ck(await call('POST', `/tracking/${S.tok}/location`, { latitude: 34.14, longitude: 73.21 }, S.A), 410, 'Ended session refused'));
T('M4-15', 'Find nearby hospitals (READ)', 'GET /api/places/nearby?type=hospital', 'none', 'Admin added one place; OpenStreetMap answer is simulated', 'lat=34.14, lng=73.21, radius_km=5', 'HTTP 200, places sorted by distance, admin place included',
  async () => { await call('POST', '/admin/places', { type: 'hospital', name: 'Admin Clinic', phone: '0992111222', latitude: 34.1405, longitude: 73.2101 }, S.admin);
    const r = await call('GET', '/places/nearby?lat=34.14&lng=73.21&radius_km=5&type=hospital');
    const d = (r.body.places || []).map(p => p.distance_km);
    return ck(r, 200, x => `${x.body.places.length} places, nearest ${x.body.places[0] && x.body.places[0].name}`, x => x.body.places.length === 3 && d.every((v, i) => i === 0 || d[i - 1] <= v) && x.body.places.some(p => p.source === 'admin')); });
T('M4-16', 'Find nearby places with an unknown type', 'GET /api/places/nearby?type=casino', 'none', 'None', 'lat=34.14, lng=73.21, type=casino', 'HTTP 400',
  async () => ck(await call('GET', '/places/nearby?lat=34.14&lng=73.21&type=casino'), 400, 'Unknown type rejected'));
T('M4-17', 'Nearby places still work when the online map service is down', 'GET /api/places/nearby?type=police', 'none', 'Online service simulated as unreachable', 'lat=35.5, lng=74.5, type=police', 'HTTP 200 with a warning message',
  async () => { onlineDown = true; const r = await call('GET', '/places/nearby?lat=35.5&lng=74.5&radius_km=5&type=police'); onlineDown = false;
    return ck(r, 200, x => `Warning: ${x.body.warning}`, x => !!x.body.warning); });

// ================= M5  Community Reports, Tips and Admin =================
const REP = { category: 'Poor lighting', description: 'Street light broken near the park', latitude: 34.1400, longitude: 73.2100 };
T('M5-01', 'Send a community report (SEND)', 'POST /api/reports', 'user', 'Logged in', JSON.stringify(REP), 'HTTP 201 and status pending',
  async () => { const r = await call('POST', '/reports', REP, S.A); S.rid = r.body && r.body.report && r.body.report.id; return ck(r, 201, x => `Status ${x.body.report.status}`, x => x.body.report.status === 'pending'); });
T('M5-02', 'Send a report with an unknown category', 'POST /api/reports', 'user', 'Logged in', JSON.stringify({ ...REP, category: 'Nope' }), 'HTTP 400',
  async () => ck(await call('POST', '/reports', { ...REP, category: 'Nope' }, S.A), 400, 'Unknown category rejected'));
T('M5-03', 'Send a report with a too-short description', 'POST /api/reports', 'user', 'Logged in', JSON.stringify({ ...REP, description: 'bad' }), 'HTTP 400',
  async () => ck(await call('POST', '/reports', { ...REP, description: 'bad' }, S.A), 400, 'Short description rejected'));
T('M5-04', 'Send a report without logging in', 'POST /api/reports', 'none', 'None', JSON.stringify(REP), 'HTTP 401',
  async () => ck(await call('POST', '/reports', REP), 401, 'Protected route refused'));
T('M5-05', 'Read my reports (READ)', 'GET /api/reports', 'user', 'M5-01 done', '-', 'HTTP 200 and my pending report',
  async () => ck(await call('GET', '/reports', undefined, S.A), 200, r => `${r.body.reports.length} report(s), first is ${r.body.reports[0] && r.body.reports[0].status}`, x => x.body.reports.length === 1 && x.body.reports[0].status === 'pending'));
T('M5-06', 'A pending report is not public', 'GET /api/reports/nearby', 'user (second user)', 'M5-01 done', 'lat=34.141, lng=73.211, radius_km=5', 'HTTP 200 and an empty list',
  async () => ck(await call('GET', '/reports/nearby?lat=34.141&lng=73.211&radius_km=5', undefined, S.B), 200, 'Pending report hidden', x => x.body.reports.length === 0));
T('M5-07', 'A normal user cannot approve reports', 'PATCH /api/admin/reports/:id', 'user', 'M5-01 done', '{"status":"approved"}', 'HTTP 403',
  async () => ck(await call('PATCH', `/admin/reports/${S.rid}`, { status: 'approved' }, S.A), 403, 'Admin-only route refused'));
T('M5-08', 'Admin approves the report', 'PATCH /api/admin/reports/:id', 'admin', 'M5-01 done', '{"status":"approved"}', 'HTTP 200',
  async () => ck(await call('PATCH', `/admin/reports/${S.rid}`, { status: 'approved' }, S.admin), 200, 'Report approved'));
T('M5-09', 'Approved report appears nearby with its distance (READ)', 'GET /api/reports/nearby', 'user (second user)', 'M5-08 done', 'lat=34.141, lng=73.211, radius_km=5', 'HTTP 200, 1 report, distance under 1 km',
  async () => ck(await call('GET', '/reports/nearby?lat=34.141&lng=73.211&radius_km=5', undefined, S.B), 200, r => `${r.body.reports.length} report, ${r.body.reports[0] && r.body.reports[0].distance_km} km`, x => x.body.reports.length === 1 && x.body.reports[0].distance_km < 1));
T('M5-10', 'A report far away is not listed', 'GET /api/reports/nearby', 'user (second user)', 'M5-08 done', 'lat=30, lng=70, radius_km=5', 'HTTP 200 and an empty list',
  async () => ck(await call('GET', '/reports/nearby?lat=30&lng=70&radius_km=5', undefined, S.B), 200, 'Distance filter works', x => x.body.reports.length === 0));
T('M5-11', 'Read safety tips without logging in (READ)', 'GET /api/tips', 'none', 'None', '-', 'HTTP 200 and at least 5 tips',
  async () => ck(await call('GET', '/tips'), 200, r => `${r.body.tips.length} tips`, x => x.body.tips.length >= 5));
T('M5-12', 'Admin adds a safety tip (SEND)', 'POST /api/admin/tips', 'admin', 'Admin logged in', '{"title":"Carry a torch","body":"A torch helps on dark roads.","category":"Planning"}', 'HTTP 201',
  async () => ck(await call('POST', '/admin/tips', { title: 'Carry a torch', body: 'A torch helps on dark roads.', category: 'Planning' }, S.admin), 201, 'Tip added'));
T('M5-13', 'A normal user cannot add a tip', 'POST /api/admin/tips', 'user', 'Logged in as a normal user', '{"title":"x","body":"y"}', 'HTTP 403',
  async () => ck(await call('POST', '/admin/tips', { title: 'x', body: 'y' }, S.A), 403, 'Admin-only route refused'));
T('M5-14', 'Read emergency helplines (READ)', 'GET /api/helplines', 'none', 'None', '-', 'HTTP 200 and Rescue 1122 is listed',
  async () => ck(await call('GET', '/helplines'), 200, r => `${r.body.helplines.length} helplines`, x => x.body.helplines.some(h => h.number === '1122')));
T('M5-15', 'Admin blocks a user: login stops working', 'PATCH /api/admin/users/:id', 'admin', 'Second user exists', '{"is_blocked":true}', 'HTTP 200, then the blocked user login gives HTTP 403',
  async () => { const list = await call('GET', '/admin/users?search=bilal', undefined, S.admin); const id = list.body.users[0].id;
    const r = await call('PATCH', `/admin/users/${id}`, { is_blocked: true }, S.admin);
    const l = await call('POST', '/auth/login', { email: 'bilal@example.com', password: 'secret1' });
    return { ok: r.status === 200 && l.status === 403, actual: `Block HTTP ${r.status}, login afterwards HTTP ${l.status}` }; });

// ================= run =================
(async () => {
  const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  const results = [];
  for (const c of CASES) {
    const t0 = Date.now(); let out;
    try { out = await c.run(); } catch (e) { out = { ok: false, actual: 'Error: ' + e.message }; }
    const auth = c.auth === 'none' ? 'No token' : c.auth.startsWith('admin') ? 'Header Authorization: Bearer <admin token>' : 'Header Authorization: Bearer <user token>';
    results.push({
      id: c.id, module: c.module, moduleName: MODULES[c.module], title: c.title, api: c.api, precondition: c.pre,
      steps: `1. Open Postman and select ${c.api}\n2. ${auth}\n3. Body: ${c.data}\n4. Send and compare the response with the expected result`,
      data: c.data, expected: c.expected, actual: out.actual, status: out.ok ? 'Pass' : 'Fail', ms: Date.now() - t0,
    });
  }
  server.close();
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ generated: new Date().toISOString(), modules: MODULES, results }, null, 2));
  const by = {};
  results.forEach(r => { by[r.module] = by[r.module] || { pass: 0, fail: 0 }; by[r.module][r.status === 'Pass' ? 'pass' : 'fail']++; });
  results.filter(r => r.status === 'Fail').forEach(r => console.log(`FAIL ${r.id} ${r.title}\n     expected: ${r.expected}\n     actual:   ${r.actual}`));
  console.log('\nModule  Pass  Fail');
  Object.entries(by).forEach(([m, v]) => console.log(`${m}      ${String(v.pass).padStart(4)}  ${String(v.fail).padStart(4)}   ${MODULES[m]}`));
  console.log(`\nTotal ${results.length} test cases. Results saved to testcases/results.json`);
  process.exit(results.some(r => r.status === 'Fail') ? 1 : 0);
})();
