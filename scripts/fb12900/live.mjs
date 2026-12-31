// t143: a stored part of an OUTSOURCING line gets no supplier later, and an old copy saved late brings none back (critical, money).
// node live.mjs <app tree with npm packages> [port] [A|B|C|D]: the real server.js on made-up data, no network needed.
// A = FB12900 an old copy saved late after the switch; B = FB12901 a supplier named by the line edit or by update-component;
// C = FB12902 what stays as it was; D = FB12903 neighbouring writes. The login is made per run. Exit 1 when a case is wrong.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5311), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex');
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z';
const suppliers = [{ id: 's1', name: 'Alpha' }, { id: 7, name: 'Seven' }];
const orders = [], cases = [];
const part = (id, over = {}) => ({ id, description: 'part ' + id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', supplierId: 's1', supplierName: 'Alpha', ...over });
const line = (id, productionType, ...components) => ({ id, description: 'thing ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType, isAccepted: true, logs: [], components });
let sec = 'A';
const add = (name, items, run, over = {}) => {
  if (only && only !== sec) return;
  const id = 'o' + orders.length;
  orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [], items: items(id), ...over });
  cases.push({ id, name: sec + ' ' + name, run });
};
const NOTE = /is OUTSOURCING: supplier removed from (\d+) part\(s\)/;
const held = (x, id, s = 's1') => { x.is(x.part(id)?.supplierId, s, id); x.is(x.notes().length, 0, 'notes'); };


// A stored part that names no supplier (default), on an OUTSOURCING line; the writes below send it back with one.
const NONE = { supplierId: undefined, supplierName: undefined }, SUP = { supplierId: 's1', supplierName: 'Alpha' };
const own = (over = {}, type = 'OUTSOURCING') => (id) => [line(id + '_l0', type, part(id + '_p0', { ...NONE, ...over }))];
const bought = (id) => [line(id + '_l0', 'OUTSOURCING', part(id + '_p0', { status: 'ORDERED', poNumber: 'PO-7' }), part(id + '_p1', NONE))];
const edit = (x, l) => x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l0`, l);
const update = (x, updates, p = '_p0') => x.act('update-component', { itemId: x.id + '_l0', compId: x.id + p, updates });
const sent = (x, over = SUP, at = 0) => { const l = x.o().items[0]; Object.assign(l.components[at], over); return l; };
const none = (x, id) => { const p = x.part(id); x.yes(p, 'part missing ' + id); x.is(p?.supplierId, undefined, id); x.is(p?.supplierName, undefined, id); };
const WAYS = { 'line edit': (x, over, at = 0) => edit(x, sent(x, over, at)), 'update-component': (x, over, at = 0) => update(x, over, '_p' + at) };

// A: the order is read, the line is switched on one screen, then the old copy is saved on another one.
const goods = (over = {}, type = 'TRADING', n = 1) => (id) => [line(id + '_l0', type, ...Array.from({ length: n }, (_, k) => part(id + '_p' + k, { ...over, ...(over.poNumber ? { poNumber: over.poNumber + k } : {}) })))];
const old = (x, type = 'OUTSOURCING') => { const o = x.o(); delete o.recordRev; o.items[0].productionType = type; return o; };
const saveOrder = (x, o) => x.http('PUT', '/api/v1/orders/' + x.id, o);
const SWITCH = { action: (x) => x.act('set-production-type', { itemId: x.id + '_l0', type: 'OUTSOURCING' }), 'order save': (x) => saveOrder(x, old(x)),
  'line save': (x) => edit(x, old(x).items[0]), 'line save, type alone': (x) => edit(x, { productionType: 'OUTSOURCING' }) };
const LATE = { 'line save': (x, o) => edit(x, o.items[0]), 'line save, parts alone': (x, o) => edit(x, { components: o.items[0].components }), 'order save': saveOrder,
  'update of the part': (x, o) => { const { supplierId, supplierName } = o.items[0].components[0]; return update(x, { supplierId, supplierName }); } };
const bare = (x) => { x.is(x.owed(), 0, 'owed'); for (const p of x.o().items[0].components) { x.is(p.supplierId, undefined, 'supplier id'); x.is(p.supplierName, undefined, 'supplier name'); x.is(p.poNumber, undefined, 'order number'); } };
for (const type of ['TRADING', 'MANUFACTURING']) for (const [b, over] of [['NEW', { status: 'NEW' }], ['PENDING_OFFER', {}], ['NEW with a number', { status: 'NEW', poNumber: 'PO-' }], ['PENDING_OFFER with a number', { poNumber: 'PO-' }]])
  for (const [how, go] of Object.entries(SWITCH)) for (const [late, save] of Object.entries(LATE))
    add(`${type} ${b}, switched by ${how}, then a late ${late}`, goods(over, type), async x => { const o = old(x); let r = await go(x); x.is(r.s, 200, 'switch ' + r.t.slice(0, 120)); bare(x); const same = x.part(x.id + '_p0'); // the action gives a TRADING line a new, empty part
      if (same) x.is(same.unitCost, 100, 'cost');
      for (const n of [1, 2]) { r = await save(x, o); if (!same && late === 'update of the part') x.is(r.s, 400, 'part is gone'); else { x.is(r.s, 200, 'late ' + n + ' ' + r.t.slice(0, 120)); x.is(x.o().items[0].components[0].unitCost, 100, 'cost'); } bare(x); } });
for (const flip of [0, 1]) for (const noId of [0, 1]) add(`two parts, late line save${flip ? ', the other way round' : ''}${noId ? ', without ids' : ''}`, goods({ status: 'NEW' }, 'MANUFACTURING', 2), async x => { const o = old(x), c = o.items[0].components; if (flip) c.reverse(); if (noId) c.forEach(p => { delete p.id; });
  x.is((await SWITCH['order save'](x)).s, 200); const r = await edit(x, o.items[0]); x.is(r.s, 200, r.t.slice(0, 160)); bare(x); x.is(x.o().items[0].components.length, 2, 'parts'); });
add('one bought part beside: the late line save frees only the open one', (id) => [line(id + '_l0', 'OUTSOURCING', part(id + '_p0', { status: 'ORDERED', poNumber: 'PO-7' }), part(id + '_p1', NONE))], async x => { const b = x.owed(), o = old(x); Object.assign(o.items[0].components[1], SUP); x.is(b, 114, 'owed before');
  const r = await edit(x, o.items[0]); x.is(r.s, 200, r.t.slice(0, 160)); x.is(x.owed(), 114, 'owed'); x.is(x.part(x.id + '_p0').supplierId, 's1'); none(x, x.id + '_p1'); x.is(x.notes().length, 1, 'notes'); });
add('late line save, then the review is finished', goods({}, 'MANUFACTURING'), async x => { const o = old(x); x.is((await SWITCH['line save'](x)).s, 200); x.is((await edit(x, o.items[0])).s, 200); await x.act('finalize-study', {}); bare(x); }, { status: 'TECHNICAL_REVIEW' });

for (const [way, go] of Object.entries(WAYS)) {
  sec = 'B';
  for (const [k, stored, over, okRefuse] of [['PENDING_OFFER', {}, SUP], ['NEW', { status: 'NEW' }, SUP], ['no status', { status: undefined }, SUP], ['only an id', {}, { supplierId: 's1' }], ['only a name', {}, { supplierName: 'Alpha' }],
    ['number id', {}, { supplierId: 7, supplierName: 'Seven' }], ['running service', { status: 'RUNNING_OUTSOURCING_CONTRACT' }, SUP, true], ['AWARDED sent', {}, { ...SUP, status: 'AWARDED' }, true], ['ORDERED sent', {}, { ...SUP, status: 'ORDERED' }, true],
    ['stored blank supplier', { supplierId: '', supplierName: ' ' }, SUP], ['source STOCK sent', {}, { ...SUP, source: 'STOCK' }, true], ['stored AWARDED', { status: 'AWARDED' }, SUP, true]])
    for (const st of ['WAITING_SUPPLIERS', 'TECHNICAL_REVIEW']) add(`${way}, ${k}, ${st}`, own(stored), async x => {
      const r = await go(x, over);
      x.is(x.owed(), 0, 'owed'); if (r.s !== 200) return x.yes(okRefuse && r.s === 400, 'status ' + r.s + r.t.slice(0, 160));
      const p = x.part(x.id + '_p0'); x.yes(!String(p.supplierId ?? '').trim() && !String(p.supplierName ?? '').trim(), 'supplier taken: ' + p.supplierId + '/' + p.supplierName); }, { status: st });
  sec = 'C';
  for (const t of ['TRADING', 'MANUFACTURING']) add(`${way}, ${t} takes it as today`, own({}, t), async x => { x.is((await go(x, SUP)).s, 200); held(x, x.id + '_p0'); });
  add(`${way}, lower-case stored type`, own({}, 'outsourcing'), async x => { const r = await go(x, SUP); x.is(x.owed(), 0, 'owed'); });
  add(`${way}, bought part beside stays`, bought, async x => { const b = x.owed(); x.is((await go(x, SUP, 1)).s, 200); none(x, x.id + '_p1'); x.is(x.part(x.id + '_p0').supplierId, 's1'); x.is(x.owed(), b); });
  add(`${way}, other fields are stored`, own(), async x => { const r = await go(x, { ...SUP, description: 'new text', unitCost: 120 }); x.is(r.s, 200, r.t.slice(0, 160)); none(x, x.id + '_p0'); x.is(x.part(x.id + '_p0').description, 'new text'); x.is(x.part(x.id + '_p0').unitCost, 120); x.is(x.owed(), 0); });
  add(`${way}, without a supplier: no note`, own(), async x => { x.is((await go(x, { description: 'new text' })).s, 200); x.is(x.notes().length, 0, 'notes'); });
  add(`${way}, older named supplier stays`, bought, async x => { const b = x.owed(); x.is((await go(x, { description: 'new text' })).s, 200); held(x, x.id + '_p0'); x.is(x.owed(), b); });
  for (const [k, stored] of [['blank', { supplierId: '', supplierName: ' ' }], ['null', { supplierId: null }]]) add(`${way}, stored ${k} supplier and another field: no note`, own(stored), async x => { const r = await go(x, { description: 'new text' }); x.is(r.s, 200, r.t.slice(0, 160)); x.is(x.notes().length, 0, 'notes'); x.is(x.part(x.id + '_p0').description, 'new text'); });
  add(`${way}, blank supplier sent: no note`, own(), async x => { const r = await go(x, { supplierId: '', supplierName: ' ' }); x.is(r.s, 200, r.t.slice(0, 160)); x.is(x.notes().length, 0, 'notes'); x.is(x.owed(), 0, 'owed'); });
  sec = 'B';
  add(`${way}, twice`, own(), async x => { await go(x, SUP); await go(x, SUP); none(x, x.id + '_p0'); x.is(x.owed(), 0); });
  add(`${way}, stored STOCK then bought in`, own({ source: 'STOCK', status: 'RESERVED', inventoryItemId: undefined }), async x => { const r = await go(x, SUP); const r2 = await go(x, { source: 'PROCUREMENT', status: 'PENDING_OFFER' }); x.is(x.owed(), 0, 'owed'); });
  add(`${way}, stored STOCK with supplier then bought in`, own({ ...SUP, source: 'STOCK', status: 'RESERVED' }), async x => { const r2 = await go(x, { source: 'PROCUREMENT', status: 'PENDING_OFFER' }); x.is(x.owed(), 0, 'owed'); });
  add(`${way}, Logged then finalize-study`, own(), async x => { x.is((await go(x, SUP)).s, 200); await x.act('finalize-study', {}); none(x, x.id + '_p0'); x.is(x.owed(), 0); }, { status: 'TECHNICAL_REVIEW' });
}
sec = 'D';
add('line edit, part sent without its id', own(), async x => { const l = sent(x); delete l.components[0].id; const r = await edit(x, l); x.is(r.s, 200, r.t.slice(0, 160)); x.is(x.o().items[0].components[0].supplierId, undefined); x.is(x.owed(), 0); });
add('add-component with a supplier', own(), async x => { const r = await x.act('add-component', { itemId: x.id + '_l0', component: part(undefined) }); x.is(x.owed(), 0, 'owed'); });
add('award-component', own(), async x => { const r = await x.act('award-component', { itemId: x.id + '_l0', compId: x.id + '_p0', supplierId: 's1', supplierName: 'Alpha', unitCost: 100, taxPercent: 14 }); x.is(x.owed(), 0, 'owed'); });
add('order save', own(), async x => { const o = x.o(); Object.assign(o.items[0].components[0], SUP); const r = await x.http('PUT', '/api/v1/orders/' + x.id, o); x.is(r.s, 200, r.t.slice(0, 160)); none(x, x.id + '_p0'); x.is(x.owed(), 0); });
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
      owed: () => Math.round(computePayables({ orders: [o()], suppliers }).byOrder.reduce((t, r) => t + (r.committed || 0), 0) * 100) / 100,
      notes: () => o().logs.map(l => l.message || '').filter(m => NOTE.test(m)), addLine: b => http('POST', `/api/v1/orders/${c.id}/items`, b),
      act: (action, payload) => http('POST', `/api/v1/orders/${at}/dispatch-action`, { action, payload }),
      is: (a, b, t = '') => { if (a !== b) why.push(`got ${a}, want ${b} ${t}`); }, yes: (v, t) => { if (!v) why.push(t); } };
    try { await c.run(x); } catch (e) { why.push(e.message); }
    if (why.length) { wrong++; console.log('WRONG', c.name, '| owed', x.owed(), '|', why.join(' | ')); }
  }
  console.log(`${cases.length - wrong} of ${cases.length} cases passed`);
  process.exitCode = wrong || !cases.length ? 1 : 0;
} finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
