// FB13380-FB13384 (t229, money): node check.mjs <app tree> [port]: shares made by the app's own allocate action, then the status is taken off in the stored file, as in older data
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5480), BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex'), J = JSON.stringify, T = '2027-01-01T00:00:00.000Z';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const sup = [{ id: 's1', name: 'Alpha' }], orders = [], cases = [], payments = [];
const STK = { // the stock part (unit 50, 14 %): name -> [fields, strip status of the stock part too]
  'ordered, 4 of 10': [{ quantity: 10, status: 'ORDERED', poNumber: 'PO-S' }], 'ordered, 4 of 4': [{ quantity: 4, status: 'ORDERED', poNumber: 'PO-S' }],
  'ordered, 3 of 10 came': [{ quantity: 10, receivedQty: 3, status: 'ORDERED', poNumber: 'PO-S' }], 'received, 4 of 10': [{ quantity: 10, receivedQty: 10, status: 'RECEIVED', poNumber: 'PO-S' }],
  'both without status': [{ quantity: 10, status: 'ORDERED', poNumber: 'PO-S' }, true], 'both without status and PO number': [{ quantity: 10, status: 'ORDERED' }, true],
  'both without status, 4 of 4': [{ quantity: 4, status: 'ORDERED' }, true], 'waiting for offers': [{ quantity: 10, status: 'PENDING_OFFER' }], 'awarded': [{ quantity: 10, status: 'AWARDED' }] };
const mk = (name, way, type, fields, more = {}) => {
  const k = cases.length, so = 'S' + k, id = 'o' + k;
  const common = { customerReferenceNumber: 'REF-' + id, orderDate: '2027-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, currency: 'L.E.', logs: [], payments: [], status: 'WAITING_SUPPLIERS' };
  orders.push({ ...common, id: so, internalOrderNumber: 'INT-' + so, customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-' + k, items: [{ id: so + '_1', orderNumber: '1', description: 'thing ' + k, quantity: fields.quantity, unit: 'pcs', pricePerUnit: 0, taxPercent: 14, productionType: 'TRADING', isAccepted: true, logs: [],
    components: [{ id: so + '_p', componentNumber: 'C-' + k, description: 'thing ' + k, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', statusUpdatedAt: T, ...fields, ...(fields.poNumber ? { poNumber: 'PO-S' + k } : {}) }] }] });
  orders.push({ ...common, id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', items: [{ id: id + '_1', orderNumber: '1', description: 'thing ' + k, quantity: 4, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', isAccepted: true, logs: [], components: [] }] });
  cases.push({ name, way, type, so, id, ...more });
};
const V = { nobody: {}, 'nobody, RFP needed': { noRfpNeeded: false }, 'nobody, ORDERED': { status: 'ORDERED' }, 'nobody, delivered': { receivedQty: 4 }, 'name only': { supplierName: 'Alpha' }, 'PO number only': { poNumber: 'same' }, 'nobody, null fields': { supplierId: null, supplierName: '', poNumber: ' ', status: null } };
const F = (q = 10) => ({ quantity: q, status: 'ORDERED', poNumber: 'PO-S' });
for (const q of [10, 4]) for (const from of ['TRADING', 'MANUFACTURING']) for (const [n, set] of Object.entries(V)) for (const way of ['action', 'order', 'line', 'lineType']) mk(`${q} ${from} ${n}`, way, 'OUTSOURCING', F(q), { set, from, kind: n, want0: q === 10 ? 570 : 228 });
for (const way of ['action', 'order', 'line', 'lineType']) for (const n of ['nobody', 'nobody, ORDERED']) mk(`beside an own part, ${n}`, way, 'OUTSOURCING', F(10), { set: V[n], from: 'MANUFACTURING', kind: n, beside: true, own: true, want0: 684 });
for (const n of ['nobody', 'nobody, RFP needed']) mk(`beside an own part, TRADING, ${n}`, 'action', 'OUTSOURCING', F(10), { set: V[n], from: 'TRADING', kind: n, beside: true, own: true, want0: 684 });

for (const way of ['action', 'order', 'line', 'lineType']) for (const n of ['nobody', 'nobody, ORDERED', 'nobody, null fields']) for (const beside of [false, true]) mk(`OUTSOURCING already${beside ? ', beside an own part' : ''}, ${n}`, way, 'OUTSOURCING', F(10), { set: V[n], from: 'OUTSOURCING', kind: n, beside, own: beside, want0: beside ? 684 : 570 });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), file = path.join(dir, 'db.json');
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: sup, customers: [{ id: 'c1', name: 'Customer One' }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
let srv, cookie, out = '';
const start = async () => { cookie = ''; srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } }); srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
  for (let i = 0; i < 400 && !cookie && srv.exitCode === null; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PW, environment: 'live' }) }); if (r.ok) cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} }
  if (!cookie) throw new Error(out.slice(-1500)); };
