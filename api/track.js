// Shipment tracking. Airway bills on invoices and courier numbers on letters are checked through the Parcels
// tracking API (one key, PARCELS_API_KEY in Vercel), and the phone is told when a shipment reaches its
// destination airport or a courier is delivered. A Supabase cron calls "tick" every 30 minutes with x-push-secret;
// each shipment is asked about again only after 3 hours, and a shipment that is delivered is not asked about again.
// Actions: tick (scheduler), check (signed-in user: check everything open now).
const crypto = require('crypto');
const { envv } = require('./_env');
const push = require('./push')._t;
const SB_URL = 'https://ethhzxagxejxfxkzgndk.supabase.co';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV0aGh6eGFneGVqeGZ4a3pnbmRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDg3MDQwNjIsImV4cCI6MjA2NDI4MDA2Mn0.FMCc_AwksmDGQqGdCoazcxIJ7i3635fkrJinx5gNucA';
const PARCELS = 'https://parcelsapp.com/api/v4';
const T = { now: () => new Date(), sleep: ms => new Promise(r => setTimeout(r, ms)), fetch: (...a) => fetch(...a) }; // test hooks
const svcKey = () => envv('SUPABASE_SERVICE_KEY');
const apiKey = () => envv('PARCELS_API_KEY');
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const trim = push.trim;
const EVERY = 3 * 36e5, BACK = 14 * 864e5, FIRST_QUIET = 24 * 36e5, FULL_WAIT = 24 * 36e5;

