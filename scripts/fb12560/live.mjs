// FB12560-FB12565 (t189): node live.mjs <app tree with its npm packages> [port] [section letter]: stock and Product Hub count of trading lines with a
// part bought for stock, on the app's own server.js with small made-up data (cloud stores and mail off). Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5490), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);

// parts: hub = units only at the hub, wh = received through the warehouse, own = own stock, linked = older receipt still on its row
const base = (q, got, m) => ({ quantity: q, receivedQty: got, unit: 'pcs', unitCost: 10, taxPercent: 14, supplierId: 's1', supplierName: 'Alpha', source: 'PROCUREMENT', status: got >= q ? 'RECEIVED' : 'ORDERED', ...m });
const hub = (q, got, m) => base(q, got, { poNumber: 'PO', ...m });
const wh = (q, got, m) => base(q, got, { poNumber: 'PO', viaWarehouse: true, row: got, status: got >= q ? 'RESERVED' : 'ORDERED', ...m });
const linked = (q, got, m) => base(q, got, { poNumber: 'PO', row: got, ...m });
const own = (q) => ({ quantity: q, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'STOCK', status: 'RESERVED', row: q });
const M = { status: 'Manufactured' }, NO_PO = { source: undefined, poNumber: undefined, supplierId: undefined, supplierName: undefined }; // a rollback is refused while a supplier PO is open
const cancel = ['reject-order'], reopen = ['rollback-to-logged'], revert = (k) => ['revert-po', k], cancelPo = (k) => ['cancel-component-po', k], receive = (k, qty) => ['receive-component', k, qty];
// want: per step [units added to stock so far, hub count (null = not checked)]
const cases = [], add = (n, quantity, hubQty, parts, steps, want, line = {}, order = {}) => cases.push({ n, quantity, hubQty, parts, steps, want, line, order });
const refusedClear = (qty) => ['approve-dispatch-receipt', undefined, qty, 400];
const SAME = { lineName: true };


const rs = (q, m) => base(q, q, { poNumber: 'PO', viaWarehouse: true, forStock: true, row: q, status: 'STOCKED', ...m });
const rs2 = (q, m) => base(q, q, { poNumber: 'PO', row: q, status: 'STOCKED', ...m });
const amend = (k) => ['cancel-component-po', k, undefined, 200, { isExtension: true }], rm = ['remove-leftover'];
for (const [l, r] of [['forStock+via', rs(3)], ['stocked', rs2(3)]]) for (const [n, x] of [['own name', {}], ['line name', SAME]]) {
  add(`A ${l} ${n}: direct reverted beside restock`, 3, 3, [hub(3, 3, x), r], [revert(0), cancel], [[3, 0], [3, 0]]);
  add(`A ${l} ${n}: order cancelled`, 3, 3, [hub(3, 3, x), r], [cancel], [[3, 0]]);
  add(`A ${l} ${n}: restock reverted first, then direct`, 3, 3, [hub(3, 3, x), r], [revert(1), revert(0)], [[0, 3], [3, 0]]);
  add(`A ${l} ${n}: restock reverted, save, then cancel`, 3, 3, [hub(3, 3, x), r], [revert(1), ['save'], cancel], [[0, 3], [0, 3], [3, 0]]);
  add(`B ${l} ${n}: two directs`, 5, 5, [hub(3, 3, x), hub(2, 2), r], [revert(1), revert(0), cancel], [[2, 3], [5, 0], [5, 0]]);
  add(`B ${l} ${n}: direct, wh, restock; wh reverted`, 6, 6, [hub(3, 3, x), wh(3, 3), r], [revert(1), revert(0), cancel], [[0, 3], [3, 0], [3, 0]]);
  add(`B ${l} ${n}: direct, wh, restock; direct reverted`, 6, 6, [hub(3, 3, x), wh(3, 3), r], [revert(0), revert(1)], [[3, 3], [3, 0]]);
  add(`C ${l} ${n}: delivered 2`, 3, 3, [hub(3, 3, x), r], [cancel], [[1, 0]], { deliveredQty: 2, dispatchedQty: 2, shippedQty: 2 });
  add(`C ${l} ${n}: Manufactured no receipt`, 3, 3, [hub(3, 0, { ...M, ...x }), r], [cancel], [[3, 0]]);
}
add('D: wh revert beside restock wh', 3, 3, [wh(3, 3), rs(3)], [revert(1), revert(0)], [[0, 3], [0, 0]]);
add('D: wh partly received, amend', 5, 3, [wh(5, 3)], [amend(0)], [[0, 3]]);
add('D: wh partly received, amend, at hub', 5, 3, [wh(5, 3)], [amend(0)], [[0, 3]], {}, { status: 'IN_PRODUCT_HUB' });
add('D: two wh, amend second, leftover', 8, 6, [wh(3, 3), wh(5, 3)], [amend(1)], [[0, 6]]);
add('E: amend, remove leftover', 5, 3, [wh(5, 3)], [amend(0), rm], [[0, 3], [0, 3]]);
add('E: amend, remove leftover, cancel', 5, 3, [wh(5, 3)], [amend(0), rm, cancel], [[0, 3], [0, 3], [0, null]]);
add('E: amend, clear, dispatch', 3, 3, [wh(3, 3)], [amend(0), ['approve-dispatch-receipt', undefined, 3]], [[0, 3], [0, 3]], {}, { status: 'IN_PRODUCT_HUB' });
add('E: paid part 4 of 5, 3 in', 5, 3, [wh(5, 3)], [amend(0), rm, revert(0)], [[0, 3], [0, 3], [0, 0]]);
add('D: linked older amend', 5, 3, [linked(5, 3)], [amend(0)], [[0, 3]]);
add('F: wh reverted, saved without the mark, direct reverted', 6, 6, [hub(3, 3), wh(3, 3), rs(3)], [revert(1), ['save-old'], revert(0), cancel], [[0, 3], [0, 3], [3, 0], [3, 0]]);
add('F: restock reverted, saved without the mark, cancel', 3, 3, [hub(3, 3), rs(3)], [revert(1), ['save-old'], cancel], [[0, 3], [0, 3], [3, 0]]);
// stock and reserved units on the rows of the parts, at the end: units at the hub are not free to sell
const RSV = { 'D: wh partly received, amend': [[3, 3]], 'D: wh partly received, amend, at hub': [[3, 3]], 'D: two wh, amend second, leftover': [[3, 3], [3, 3]],
  'E: amend, remove leftover': [[3, 3]], 'E: amend, clear, dispatch': [[3, 3]], 'E: paid part 4 of 5, 3 in': [[3, 0]] };
