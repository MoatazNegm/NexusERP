// FB12030-FB12037 (t148): node live.mjs <app tree with its npm packages> [port] [section letter]: releases parts of trading lines on the app's
// own server.js with small made-up data (cloud stores and mail off). Every case has its own order and part numbers. Exit code 1 when a check fails.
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
const cases = [], add = (n, quantity, hubQty, parts, steps, want, line = {}, order = {}, moved = 0) => cases.push({ n, quantity, hubQty, parts, steps, want, line, order, moved });
const refusedClear = (qty) => ['approve-dispatch-receipt', undefined, qty, 400];
const SAME = { lineName: true };

add('A: cancel, the part has its own number', 5, 5, [hub(5, 5)], [cancel], [[5, 0]]);
add('A: rollback to Logged, own number', 5, 5, [hub(5, 5, { ...M, ...NO_PO })], [reopen], [[5, 0]]);
add('A: cancel, the part is named like the line', 5, 5, [hub(5, 5, SAME)], [cancel], [[5, 0]]);
add('A: PO revert, own number', 5, 5, [hub(5, 5)], [revert(0)], [[5, 0]]);
add('A: a row of the part number is there already', 5, 5, [hub(5, 5, { spare: 7 })], [cancel], [[5, 0]]);
add('A: half units', 2.5, 2.5, [hub(2.5, 2.5)], [cancel], [[2.5, 0]]);

add('B: two parts, one reverted, then the cancel', 5, 5, [hub(3, 3), hub(2, 2)], [revert(0), cancel], [[3, 2], [5, 0]]);
add('B: the second part reverted first', 5, 5, [hub(3, 3), hub(2, 2)], [revert(1), revert(0)], [[2, 3], [5, 0]]);
add('B: cancel, then reopened', 5, 5, [hub(3, 3), hub(2, 2)], [cancel, reopen], [[5, 0], [5, 0]]);
add('B: reverted, then rollback to Logged', 5, 5, [hub(3, 3), hub(2, 2, NO_PO)], [revert(0), reopen], [[3, 2], [5, 0]]);

add('C: PO of an unarrived part cancelled, the received part stays at the hub', 5, 3, [hub(3, 3), hub(2, 0)], [cancelPo(1), cancel], [[0, 3], [3, 0]]);
add('C: unarrived part cancelled beside a part received through the warehouse', 5, 0, [wh(3, 0), hub(2, 0)], [receive(0, 3), cancelPo(1)], [[3, 3], [3, 3]]);
add('C: unarrived part reverted beside a warehouse part', 5, 3, [wh(3, 3), hub(2, 0)], [revert(1), cancel], [[0, 3], [0, null]]);
add('C: hub-only part reverted beside a warehouse part', 5, 5, [wh(3, 3), hub(2, 2)], [revert(1), cancel], [[2, 3], [2, null]]);
add('C: warehouse part reverted beside a hub-only part', 5, 5, [wh(3, 3), hub(2, 2)], [revert(0), cancel], [[0, 2], [2, 0]]);

add('D: a kit, 4 of each part', 4, 4, [hub(4, 4), hub(4, 4)], [cancel], [[8, 0]]);
add('D: a kit, one part after the other', 4, 4, [hub(4, 4), hub(4, 4)], [revert(0), cancel], [[4, 0], [8, 0]]);
add('D: own stock beside a partly received part', 7, 2, [own(3), hub(4, 2)], [cancel], [[2, 0]]);
add('D: more received than the line quantity', 5, 5, [hub(5, 7)], [cancel], [[7, 0]]);
add('D: 2 of 5 delivered, one part reverted', 5, 5, [hub(3, 3), hub(2, 2)], [revert(0)], [[3, 2]], { deliveredQty: 2, dispatchedQty: 2, shippedQty: 2 });

add("E: 'Manufactured' with no receipt, nothing at the hub", 5, 0, [hub(5, 0, M)], [cancel, reopen], [[0, 0], [0, 0]]);
add("E: 'Manufactured' with no receipt beside a received part", 5, 3, [hub(3, 3), hub(2, 0, M)], [cancel], [[3, 0]]);
add("E: 'Manufactured' with no receipt beside a warehouse part", 5, 3, [wh(3, 3), hub(2, 0, M)], [cancel], [[0, null]]);
add("E: 'Manufactured' with no receipt, its units at the hub", 3, 3, [hub(3, 0, M)], [cancel], [[3, 0]]);
add('E: a part used up by production', 5, 0, [hub(5, 0, { ...M, poNumber: undefined, usedUp: true })], [cancel], [[0, 0]]);
add('E: an older receipt still on its stock row', 5, 5, [linked(5, 5)], [cancel], [[0, null]]);
add('E: an older receipt on its row beside a hub-only part', 5, 5, [linked(3, 3), hub(2, 2)], [revert(1), cancel], [[2, 3], [2, null]]);