async function sv(path, opt) {
  const o = opt || {};
  const r = await T.fetch(SB_URL + '/rest/v1/' + path, {
    method: o.method || 'GET',
    headers: Object.assign({ apikey: svcKey(), Authorization: 'Bearer ' + svcKey(), 'Content-Type': 'application/json', Prefer: 'return=representation' }, o.headers || {}),
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) throw new Error((j && (j.message || j.error)) || ('Database said ' + r.status));
  return j;
}
async function pa(path, body) {
  const r = await T.fetch(PARCELS + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + apiKey(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) { const e = new Error((j && (j.message || (j.error && (j.error.message || j.error)))) || ('Parcels said ' + r.status)); e.status = r.status; e.body = j; throw e; }
  return j || {};
}

// a number somewhere in an error body (Parcels nests the allowance details)
function deep(o, k) { if (!o || typeof o !== 'object') return NaN; if (o[k] != null && !isNaN(+o[k])) return +o[k]; for (const v of Object.values(o)) { const n = deep(v, k); if (!isNaN(n)) return n; } return NaN; }
// what counts as an airway bill, and its number written the airline way (157-65069056)
const isAwb = t => /air|awb/i.test(String(t || ''));
const isHouse = n => /h\s*\.?\s*a\.?\s*w\.?\s*b|house/i.test(String(n || ''));
function awbNo(n) { const d = String(n || '').replace(/\D/g, ''); return d.length < 11 ? '' : d.slice(0, 3) + '-' + d.slice(3); }
const key = n => String(n || '').replace(/[^0-9a-z]/gi, '').toUpperCase();

// everything still on its way: airway bills on invoices without a delivery date, and couriers on letters, from the last two weeks
// (the free Parcels plan counts each number once a month, so older shipments, almost always delivered, are left alone)
async function wanted(now) {
  const since = new Date(now.getTime() - BACK).toISOString().slice(0, 10);
  const inv = (await sv('invoices?select=id,invoice_number,invoice_date,bill_type,bill_number,delivery_date,contract_numbers,created_at&bill_number=not.is.null&delivery_date=is.null&or=(invoice_date.gte.' + since + ',created_at.gte.' + since + ')&limit=200')) || [];
  const smp = (await sv('samples?select=id,sample_number,company_name,supplier_name,courier_provider,courier_reference,status,created_at&courier_reference=not.is.null&created_at=gte.' + since + '&limit=200')) || [];
  const out = [];
  inv.forEach(v => { if (!isAwb(v.bill_type) || isHouse(v.bill_number)) return; const n = awbNo(v.bill_number); if (n) out.push({ src: 'invoice', src_id: v.id, number: n, kind: 'awb', carrier: '', rec: v }); });
  smp.forEach(s => { const n = String(s.courier_reference || '').replace(/\s+/g, '').trim(); if (n.length < 6 || /cancel/i.test(s.status || '')) return; out.push({ src: 'sample', src_id: s.id, number: n, kind: 'courier', carrier: s.courier_provider || '', rec: s }); });
  return out.sort((a, b) => String(b.rec.created_at || '').localeCompare(String(a.rec.created_at || '')));
}

// read one answer from Parcels into the fields we keep
const FINAL = ['delivered', 'returned', 'cancelled', 'archive'];
function read(row, sh) {
  const st = Array.isArray(sh.states) ? sh.states : [], top = st[0] || {};
  let status = String(sh.status || 'transit').toLowerCase();
  if (!['transit', 'arrived', 'pickup', 'delivered', 'returned', 'cancelled', 'archive'].includes(status)) status = 'transit';
  const to = sh.toAirport || sh.destinationCode || sh.destination || '';
  // an airway bill counts as arrived once the airline books it in at the destination airport
  if (row.kind === 'awb' && status === 'transit' && sh.toAirport && st.some(e => String(e.station || '').toUpperCase() === String(sh.toAirport).toUpperCase() && /^(ARR|RCF|NFD|AWD|DLV)$/i.test(String(e.event_code || '')))) status = 'arrived';
  const at = top.date ? new Date(top.date) : null;
  return { status, last_state: trim(top.state || top.status || '', 200) || null, last_place: trim(top.location || top.station || '', 80) || null,
    last_at: at && !isNaN(at) ? at.toISOString() : null, to_place: trim(to, 60) || null, carrier: trim(sh.detectedCarrier && (sh.detectedCarrier.name || sh.detectedCarrier) || row.carrier || '', 60) || null,
    done: FINAL.includes(status), error: null };
}

// how far along a shipment is, for telling him once per step
const stage = (kind, s) => s === 'delivered' ? 'delivered' : (s === 'returned' || s === 'cancelled') ? 'problem' : kind === 'awb' && (s === 'arrived' || s === 'pickup') ? 'arrived' : '';
const RANK = { '': 0, arrived: 1, delivered: 2, problem: 2 };

async function message(row, c) {
  const r = c.rec || {}, when = row.last_at ? new Date(row.last_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '';
  if (row.kind === 'awb') {
    let doc = '';
    const cn = (r.contract_numbers || [])[0];
    if (cn) { try { const k = await sv('contracts?select=id&contract_no=eq.' + encodeURIComponent(cn) + '&limit=1'); doc = k && k[0] ? k[0].id : ''; } catch (e) {} }
    const what = ['AWB ' + row.number, r.invoice_number ? 'invoice ' + r.invoice_number : '', cn ? 'contract ' + cn : ''].filter(Boolean).join(' · ');
    const s = stage('awb', row.status);
    return { title: s === 'delivered' ? 'Shipment delivered' + (row.to_place ? ' at ' + row.to_place : '') : 'Shipment reached ' + (row.to_place || 'its destination') + (when ? ', ' + when : ''),
      body: trim(what, 140), url: doc ? '/app?doc=' + doc : '/app?go=orders', tag: 'trk-' + row.id };
  }
  const s = stage('courier', row.status), cr = (row.carrier || r.courier_provider || 'Courier').replace(/^dhl$/i, 'DHL').replace(/^fedex$/i, 'FedEx');
  const what = [cr + ' ' + row.number, r.sample_number ? 'letter ' + r.sample_number : '', r.company_name ? 'to ' + r.company_name : ''].filter(Boolean).join(' · ');
  return { title: s === 'delivered' ? 'Courier delivered' + (when ? ', ' + when : '') : 'Courier ' + (row.status === 'returned' ? 'returned' : 'cancelled'),
    body: trim(what, 140), url: '/app?doc=' + row.src_id, tag: 'trk-' + row.id };
}

async function tick(opt) {
  const o = opt || {}, now = T.now(), out = { open: 0, asked: 0, updated: 0, sent: 0 };
  if (!apiKey()) return Object.assign(out, { off: 'PARCELS_API_KEY is not set in Vercel' });
  const C = await wanted(now);
  const have = (await sv('ship_track?select=*&limit=1000')) || [];
  const by = {}; have.forEach(r => { by[r.src + ':' + r.src_id + ':' + r.number] = r; });
  const fresh = C.filter(c => !by[c.src + ':' + c.src_id + ':' + c.number]);
  if (fresh.length) {
    const made = await sv('ship_track?on_conflict=src,src_id,number', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: fresh.map(c => ({ src: c.src, src_id: c.src_id, number: c.number, kind: c.kind, carrier: c.carrier || null })) });
    (made || []).forEach(r => { by[r.src + ':' + r.src_id + ':' + r.number] = r; });
  }
  // still open, or finished with news not yet sent (held overnight)
  const owe = r => RANK[stage(r.kind, r.status)] > RANK[r.notified || ''];
  const open = C.map(c => Object.assign(c, { row: by[c.src + ':' + c.src_id + ':' + c.number] })).filter(c => c.row && (!c.row.done || owe(c.row)));
  out.open = open.filter(c => !c.row.done).length;
  if (!open.length) return out;

  // an earlier request may still be being answered; otherwise ask again for anything not checked for 3 hours
  const pend = open.filter(c => !c.row.done && c.row.req_id && c.row.req_at && now - new Date(c.row.req_at) < 40 * 6e4);
  const due = open.filter(c => !c.row.done && !pend.includes(c) && (o.force || !c.row.checked_at || now - new Date(c.row.checked_at) > EVERY)).slice(0, 60);
  const results = [];
  const collect = j => (j.results || []).forEach(x => { if (x && x.state === 'completed') results.push(x); });
  const reqs = {};
  pend.forEach(c => { reqs[c.row.req_id] = (reqs[c.row.req_id] || []).concat(c); });
  const full = P0 => P0.track_full_at && now - new Date(P0.track_full_at) < FULL_WAIT;
  const P = ((await sv('push_prefs?id=eq.1&select=*')) || [])[0] || {};
  if (due.length && full(P) && !o.force) { out.full = true; due.length = 0; }
  if (due.length) {
    let nums = [...new Set(due.map(c => c.number))], j;
    // the plan has a monthly allowance: when it is short, ask for the newest shipments it can still take
    try { j = await pa('/trackings', { language: 'en', shipments: nums.map(n => ({ tracking_number: n })) }); }
    catch (e) {
      if (e.status !== 402) throw e;
      const av = deep(e.body, 'available');
      await sv('push_prefs?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { track_full_at: now.toISOString() } });
      out.full = true;
      if (!(av > 0)) { due.forEach(c => { c.rejected = 'The free tracking allowance for this month is used up'; }); nums = []; }
      else { nums = nums.slice(0, av); j = await pa('/trackings', { language: 'en', shipments: nums.map(n => ({ tracking_number: n })) }); due.filter(c => !nums.includes(c.number)).forEach(c => { c.rejected = 'The free tracking allowance for this month is used up'; }); }
    }
    j = j || {};
    out.asked = nums.length;
    collect(j);
    if (j.request_id && !j.done) {
      reqs[j.request_id] = due;
      await sv('ship_track?id=in.(' + due.map(c => c.row.id).join(',') + ')', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { req_id: j.request_id, req_at: now.toISOString() } });
    }
    (j.rejected || []).forEach(x => { const n = key(x.tracking_number || x); due.filter(c => key(c.number) === n).forEach(c => { c.rejected = trim(x.reason || x.message || 'Not a number the trackers know', 120); }); });
  }
  // wait for the answers, up to about 40 seconds; whatever is not ready is picked up by the next tick
  const ids = Object.keys(reqs);
  for (let i = 0; i < 12 && ids.length; i++) {
    await T.sleep(i ? 3000 : 1500);
    for (const id of ids.slice()) {
      try { const j = await pa('/trackings/' + encodeURIComponent(id)); collect(j); if (j.done) ids.splice(ids.indexOf(id), 1); }
      catch (e) { if (e.status === 404) ids.splice(ids.indexOf(id), 1); else throw e; }
    }
  }
  const finished = new Set(Object.keys(reqs).filter(id => !ids.includes(id)));

  const tz = P.tz || 'Asia/Kolkata', hr = push.here(tz, now).hour, night = P.quiet !== false && (hr >= 22 || hr < 7);
  let K = null;
  const touched = new Set();
  for (const c of open) {
    const got = results.find(x => key(x.tracking_number) === key(c.number));
    let patch = null;
    if (got && got.shipment) patch = read(c, got.shipment);
    else if (got || (c.rejected && due.includes(c))) patch = { error: c.rejected || 'No news from the carrier yet' };
    else if (due.includes(c) || (c.row.req_id && finished.has(c.row.req_id))) patch = c.row.req_id && finished.has(c.row.req_id) ? { error: 'No news from the carrier yet' } : null;
    if (!patch && !(c.row.done && owe(c.row))) continue;
    if (patch) Object.assign(patch, { checked_at: now.toISOString(), updated_at: now.toISOString(), req_id: null, req_at: null });
    else patch = { updated_at: now.toISOString() };
    const row = Object.assign({}, c.row, patch);
    // tell him once per step; on the first look, something that happened more than a day ago is noted, not sent
    const s = stage(c.kind, row.status);
    if (RANK[s] > RANK[c.row.notified || '']) {
      const old = !c.row.checked_at && row.last_at && now - new Date(row.last_at) > FIRST_QUIET;
      if (old || P.ships === false) patch.notified = s;
      else if (!night) {
        K = K || await push.keys();
        out.sent += await push.once(K, 'trk:' + c.row.id + ':' + s, 'ship', await message(row, c));
        patch.notified = s;
      }
    }
    await sv('ship_track?id=eq.' + c.row.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: patch });
    out.updated++; touched.add(c.row.id);
  }
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  if (!svcKey()) return res.status(500).json({ error: 'SUPABASE_SERVICE_KEY is not set in Vercel.' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } } b = b || {};
  try {
    if (b.action === 'tick') {
      const k = await push.keys(), got = String(req.headers['x-push-secret'] || '');
      if (!got || !same(got, k.secret)) return res.status(401).json({ error: 'Wrong secret' });
      return res.status(200).json(Object.assign({ ok: true }, await tick()));
    }
    const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tok) return res.status(401).json({ error: 'Please sign in again.' });
    const u = await T.fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_ANON, Authorization: 'Bearer ' + tok } });
    if (!u.ok) return res.status(401).json({ error: 'Please sign in again.' });
    if (b.action === 'check') {
      if (!apiKey()) return res.status(200).json({ ok: false, off: true, error: 'Tracking is not switched on yet: add PARCELS_API_KEY in Vercel.' });
      return res.status(200).json(Object.assign({ ok: true }, await tick({ force: true })));
    }
    return res.status(400).json({ error: 'Unknown request.' });
  } catch (e) {
    return res.status(502).json({ error: e.status === 402 ? 'The Parcels plan has run out of shipments for this month.' : e.status === 401 || e.status === 403 ? 'Parcels did not accept the key. Check PARCELS_API_KEY in Vercel.' : (e.message || 'That did not work.') });
  }
};
module.exports._t = { T, tick, read, stage, awbNo, isHouse, wanted, message };