const run = cases.filter(c => c.n.startsWith(only)), orders = [], inventory = [];
run.forEach((c, i) => {
  c.id = `O${i}`;
  const lineNo = `LINE-${i}`, components = c.parts.map((p, k) => {
    const { row, spare, lineName, ...part } = p, id = `${c.id}p${k}`, sku = lineName ? lineNo : `NO-${i}-${k}`;
    if (row || spare) inventory.push({ id: `I${id}`, sku, description: `thing ${id}`, category: 'x', unit: 'pcs', quantityInStock: row || spare, quantityReserved: row && part.status !== 'Manufactured' ? row : 0, lastCost: 10, logs: [] });
    return { id, componentNumber: sku, description: `thing ${id}`, ...part, ...(part.poNumber ? { poNumber: `PO-${id}` } : {}), ...(row ? { inventoryItemId: `I${id}` } : {}) };
  });
  orders.push({ id: c.id, internalOrderNumber: `INT-${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
    status: 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], ...c.order,
    items: [{ id: `${c.id}_1`, orderNumber: lineNo, description: `goods ${i}`, quantity: c.quantity, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', isAccepted: true, hubReceivedQty: c.hubQty, manufacturedQty: 0, approvedForDispatchQty: 0, dispatchedQty: 0, shippedQty: 0, deliveredQty: 0, logs: [], components, ...c.line }] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12560-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory, orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (url, body) => { const r = await fetch(BASE + url, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: J(body) }), text = await r.text(); return { code: r.status, text }; };
// the screens send the whole order back: here without the server's own hub mark
const save = async (id, old) => { const o = read().orders.find(o => o.id === id); delete o.items[0].hubReceiptsSettled; if (old) o.items[0].components.forEach(p => { delete p.releasedOffHubQty; }); const r = await fetch(`${BASE}/api/v1/orders/${id}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: J(o) }); return { code: r.status, text: await r.text() }; };
const total = (d) => Math.round(d.inventory.reduce((t, r) => t + (Number(r.quantityInStock) || 0), 0) * 1000) / 1000;
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    const start = total(read()), got = [], itemId = `${c.id}_1`; let error = '';
    for (let [action, k, qty, code = 200, more = {}] of c.steps) {
      if (action === 'remove-leftover') { action = 'remove-component'; const L = read().orders.find(o => o.id === c.id).items[0].components.filter(p => p.splitFromExtensionPo).pop(); more = { compId: L.id, componentId: L.id }; k = 0; }
      const compId = `${c.id}p${k}`, payload = k === undefined ? { reason: 'made-up', items: qty ? [{ itemId, qty }] : undefined } : { itemId, compId, componentId: compId, qty, reason: 'made-up', ...more };
      const a = action.startsWith('save') ? await save(c.id, action === 'save-old') : await call(`/api/v1/orders/${c.id}/dispatch-action`, { action, payload }), d = read(), line = d.orders.find(o => o.id === c.id).items[0];
      if (a.code !== code) error = `${action} ${a.code} ${a.text.slice(0, 160)}`;
      got.push([Math.round((total(d) - start) * 1000) / 1000, Number(line.hubReceivedQty) || 0]);
      if (code === 400 && line.approvedForDispatchQty > line.hubReceivedQty) error = `cleared ${line.approvedForDispatchQty} above the hub count`;
    }
    const rows = J(read().inventory.filter(r => r.id.startsWith('I' + c.id + 'p')).map(r => [r.quantityInStock, r.quantityReserved]));
    const ok = !error && (!RSV[c.n] || rows === J(RSV[c.n])) && c.want.every(([units, hubLeft], i) => got[i][0] === units && (hubLeft === null || got[i][1] === hubLeft));
    if (!ok) wrong++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.n}: [added, hub] ${J(got)} parts ${J(read().orders.find(o => o.id === c.id).items[0].components.map(p => [p.status, p.quantity, p.receivedQty, p.releasedToStockQty, p.releasedOffHubQty]))} rsv ${J(read().inventory.filter(r => r.id.startsWith('I' + c.id + 'p')).map(r => [r.quantityInStock, r.quantityReserved]))}${ok ? '' : ` wanted ${J(c.want)} ${error}`}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12560-FB12565: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
