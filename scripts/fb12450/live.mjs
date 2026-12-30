// FB12450-FB12454 (t199): node live.mjs <app tree with its npm packages> [port] [section letter]: a bought part stored without a status, or with an odd
// spelling of a not-yet-bought word ("new", " New "), is owed (2 x 50 + 14% = 114); no write may lower its unit cost, quantity or tax percent.
// The app's own server.js, small made-up data, cloud stores and mail off. Every case has its own supplier and order. Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5493), only = process.argv[4] || '';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', NONE = '(none)';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const cases = [], add = (n, c) => cases.push({ n, type: 'MANUFACTURING', was: 114, now: c.was ?? 114, extra: {}, set: {}, line: {}, ...c });
const show = (s) => (s === NONE ? 'no status' : `"${s}"`);

const LOW = [['unit cost 0', { unitCost: 0 }], ['unit cost 40', { unitCost: 40 }], ['quantity 1', { quantity: 1 }], ['tax 0', { taxPercent: 0 }]], ODD = [NONE, '', 'new', ' New ', 'rfp sent'];
for (const st of ODD) for (const [n, set] of LOW) for (const way of ['save', 'line edit', 'update part']) add(`A: stored ${show(st)}, ${way} sends ${n}`, { way, st, set, refused: true });
for (const way of ['save', 'line edit']) for (const st of [NONE, 'new']) {
  add(`A: stored ${show(st)}, ${way} sends unit cost 0 and "ORDERED"`, { way, st, set: { unitCost: 0, status: 'ORDERED' }, refused: true });
  add(`A: stored ${show(st)}, trade line, ${way} sends unit cost 0`, { way, st, type: 'TRADING', set: { unitCost: 0 }, refused: true });
}
for (const way of ['save', 'line edit', 'line quantity only']) for (const st of ODD) add(`B: trade line, stored ${show(st)}, ${way}: line quantity 2 to 1`, { type: 'TRADING', way, st, line: { quantity: 1 }, refused: true });
for (const way of ['save', 'line edit']) for (const st of [NONE, 'new']) add(`B: line 1 made here, part of 2 stored ${show(st)}, ${way} sets it to trade`, { way, st, lineQty: 1, line: { productionType: 'TRADING' }, refused: true });
for (const way of ['save', 'line edit', 'line note only', 'put on hold']) for (const st of [NONE, 'new', '']) add(`C: older trade line of 1 with a part of 2 stored ${show(st)}, ${way}: the part keeps its 2`, { type: 'TRADING', way, st, lineQty: 1, line: { notes: 'made-up' } });
for (const way of ['save', 'line edit']) for (const st of [NONE, 'new']) {
  add(`D: stored ${show(st)}, ${way} unchanged`, { way, st });
  add(`D: stored ${show(st)}, ${way} sends unit cost 60`, { way, st, set: { unitCost: 60 }, now: 136.8 });
  add(`D: trade line, stored ${show(st)}, ${way}: line quantity 2 to 3`, { type: 'TRADING', way, st, line: { quantity: 3 }, now: 171 });
}
for (const [n, set] of LOW) for (const way of ['save', 'line edit']) add(`D: stored "NEW", ${way} sends ${n}: free as before`, { way, st: 'NEW', set, was: 0, now: 0 });
for (const way of ['save', 'line edit']) add(`D: trade line, stored "NEW", ${way}: line quantity 2 to 1: free as before`, { type: 'TRADING', way, st: 'NEW', line: { quantity: 1 }, was: 0, now: 0 });
for (const way of ['save', 'line edit']) add(`D: trade line, stored "ORDERED", ${way}: line quantity 2 to 1: refused as before`, { type: 'TRADING', way, st: 'ORDERED', line: { quantity: 1 }, refused: true });
// a second part of 1 x 20 + 14% = 22.8 beside the first
for (const way of ['save', 'line edit']) for (const noId of [false, true]) for (const st of [NONE, 'new']) {
  const two = { way, st, noId, second: true, was: 136.8 }, how = `${noId ? 'no ids' : 'with ids'}, both stored ${show(st)}, ${way}`;
  add(`E: two parts, ${how}: sent in the other order`, { ...two, swap: true, now: 136.8 });
  add(`E: two parts, ${how}: the other order and unit cost 40`, { ...two, swap: true, set: { unitCost: 40 }, refused: true });
}

