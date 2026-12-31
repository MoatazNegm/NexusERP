// FB12660-FB12665 (t183), FB12760-FB12762 (t217, sections G to I): node live.mjs <app tree with its npm packages> [port] [section letter]: a bought part in a later state (IN_STOCK,
// CONSUMED, DELIVERED ...) with no stored count is delivered, and no chain of steps loses what is owed on it. On the app's own server.js
// with small made-up data (cloud stores and mail off). Every case has its own order, supplier and stock row. Exit code 1 when a case fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5504), only = process.argv[4] || '';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const LATER = ['IN_STOCK', 'IN_MANUFACTURING', 'MANUFACTURED', 'CONSUMED', 'DEPLETED', 'DELIVERED', 'received', ' in-stock '], USED = ['CONSUMED', 'DEPLETED', 'DELIVERED'];

// 4 units at 50 plus 14 percent tax: 228 owed. `steps`: [action, expected code] in order; the owed sum may never leave `owed` on the way.
// `end`: what the part holds after the last step (got: its count, used: units used).
const cases = [], add = (n, c) => cases.push({ n, type: 'MANUFACTURING', owed: 228, ...c });
for (const status of LATER) {
  const part = { status }, s = JSON.stringify(status);
  // a trading line whose only part is IN_STOCK is ready: the order moves it to the hub at once, as before, and the part becomes Manufactured
  for (const type of ['TRADING', 'MANUFACTURING']) add(`A: ${s}, ${type}: the PO is amended`, { type, part, steps: [['amend', 200]], end: { status: type === 'TRADING' && status === 'IN_STOCK' ? 'Manufactured' : status, got: 0 } });
  add(`B: ${s}: cancel component PO, cancel PO batch and hard delete are refused, then the order is cancelled`, { part, steps: [['cc', 400], ['cb', 400], ['hd', 400], ['rej', 200]] });
  add(`C: ${s}: amended, then the same`, { part, steps: [['amend', 200], ['cc', 400], ['hd', 400], ['rej', 200]] });
  add(`C: ${s}: amended through Cancel PO, amended again, then the order is cancelled`, { type: 'TRADING', part, steps: [['ccx', 200], ['amend', 200], ['rej', 200]] });
  add(`D: ${s} set to ORDERED, then Cancel PO and order cancel`, { part, steps: [['uc:ORDERED', 200], ['cc', 400], ['rej', 200]], after1: { status: 'ORDERED', got: 4, used: USED.includes(status) ? 4 : 0 } });
}
add('D: IN_STOCK set to DELIVERED: no count is written', { part: { status: 'IN_STOCK' }, steps: [['uc:DELIVERED', 200], ['amend', 200], ['rej', 200]], after1: { status: 'DELIVERED', got: 0 } });
for (const status of ['IN_STOCK', 'CONSUMED', 'DELIVERED']) {
  add(`E: ${status} with a supplier and no PO number`, { part: { status, poNumber: undefined }, steps: [['cc', 400], ['rej', 200]] });
  add(`E: ${status}, 114 of 228 paid: amended, then hard delete`, { part: { status }, paid: 114, steps: [['amend', 200], ['hd', 400]], end: { status, got: 0 } });
}
add('F: RECEIVED without a count, amended on a trading line: Manufactured with a count of 4, as before', { type: 'TRADING', part: { status: 'RECEIVED' }, steps: [['amend', 200], ['rej', 200]], after1: { status: 'Manufactured', got: 4 } });
add('F: ORDERED: Cancel PO works, nothing is owed', { part: { status: 'ORDERED' }, steps: [['cc', 200]], last: 0, end: { status: 'PENDING_OFFER', got: 0 } });
add('F: RECEIVED without a count, amended: RESERVED, as before', { part: { status: 'RECEIVED' }, steps: [['amend', 200], ['rej', 200]], after1: { status: 'RESERVED', got: 0 } });
add('F: IN_STOCK with 1 of 4 counted, amended to 1, as before', { part: { status: 'IN_STOCK', receivedQty: 1 }, steps: [['amend', 200], ['rej', 200]], owed: 57, after1: { status: 'RESERVED', got: 1 } });
add('F: IN_STOCK with 4 units passed on to free stock, order cancelled', { part: { status: 'IN_STOCK', releasedToStockQty: 4 }, steps: [['cc', 400], ['rej', 200]] });
// FB12760 (t217): the same parts with only a supplier, or without any mark; a service part without a supplier stays a cost
const NONE = { poNumber: undefined, supplierId: undefined, supplierName: undefined };
for (const status of ['RECEIVED', 'STOCKED', 'RESERVED', ...LATER, 'Manufactured', ' in \t-stock ']) for (const [name, more] of [['supplier only', { poNumber: undefined }], ['no number, no supplier', NONE], ['PO number, no supplier', { ...NONE, poNumber: 'PO-N' }]]) {
  const part = { status, ...more }, s = JSON.stringify(status), free = ['RECEIVED', 'STOCKED', 'RESERVED'].includes(status) ? 4 : 0; // the delivered marks hand their units to free stock at the cancel, as before
  add(`G: ${s}, ${name}: the order is cancelled, then hard delete`, { part, steps: [['cc', 400], ['hd', 400], ['rej', 200], ['hd', 400]], free });
  add(`H: ${s}, ${name}: amended, then the same`, { part, steps: [['amend', 200], ['hd', 400], ['rej', 200], ['hd', 400]] });
}
for (const [name, more] of [['a contract number', { contractNumber: 'C-1' }], ['no RFP needed', { noRfpNeeded: true }], ['an outsourcing request', { isOutsourcingRequest: true }]])
  for (const status of ['IN_STOCK', 'MANUFACTURED', 'DELIVERED']) add(`I: a service part with ${name}, ${status}, no supplier: Cancel PO and order cancel work, nothing is owed`, { type: 'OUTSOURCING', owed: 0, part: { status, ...NONE, ...more }, steps: [['cc', 200], ['rej', 200]] });