// the hub count is 0 while receipts are still on the parts: an earlier version released the line's units already
add('F: other part reverted by an earlier version', 5, 0, [hub(3, 0, { status: 'AWARDED', poNumber: undefined, releasedToStockQty: 3 }), hub(2, 2)], [cancel], [[0, 0]]);
add('F: PO of an unarrived part cancelled by an earlier version', 5, 0, [hub(3, 3), hub(2, 0, { status: 'PENDING_OFFER', poNumber: undefined })], [cancel, reopen], [[0, 0], [0, 0]]);
add('F: released before and still RECEIVED', 5, 0, [hub(5, 0, { releasedToStockQty: 5 })], [cancel], [[0, 0]]);

// the first part is not bought and stands with the line's own quantity, as the app sets it; `moved`: the units the earlier version put on the line's stock row
const open5 = (status, q = 5) => hub(q, 0, { status, poNumber: undefined });
add('F: first part cancelled by an earlier version, now with the line quantity', 5, 0, [open5('PENDING_OFFER'), hub(2, 2)], [cancel], [[0, 0]], {}, {}, 2);
add('F: the same, a stock row of the received part is there', 5, 0, [open5('PENDING_OFFER'), hub(2, 2, { spare: 7 })], [cancel], [[0, 0]], {}, {}, 2);
add('F: the same, offers asked again', 5, 0, [open5('RFP_SENT'), hub(2, 2)], [cancel], [[0, 0]], {}, {}, 2);
add('F: three parts, then the second reverted', 6, 0, [open5('AWARDED', 6), hub(2, 2), hub(2, 2)], [revert(1), cancel], [[0, 0], [0, 0]], {}, {}, 4);
add('F: no earlier release: 4 and 2 for each 4, the first not bought, the 2 received units are not lost', 4, 0, [open5('PENDING_OFFER', 4), hub(2, 2)], [cancel], [[2, 0]]);

add('G: a line made here', 5, 0, [hub(5, 5)], [cancel], [[5, 0]], { productionType: 'MANUFACTURING' }, { status: 'WAITING_FACTORY' });
add('G: all received through the warehouse', 5, 0, [wh(3, 0), wh(2, 0)], [receive(0, 3), receive(1, 2), cancel], [[3, 3], [5, 5], [5, null]]);
add('G: a line without parts', 3, 3, [], [cancel], [[3, 0]], {}, { status: 'IN_PRODUCT_HUB' });

// a bundle line needs all its parts for each unit: a released part leaves no complete unit at the hub, the units of the other parts are not lost
add('H: a kit without one part cannot be cleared for dispatch', 4, 4, [hub(4, 4), hub(4, 4)], [revert(0), refusedClear(4), cancel], [[4, 0], [4, 0], [8, 0]]);
add('H: the same, stock rows of both parts are there already', 4, 4, [hub(4, 4, { spare: 7 }), hub(4, 4, { spare: 7 })], [revert(0), refusedClear(1), cancel], [[4, 0], [4, 0], [8, 0]]);
add('H: a kit of three parts (4 / 8 / 4), one after the other', 4, 4, [hub(4, 4, { spare: 1 }), hub(8, 8, { spare: 1 }), hub(4, 4, { spare: 1 })], [revert(1), revert(0), cancel], [[8, 0], [12, 0], [16, 0]]);
add('H: hub-only part reverted, the other part came through the warehouse', 4, 4, [hub(4, 4), wh(4, 4)], [revert(0), refusedClear(4), cancel], [[4, 0], [4, 0], [4, 0]]);
add('H: warehouse part reverted, a hub-only part stays', 4, 4, [hub(4, 4, { spare: 7 }), wh(4, 4)], [revert(1), refusedClear(4), cancel], [[0, 0], [0, 0], [4, 0]]);
add('H: a partly received kit', 4, 2, [hub(4, 4), hub(4, 2)], [revert(1), refusedClear(2), cancel], [[2, 0], [2, 0], [6, 0]]);
add('H: 2 of 4 kits delivered', 4, 4, [hub(4, 4), hub(4, 4, { spare: 7 })], [revert(0), refusedClear(1), cancel], [[2, 2], [2, 2], [4, 0]], { deliveredQty: 2, dispatchedQty: 2, shippedQty: 2, approvedForDispatchQty: 2 });
add('H: the order is saved between the release and the cancel', 4, 4, [hub(4, 4, { spare: 7 }), hub(4, 4, { spare: 7 })], [revert(0), ['save'], cancel], [[4, 0], [4, 0], [8, 0]]);
add('H: cleared units do not outlive the release', 4, 4, [hub(4, 4), hub(4, 4)], [revert(0), refusedClear(4)], [[4, 0], [4, 0]], { approvedForDispatchQty: 4 });
// t148 with t189: a bundle or split line that also has a part bought for free stock (never counted at the hub)
const forStock = (q) => wh(q, q, { forStock: true, status: 'STOCKED' });
add('H: a kit beside a part bought for stock, one part reverted', 4, 4, [hub(4, 4), hub(4, 4), forStock(4)], [revert(0), refusedClear(4), cancel], [[4, 0], [4, 0], [8, 0]]);
add('H: the same, the stock part reverted first', 4, 4, [hub(4, 4), hub(4, 4), forStock(4)], [revert(2), revert(1), cancel], [[0, 4], [4, 0], [8, 0]]);
add('H: split line, warehouse part reverted, then the hub part that reads Manufactured', 6, 6, [hub(3, 0, M), wh(3, 3)], [revert(1), cancel], [[0, 3], [3, 0]]);

