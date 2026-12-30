// FB12020-FB12028: node live.mjs <app tree with its npm packages> [port] [section, as "A:"]: set-production-type to OUTSOURCING on a line whose part owes
// money and has no status, on the app's own server.js with small made-up data (cloud stores and mail off; the login is made per run). Exit code 1 when an expectation fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5480), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex'), J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const orders = [], cases = [];
const part = (m = {}) => ({ description: 'thing 1', quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', statusUpdatedAt: T, ...m });
const add = (name, type, parts, check, more = {}) => {
  if (only && !name.startsWith(only)) return;
  const id = 'o' + orders.length;
  orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [],
    items: [{ id: id + '_1', orderNumber: '1', description: 'thing 1', quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, logs: [], isAccepted: true, components: parts.map((p, i) => ({ id: `${id}_p${i}`, componentNumber: `C-${id}-${i}`, ...p })) }], ...more });
  cases.push({ id, name, check });
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), file = path.join(dir, 'db.json');
const stored = (id) => JSON.parse(fs.readFileSync(file, 'utf8')).orders.find(o => o.id === id);
const owed = (o) => Math.round(computePayables({ orders: [o], suppliers: [{ id: 's1', name: 'Alpha' }] }).byOrder.reduce((t, x) => t + x.committed, 0) * 100) / 100;
let cookie;
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: J(body) }); return { status: r.status, text: await r.text() }; };
const action = (o, name, payload) => call('POST', `/api/v1/orders/${o.id}/dispatch-action`, { action: name, payload });
const setType = (o, type) => action(o, 'set-production-type', { itemId: o.items[0].id, type });
const WAYS = { action: (o) => setType(o, 'OUTSOURCING'), order: (o) => call('PUT', `/api/v1/orders/${o.id}`, { ...o, items: [{ ...o.items[0], productionType: 'OUTSOURCING' }] }),
  line: (o) => call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, { ...o.items[0], productionType: 'OUTSOURCING' }), lineType: (o) => call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, { productionType: 'OUTSOURCING' }) };
const is = (what, got, want) => { if (J(got) !== J(want)) throw new Error(`${what}: ${J(got)?.slice(0, 200)} instead of ${J(want)}`); };
// Only the action marks the part as outsourcing request; the saves leave the mark as it is.
const kept = (amount, way = WAYS.action) => async (o) => {
  const r = await way(o); is('answer', [r.status, r.status === 200 ? '' : r.text.slice(0, 160)], [200, '']);
  const n = stored(o.id), l = n.items[0], p = l.components.find(c => c.id === o.items[0].components[0].id);
  is('type', l.productionType, 'OUTSOURCING'); is('supplier', [p?.supplierId, p?.supplierName], ['s1', 'Alpha']); is('part', [p.quantity, p.unitCost], [2, 50]); if (way === WAYS.action) is('mark', p.isOutsourcingRequest, true); is('owed', owed(n), amount);
  return n;
};
const refused = (type, words) => async (o) => {
  const r = await setType(o, type), b = JSON.parse(r.text); is('answer', r.status, 400);
  if (!words.test(b.error || '') || !/[؀-ۿ]/.test(b.errorAr || '')) throw new Error('text: ' + r.text.slice(0, 200));
  is('order', stored(o.id), o);
};
const MONEY = /money is owed to the supplier/, PO = /an issued supplier PO/;
const NONE = { absent: {}, null: { status: null }, empty: { status: '' }, 'with a PO number': { poNumber: 'PO-1' } };
for (const [k, m] of Object.entries(NONE)) for (const type of ['TRADING', undefined]) add(`A: status ${k}, line type ${type}`, type, [part(m)], async (o) => { const n = await kept(114)(o); is('log', n.logs.some(x => x.message === 'Item 1 set to OUTSOURCING.'), true); });
add('A: a logged order moves to technical review', 'TRADING', [part()], async (o) => is('status', (await kept(114)(o)).status, 'TECHNICAL_REVIEW'), { status: 'LOGGED' });
add('A: the type in lower case with blanks', 'TRADING', [part()], kept(114, (o) => setType(o, '  outsourcing ')));
for (const blanketOrder of [false, true]) for (const type of ['TRADING', 'MANUFACTURING']) for (const w of Object.keys(WAYS)) add(`B: ${blanketOrder ? 'blanket' : 'normal'} ${type} by ${w}`, type, [part()], kept(114, WAYS[w]), { blanketOrder });
for (const t of ['MANUFACTURING', 'TRADING']) add(`C: TRADING to ${t}, no status`, 'TRADING', [part()], refused(t, MONEY));
for (const t of ['MANUFACTURING', 'OUTSOURCING']) add(`C: ${t} to TRADING, no status`, t, [part()], refused('TRADING', MONEY));
add('D: ordered with a PO', 'TRADING', [part({ status: 'ORDERED', poNumber: 'PO-1' })], refused('OUTSOURCING', PO));
add('D: ordered without a PO number', 'TRADING', [part({ status: 'ORDERED' })], refused('OUTSOURCING', /Refused/));
add('D: a part with no status beside an ordered one', 'TRADING', [part(), part({ status: 'ORDERED', poNumber: 'PO-1' })], refused('OUTSOURCING', PO));
add('D: a part with no status beside a PO part that costs nothing', 'TRADING', [part(), part({ status: 'ORDERED', poNumber: 'PO-1', unitCost: 0 })], refused('OUTSOURCING', PO));
for (const [k, m] of Object.entries({ new: { status: 'NEW' }, offer: { status: 'PENDING_OFFER' }, 'no cost': { unitCost: 0 }, cancelled: { status: 'CANCELLED' } })) add(`E: nothing owed, ${k}`, 'TRADING', [part(m)], async (o) => {
  const r = await setType(o, 'OUTSOURCING'); is('answer', r.status, 200); const n = stored(o.id); is('type', n.items[0].productionType, 'OUTSOURCING'); is('owed', owed(n), 0); is('supplier', n.items[0].components.filter(c => c.supplierId).length, 0);
});
add('F: two parts with no status', 'TRADING', [part(), part({ description: 'two' })], async (o) => is('parts', (await kept(228)(o)).items[0].components.length, 2));
add('F: beside a part not bought yet', 'TRADING', [part(), part({ description: 'two', status: 'NEW' })], kept(114));
add('F: saved again after the change', 'TRADING', [part()], async (o) => { const n = await kept(114)(o); await kept(114, (x) => call('PUT', `/api/v1/orders/${x.id}`, x))(n); });
add('F: the change sent twice', 'TRADING', [part()], async (o) => { await kept(114)(await kept(114)(o)); });
add('F: back to TRADING is refused', 'TRADING', [part()], async (o) => refused('TRADING', MONEY)(await kept(114)(o)));
// The study ends, the part reads RUNNING_OUTSOURCING_CONTRACT, and a return to Logged may not drop it.
const running = (way) => async (o) => {
  let n = await kept(114, WAYS[way])(o);
  if (n.status === 'TECHNICAL_REVIEW') { is('study', (await action(n, 'finalize-study', {})).status, 200); n = stored(o.id); }
  is('part status', n.items[0].components[0].status, 'RUNNING_OUTSOURCING_CONTRACT'); is('owed after the study', owed(n), 114); return n;
};
const back = { action: (n) => action(n, 'rollback-to-logged', { reason: 'made-up' }), save: (n) => call('PUT', `/api/v1/orders/${n.id}`, { ...n, status: 'LOGGED' }) };
for (const type of ['TRADING', 'MANUFACTURING']) for (const w of Object.keys(WAYS)) for (const receivedQty of [0, 1]) for (const b of Object.keys(back)) for (const status of ['WAITING_SUPPLIERS', 'TECHNICAL_REVIEW'])
  add(`G: ${type} by ${w}, ${receivedQty} delivered, from ${status}, back by ${b}`, type, [part(receivedQty ? { receivedQty } : {})], async (o) => {
    const n = await running(w)(o), r = await back[b](n); is('back', r.status, 400); if (!/[؀-ۿ]/.test(JSON.parse(r.text).errorAr || '')) throw new Error('no Arabic text'); is('order', stored(o.id), n); is('owed', owed(stored(o.id)), 114);
  }, { status });
