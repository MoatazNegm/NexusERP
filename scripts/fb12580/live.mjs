// FB12580 (t143, money): a part that is new on an OUTSOURCING line names no supplier and is never owed to one.
// node live.mjs <app tree with npm packages> [port] [section, as "A:"]: the real server.js on made-up data, no network needed.
// The login is generated per run. Ends with ALL OK, or exit 1 when a case is wrong. On v1.0001366 (b042a38) the cases marked * are wrong.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5490), only = (process.argv[4] || '').replace(':', '');
const BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex');
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z';
const suppliers = [{ id: 's1', name: 'Alpha' }, { id: 7, name: 'Seven' }];
const orders = [], cases = [];
let sec = 'A';
const part = (id, over = {}) => ({ id, description: 'part ' + id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', supplierId: 's1', supplierName: 'Alpha', ...over });
const line = (id, productionType, ...components) => ({ id, description: 'thing ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType, isAccepted: true, logs: [], components });
const add = (name, items, run, over = {}) => {
  if (only && only !== sec) return;
  const id = 'o' + orders.length;
  orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [], items: items(id), ...over });
  cases.push({ id, name: sec + ': ' + name, run });
};
const goods = (id) => [line(id + '_l0', 'TRADING', part(id + '_p0'))];
const NOTE = /is OUTSOURCING: supplier removed from (\d+) part\(s\)/;
const freed = (x, id, n = 1) => { const p = x.part(id); x.yes(p, 'part missing ' + id); x.is(p?.supplierId, undefined, id); x.is(p?.supplierName, undefined, id); x.is(x.notes().length, 1, 'notes'); x.is(Number(NOTE.exec(x.notes()[0])?.[1]), n, 'count in note'); };
const held = (x, id, s = 's1') => { x.is(x.part(id)?.supplierId, s, id); x.is(x.notes().length, 0, 'notes'); };

for (const [k, type, over] of [['capitals', 'OUTSOURCING', {}], ['lower case', 'outsourcing', {}], ['status NEW', 'OUTSOURCING', { status: 'NEW' }], ['no status', 'OUTSOURCING', { status: undefined }],
  ['status ORDERED sent, never bought', 'OUTSOURCING', { status: 'ORDERED' }], ['status AWARDED sent', 'OUTSOURCING', { status: 'AWARDED' }], ['PO number sent', 'OUTSOURCING', { status: 'ORDERED', poNumber: 'FAKE-1' }],
  ['only a name', 'OUTSOURCING', { supplierId: undefined }], ['number id', 'OUTSOURCING', { supplierId: 7, supplierName: 'Seven' }]]) add('* add line, ' + k, goods, async x => {
  const r = await x.addLine(line(x.id + '_n', type, part(x.id + '_n1', over))); x.is(r.s, 201, r.t.slice(0, 200));
  freed(x, x.id + '_n1'); x.is(x.owed(), 0, 'owed'); x.is(x.part(x.id + '_p0').supplierId, 's1'); x.is(x.part(x.id + '_n1').unitCost, 100);
});
add('* add line, two parts', goods, async x => { x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1'), part(x.id + '_n2')))).s, 201); freed(x, x.id + '_n1', 2); x.is(x.part(x.id + '_n2').supplierId, undefined); x.is(x.owed(), 0); });
add('* add line, part without an id', goods, async x => { x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(undefined)))).s, 201); x.is(x.o().items[1].components[0].supplierId, undefined); x.is(x.owed(), 0); x.is(x.notes().length, 1); });
sec = 'B'; // left alone
for (const type of ['TRADING', 'MANUFACTURING']) add('add line ' + type, goods, async x => { x.is((await x.addLine(line(x.id + '_n', type, part(x.id + '_n1')))).s, 201); held(x, x.id + '_n1'); x.is(x.owed(), 0); });
add('add line, no supplier', goods, async x => { x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1', { supplierId: undefined, supplierName: undefined })))).s, 201); x.is(x.notes().length, 0); x.is(x.owed(), 0); });
add('add line beside a bought part', id => [line(id + '_l0', 'TRADING', part(id + '_p0', { status: 'ORDERED', poNumber: 'PO-9' }))], async x => {
  x.is(x.owed(), 114, 'before'); x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1', { supplierId: undefined, supplierName: undefined })))).s, 201); held(x, x.id + '_p0'); x.is(x.owed(), 114); });

sec = 'C'; // new order
for (const [k, type, status] of [['LOGGED', 'OUTSOURCING', 'LOGGED'], ['no status', 'outsourcing', undefined], ['WAITING_SUPPLIERS', 'OUTSOURCING', 'WAITING_SUPPLIERS']]) add('* new order, ' + k, goods, async x => {
  const id = x.id + 'c', r = await x.http('POST', '/api/v1/orders', { id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', status, items: [line(id + '_l0', type, part(id + '_p0')), line(id + '_l1', 'TRADING', part(id + '_p1'))] });
  x.is(r.s, 201, r.t.slice(0, 200)); x.at(id); freed(x, id + '_p0'); x.is(x.part(id + '_p1')?.supplierId, 's1'); x.is(x.owed(), 0);
});
sec = 'E'; // whole order save
add('order save with one more line', goods, async x => { const o = x.o(); o.items.push(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1'))); const r = await x.http('PUT', '/api/v1/orders/' + x.id, o); x.is(r.s, 200, r.t.slice(0, 200)); x.is(x.part(x.id + '_n1').supplierId, undefined); x.is(x.owed(), 0); x.is(x.part(x.id + '_p0').supplierId, 's1'); });
add('order save, one more line without ids', goods, async x => { const o = x.o(); o.items.push(line(undefined, 'outsourcing', part(undefined))); const r = await x.http('PUT', '/api/v1/orders/' + x.id, o); x.is(r.s, 200, r.t.slice(0, 200)); x.is(x.o().items[1].components[0].supplierId, undefined); x.is(x.owed(), 0); });
add('older line sent back unchanged', id => [line(id + '_l0', 'OUTSOURCING', part(id + '_p0', { status: 'ORDERED', poNumber: 'PO-7' }))], async x => { const b = x.owed(); x.is((await x.http('PUT', '/api/v1/orders/' + x.id, x.o())).s, 200); held(x, x.id + '_p0'); x.is(x.owed(), b); });
sec = 'D'; // line edit
// a part added to a line that is OUTSOURCING already, by the line edit
const own = (over = {}) => (id) => [line(id + '_l0', 'OUTSOURCING', part(id + '_p0', over))];
const editLine = (x, l) => x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l0`, l);
for (const status of ['PENDING_OFFER', 'NEW']) add('* line edit adds a part, ' + status, own({ supplierId: undefined, supplierName: undefined }), async x => { const l = x.o().items[0]; l.components.push(part(x.id + '_x', { status })); const r = await editLine(x, l); x.is(r.s, 200, r.t.slice(0, 200)); freed(x, x.id + '_x'); x.is(x.owed(), 0); });
add('* line edit adds a part beside an older bought one', own({ status: 'ORDERED', poNumber: 'PO-7' }), async x => { const b = x.owed(), l = x.o().items[0]; l.components.push(part(x.id + '_x')); const r = await editLine(x, l); x.is(r.s, 200, r.t.slice(0, 200)); freed(x, x.id + '_x'); x.is(x.part(x.id + '_p0').supplierId, 's1'); x.is(x.owed(), b); });
add('line edit, text only, older supplier stays', own({ status: 'ORDERED', poNumber: 'PO-7' }), async x => { const b = x.owed(); const r = await editLine(x, { description: 'other text' }); x.is(r.s, 200, r.t.slice(0, 200)); held(x, x.id + '_p0'); x.is(x.owed(), b); });
add('line edit adds a part to a TRADING line kind', (id) => [line(id + '_l0', 'MANUFACTURING', part(id + '_p0'))], async x => { const l = x.o().items[0]; l.components.push(part(x.id + '_x')); const r = await editLine(x, l); x.is(r.s, 200, r.t.slice(0, 200)); held(x, x.id + '_x'); });
sec = 'F'; // afterwards
add('* the user\'s way: new order, then set to supplier stage', goods, async x => { const id = x.id + 'c'; x.is((await x.http('POST', '/api/v1/orders', { id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', items: [line(id + '_l0', 'OUTSOURCING', part(id + '_p0'))] })).s, 201); x.at(id); const r = await x.act('finalize-study', {}); x.is(r.s, 200, r.t.slice(0, 200)); x.is(x.part(id + '_p0').supplierId, undefined); x.is(x.owed(), 0); x.is(x.o().logs.filter(l => l.message === 'Order acquisition recorded').length, 1, 'first log'); });
add('* later saves bring nothing back and add no second note', goods, async x => {
  x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1')))).s, 201);
  for (let i = 0; i < 2; i++) { const r = await x.http('PUT', '/api/v1/orders/' + x.id, x.o()); x.is(r.s, 200, r.t.slice(0, 200)); }
  const r = await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_n`, { description: 'other text' }); x.is(r.s, 200, r.t.slice(0, 200));
  freed(x, x.id + '_n1'); x.is(x.owed(), 0, 'owed');
});
add('* the cost of the part stays', goods, async x => { x.is((await x.addLine(line(x.id + '_n', 'OUTSOURCING', part(x.id + '_n1', { quantity: 3, unitCost: 70 })))).s, 201); freed(x, x.id + '_n1'); const p = x.part(x.id + '_n1'); x.is(p.quantity, 3); x.is(p.unitCost, 70); x.is(p.taxPercent, 14); });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), file = path.join(dir, 'db.json');
fs.writeFileSync(file, JSON.stringify({ settings: [{ id: 's', dbSchemaVersion: V, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers, customers: [{ id: 'c1', name: 'Customer One' }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management', 'procurement'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
try {
  for (let i = 0; i < 600 && !cookie; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'adm1', password: PW, environment: 'live' }) }); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} if (srv.exitCode !== null) break; }
  if (!cookie) throw new Error(out.slice(-1500));
  const http = async (m, u, b) => { const r = await fetch(BASE + u, { method: m, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: JSON.stringify(b) }); return { s: r.status, t: await r.text() }; };
  let wrong = 0;
  for (const c of cases) {
    const why = []; let at = c.id;
    const o = () => JSON.parse(fs.readFileSync(file, 'utf8')).orders.find(z => z.id === at);
    const x = { id: c.id, o, http, at: id => { at = id; }, part: id => o().items.flatMap(l => l.components || []).find(p => p && p.id === id),
      owed: () => Math.round(computePayables({ orders: [o()], suppliers }).bySupplier.reduce((t, r) => t + (r.committed || 0), 0) * 100) / 100,
      notes: () => o().logs.map(l => l.message || '').filter(m => NOTE.test(m)), addLine: b => http('POST', `/api/v1/orders/${c.id}/items`, b),
      act: (action, payload) => http('POST', `/api/v1/orders/${at}/dispatch-action`, { action, payload }),
      is: (a, b, t = '') => { if (a !== b) why.push(`got ${a}, want ${b} ${t}`); }, yes: (v, t) => { if (!v) why.push(t); } };
    try { await c.run(x); } catch (e) { why.push(e.message); }
    if (why.length) { wrong++; console.log('WRONG', c.name, '| owed', x.owed(), '|', why.join(' | ')); }
  }
  console.log(`${cases.length - wrong} of ${cases.length} cases passed`); console.log(wrong || !cases.length ? 'FAILED' : 'ALL OK');
  process.exitCode = wrong || !cases.length ? 1 : 0;
} finally { srv.kill(); }