const run = cases.filter(c => c.n.startsWith(only)), orders = [], inventory = [];
run.forEach((c, i) => {
  c.id = `O${i}`;
  const lineNo = `LINE-${i}`, components = c.parts.map((p, k) => {
    const { row, spare, lineName, ...part } = p, id = `${c.id}p${k}`, sku = lineName ? lineNo : `NO-${i}-${k}`;
    if (row || spare) inventory.push({ id: `I${id}`, sku, description: `thing ${id}`, category: 'x', unit: 'pcs', quantityInStock: row || spare, quantityReserved: row && part.status !== 'Manufactured' ? row : 0, lastCost: 10, logs: [] });
    return { id, componentNumber: sku, description: `thing ${id}`, ...part, ...(part.poNumber ? { poNumber: `PO-${id}` } : {}), ...(row ? { inventoryItemId: `I${id}` } : {}) };
  });
  if (c.moved) inventory.push({ id: `I${c.id}`, sku: lineNo, description: `goods ${i}`, category: 'x', unit: 'pcs', quantityInStock: c.moved, quantityReserved: 0, lastCost: 10,
    logs: [{ timestamp: T, message: `Transferred ${c.moved} pcs from Product Hub (Customer Order INT-${c.id}) to General Component Stock due to Supplier PO Cancellation: made-up.`, status: 'RELEASED_TO_STOCK', user: 'adm1' }] });
  orders.push({ id: c.id, internalOrderNumber: `INT-${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
    status: 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], ...c.order,
    items: [{ id: `${c.id}_1`, orderNumber: lineNo, description: `goods ${i}`, quantity: c.quantity, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', isAccepted: true, hubReceivedQty: c.hubQty, manufacturedQty: 0, approvedForDispatchQty: 0, dispatchedQty: 0, shippedQty: 0, deliveredQty: 0, logs: [], components, ...c.line }] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12030-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory, orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (url, body) => { const r = await fetch(BASE + url, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: J(body) }), text = await r.text(); return { code: r.status, text }; };
// the screens send the whole order back: here without the server's own hub mark
const save = async (id) => { const o = read().orders.find(o => o.id === id); delete o.items[0].hubReceiptsSettled; const r = await fetch(`${BASE}/api/v1/orders/${id}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: J(o) }); return { code: r.status, text: await r.text() }; };
const total = (d) => Math.round(d.inventory.reduce((t, r) => t + (Number(r.quantityInStock) || 0), 0) * 1000) / 1000;
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    const start = total(read()), got = [], itemId = `${c.id}_1`; let error = '';
    for (const [action, k, qty, code = 200] of c.steps) {
      const compId = `${c.id}p${k}`, payload = k === undefined ? { reason: 'made-up', items: qty ? [{ itemId, qty }] : undefined } : { itemId, compId, componentId: compId, qty, reason: 'made-up' };
      const a = action === 'save' ? await save(c.id) : await call(`/api/v1/orders/${c.id}/dispatch-action`, { action, payload }), d = read(), line = d.orders.find(o => o.id === c.id).items[0];
      if (a.code !== code) error = `${action} ${a.code} ${a.text.slice(0, 160)}`;
      got.push([Math.round((total(d) - start) * 1000) / 1000, Number(line.hubReceivedQty) || 0]);
      if (code === 400 && line.approvedForDispatchQty > line.hubReceivedQty) error = `cleared ${line.approvedForDispatchQty} above the hub count`;
    }
    const ok = !error && c.want.every(([units, hubLeft], i) => got[i][0] === units && (hubLeft === null || got[i][1] === hubLeft));
    if (!ok) wrong++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.n}: [added, hub] ${J(got)}${ok ? '' : ` wanted ${J(c.want)} ${error}`}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12030-FB12037: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
