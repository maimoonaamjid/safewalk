/* Public live-tracking page. Opened from the link a SafeWalk user shares.
   No login needed. Text is inserted with text nodes (no HTML injection). */
(() => {
  'use strict';
  const token = new URLSearchParams(location.search).get('t') || '';
  const root = document.getElementById('track');
  let lastShown = '';
  let frame = null;
  let offset = 0; // server time minus browser time, so countdowns are correct

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'class') el.className = v; else el.setAttribute(k, v); }
    for (const kid of kids.flat(Infinity)) { if (kid === null || kid === undefined || kid === false) continue; el.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); }
    return el;
  }
  const utc = s => Date.parse(String(s).replace(' ', 'T') + 'Z');
  const local = s => (s ? new Date(utc(s)).toLocaleString() : '—');

  function etaText(d) {
    if (!d.eta || ['arrived', 'stopped', 'expired'].includes(d.status)) return null;
    const mins = Math.round((utc(d.eta) - (Date.now() + offset)) / 60000);
    return mins >= 0 ? `Expected to arrive in about ${mins} min (${local(d.eta)})` : `Expected arrival was ${-mins} min ago (${local(d.eta)})`;
  }

  function render(d) {
    offset = utc(d.server_time) - Date.now();
    const banners = {
      active: ['ok', `${d.name} is sharing a live location.`],
      overdue: ['late', `OVERDUE: ${d.name} has not arrived by the expected time. Please call them.`],
      arrived: ['ok', `${d.name} arrived safely.`],
      stopped: ['end', `${d.name} stopped sharing.`],
      expired: ['end', 'This sharing link has expired.'],
    };
    const [kind, text] = banners[d.status] || ['end', d.status];
    const kids = [h('div', { class: 'logo' }, h('span', {}, '🛡'), 'SafeWalk'), h('div', { class: 'banner ' + kind }, text)];

    const eta = etaText(d);
    if (d.destination) kids.push(h('p', {}, h('b', {}, 'Going to: '), d.destination));
    if (eta) kids.push(h('p', { class: d.status === 'overdue' ? 'error' : 'muted' }, eta));

    if (d.last) {
      const { latitude: la, longitude: lo } = d.last;
      const key = `${la},${lo}`;
      if (!frame) frame = h('iframe', { class: 'mapframe', title: 'Map', loading: 'lazy' });
      if (key !== lastShown) {
        lastShown = key;
        const b = `${lo - 0.004},${la - 0.0025},${lo + 0.004},${la + 0.0025}`;
        frame.src = `https://www.openstreetmap.org/export/embed.html?bbox=${b}&layer=mapnik&marker=${la},${lo}`;
      }
      kids.push(frame,
        h('p', { class: 'muted small' }, `Last update: ${local(d.last.time)}` + (d.last.battery != null ? ` · Battery ${d.last.battery}%` : '')),
        h('p', {}, h('a', { href: `https://www.google.com/maps/search/?api=1&query=${la},${lo}`, target: '_blank', rel: 'noopener' }, 'Open in Google Maps'),
          ' · ', h('a', { href: `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}&travelmode=driving`, target: '_blank', rel: 'noopener' }, 'Directions to them')));
    } else {
      kids.push(h('div', { class: 'card muted' }, 'Waiting for the first location…'));
    }

    if (d.medical) {
      const m = d.medical;
      const rows = [['Blood group', m.blood_group], ['Allergies', m.allergies], ['Conditions', m.conditions], ['Medicines', m.medications], ['Note', m.emergency_note], ['Doctor', [m.doctor_name, m.doctor_phone].filter(Boolean).join(' · ')]].filter(r => r[1]);
      if (rows.length) kids.push(h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Medical information (shared by ' + d.name + ')'), rows.map(r => h('div', {}, h('b', {}, r[0] + ': '), r[1]))));
    }
    kids.push(h('p', { class: 'muted small' }, 'This page updates by itself every few seconds. In an emergency call the official helplines.'));
    root.replaceChildren(...kids);
  }

  async function load() {
    try {
      const res = await fetch('/api/tracking/public/' + encodeURIComponent(token));
      const d = await res.json();
      if (!res.ok) { root.replaceChildren(h('div', { class: 'banner end' }, d.error || 'This link is not valid.')); return false; }
      render(d);
      return !['stopped', 'expired', 'arrived'].includes(d.status);
    } catch (_) {
      if (!root.children.length || root.textContent.trim() === 'Loading…') root.replaceChildren(h('div', { class: 'banner end' }, 'Cannot reach the server.'));
      return true;
    }
  }
  (async function loop() {
    const keepGoing = await load();
    if (keepGoing) setTimeout(loop, 5000);
  })();
})();
