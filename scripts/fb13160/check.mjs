// FB13160-FB13165 (t159). node check.mjs <app tree with its npm packages> [port] [section, as "A:"]: a save of an older copy of an order keeps releasedPoNumber;
// private server, made-up data.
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

const comps = (o) => o.items[0].components.filter(c => c && typeof c === 'object');
const strip = (o) => { const c = structuredClone(o); delete c.recordRev; return c; };
const ok = (what, r) => is(what, [r.status, r.status === 200 ? '' : r.text.slice(0, 200)], [200, '']);
const saveOrder = (o) => call('PUT', `/api/v1/orders/${o.id}`, o);
const saveLine = (o) => call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, o.items[0]);
const LATE = { order: saveOrder, line: saveLine };
const as = (o, type) => { const c = strip(o); c.items[0].productionType = type; return c; };
const history = (o, want) => is('released numbers', comps(o).map(c => c.releasedPoNumber ?? null), want);
const free = (o) => comps(o).forEach(c => is('part', [c.supplierId ?? null, c.supplierName ?? null, c.poNumber ?? null], [null, null, null]));
const BUY = { NEW: { status: 'NEW', poNumber: 'PO-1' }, PENDING_OFFER: { status: 'PENDING_OFFER', poNumber: 'PO-1' } };
// A late LINE save also brings the supplier and 114 owed back: a known older fault with its own task (t143, supplier named later on a part of an outsourcing line), not judged here.
// A: read, switch on one screen, then the old copy is saved as OUTSOURCING on another
for (const type of ['TRADING', 'MANUFACTURING']) for (const [b, m] of Object.entries(BUY)) for (const first of ['order', 'line']) for (const late of ['order', 'line'])
  add(`A: ${type} ${b}, switch by ${first}, late ${late} save`, type, [part(m)], async (o) => { const old = strip(o); ok('switch', await WAYS[first](o)); history(stored(o.id), ['PO-1']);
    for (const n of late === 'line' ? [1] : [1, 2]) { ok('late ' + n, await LATE[late](as(old, 'OUTSOURCING'))); const s = stored(o.id); history(s, ['PO-1']); if (late === 'order') { is('owed', owed(s), 0); free(s); } } });
// B: two parts, and the old copy lists them the other way round
for (const late of ['order', 'line']) for (const flip of [0, 1])
  add(`B: two parts, late ${late} save, turned ${flip}`, 'MANUFACTURING', [part(BUY.NEW), part({ ...BUY.NEW, poNumber: 'PO-2', description: 'thing 2' })], async (o) => { const c = as(o, 'OUTSOURCING'); if (flip) c.items[0].components.reverse();
    ok('switch', await WAYS.order(o)); ok('late', await LATE[late](c)); const s = stored(o.id); if (late === 'order') is('owed', owed(s), 0); is('numbers', comps(s).map(x => [x.id, x.releasedPoNumber ?? null]), flip ? [[`${o.id}_p1`, 'PO-2'], [`${o.id}_p0`, 'PO-1']] : [[`${o.id}_p0`, 'PO-1'], [`${o.id}_p1`, 'PO-2']]); });
// C: neighbours
const REL = { status: 'NEW', supplierId: undefined, supplierName: undefined, releasedPoNumber: 'PO-1' };
for (const late of ['order', 'line']) {
  for (const [n, v] of [['null', null], ['empty', ''], ['missing', undefined]]) add(`C: sent ${n}, ${late}`, 'OUTSOURCING', [part(REL)], async (o) => { const c = strip(o); c.items[0].components[0].releasedPoNumber = v; ok('save', await LATE[late](c)); history(stored(o.id), ['PO-1']); });
  add(`D: another value sent stays, ${late}`, 'OUTSOURCING', [part(REL)], async (o) => { const c = strip(o); c.items[0].components[0].releasedPoNumber = 'PO-9'; ok('save', await LATE[late](c)); history(stored(o.id), ['PO-9']); });
  add(`D: a part without one gets none, ${late}`, 'TRADING', [part({ status: 'NEW' })], async (o) => { ok('save', await LATE[late](strip(o))); is('key', Object.hasOwn(comps(stored(o.id))[0], 'releasedPoNumber'), false); });
  add(`D: a new part beside gets none, ${late}`, 'MANUFACTURING', [part(REL)], async (o) => { const c = strip(o); delete c.items[0].components[0].releasedPoNumber; c.items[0].components.push({ ...part({ status: 'NEW' }), description: 'thing 2' }); ok('save', await LATE[late](c)); history(stored(o.id), ['PO-1', null]); });
  add(`E: bought again keeps the old number, ${late}`, 'MANUFACTURING', [part({ status: 'ORDERED', poNumber: 'PO-2', releasedPoNumber: 'PO-1' })], async (o) => { is('owed before', owed(o), 114); const c = strip(o); delete c.items[0].components[0].releasedPoNumber; ok('save', await LATE[late](c)); const s = stored(o.id); history(s, ['PO-1']); is('number', comps(s)[0].poNumber, 'PO-2'); is('owed', owed(s), 114); });
  add(`E: switch of a part released before takes the newest number, ${late}`, 'MANUFACTURING', [part({ ...BUY.NEW, poNumber: 'PO-2', releasedPoNumber: 'PO-1' })], async (o) => { const c = as(o, 'OUTSOURCING'); delete c.items[0].components[0].releasedPoNumber; ok('save', await LATE[late](c)); const s = stored(o.id); history(s, ['PO-2']); free(s); });
  add(`E: old copy saved with its old type, ${late}`, 'MANUFACTURING', [part(BUY.NEW)], async (o) => { ok('switch', await WAYS.order(o)); const r = await LATE[late](strip(o)); if (r.status !== 200) return; history(stored(o.id), ['PO-1']); is('owed', owed(stored(o.id)), 0); });
}
add('F: a save with the old revision is still refused', 'MANUFACTURING', [part(BUY.NEW)], async (o) => { const g = await fetch(BASE + `/api/v1/orders/${o.id}`, { headers: { cookie, 'x-user': 'adm1' } }).then(r => r.json()); const c = g.order || g; if (!c.recordRev) throw new Error('no revision'); ok('switch', await WAYS.order(o)); const rev = c.recordRev, l = as(o, 'OUTSOURCING'); const r = await saveOrder({ ...l, recordRev: rev }); is('answer', r.status, 409); });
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