const stop = async () => { if (srv.exitCode === null) { const p = new Promise(r => srv.once('exit', r)); srv.kill(); await p; } };
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: J(body) }); return { status: r.status, text: await r.text() }; };
const owed = (db, c) => { const os = [c.so, c.id].map(i => db.orders.find(o => o.id === i)); const r = computePayables({ orders: os, suppliers: sup, supplierPayments: db.supplierPayments || [] }).byOrder; const of = (o) => Math.round(r.filter(x => x.orderId === o.id || x.internalOrderNumber === o.internalOrderNumber || x.orderNumber === o.internalOrderNumber).reduce((t, x) => t + x.committed, 0) * 100) / 100; const all = Math.round(r.reduce((t, x) => t + x.committed, 0) * 100) / 100; const o1 = Math.round(computePayables({ orders: db.orders, suppliers: sup }).byOrder.reduce((t, x) => t + x.committed, 0) * 100) / 100; return { all, stock: of(os[0]), share: of(os[1]), book: o1 }; };

try {
  await start();
  for (const c of cases) { const r = await call('POST', `/api/v1/orders/${c.id}/dispatch-action`, { action: 'allocate-stock-component', payload: { itemId: c.id + '_1', stockOrderId: c.so, stockCompId: c.so + '_p', allocateQty: 4 } }); c.alloc = r.status === 200 ? '' : r.text.slice(0, 200); }
  await stop();
  const db = read();
  for (const c of cases) { const o = db.orders.find(x => x.id === c.id), s = db.orders.find(x => x.id === c.so), e = o.items[0].components.find(x => x.allocatedFromStockOrderId); c.entry = e ? `${e.source} ${e.status} q${e.quantity}` : 'none'; if (!e) continue;
    if (c.set) { for (const f of ['supplierId', 'supplierName', 'poNumber', 'status', 'noRfpNeeded']) delete e[f]; Object.assign(e, c.set); if (c.set.poNumber === 'same') e.poNumber = s.items[0].components[0].poNumber; o.items[0].productionType = c.from; } else if (!c.keep) { if (c.empty === undefined) delete e.status; else e.status = c.empty; } if (c.both) delete s.items[0].components[0].status;
    if (c.own) o.items[0].components.push({ id: c.id + '_own', componentNumber: 'C-own', description: 'own', quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', statusUpdatedAt: T });
    if (c.paid) db.supplierPayments = [{ id: 'sp1', supplierId: 's1', amount: 228, date: T, allocations: [{ orderId: c.id, componentId: e.id, amount: 228 }] }];
    if (c.reject) s.status = 'REJECTED'; if (c.bare) for (const f of ['supplierId', 'supplierName', 'poNumber']) delete s.items[0].components[0][f]; }
  fs.writeFileSync(file, J(db)); await start();
  let bad = 0;
  for (const c of cases) { const b = read(), o = b.orders.find(x => x.id === c.id), l = o.items[0], A = owed(b, c);
    const r = c.way === 'action' ? await call('POST', `/api/v1/orders/${c.id}/dispatch-action`, { action: 'set-production-type', payload: { itemId: l.id, type: c.type } }) : c.way === 'order' ? await call('PUT', `/api/v1/orders/${c.id}`, { ...o, items: [{ ...l, productionType: c.type }] }) : await call('PUT', `/api/v1/orders/${c.id}/items/${l.id}`, c.way === 'lineType' ? { productionType: c.type } : { ...l, productionType: c.type });
    const p0 = l.components[0], n = read(), B = owed(n, c), lost = A.all !== B.all || Math.round((A.book - B.book) * 100);
    const o2 = n.orders.find(x => x.id === c.id), again = await call('PUT', `/api/v1/orders/${c.id}`, o2), A2 = owed(read(), c), stale = JSON.parse(J(o2)); (stale.items[0].components || []).forEach(x => { if (x && x.allocatedFromStockOrderId) { delete x.supplierId; delete x.supplierName; } }); const st = await call('PUT', `/api/v1/orders/${c.id}`, stale), A3 = owed(read(), c);
    const e2 = o2.items[0].components.find(x => x && x.allocatedFromStockOrderId), gone = c.way === 'action' && c.from === 'TRADING' && !c.beside, log = (o2.logs || []).filter(x => /still owed to the supplier of the stock purchase/.test(x.message)).length, bare = !['name only', 'PO number only'].includes(c.kind);
    const why = [r.status !== 200 && 'answer ' + r.status + ' ' + r.text.slice(0, 120), A.all !== c.want0 && 'before ' + A.all, B.all !== A.all && `total ${A.all} -> ${B.all}`, again.status !== 200 && 'second save ' + again.status, A2.all !== A.all && 'after a second save ' + A2.all, st.status === 200 && A3.all !== A.all && 'after an old copy ' + A3.all,
      gone ? e2 && 'share still there' : !e2 ? 'share lost' : bare && (e2.supplierId !== 's1' || e2.supplierName !== 'Alpha') && 'supplier ' + e2.supplierName, log !== (gone || !bare ? 0 : 1) && 'log lines ' + log].filter(Boolean);
    if (why.length) { bad++; console.log('WRONG', c.name, '|', c.way, '|', why.join('; ')); } }
  console.log(`${cases.length - bad} of ${cases.length} cases passed`); console.log(bad || !cases.length ? 'FAILED' : 'ALL OK'); process.exitCode = bad || !cases.length ? 1 : 0;
} finally { await stop(); fs.rmSync(dir, { recursive: true, force: true }); }
