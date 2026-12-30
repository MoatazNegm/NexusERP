// Sheets FB12520-FB12526 (t195). node live.mjs <app tree with npm packages> [port] [section, e.g. "A:"]: the real server.js on made-up data in a
// private sandbox (use run.sh). The login is generated per run. Exit 1 when a case is wrong. Before the fix the cases marked * are wrong.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5311), BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex');
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z';
const suppliers = [{ id: 's1', name: 'Alpha' }, { id: 7, name: 'Seven' }];
const orders = [], cases = [];
const NONE = { supplierId: undefined, supplierName: undefined };
// lines: [[type, [part override, ...]], ...]; part ids <order>_p0, _p1 ... over the whole order
const add = (name, lines, run, over = {}) => {
  const id = 'o' + orders.length; let n = 0;
  orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [], ...over,
    items: lines.map(([type, parts], i) => ({ id: `${id}_l${i}`, orderNumber: String(i + 1), description: 'thing ' + i, quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, logs: [], isAccepted: true,
      components: parts.map(p => ({ id: `${id}_p${n++}`, description: 'part ' + n, quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: 'AWARDED', awardId: 'aw1', supplierId: 's1', supplierName: 'Alpha', componentNumber: `C-${id}-${n}`, statusUpdatedAt: T, ...p })) })) });
  if (!process.argv[4] || name.startsWith(process.argv[4])) cases.push({ id, name, run });
};
const refused = (parts, rest) => async (x) => { const before = JSON.stringify(x.o()); const r = await x.issue(parts); x.is(r.s, 400); x.yes(/supplier/i.test(r.t), 'text ' + r.t.slice(0, 160)); x.yes(/errorAr/.test(r.t), 'no Arabic'); x.yes(JSON.stringify(x.o()) === before, 'order changed'); if (rest) await rest(x); };
const accepted = (parts, owed, name) => async (x) => { const r = await x.issue(parts); x.is(r.s, 200, r.t.slice(0, 160)); x.is(x.owed(), owed); if (name) x.is(x.names(), name); parts.forEach(p => x.is(x.part(p).poNumber, 'PO-1')); };
for (const type of ['MANUFACTURING', 'TRADING', undefined, '']) add(`A: * no supplier on ${type}`, [[type, [NONE]]], refused([0]));
for (const [k, v] of Object.entries({ null: null, empty: '', blanks: '   ' })) add(`A: * supplier id ${k}`, [['MANUFACTURING', [{ supplierId: v, supplierName: v }]]], refused([0]));
add('A: * deleted supplier, no name kept', [['MANUFACTURING', [{ supplierId: 'gone', supplierName: undefined }]]], refused([0]));
add('B: * outsourcing marks on the part, line not outsourcing', [['MANUFACTURING', [{ ...NONE, isOutsourcingRequest: true, noRfpNeeded: true, contractNumber: 'CN-1' }]]], refused([0]));
add('B: * blanket order', [['TRADING', [NONE]]], refused([0]), { blanketOrder: true });
add('C: * batch of two, one without a supplier', [['MANUFACTURING', [NONE, {}]]], refused([0, 1], async x => { await accepted([1], 114, 'Alpha')(x); x.is(x.part(0).status, 'AWARDED'); }));
add('C: * batch over two lines', [['OUTSOURCING', [NONE]], ['MANUFACTURING', [NONE]]], refused([0, 1]));
add('D: * award names a supplier, then the PO', [['MANUFACTURING', [NONE]]], refused([0], async x => { const r = await x.act('award-tender-batch', { components: [{ id: x.pid(0), unitCost: 50 }], supplierId: 's1', supplierName: 'Alpha' }); x.is(r.s, 200, r.t.slice(0, 160)); await accepted([0], 114, 'Alpha')(x); }));
for (const to of ['MANUFACTURING', 'TRADING']) add(`E: * path: outsourcing award, PO, revert, line to ${to}, PO`, [['OUTSOURCING', [{ ...NONE, status: 'PENDING_OFFER', awardId: undefined }]]], async x => {
  x.is((await x.act('award-tender-batch', { components: [{ id: x.pid(0), unitCost: 50 }] })).s, 200);
  x.is((await x.issue([0])).s, 200); x.is(x.part(0).status, 'WAITING_CONTRACT_START');
  x.is((await x.act('revert-po', { itemId: x.id + '_l0', componentId: x.pid(0), reason: 'made-up' })).s, 200);
  const o = x.o(), r = await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l0`, { ...o.items[0], productionType: to });
  x.is(r.s, 200, 'line ' + r.t.slice(0, 160)); x.is(x.part(0).status, 'AWARDED'); x.is(x.o().items[0].productionType, to);
  await refused([0])(x); x.is(x.owed(), 0);
});
add('F: supplier named', [['MANUFACTURING', [{}]]], accepted([0], 114, 'Alpha'));
add('F: supplier id a number', [['MANUFACTURING', [{ supplierId: 7, supplierName: 'Seven' }]]], accepted([0], 114, 'Seven'));
add('F: deleted supplier, name kept', [['MANUFACTURING', [{ supplierId: 'gone', supplierName: 'Old Co' }]]], accepted([0], 114, 'Old Co'));
add('F: only a supplier name', [['MANUFACTURING', [{ supplierId: undefined }]]], accepted([0], 114, 'Alpha'));
add('F: outsourcing with no supplier', [[' outsourcing ', [NONE]]], async x => { x.is((await x.issue([0])).s, 200); x.is(x.part(0).status, 'WAITING_CONTRACT_START'); });
add('F: a part without a supplier that is not in the batch', [['MANUFACTURING', [{}, NONE]]], accepted([0], 114, 'Alpha'));
add('F: mixed lines', [['OUTSOURCING', [NONE]], ['MANUFACTURING', [{}]]], async x => { x.is((await x.issue([0, 1])).s, 200); x.is(x.part(0).status, 'WAITING_CONTRACT_START'); x.is(x.part(1).status, 'ORDERED'); });
add('G: blank PO number answers first', [['MANUFACTURING', [NONE]]], async x => { const r = await x.issue([0], { poNumber: ' ' }); x.is(r.s, 400); x.yes(/PO number is required/.test(r.t), r.t.slice(0, 160)); });
add('G: not awarded answers first', [['MANUFACTURING', [{ ...NONE, status: 'ORDERED' }]]], async x => { const r = await x.issue([0]); x.is(r.s, 400); x.yes(/only AWARDED/.test(r.t), r.t.slice(0, 160)); });
add('B: * stock order', [['TRADING', [NONE]]], refused([0]), { orderType: 'STOCK', customerName: 'Stock Replenishment (Internal)' });
add('C: * five parts without a supplier: three are named', [['MANUFACTURING', [NONE, NONE, NONE, NONE, NONE]]], async x => { await refused([0, 1, 2, 3, 4])(x); const r = await x.issue([0, 1, 2, 3, 4]); x.yes(r.t.includes(x.pid(2)) && !r.t.includes(x.pid(3)) && /and 2 more/.test(r.t), r.t.slice(0, 300)); });
add('G: a part still waiting for an offer answers first', [['MANUFACTURING', [NONE, { ...NONE, status: 'RFP_SENT' }]]], async x => { const r = await x.issue([0]); x.is(r.s, 400); x.yes(/not all procurement components/.test(r.t), r.t.slice(0, 160)); });
add('G: an unknown part id answers first', [['MANUFACTURING', [NONE]]], async x => { const r = await x.act('issue-po-batch', { components: [x.pid(0), 'nobody'], poNumber: 'PO-1' }); x.is(r.s, 400); x.yes(/Invalid component selection/.test(r.t), r.t.slice(0, 160)); });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), file = path.join(dir, 'db.json');
fs.writeFileSync(file, JSON.stringify({ settings: [{ id: 's', dbSchemaVersion: V, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], customers: [{ id: 'c1', name: 'Customer One' }], suppliers,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management', 'procurement'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
try {
  for (let i = 0; i < 900 && !cookie; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'adm1', password: PW, environment: 'live' }) }); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} if (srv.exitCode !== null) break; }
  if (!cookie) throw new Error(out.slice(-1500));
  const http = async (m, u, b) => { const r = await fetch(BASE + u, { method: m, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: JSON.stringify(b) }); return { s: r.status, t: await r.text() }; };
  let wrong = 0;
  for (const c of cases) {
    const why = [], o = () => JSON.parse(fs.readFileSync(file, 'utf8')).orders.find(z => z.id === c.id), pay = () => computePayables({ orders: [o()], suppliers }).bySupplier.filter(r => r.committed);
    const x = { id: c.id, o, http, pid: n => `${c.id}_p${n}`, part: n => o().items.flatMap(l => l.components).find(p => p.id === `${c.id}_p${n}`),
      owed: () => Math.round(pay().reduce((t, r) => t + r.committed, 0) * 100) / 100, names: () => pay().map(r => r.supplierName).join(','),
      act: (action, payload) => http('POST', `/api/v1/orders/${c.id}/dispatch-action`, { action, payload }),
      issue: (ps, more = {}) => x.act('issue-po-batch', { components: ps.map(p => x.pid(p)), poNumber: 'PO-1', contractStartDate: '2099-01-01', ...more }),
      is: (a, b, t = '') => { if (a !== b) why.push(`got ${a}, want ${b} ${t}`); }, yes: (v, t) => { if (!v) why.push(t); } };
    try { await c.run(x); } catch (e) { why.push(e.message); }
    if (why.length) { wrong++; console.log('WRONG', c.name, '| owed', x.owed(), x.names(), '|', why.join(' | ')); }
  }
  console.log(cases.length, 'cases,', wrong, 'wrong'); if (!wrong) console.log('ALL OK');
  process.exitCode = wrong ? 1 : 0;
} finally { srv.kill(); }
