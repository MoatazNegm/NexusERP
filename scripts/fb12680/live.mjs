// FB12680-FB12682 (t159 g2, money): node live.mjs <app tree with its npm packages> [port] [section, as "A:"]: a line with a NEW or PENDING_OFFER part that has a PO number becomes OUTSOURCING; beside it parts that owe
// money, on the app's own server.js with small made-up data (cloud stores and mail off; the login is made per run). Exit code 1 when an expectation fails.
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

const comps = (o) => o.items[0].components.filter(c => c && typeof c === 'object');
const go = async (o, w) => { const r = await WAYS[w](o); is('switch', [r.status, r.status === 200 ? '' : r.text.slice(0, 200)], [200, '']); let n = stored(o.id);
  is('type', n.items[0].productionType, 'OUTSOURCING'); is('owed after switch', owed(n), o.want);
  if (n.status === 'TECHNICAL_REVIEW') { { const f = await action(n, 'finalize-study', {}); if (f.status === 400 && /All items must be accepted/.test(f.text)) return n; if (f.status !== 200) throw new Error('study ' + f.status + ' ' + f.text.slice(0, 200)); }; n = stored(o.id); is('owed after study', owed(n), o.want); }
  const again = await call('PUT', `/api/v1/orders/${n.id}`, n); is('save again', again.status, 200); n = stored(o.id); is('owed after a second save', owed(n), o.want); return n; };
const SUP = { supplier: {}, 'name only': { supplierId: undefined }, 'no supplier': { supplierId: undefined, supplierName: undefined } };
const UNTIL = { active: {}, logged: { status: 'LOGGED', technicalReviewStartedAt: undefined, technicalReviewFinishedAt: undefined }, review: { status: 'TECHNICAL_REVIEW', technicalReviewFinishedAt: undefined }, blanket: { blanketOrder: true } };
for (const type of ['TRADING', 'MANUFACTURING']) for (const w of Object.keys(WAYS)) for (const status of ['NEW', 'PENDING_OFFER']) for (const [s, sm] of Object.entries(SUP)) for (const receivedQty of [0, 1]) for (const [u, more] of Object.entries(UNTIL))
  add(`A: ${type} by ${w}, ${status}, ${s}, ${receivedQty} delivered, ${u}`, type, [part({ status, poNumber: 'PO-1', ...sm, ...(receivedQty ? { receivedQty } : {}) })], async (o) => { is('owed before', owed(o), 0); const n = await go({ ...o, want: 0 }, w);
    for (const c of comps(n)) is('part', [c.supplierId, c.supplierName, c.poNumber], [undefined, undefined, undefined]);
    const wiped = type === 'TRADING' && w === 'action' && u !== 'blanket'; if (!wiped) is('history', comps(n)[0].releasedPoNumber, 'PO-1'); if (!wiped) is('log', n.logs.some(l => /supplier removed from 1 part/.test(l.message || J(l))), true); }, more);
for (const type of ['TRADING', 'MANUFACTURING']) for (const w of Object.keys(WAYS)) for (const status of ['NEW', 'PENDING_OFFER']) for (const flip of [0, 1]) {
  const two = [part({ description: 'thing 1' }), part({ description: 'thing 2', status, poNumber: 'PO-1', supplierId: 's2', supplierName: 'Beta' })]; if (flip) two.reverse();
  add(`B: ${type} by ${w}, ${status} beside an owed part, order ${flip}`, type, two, async (o) => { is('owed before', owed(o), 114); const n = await go({ ...o, want: 114 }, w); const c = comps(n);
    is('suppliers', c.map(x => [x.supplierId ?? null, x.poNumber ?? null]), flip ? [[null, null], ['s1', null]] : [['s1', null], [null, null]]); }); }
for (const type of ['TRADING', 'MANUFACTURING']) for (const w of ['order', 'line', 'lineType'])
  for (const [n0, m, want] of [['ORDERED with PO', { status: 'ORDERED', poNumber: 'PO-1' }, 114], ['no status with PO', { poNumber: 'PO-1' }, 114], ['no status', {}, 114], ['NEW without PO', { status: 'NEW' }, 0]])
    add(`C: ${type} by ${w}, ${n0}`, type, [part(m)], async (o) => { is('owed before', owed(o), want); const n = await go({ ...o, want }, w); is('part', [comps(n)[0].supplierId ?? null, comps(n)[0].poNumber ?? null], [want ? 's1' : null, m.poNumber ?? null]); });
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
