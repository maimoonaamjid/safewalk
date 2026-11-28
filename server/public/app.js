/* SafeWalk web portal (user site + admin panel). Plain JavaScript, no libraries.
   All text is inserted with textContent / text nodes, so user input can never run as HTML (XSS-safe). */
(() => {
  'use strict';
  const API = '/api';
  const state = { token: localStorage.getItem('sw_token'), user: null };
  let renderId = 0;

  // ---------- tiny DOM helper ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    let value;
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'value') value = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    if (value !== undefined) el.value = value;
    return el;
  }
  const $app = () => document.getElementById('app');

  // ---------- helpers ----------
  const fmt = s => {
    if (!s) return '—';
    const t = String(s);
    const d = new Date(t.includes('T') ? t : t.replace(' ', 'T') + 'Z');
    return isNaN(d) ? t : d.toLocaleString();
  };
  const mapLink = (lat, lng) => (lat === null || lat === undefined)
    ? h('span', { class: 'muted' }, 'No location')
    : h('a', { href: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, target: '_blank', rel: 'noopener' }, `${(+lat).toFixed(4)}, ${(+lng).toFixed(4)}`);
  const KIND = { sent: 'red', cancelled: 'amber', approved: 'green', pending: 'amber', rejected: 'grey', open: 'red', acknowledged: 'amber', resolved: 'green', active: 'green', arrived: 'green', overdue: 'red', stopped: 'grey', expired: 'grey' };
  const badge = s => h('span', { class: 'badge ' + (KIND[s] || 'grey') }, s);
  const empty = msg => h('div', { class: 'empty' }, msg);

  function toast(msg, isErr) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.className = 'toast'; }, 3200);
  }

  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (_) { throw new Error('Cannot reach the server. Is it running?'); }
    let data = null;
    try { data = await res.json(); } catch (_) {}
    const msg = (data && data.error) || 'Request failed';
    if (state.token && (res.status === 401 || (res.status === 403 && /blocked/i.test(msg))) && path !== '/auth/password') {
      logout(); toast(msg, true); throw new Error(msg);
    }
    if (!res.ok) throw new Error(msg);
    return data;
  }

  function table(headers, rows, emptyMsg) {
    if (!rows.length) return h('div', { class: 'tablewrap' }, empty(emptyMsg || 'Nothing here yet.'));
    return h('div', { class: 'tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, headers.map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));
  }

  function openModal(title, content) {
    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close(); } },
      h('div', { class: 'modal' }, h('h2', { style: 'margin-top:0' }, title), content));
    document.body.append(overlay);
    return close;
  }

  // Generic add/edit form in a modal. fields: [{key,label,type,options,required}]
  function formModal(title, fields, initial, onSave) {
    const err = h('div', { class: 'error' });
    const inputs = {};
    const form = h('form', {});
    fields.forEach(f => {
      let input;
      if (f.type === 'textarea') input = h('textarea', { value: initial[f.key] ?? '' });
      else if (f.type === 'select') input = h('select', { value: initial[f.key] ?? f.options[0] }, f.options.map(o => h('option', { value: o }, o)));
      else input = h('input', { type: f.type || 'text', step: f.type === 'number' ? 'any' : null, value: initial[f.key] ?? '', required: f.required });
      inputs[f.key] = input;
      form.append(h('label', {}, f.label), input);
    });
    const close = openModal(title, h('div', {}, form));
    form.append(err, h('div', { class: 'row', style: 'margin-top:1rem' },
      h('button', { class: 'btn', type: 'submit' }, 'Save'),
      h('button', { class: 'btn alt', type: 'button', onclick: () => close() }, 'Cancel')));
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      const data = {};
      fields.forEach(f => { data[f.key] = inputs[f.key].value; });
      try { await onSave(data); close(); } catch (ex) { err.textContent = ex.message; }
    });
  }

  function confirmBox(message, onYes) {
    const close = openModal('Please confirm', h('div', {},
      h('p', {}, message),
      h('div', { class: 'row' },
        h('button', { class: 'btn danger', onclick: () => { close(); onYes(); } }, 'Yes, continue'),
        h('button', { class: 'btn alt', onclick: () => close() }, 'Cancel'))));
  }

  // ---------- auth ----------
  function logout() {
    state.token = null; state.user = null;
    localStorage.removeItem('sw_token');
    location.hash = '';
    render();
  }

  function authScreen() {
    let mode = 'login';
    const err = h('div', { class: 'error' });
    const name = h('input', { type: 'text', autocomplete: 'name' });
    const phone = h('input', { type: 'tel', placeholder: 'e.g. 03001234567', autocomplete: 'tel' });
    const email = h('input', { type: 'email', required: true, autocomplete: 'email' });
    const pass = h('input', { type: 'password', required: true, autocomplete: 'current-password' });
    const extra = h('div', {}, h('label', {}, 'Full name'), name, h('label', {}, 'Phone (optional)'), phone);
    const submit = h('button', { class: 'btn', type: 'submit', style: 'width:100%;margin-top:1rem' }, 'Log in');
    const tLogin = h('button', { type: 'button', class: 'active' }, 'Log in');
    const tReg = h('button', { type: 'button' }, 'Register');
    const setMode = m => {
      mode = m; err.textContent = '';
      tLogin.className = m === 'login' ? 'active' : ''; tReg.className = m === 'register' ? 'active' : '';
      extra.style.display = m === 'register' ? 'block' : 'none';
      submit.textContent = m === 'login' ? 'Log in' : 'Create account';
    };
    tLogin.onclick = () => setMode('login'); tReg.onclick = () => setMode('register');
    const form = h('form', { onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; submit.disabled = true;
      try {
        const body = mode === 'login' ? { email: email.value, password: pass.value }
          : { name: name.value, phone: phone.value, email: email.value, password: pass.value };
        const r = await api('POST', mode === 'login' ? '/auth/login' : '/auth/register', body);
        state.token = r.token; state.user = r.user; localStorage.setItem('sw_token', r.token);
        location.hash = '#/dashboard'; render();
      } catch (ex) { err.textContent = ex.message; } finally { submit.disabled = false; }
    } }, extra, h('label', {}, 'Email'), email, h('label', {}, 'Password'), pass, err, submit);
    setMode('login');
    $app().replaceChildren(h('div', { class: 'auth-wrap' }, h('div', { class: 'auth-card' },
      h('div', { class: 'logo' }, h('span', {}, '🛡'), 'SafeWalk'),
      h('div', { class: 'muted' }, 'Your personal safety companion. Use the same account on the website and the mobile app.'),
      h('div', { class: 'tabs' }, tLogin, tReg), form)));
  }

  // ---------- shared pages ----------
  async function tipsPage() {
    const { tips } = await api('GET', '/tips');
    return h('div', {}, h('h1', {}, 'Safety tips'), h('p', { class: 'muted' }, 'Simple habits that make travelling safer.'),
      h('div', { class: 'cards' }, tips.map(t => h('div', { class: 'card' }, badge(t.category), h('h2', { style: 'margin:.5rem 0 .3rem' }, t.title), h('div', {}, t.body)))));
  }

  async function helplinesPage() {
    const { helplines } = await api('GET', '/helplines');
    return h('div', {}, h('h1', {}, 'Emergency helplines'), h('p', { class: 'muted' }, 'Always call the official helplines in a real emergency. Check the numbers for your area.'),
      h('div', { class: 'cards' }, helplines.map(l => h('div', { class: 'card' },
        h('h2', { style: 'margin:0' }, l.name), h('div', { class: 'muted small' }, l.description),
        h('p', {}, h('a', { class: 'btn ok', href: 'tel:' + l.number, style: 'text-decoration:none;display:inline-block' }, 'Call ' + l.number))))));
  }

  async function accountPage() {
    const u = state.user;
    const name = h('input', { value: u.name }), phone = h('input', { value: u.phone || '', type: 'tel' });
    const err1 = h('div', { class: 'error' });
    const old = h('input', { type: 'password' }), nw = h('input', { type: 'password' });
    const err2 = h('div', { class: 'error' });
    return h('div', {}, h('h1', {}, 'My account'), h('p', { class: 'muted' }, u.email + ' · ' + u.role),
      h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Profile'),
        h('form', { onsubmit: async e => { e.preventDefault(); err1.textContent = '';
          try { const r = await api('PUT', '/auth/me', { name: name.value, phone: phone.value }); state.user = r.user; toast('Profile saved'); render(); }
          catch (ex) { err1.textContent = ex.message; } } },
        h('label', {}, 'Name'), name, h('label', {}, 'Phone'), phone, err1, h('div', { style: 'margin-top:1rem' }, h('button', { class: 'btn', type: 'submit' }, 'Save profile')))),
      h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Change password'),
        h('form', { onsubmit: async e => { e.preventDefault(); err2.textContent = '';
          try { await api('PUT', '/auth/password', { oldPassword: old.value, newPassword: nw.value }); old.value = ''; nw.value = ''; toast('Password changed'); }
          catch (ex) { err2.textContent = ex.message; } } },
        h('label', {}, 'Current password'), old, h('label', {}, 'New password (6+ characters)'), nw, err2, h('div', { style: 'margin-top:1rem' }, h('button', { class: 'btn', type: 'submit' }, 'Change password')))));
  }

  // ---------- user pages ----------
  const stat = (n, l) => h('div', { class: 'stat' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));

  async function userDashboard() {
    const [a, c, t] = await Promise.all([api('GET', '/alerts?limit=5'), api('GET', '/contacts'), api('GET', '/tips')]);
    const tip = t.tips.length ? t.tips[Math.floor(Math.random() * t.tips.length)] : null;
    return h('div', {}, h('h1', {}, 'Welcome, ' + state.user.name),
      h('p', { class: 'muted' }, 'Trigger alerts from the SafeWalk mobile app. They appear here automatically.'),
      h('div', { class: 'grid' }, stat(a.summary.total, 'Total alerts'), stat(a.summary.sent, 'Alerts sent'), stat(a.summary.cancelled, 'Cancelled (false alarms)'), stat(c.contacts.length, 'Emergency contacts')),
      tip ? h('div', { class: 'card' }, h('div', { class: 'muted small' }, 'Safety tip'), h('h2', { style: 'margin:.2rem 0' }, tip.title), h('div', {}, tip.body)) : null,
      h('h2', {}, 'Recent alerts'), alertsTable(a.alerts));
  }

  function alertsTable(alerts) {
    return table(['Time', 'Trigger', 'Result', 'Location', 'Handling', 'Admin note'],
      alerts.map(x => [fmt(x.created_at), x.trigger_type, badge(x.status), mapLink(x.latitude, x.longitude), badge(x.handled_status), x.admin_note || '—']),
      'No alerts yet.');
  }

  async function userAlerts() {
    const { alerts } = await api('GET', '/alerts?limit=200');
    return h('div', {}, h('h1', {}, 'My alerts'), h('p', { class: 'muted' }, 'Every alert sent from your phone, with its location and how the admin handled it.'), alertsTable(alerts));
  }

  async function userContacts() {
    const root = h('div', {});
    const fields = [{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone number', type: 'tel', required: true },
      { key: 'priority', label: 'Priority contact', type: 'select', options: ['No', 'Yes'] }];
    const toBody = d => ({ name: d.name, phone: d.phone, priority: d.priority === 'Yes' ? 1 : 0 });
    async function load() {
      const { contacts } = await api('GET', '/contacts');
      root.replaceChildren(
        h('div', { class: 'row between' }, h('div', {}, h('h1', {}, 'Emergency contacts'), h('p', { class: 'muted' }, 'People who should be told when you send an alert.')),
          h('button', { class: 'btn', onclick: () => formModal('Add contact', fields, { priority: 'No' }, async d => { await api('POST', '/contacts', toBody(d)); toast('Contact added'); load(); }) }, '+ Add contact')),
        table(['Name', 'Phone', 'Priority', ''], contacts.map(c => [c.name, c.phone, c.priority ? badge('priority') : '—',
          h('div', { class: 'row' },
            h('button', { class: 'btn alt small', onclick: () => formModal('Edit contact', fields, { ...c, priority: c.priority ? 'Yes' : 'No' }, async d => { await api('PUT', '/contacts/' + c.id, toBody(d)); toast('Contact saved'); load(); }) }, 'Edit'),
            h('button', { class: 'btn danger small', onclick: () => confirmBox(`Delete ${c.name}?`, async () => { try { await api('DELETE', '/contacts/' + c.id); toast('Contact deleted'); load(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete'))]),
          'No contacts yet. Add someone you trust.'));
    }
    await load();
    return root;
  }

  async function communityPage() {
    const root = h('div', {});
    const { categories } = await api('GET', '/reports/categories');
    let pos = null;
    const nearbyBox = h('div', {}), mineBox = h('div', {});
    const radius = h('select', { value: '5' }, ['1', '2', '5', '10', '25'].map(r => h('option', { value: r }, r + ' km')));
    const lat = h('input', { type: 'number', step: 'any', placeholder: 'Latitude' });
    const lng = h('input', { type: 'number', step: 'any', placeholder: 'Longitude' });
    const cat = h('select', {}, categories.map(c => h('option', { value: c }, c)));
    const desc = h('textarea', { placeholder: 'What is unsafe here? (at least 5 characters)' });
    const err = h('div', { class: 'error' });

    function getLocation() {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error('Location is not supported by this browser. Type the coordinates instead.'));
        navigator.geolocation.getCurrentPosition(p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
          () => reject(new Error('Could not get your location. Allow location access or type the coordinates.')), { timeout: 10000 });
      });
    }
    async function loadNearby() {
      if (!pos) { nearbyBox.replaceChildren(empty('Press "Use my location" to see approved reports near you.')); return; }
      try {
        const r = await api('GET', `/reports/nearby?lat=${pos.lat}&lng=${pos.lng}&radius_km=${radius.value}`);
        nearbyBox.replaceChildren(table(['Category', 'What was reported', 'Distance', 'Reported', 'Map'],
          r.reports.map(x => [badge(x.category), x.description, x.distance_km + ' km', fmt(x.created_at), mapLink(x.latitude, x.longitude)]),
          'No approved reports within this distance.'));
      } catch (ex) { nearbyBox.replaceChildren(empty(ex.message)); }
    }
    async function loadMine() {
      try {
        const { reports } = await api('GET', '/reports/mine');
        mineBox.replaceChildren(table(['Category', 'Description', 'Status', 'Date', ''],
          reports.map(x => [x.category, x.description, badge(x.status), fmt(x.created_at),
            h('button', { class: 'btn danger small', onclick: () => confirmBox('Delete this report?', async () => { try { await api('DELETE', '/reports/' + x.id); loadMine(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete')]),
          'You have not reported anything yet.'));
      } catch (ex) { mineBox.replaceChildren(empty(ex.message)); }
    }
    const useLoc = h('button', { class: 'btn alt', type: 'button', onclick: async () => {
      try { pos = await getLocation(); lat.value = pos.lat.toFixed(6); lng.value = pos.lng.toFixed(6); toast('Location found'); loadNearby(); }
      catch (ex) { toast(ex.message, true); }
    } }, 'Use my location');
    radius.addEventListener('change', loadNearby);

    root.append(
      h('h1', {}, 'Community safety map'),
      h('p', { class: 'muted' }, 'Report unsafe places and see what others reported nearby. The admin approves each report before it becomes public.'),
      h('div', { class: 'row inline' }, useLoc, h('span', { class: 'muted' }, 'Within'), radius), nearbyBox,
      h('h2', {}, 'Report an unsafe area'),
      h('div', { class: 'card' }, h('form', { onsubmit: async e => {
        e.preventDefault(); err.textContent = '';
        try {
          await api('POST', '/reports', { category: cat.value, description: desc.value, latitude: lat.value, longitude: lng.value });
          desc.value = ''; toast('Report sent for approval'); loadMine();
        } catch (ex) { err.textContent = ex.message; }
      } }, h('label', {}, 'Category'), cat, h('label', {}, 'Description'), desc,
        h('label', {}, 'Location'), h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:120px' }, lat), h('div', { style: 'flex:1;min-width:120px' }, lng)),
        err, h('div', { class: 'row', style: 'margin-top:1rem' }, h('button', { class: 'btn', type: 'submit' }, 'Submit report')))),
      h('h2', {}, 'My reports'), mineBox);
    loadNearby(); loadMine();
    return root;
  }

  // ---------- admin pages ----------
  async function adminDashboard() {
    const s = await api('GET', '/admin/stats');
    const max = Math.max(1, ...s.alerts_per_day.map(d => d.count));
    return h('div', {}, h('h1', {}, 'Admin dashboard'), h('p', { class: 'muted' }, 'Live overview of users and alerts.'),
      h('div', { class: 'grid' }, stat(s.users, 'Registered users'), stat(s.alerts_today, 'Alerts today'), stat(s.alerts_open, 'Open alerts to handle'),
        stat(s.alerts_total, 'Total alerts'), stat(s.false_alarm_rate + '%', 'False-alarm rate'), stat(s.reports_pending, 'Reports waiting for approval'),
        stat(s.reports_approved, 'Approved reports'), stat(s.blocked_users, 'Blocked users'), stat(s.live_sessions, 'People sharing location'), stat(s.journeys_overdue, 'Overdue journeys')),
      h('h2', {}, 'Alerts in the last 7 days'),
      h('div', { class: 'card' }, h('div', { class: 'bars' }, s.alerts_per_day.map(d =>
        h('div', { class: 'bar' }, h('span', {}, d.count), h('i', { style: `height:${Math.round((d.count / max) * 100)}%` }), h('span', {}, d.date.slice(5)))))),
      h('h2', {}, 'Alerts by trigger'),
      table(['Trigger', 'Count'], s.by_trigger.map(t => [t.trigger_type, t.count]), 'No alerts yet.'));
  }

  async function adminUsers() {
    const root = h('div', {});
    const search = h('input', { type: 'search', placeholder: 'Search name or email', style: 'max-width:320px' });
    const box = h('div', {});
    async function load() {
      const { users } = await api('GET', '/admin/users?search=' + encodeURIComponent(search.value));
      box.replaceChildren(table(['Name', 'Email', 'Phone', 'Alerts', 'Contacts', 'Joined', 'Status', ''],
        users.map(u => [u.name, u.email, u.phone || '—', u.alert_count, u.contact_count, fmt(u.created_at),
          u.role === 'admin' ? badge('admin') : (u.is_blocked ? h('span', { class: 'badge red' }, 'blocked') : h('span', { class: 'badge green' }, 'active')),
          u.role === 'admin' ? '' : h('div', { class: 'row' },
            h('button', { class: 'btn alt small', onclick: async () => { try { await api('PATCH', '/admin/users/' + u.id, { is_blocked: !u.is_blocked }); toast(u.is_blocked ? 'User unblocked' : 'User blocked'); load(); } catch (ex) { toast(ex.message, true); } } }, u.is_blocked ? 'Unblock' : 'Block'),
            h('button', { class: 'btn danger small', onclick: () => confirmBox(`Delete ${u.name} and all their data?`, async () => { try { await api('DELETE', '/admin/users/' + u.id); toast('User deleted'); load(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete'))]),
        'No users found.'));
    }
    let timer; search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 250); });
    root.append(h('h1', {}, 'Users'), h('p', { class: 'muted' }, 'Block accounts that misuse the app, or delete them with all their data.'), search, h('div', { style: 'height:.8rem' }), box);
    await load();
    return root;
  }

  async function adminAlerts() {
    const root = h('div', {});
    const st = h('select', { value: '' }, [['', 'All results'], ['sent', 'Sent'], ['cancelled', 'Cancelled']].map(([v, l]) => h('option', { value: v }, l)));
    const hd = h('select', { value: '' }, [['', 'Any handling'], ['open', 'Open'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved']].map(([v, l]) => h('option', { value: v }, l)));
    const box = h('div', {});
    async function load() {
      const q = new URLSearchParams(); if (st.value) q.set('status', st.value); if (hd.value) q.set('handled', hd.value);
      const { alerts } = await api('GET', '/admin/alerts?' + q.toString());
      box.replaceChildren(table(['Time', 'User', 'Trigger', 'Result', 'Location', 'Handling', ''],
        alerts.map(a => {
          const sel = h('select', { value: a.handled_status }, ['open', 'acknowledged', 'resolved'].map(o => h('option', { value: o }, o)));
          const note = h('input', { value: a.admin_note || '', placeholder: 'Note (optional)' });
          return [fmt(a.created_at), h('div', {}, h('b', {}, a.user_name), h('div', { class: 'muted small' }, a.user_email), h('div', { class: 'muted small' }, a.user_phone || '')),
            a.trigger_type, badge(a.status), mapLink(a.latitude, a.longitude),
            h('div', { class: 'inline' }, sel, h('div', { style: 'height:.3rem' }), note),
            h('div', { class: 'row' },
              h('button', { class: 'btn small', onclick: async () => { try { await api('PATCH', '/admin/alerts/' + a.id, { handled_status: sel.value, admin_note: note.value }); toast('Alert updated'); } catch (ex) { toast(ex.message, true); } } }, 'Save'),
              h('button', { class: 'btn danger small', onclick: () => confirmBox('Delete this alert record?', async () => { try { await api('DELETE', '/admin/alerts/' + a.id); load(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete'))];
        }), 'No alerts match these filters.'));
    }
    st.addEventListener('change', load); hd.addEventListener('change', load);
    root.append(h('h1', {}, 'Alerts'), h('p', { class: 'muted' }, 'All alerts from every user. Mark them as acknowledged or resolved and leave a note.'),
      h('div', { class: 'row inline' }, st, hd), h('div', { style: 'height:.8rem' }), box);
    await load();
    return root;
  }

  async function adminReports() {
    const root = h('div', {});
    const st = h('select', { value: 'pending' }, [['pending', 'Waiting for approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']].map(([v, l]) => h('option', { value: v }, l)));
    const box = h('div', {});
    const set = async (id, status) => { try { await api('PATCH', '/admin/reports/' + id, { status }); toast('Report ' + status); load(); } catch (ex) { toast(ex.message, true); } };
    async function load() {
      const { reports } = await api('GET', '/admin/reports' + (st.value ? '?status=' + st.value : ''));
      box.replaceChildren(table(['Date', 'Reported by', 'Category', 'Description', 'Location', 'Status', ''],
        reports.map(r => [fmt(r.created_at), h('div', {}, r.user_name, h('div', { class: 'muted small' }, r.user_email)), r.category, r.description, mapLink(r.latitude, r.longitude), badge(r.status),
          h('div', { class: 'row' },
            r.status !== 'approved' ? h('button', { class: 'btn ok small', onclick: () => set(r.id, 'approved') }, 'Approve') : null,
            r.status !== 'rejected' ? h('button', { class: 'btn alt small', onclick: () => set(r.id, 'rejected') }, 'Reject') : null,
            h('button', { class: 'btn danger small', onclick: () => confirmBox('Delete this report?', async () => { try { await api('DELETE', '/admin/reports/' + r.id); load(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete'))]),
        'No reports in this list.'));
    }
    st.addEventListener('change', load);
    root.append(h('h1', {}, 'Community reports'), h('p', { class: 'muted' }, 'Only approved reports are shown to other users.'), h('div', { class: 'row inline' }, st), h('div', { style: 'height:.8rem' }), box);
    await load();
    return root;
  }

  function contentAdmin(kind, title, intro, fields, columns, rowCells, listPath) {
    return async function () {
      const root = h('div', {});
      const base = '/admin/' + kind;
      async function load() {
        const data = (await api('GET', listPath || '/' + kind))[kind];
        root.replaceChildren(
          h('div', { class: 'row between' }, h('div', {}, h('h1', {}, title), h('p', { class: 'muted' }, intro)),
            h('button', { class: 'btn', onclick: () => formModal('Add', fields, {}, async d => { await api('POST', base, d); toast('Added'); load(); }) }, '+ Add')),
          table([...columns, ''], data.map(item => [...rowCells(item), h('div', { class: 'row' },
            h('button', { class: 'btn alt small', onclick: () => formModal('Edit', fields, item, async d => { await api('PUT', base + '/' + item.id, d); toast('Saved'); load(); }) }, 'Edit'),
            h('button', { class: 'btn danger small', onclick: () => confirmBox('Delete this item?', async () => { try { await api('DELETE', base + '/' + item.id); toast('Deleted'); load(); } catch (ex) { toast(ex.message, true); } }) }, 'Delete'))]), 'Nothing here yet.'));
      }
      await load();
      return root;
    };
  }
  const adminTips = contentAdmin('tips', 'Safety tips', 'These appear on the website and in the mobile app.',
    [{ key: 'title', label: 'Title', required: true }, { key: 'category', label: 'Category (e.g. Planning)' }, { key: 'body', label: 'Advice', type: 'textarea', required: true }],
    ['Title', 'Category', 'Advice'], t => [t.title, badge(t.category), t.body]);
  const adminHelplines = contentAdmin('helplines', 'Helplines', 'Emergency numbers shown to every user. Check them for your area.',
    [{ key: 'name', label: 'Name', required: true }, { key: 'number', label: 'Number', type: 'tel', required: true }, { key: 'description', label: 'Description' }],
    ['Name', 'Number', 'Description'], l => [l.name, l.number, l.description || '—']);


  // ---------- live sharing, medical profile, nearby help ----------
  const getPosition = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot find your location.'));
    navigator.geolocation.getCurrentPosition(p => resolve(p.coords), () => reject(new Error('Could not get your location. Allow location access in the browser.')), { timeout: 10000 });
  });
  const trackLink = token => `${location.origin}/track.html?t=${token}`;

  async function userLive() {
    const root = h('div', {});
    async function show() {
      const { session } = await api('GET', '/tracking/mine');
      if (!session) return showForm();
      const link = trackLink(session.token);
      const note = h('div', { class: 'muted small' }, 'Waiting for the first location…');
      let lastSent = 0;
      const send = async c => {
        if (Date.now() - lastSent < 15000) return; lastSent = Date.now();
        try { await api('POST', `/tracking/${session.token}/location`, { latitude: c.latitude, longitude: c.longitude });
          note.textContent = 'Location sent at ' + new Date().toLocaleTimeString(); }
        catch (ex) { note.textContent = ex.message; }
      };
      if (navigator.geolocation) liveWatch = navigator.geolocation.watchPosition(p => send(p.coords), () => { note.textContent = 'Allow location access to share your position.'; }, { enableHighAccuracy: true });
      else note.textContent = 'This browser cannot share location. Use the mobile app instead.';
      root.replaceChildren(
        h('h1', {}, 'Live location sharing'),
        h('div', { class: 'card' },
          h('div', { class: 'row' }, badge(session.status), session.destination ? h('b', {}, 'To: ' + session.destination) : null),
          session.eta ? h('p', { class: 'muted' }, 'Expected arrival: ' + fmt(session.eta)) : null,
          h('label', {}, 'Link for your trusted contacts'),
          h('div', { class: 'row' }, h('input', { value: link, readonly: true, style: 'flex:1;min-width:220px' }),
            h('button', { class: 'btn alt', onclick: async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch (_) { toast('Copy the link manually', true); } } }, 'Copy')),
          h('p', { class: 'muted small' }, 'Anyone with this link can see your location until you stop sharing. Keep this page open while sharing.'),
          note,
          h('div', { class: 'row', style: 'margin-top:1rem' },
            session.eta ? h('button', { class: 'btn ok', onclick: async () => { await api('POST', `/tracking/${session.token}/arrived`); stopWatch(); toast('Marked as arrived'); show(); } }, 'I arrived safely') : null,
            h('button', { class: 'btn danger', onclick: async () => { await api('POST', `/tracking/${session.token}/stop`); stopWatch(); toast('Sharing stopped'); show(); } }, 'Stop sharing'))));
    }
    function showForm() {
      const dest = h('input', { placeholder: 'Where are you going? (optional)' });
      const eta = h('select', { value: '' }, [['', 'No arrival time (live sharing only)'], ['15', 'Arrive within 15 minutes'], ['30', 'Arrive within 30 minutes'], ['60', 'Arrive within 1 hour'], ['120', 'Arrive within 2 hours']].map(([v, l]) => h('option', { value: v }, l)));
      const dur = h('select', { value: '120' }, [['30', '30 minutes'], ['60', '1 hour'], ['120', '2 hours'], ['240', '4 hours']].map(([v, l]) => h('option', { value: v }, l)));
      const err = h('div', { class: 'error' });
      root.replaceChildren(h('h1', {}, 'Live location sharing'),
        h('p', { class: 'muted' }, 'Let trusted people follow your trip. Add an arrival time to turn it into a journey: if you are late, the link shows OVERDUE and the app starts an alert.'),
        h('div', { class: 'card' }, h('form', { onsubmit: async e => { e.preventDefault(); err.textContent = '';
          try { await api('POST', '/tracking/start', { destination: dest.value, eta_minutes: eta.value || undefined, share_minutes: dur.value }); show(); }
          catch (ex) { err.textContent = ex.message; } } },
          h('label', {}, 'Destination'), dest, h('label', {}, 'Journey monitoring'), eta, h('label', {}, 'Share location for'), dur, err,
          h('div', { style: 'margin-top:1rem' }, h('button', { class: 'btn', type: 'submit' }, 'Start sharing')))));
    }
    await show();
    return root;
  }

  async function medicalPage() {
    const { medical: m } = await api('GET', '/medical');
    const groups = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    const f = {
      blood: h('select', { value: m.blood_group }, groups.map(g => h('option', { value: g }, g || 'Not set'))),
      allergies: h('textarea', { value: m.allergies }), conditions: h('textarea', { value: m.conditions }), meds: h('textarea', { value: m.medications }),
      note: h('textarea', { value: m.emergency_note }), doc: h('input', { value: m.doctor_name }), docPhone: h('input', { value: m.doctor_phone, type: 'tel' }),
      share: h('input', { type: 'checkbox', style: 'width:auto' }),
    };
    f.share.checked = !!m.share_in_alerts;
    const err = h('div', { class: 'error' });
    return h('div', {}, h('h1', {}, 'Emergency medical ID'), h('p', { class: 'muted' }, 'Information that can help responders. It is private unless you switch on sharing below.'),
      h('div', { class: 'card' }, h('form', { onsubmit: async e => { e.preventDefault(); err.textContent = '';
        try { await api('PUT', '/medical', { blood_group: f.blood.value, allergies: f.allergies.value, conditions: f.conditions.value, medications: f.meds.value,
          emergency_note: f.note.value, doctor_name: f.doc.value, doctor_phone: f.docPhone.value, share_in_alerts: f.share.checked }); toast('Medical ID saved'); }
        catch (ex) { err.textContent = ex.message; } } },
        h('label', {}, 'Blood group'), f.blood, h('label', {}, 'Allergies'), f.allergies, h('label', {}, 'Medical conditions'), f.conditions,
        h('label', {}, 'Medicines'), f.meds, h('label', {}, 'Emergency note'), f.note, h('label', {}, 'Doctor name'), f.doc, h('label', {}, 'Doctor phone'), f.docPhone,
        h('label', { style: 'display:flex;gap:.5rem;align-items:center;margin-top:1rem' }, f.share, 'Show this on my live-tracking link and in my alert messages'),
        err, h('div', { style: 'margin-top:1rem' }, h('button', { class: 'btn', type: 'submit' }, 'Save medical ID')))));
  }

  async function nearbyPage() {
    const type = h('select', { value: 'hospital' }, [['hospital', 'Hospitals and clinics'], ['police', 'Police stations'], ['fire', 'Fire stations'], ['pharmacy', 'Pharmacies'], ['other', 'Other places added by the admin']].map(([v, l]) => h('option', { value: v }, l)));
    const radius = h('select', { value: '5' }, ['1', '3', '5', '10', '25'].map(r => h('option', { value: r }, r + ' km')));
    const box = h('div', {}, empty('Press “Find near me” to search.'));
    let pos = null;
    async function search() {
      if (!pos) return;
      box.replaceChildren(empty('Searching…'));
      try {
        const r = await api('GET', `/places/nearby?lat=${pos.latitude}&lng=${pos.longitude}&type=${type.value}&radius_km=${radius.value}`);
        box.replaceChildren(r.warning ? h('p', { class: 'muted' }, r.warning) : null, table(['Name', 'Distance', 'Phone', 'Source', ''],
          r.places.map(p => [h('div', {}, h('b', {}, p.name), p.address ? h('div', { class: 'muted small' }, p.address) : null), p.distance_km + ' km',
            p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^+0-9]/g, '') }, p.phone) : '—', badge(p.source === 'osm' ? 'OpenStreetMap' : 'admin'),
            h('a', { class: 'btn alt small', style: 'text-decoration:none', href: `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}&travelmode=walking`, target: '_blank', rel: 'noopener' }, 'Directions')]),
          'Nothing found within this distance.'));
      } catch (ex) { box.replaceChildren(empty(ex.message)); }
    }
    type.addEventListener('change', search); radius.addEventListener('change', search);
    return h('div', {}, h('h1', {}, 'Nearby emergency services'), h('p', { class: 'muted' }, 'Hospitals, police stations and more around you, from OpenStreetMap and places saved by the admin.'),
      h('div', { class: 'row inline' }, type, radius, h('button', { class: 'btn', onclick: async () => { try { pos = await getPosition(); search(); } catch (ex) { toast(ex.message, true); } } }, 'Find near me')),
      h('div', { style: 'height:.8rem' }), box);
  }

  async function adminLive() {
    const root = h('div', {});
    async function load() {
      const { sessions } = await api('GET', '/admin/tracking');
      root.replaceChildren(h('div', { class: 'row between' }, h('div', {}, h('h1', {}, 'Live sessions'), h('p', { class: 'muted' }, 'People who are sharing their location right now. Overdue journeys are shown in red.')),
        h('button', { class: 'btn alt', onclick: load }, 'Refresh')),
        table(['User', 'Status', 'Destination', 'Expected arrival', 'Battery', 'Last update', 'Location'],
          sessions.map(s => [s.user_name, badge(s.status), s.destination || '—', s.eta ? fmt(s.eta) : '—', s.last_battery == null ? '—' : s.last_battery + '%', fmt(s.last_update), mapLink(s.last_latitude, s.last_longitude)]),
          'Nobody is sharing right now.'));
    }
    await load();
    return root;
  }
  const adminPlaces = contentAdmin('places', 'Emergency places', 'Hospitals, police stations and other places you add here are always shown in “Nearby help”.',
    [{ key: 'type', label: 'Type', type: 'select', options: ['hospital', 'police', 'fire', 'pharmacy', 'other'] }, { key: 'name', label: 'Name', required: true },
      { key: 'phone', label: 'Phone', type: 'tel' }, { key: 'address', label: 'Address' }, { key: 'latitude', label: 'Latitude', type: 'number', required: true }, { key: 'longitude', label: 'Longitude', type: 'number', required: true }],
    ['Name', 'Type', 'Phone', 'Location'], p => [p.name, badge(p.type), p.phone || '—', mapLink(p.latitude, p.longitude)], '/admin/places');

  // ---------- layout + router ----------
  const NAV = {
    user: [['dashboard', 'Dashboard'], ['alerts', 'My alerts'], ['contacts', 'Contacts'], ['live', 'Live sharing'], ['nearby', 'Nearby help'], ['community', 'Community'], ['medical', 'Medical ID'], ['tips', 'Safety tips'], ['helplines', 'Helplines'], ['account', 'Account']],
    admin: [['dashboard', 'Dashboard'], ['users', 'Users'], ['alerts', 'Alerts'], ['reports', 'Reports'], ['live', 'Live sessions'], ['places', 'Places'], ['tips', 'Tips'], ['helplines', 'Helplines'], ['account', 'Account']],
  };
  const PAGES = {
    user: { dashboard: userDashboard, alerts: userAlerts, contacts: userContacts, live: userLive, nearby: nearbyPage, medical: medicalPage, community: communityPage, tips: tipsPage, helplines: helplinesPage, account: accountPage },
    admin: { dashboard: adminDashboard, users: adminUsers, alerts: adminAlerts, reports: adminReports, live: adminLive, places: adminPlaces, tips: adminTips, helplines: adminHelplines, account: accountPage },
  };

  let liveWatch = null;
  function stopWatch() { if (liveWatch !== null && navigator.geolocation) navigator.geolocation.clearWatch(liveWatch); liveWatch = null; }

  async function render() {
    stopWatch();
    if (!state.user) return authScreen();
    const role = state.user.role === 'admin' ? 'admin' : 'user';
    const current = (location.hash.replace(/^#\/?/, '') || 'dashboard');
    const name = PAGES[role][current] ? current : 'dashboard';
    const main = h('main', {}, h('div', { class: 'muted' }, 'Loading…'));
    $app().replaceChildren(h('div', { class: 'shell' },
      h('nav', { class: 'sidebar' }, h('div', { class: 'logo' }, h('span', {}, '🛡'), 'SafeWalk'),
        NAV[role].map(([id, label]) => h('a', { class: 'nav' + (id === name ? ' active' : ''), href: '#/' + id }, label)),
        h('div', { class: 'who' }, h('div', { style: 'font-weight:700' }, state.user.name), h('span', { class: 'role' }, role),
          h('div', { style: 'margin-top:.6rem' }, h('button', { class: 'btn alt small', onclick: logout }, 'Log out')))),
      main));
    const myId = ++renderId;
    try {
      const node = await PAGES[role][name]();
      if (myId === renderId) main.replaceChildren(node);
    } catch (ex) {
      if (myId === renderId) main.replaceChildren(h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Something went wrong'), h('div', {}, ex.message)));
    }
  }

  window.addEventListener('hashchange', () => { if (state.user) render(); });
  (async function boot() {
    if (state.token) {
      try { state.user = (await api('GET', '/auth/me')).user; } catch (_) { state.token = null; localStorage.removeItem('sw_token'); }
    }
    render();
  })();
})();
