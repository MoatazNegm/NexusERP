// Sheet FB12840 (t159, money): a part with no status and no supplier on a line that becomes OUTSOURCING. usage: bash run.sh APPTREE [section];
// private server without network, made-up data.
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
const NO = { supplierId: undefined, supplierName: undefined };
const STATES = { active: {}, review: { status: 'TECHNICAL_REVIEW', technicalReviewFinishedAt: undefined }, logged: { status: 'LOGGED', technicalReviewFinishedAt: undefined }, blanket: { blanketOrder: true }, rolled: { status: 'LOGGED', rolledBackToLogged: true } };

const notes = (o) => (o.logs || []).map(l => String(l.message)).filter(m => /no longer a supplier payable/.test(m));
const sw = async (way, o) => { const r = await WAYS[way](o); is('answer', [r.status, r.status === 200 ? '' : r.text.slice(0, 160)], [200, '']); return stored(o.id); };
const left = (way, after, amounts) => async (o) => {
  const n = await sw(way, o), p = n.items[0].components.find(c => c.id === o.items[0].components[0].id);
  is('type', n.items[0].productionType, 'OUTSOURCING'); is('owed after', owed(n), after); is('mark', p.isOutsourcingRequest, true); is('figures', [p.quantity, p.unitCost, p.taxPercent], [o.items[0].components[0].quantity, 50, 14]);
  const t = notes(n); is('log lines', t.length, amounts.length ? 1 : 0); for (const a of amounts) if (!t[0].includes(a)) throw new Error('log text: ' + t[0]);
  if (n.items[0].components.length > 1 && n.items[0].components[1].supplierId) is('kept part', [n.items[0].components[1].supplierId, n.items[0].components[1].isOutsourcingRequest === true], ['s1', way === 'action']);
  is('save again', (await call('PUT', `/api/v1/orders/${o.id}`, n)).status, 200); const m = stored(o.id); is('after a second save', [owed(m), notes(m).length], [after, t.length]);
};
const TYPES = ['TRADING', 'MANUFACTURING'], W = Object.keys(WAYS);
for (const type of TYPES) for (const w of W) for (const [st, more] of Object.entries(STATES)) for (const [n, f] of Object.entries({ plain: {}, 'RFP needed': { noRfpNeeded: false }, 'one delivered': { receivedQty: 1 }, 'null status': { status: null }, 'empty status': { status: '' } })) {
  add(`A: ${type} by ${w}, ${st}, ${n}, alone`, type, [part({ ...NO, ...f })], left(w, 0, ['"thing 1" (114.00)', 'total 114.00']), more);
  add(`B: ${type} by ${w}, ${st}, ${n}, beside a supplier part`, type, [part({ ...NO, ...f }), part({ description: 'thing 2' })], left(w, 114, ['"thing 1" (114.00)', 'total 114.00']), more);
}
for (const type of TYPES) for (const w of W) {
  add(`C: ${type} by ${w}, two such parts`, type, [part({ ...NO }), part({ ...NO, description: 'thing 2', noRfpNeeded: false, unitCost: 100 })], left(w, 0, ['"thing 1" (114.00)', '"thing 2" (228.00)', 'total 342.00']));
  // with nothing owed on it, the type action clears a TRADING line on a normal order, as before
  if (type !== 'TRADING' || w !== 'action') add(`C: ${type} by ${w}, already no payable`, type, [part({ ...NO, noRfpNeeded: true })], left(w, 0, []));
  add(`C: ${type} by ${w}, four units delivered`, type, [part({ ...NO, quantity: 4, receivedQty: 4 })], left(w, 0, ['228.00']));
  add(`D: ${type} by ${w}, only a supplier part`, type, [part()], async (o) => { const n = await sw(w, o); is('owed|log|supplier', [owed(n), notes(n).length, n.items[0].components[0].supplierId], [114, 0, 's1']); });
}
for (const w of W) {
  for (const so of ['REJECTED', 'IN_HOUSE', 'gone']) for (const d of [0, 4]) add(`E: ${w}, taken from a stock order (${so}), ${d} delivered`, 'TRADING', [part({ ...NO, quantity: 4, receivedQty: d, allocatedFromStockOrderId: 'stk_' + so, allocatedFromStockOrderRef: 'STOCK-' + so, allocatedFromStockItemId: 'stk1_1', allocatedFromStockCompId: 'stk1_p' })], left(w, 0, ['228.00']));
  add(`F: ${w}, no switch`, 'OUTSOURCING', [part({ ...NO, noRfpNeeded: false })], async (o) => { const n = await sw(w, o); is('log|mark', [notes(n).length, n.items[0].components[0].isOutsourcingRequest === true], [0, w === 'action']); });
}
for (const [w, m] of [['order', 'TRADING'], ['line', 'TRADING']]) add(`G: ${w}, other field of a ${m} line`, m, [part({ ...NO, noRfpNeeded: false })], async (o) => {
  const r = w === 'order' ? await call('PUT', `/api/v1/orders/${o.id}`, { ...o, notes: 'x' }) : await call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, { notes: 'x' }); const n = stored(o.id);
  is('same', [r.status, owed(n), notes(n).length, n.items[0].components[0].isOutsourcingRequest], [200, 114, 0, undefined]); });