add('I: ORDERED without a supplier: the order cancel drops it, as before', { part: { status: 'ORDERED', ...NONE }, steps: [['rej', 200], ['hd', 200]], last: 'order gone', after1: { status: 'PENDING_OFFER', got: 0 }, dropped: true });

const run = cases.filter(c => c.n.startsWith(only)), inventory = [], orders = [], suppliers = [], supplierPayments = [];
const piece = (c, k, m) => ({ id: `${k}${c.id}`, componentNumber: `PN-${k}${c.id}`, description: `piece ${k}${c.id}`, quantity: 4, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: `s${c.id}`, supplierName: `Supplier ${c.id}`, poNumber: `PO-${k}${c.id}`, ...(c.part.poNumber === undefined && 'poNumber' in c.part ? {} : { sendPoId: `g${c.id}` }), statusUpdatedAt: T, ...m });
run.forEach((c, i) => {
  c.id = `X${i}`; suppliers.push({ id: `s${c.id}`, name: `Supplier ${c.id}`, logs: [] });
  if (c.paid) supplierPayments.push({ id: `sp${c.id}`, supplierId: `s${c.id}`, supplierName: `Supplier ${c.id}`, amount: c.paid, date: '2026-01-03', method: 'cash', allocations: [{ orderId: `O${c.id}`, componentId: `p${c.id}`, amount: c.paid }] });
  orders.push({ id: `O${c.id}`, internalOrderNumber: `INT-O${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [], status: 'WAITING_SUPPLIERS',
    logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items: [{ id: `l${c.id}`, orderNumber: `L-${c.id}`, description: `goods ${c.id}`, quantity: 1, unit: 'pcs', pricePerUnit: 9000, taxPercent: 14, productionType: c.type, isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [],
      components: [piece(c, 'p', c.part)] }] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12660-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments,
  moneyAccounts: [], suppliers, customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory, orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status === 201 ? 200 : r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const stored = (id) => read().orders.find(o => o.id === id);
const owed = (c) => { const d = read(), ap = computePayables({ ...d, orders: d.orders.filter(o => o.id === `O${c.id}`) }), sum = ap.byOrderSupplier.reduce((t, r) => t + (Number(r.committed) || 0), 0);
  return Math.round(sum * 100) / 100; };
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* starting */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  const DO = { amend: ['amend-po-extension', {}], cc: ['cancel-component-po', {}], ccx: ['cancel-component-po', { isExtension: true }], cb: ['cancel-po-batch', {}], hd: ['hard-delete-order', {}], rej: ['reject-order', {}] };
  const fit = (c, want) => { const p = stored(`O${c.id}`)?.items[0].components.find(x => x.id === `p${c.id}`); if (!p) return ' part gone'; const got = Number(p.receivedQty) || 0, used = Number(p.consumedQty) || 0;
    return p.status === want.status && got === want.got && (want.used === undefined || used === want.used) ? '' : ` part is ${J(p.status)} count ${got} used ${used}`; };
  const freeUnits = (c) => read().inventory.filter(x => J(x).includes(`PN-p${c.id}"`)).reduce((t, x) => t + (Number(x.quantityInStock) || 0) - (Number(x.quantityReserved) || 0), 0);
  for (const c of run) {
    let bad = '';
    for (const [k, [name, code]] of c.steps.entries()) {
      const [action, more] = name.startsWith('uc:') ? ['update-component', { updates: { status: name.slice(3) } }] : DO[name];
      const ids = action === 'cancel-po-batch' ? { sendPoId: `g${c.id}` } : /reject|hard/.test(action) ? {} : { itemId: `l${c.id}`, compId: `p${c.id}`, componentId: `p${c.id}` };
      const r = await act(`O${c.id}`, action, { ...ids, ...more }); await new Promise(z => setTimeout(z, 40));
      const left = stored(`O${c.id}`) ? owed(c) : 'order gone', want = k === c.steps.length - 1 && c.last !== undefined ? c.last : (c.dropped ? 0 : c.owed);
      if (r.code !== code) bad += ` step ${name}: ${r.code}, expected ${code} ${r.text.slice(0, 160)}`;
      if (left !== want) bad += ` after ${name}: owed ${left}, expected ${want}`;
      if (k === 0 && c.after1) bad += fit(c, c.after1);
      if (bad) break;
    }
    if (!bad && c.end) bad += fit(c, c.end);
    if (!bad && c.free !== undefined) { const n = freeUnits(c); if (n !== c.free) bad += ` free stock ${n}, expected ${c.free}`; }
    if (bad) { wrong += 1; console.log(`FAIL ${c.n}:${bad}`); }
  }
  console.log(`${run.length - wrong} of ${run.length} cases passed`);
  if (wrong || !run.length) process.exitCode = 1;
} catch (e) { wrong++; console.log(String(e && e.stack).slice(0, 2500)); }
finally { srv.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(wrong ? 1 : 0);