const run = cases.filter(c => c.n.startsWith(only)), suppliers = [], orders = [];
run.forEach((c, i) => {
  c.id = `X${i}`;
  const p = { id: `p${c.id}`, componentNumber: `PN-${c.id}`, description: `piece ${c.id}`, quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, supplierId: `s${c.id}`, supplierName: `Sup ${c.id}`, source: 'PROCUREMENT', receivedQty: 0, ...c.extra, statusUpdatedAt: T, ...(c.st === NONE ? {} : { status: c.st }) };
  const parts = [p]; if (c.second) parts.push({ ...p, id: `q${c.id}`, componentNumber: `QN-${c.id}`, description: `other ${c.id}`, quantity: 1, unitCost: 20 });
  if (c.noId) parts.forEach(x => { delete x.id; });
  const line = (id, components, quantity = 2) => ({ id, orderNumber: `L-${id}`, description: `goods ${id}`, quantity, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: c.type, isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [], components });
  suppliers.push({ id: `s${c.id}`, name: `Sup ${c.id}`, priceList: [], logs: [] });
  orders.push({ id: `T${c.id}`, internalOrderNumber: `INT-${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
    status: 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items: [line(`l${c.id}`, parts, c.lineQty), line(`m${c.id}`, [])] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12450-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  moneyAccounts: [{ id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }], suppliers, customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory: [], orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const round = (x) => Math.round((Number(x) || 0) * 100) / 100;
// the debt twice: in the supplier ledger and in the payables of the stored data
const owed = async (c) => { const l = (await call('GET', `/api/v1/supplier-ledger/s${c.id}`)).json, d = read(), ap = computePayables({ ...d, orders: d.orders.filter(o => o.id === `T${c.id}`) });
  const rows = Array.isArray(ap) ? ap : ap.rows || ap.payables || ap.pos || Object.values(ap).find(Array.isArray) || []; return [round(l?.summary?.totalCommitted), round(rows.reduce((t, r) => t + (Number(r.committed ?? r.totalCommitted ?? r.total ?? r.gross ?? r.amount) || 0), 0))]; };
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  const all = (await call('GET', '/api/v1/orders')).json;
  for (const c of run) {
    const O = `T${c.id}`, itemId = `l${c.id}`, compId = `p${c.id}`, url = `/api/v1/orders/${O}`, o = all.find(x => x.id === O), [l, other] = o.items, problems = [], before = J(read().orders.find(x => x.id === O).items);
    const sent = l.components.map((x, k) => (k ? x : { ...x, ...c.set })); if (c.swap) sent.reverse();
    const line = { ...l, ...c.line, components: sent };
    const was = await owed(c), edit = (body) => call('PUT', `${url}/items/${itemId}`, body);
    const r = await { save: () => call('PUT', url, { ...o, items: [line, other] }), 'line edit': () => edit(line), 'line quantity only': () => edit({ quantity: line.quantity }), 'line note only': () => edit({ notes: 'made-up' }),
      'update part': () => act(O, 'update-component', { itemId, compId, updates: c.set }), 'put on hold': () => act(O, 'toggle-hold') }[c.way]();
    const now = await owed(c);
    if (c.refused) {
      if (r.code !== 400 || !/[\u0600-\u06FF]/.test(r.json?.errorAr || '') || /undefined|null|NaN/.test(r.text)) problems.push(`wanted a refusal in both languages: ${r.code} ${r.text.slice(0, 120)}`);
      if (J(read().orders.find(x => x.id === O).items) !== before) problems.push('the order changed');
    } else if (r.code !== 200) problems.push(`${r.code} ${r.text.slice(0, 200)}`);
    if (was.some(x => x !== c.was) || now.some(x => x !== c.now)) problems.push(`owed (ledger, payables) ${was} -> ${now}, wanted ${c.was} -> ${c.now}`);
    if (problems.length) wrong++;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${c.n}${problems.length ? ': ' + problems.join('; ') : ''}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12450-FB12454: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