// H: the same part, taken from a stock order whose own part was bought from Alpha: Alpha is owed all four units (228) before and after.
const both = (id, sid) => { const os = JSON.parse(fs.readFileSync(file, 'utf8')).orders; return computePayables({ orders: os, suppliers: [{ id: 's1', name: 'Alpha' }] }).byOrder.filter(x => [id, sid].includes(x.orderId)).reduce((t, x) => t + Math.round(x.committed * 100) / 100, 0); };
let sk = 0;
for (const [sn, st, ps] of [['on its way', 'WAITING_SUPPLIERS', 'ORDERED'], ['arrived', 'IN_HOUSE', 'RECEIVED']]) for (const [type, w] of [['TRADING', 'action'], ...TYPES.flatMap(t => ['order', 'line', 'lineType'].map(x => [t, x]))]) for (const f of w === 'action' ? [{}, { noRfpNeeded: false }] : [{ noRfpNeeded: false }]) {
  const sid = 'stkh' + sk++;
  add(`H: ${type} by ${w}, share of a stock purchase from Alpha (${sn})${f.noRfpNeeded === false ? ', RFP needed' : ''}`, type, [part({ ...NO, ...f, allocatedFromStockOrderId: sid, allocatedFromStockOrderRef: 'S-' + sid, allocatedFromStockItemId: sid + '_1', allocatedFromStockCompId: sid + '_p' })], async (o) => {
    is('owed before', both(o.id, sid), 228); const n = await sw(w, o); is('owed after', both(o.id, sid), 228); is('log lines', notes(n).length, 0); });
  orders.push({ id: sid, internalOrderNumber: 'S-' + sid, customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-1', orderDate: '2026-01-01', dataEntryTimestamp: T, status: st, logs: [], payments: [],
    items: [{ id: sid + '_1', orderNumber: '1', description: 'thing 1', quantity: 4, unit: 'pcs', pricePerUnit: 0, taxPercent: 14, productionType: 'TRADING', logs: [], components: [{ ...part({ poNumber: 'PO-S', status: ps }), id: sid + '_p', allocatedQty: 2 }] }] });
}
for (const st of ['REJECTED', 'IN_HOUSE']) orders.push({ id: 'stk_' + st, internalOrderNumber: 'STOCK-' + st, customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-1', orderDate: '2026-01-01', dataEntryTimestamp: T, status: st, logs: [], payments: [],
  items: [{ id: 'stk1_1', orderNumber: '1', description: 'thing 1', quantity: 4, unit: 'pcs', pricePerUnit: 0, taxPercent: 14, productionType: 'TRADING', logs: [], components: [{ id: 'stk1_p', description: 'thing 1', quantity: 4, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: st === 'REJECTED' ? 'CANCELLED' : 'RECEIVED', statusUpdatedAt: T }] }] });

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