const cancelPo = (n) => action(n, 'cancel-component-po', { itemId: n.items[0].id, compId: n.items[0].components[0].id, reason: 'made-up' });
add('H: nothing delivered, Cancel PO, then back to Logged', 'TRADING', [part()], async (o) => { const n = await running('action')(o); is('cancel', (await cancelPo(n)).status, 200); is('back', (await back.action(stored(o.id))).status, 200); is('status', stored(o.id).status, 'LOGGED'); is('owed', owed(stored(o.id)), 0); });
add('H: one unit delivered, Cancel PO is refused', 'TRADING', [part({ receivedQty: 1 })], async (o) => { const n = await running('action')(o); is('cancel', (await cancelPo(n)).status, 400); is('owed', owed(stored(o.id)), 114); });
for (const [k, m] of Object.entries({ 'no supplier': { supplierId: undefined, supplierName: undefined }, 'no cost': { unitCost: 0 } })) add(`H: ${k}, nothing owed, back to Logged`, 'OUTSOURCING', [part({ status: 'RUNNING_OUTSOURCING_CONTRACT', ...m })], async (o) => { const r = await back.action(o); is('back', [r.status, r.status === 200 ? '' : r.text.slice(0, 160)], [200, '']); is('status', stored(o.id).status, 'LOGGED'); });
add('I: the line quantity is not lowered below the owed units', 'TRADING', [part()], async (o) => { const n = await running('action')(o), r = await action(n, 'alter-line-item-qty', { itemId: n.items[0].id, newQty: 1, reason: 'made-up' }); is('answer', r.status, 400); is('order', stored(o.id), n); });
add('I: a kept part beside a part of a stock order that is gone', 'TRADING', [part(), part({ description: 'two', status: 'NEW', supplierId: undefined, supplierName: undefined, allocatedFromStockOrderId: 'gone' })], async (o) => is('parts', (await kept(114)(o)).items[0].components.length, 2));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha' }], customers: [{ id: 'c1', name: 'Customer One' }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = ''; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
try {
  for (let i = 0; i < 600 && !cookie && srv.exitCode === null; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PW, environment: 'live' }) }); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} }
  if (!cookie) throw new Error(out.slice(-1500));
  let bad = 0;
  for (const c of cases) try { await c.check(stored(c.id)); } catch (e) { bad++; console.log('WRONG', c.name, '|', e.message); }
  console.log(`${cases.length - bad} of ${cases.length} cases passed`); console.log(bad || !cases.length ? 'FAILED' : 'ALL OK');
  process.exitCode = bad || !cases.length ? 1 : 0;
} finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
