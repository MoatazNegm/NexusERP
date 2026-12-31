// FB12050-FB12054 (t184): node live.mjs <app tree with its npm packages> [port] [section letter]: removes parts taken from a stock order after
// that order or its PO was cancelled or reverted, on the app's own server.js with small made-up data (cloud stores and mail off). Every case has
// its own supplier, stock order (PO of 10 at 114 with tax) and customer order (4 of them). Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5491), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', UNIT = 114;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const WAYS = ['line delete', 'remove part', 'line edit', 'save without the line', 'save without the part', 'type to TRADING', 'rollback'];

// owed / wallet / stock: expected change [what is owed for the 4 units, supplier wallet, units in stock]
const cases = [], add = (n, c) => cases.push({ n, end: 'cancel', got: 0, ...c });
for (const way of WAYS) for (const end of ['cancel', 'revert', 'PO cancel']) {
  add(`A: nothing arrived, stock order ${end}, ${way}`, { way, end, owed: 0, wallet: 0 });
  add(`B: 2 of 4 arrived, stock order ${end}, ${way}`, { way, end, got: 2, owed: 2, wallet: 0 });
}
for (const way of ['line delete', 'remove part', 'rollback']) for (const end of ['cancel', 'revert']) {
  add(`C: PO paid, nothing arrived, ${end}, ${way}`, { way, end, paid: true, owed: 0, wallet: 4 });
  add(`C: PO paid, 2 of 4 arrived, ${end}, ${way}`, { way, end, paid: true, got: 2, owed: 2, wallet: 2 });
}
for (const way of WAYS) add(`D: stock order still open, 2 arrived, ${way}`, { way, end: 'none', got: 2, back: true });
for (const way of ['line delete', 'remove part', 'type to TRADING', 'rollback']) add(`D: stock order deleted, PO still active, ${way}`, { way, end: 'delete', got: 2, refused: true });
for (const kind of ['no id', 'shared id']) for (const end of ['cancel', 'revert']) {
  const ways = kind === 'no id' ? ['line delete', 'line edit', 'save without the line', 'save without the part', 'type to TRADING', 'rollback'] : ['line delete', 'remove part', 'type to TRADING'];
  for (const way of ways) {
    add(`E: older part with ${kind}, 4 arrived, ${end}, ${way}`, { kind, way, end, got: 4, ...(kind === 'no id' ? { owed: 4, wallet: 0, ...(way === 'rollback' ? { stock: 4 } : {}) } : { refused: true }) }); // t197: a part without an id leaves its delivered units on the stock order, like one with an id
    add(`E: older part with ${kind}, nothing arrived, ${end}, ${way}`, { kind, way, end, owed: 0, wallet: 0 });
  }
  add(`E: older part with ${kind}, 4 arrived, ${end}, saved unchanged`, { kind, way: 'save unchanged', end, got: 4, owed: 4, wallet: 0 });
}
add('E: older part with no id, 4 arrived: the whole order is cancelled instead', { kind: 'no id', way: 'cancel order', got: 4, owed: 4, wallet: 0, stock: 4 });
add('E: older part with a shared id, 4 arrived: rollback instead', { kind: 'shared id', way: 'rollback', got: 4, owed: 4, wallet: 0, stock: 4 });

const run = cases.filter(c => c.n.startsWith(only)), suppliers = [], orders = [];
const order = (id, customerName, items) => ({ id, internalOrderNumber: `INT-${id}`, customerName, customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
  status: 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items });
const line = (id, quantity, productionType, components = []) => ({ id, orderNumber: `L-${id}`, description: `goods ${id}`, quantity, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType, isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [], components });
run.forEach((c, i) => {
  c.id = `X${i}`;
  const part = (m) => ({ componentNumber: `PN-${c.id}`, description: `piece ${c.id}`, unit: 'pcs', unitCost: 100, taxPercent: 14, supplierId: `s${c.id}`, supplierName: `Sup ${c.id}`, source: 'PROCUREMENT', status: 'ORDERED', poNumber: `PO-${c.id}`, receivedQty: 0, ...m });
  suppliers.push({ id: `s${c.id}`, name: `Sup ${c.id}`, priceList: [], logs: [] });
  orders.push(order(`S${c.id}`, 'Internal Stock', [line(`ls${c.id}`, 10, 'TRADING', [part({ id: `sp${c.id}`, sendPoId: `SP-${c.id}`, ...(c.kind ? { quantity: 6, allocatedQty: 4 } : { quantity: 10 }) })])]));
  // older data cannot be made through the app any more: the taken part is stored as it was then
  const old = c.kind && part({ ...(c.kind === 'no id' ? {} : { id: `e${c.id}` }), quantity: 4, receivedQty: c.got, status: c.got >= 4 ? 'RECEIVED' : 'ORDERED', allocatedFromStockOrderId: `S${c.id}`, allocatedFromStockOrderRef: `INT-S${c.id}`, allocatedFromStockItemId: `ls${c.id}`, allocatedFromStockCompId: `sp${c.id}` });
  const twin = c.kind === 'shared id' ? [{ id: `e${c.id}`, componentNumber: 'OWN', description: `own ${c.id}`, quantity: 1, unit: 'pcs', unitCost: 1, taxPercent: 14, source: 'STOCK', status: 'RESERVED' }] : [];
  orders.push(order(`T${c.id}`, 'Customer One', [line(`lt${c.id}`, 4, 'MANUFACTURING', old ? [old] : []), line(`l2${c.id}`, 1, 'MANUFACTURING', twin)]));
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12050-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  moneyAccounts: [{ id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }], suppliers, customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory: [], orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const round = (x) => Math.round((Number(x) || 0) * 100) / 100;
const stored = (id) => read().orders.find(o => o.id === id);
const taken = (id) => (stored(id).items || []).flatMap(l => l.components || []).find(p => p.allocatedFromStockOrderId);
// owed on the supplier's POs, money in the supplier's wallet, units in stock, units reserved, units of the open stock PO
const view = async (c) => {
  const l = (await call('GET', `/api/v1/supplier-ledger/s${c.id}`)).json, d = read(), rows = d.inventory.filter(r => r.sku === `PN-${c.id}`), so = d.orders.find(o => o.id === `S${c.id}`);
  const owed = round(l.summary.totalCommitted), wallet = round(d.supplierPayments.filter(p => p.supplierId === `s${c.id}`).reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0));
  return { owed, wallet, stock: round(rows.reduce((t, r) => t + (Number(r.quantityInStock) || 0), 0)), reserved: round(rows.reduce((t, r) => t + (Number(r.quantityReserved) || 0), 0)), po: so && so.items[0].components[0] && so.items[0].components[0].quantity };
};
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    const S = `S${c.id}`, O = `T${c.id}`, itemId = `lt${c.id}`, stockPart = { itemId: `ls${c.id}`, compId: `sp${c.id}`, componentId: `sp${c.id}` }, problems = [];
    const must = async (what, p) => { const r = await p; if (r.code >= 300) problems.push(`${what} ${r.code} ${r.text.slice(0, 160)}`); };
    if (!c.kind) {
      await must('allocate', act(O, 'allocate-stock-component', { itemId, stockOrderId: S, stockCompId: `sp${c.id}`, allocateQty: 4 }));
      if (c.got) await must('receive', act(O, 'receive-component', { itemId, compId: taken(O).id, qty: c.got }));
    }
    if (c.paid) await must('pay', call('POST', '/api/v1/supplierPayments', { supplierId: `s${c.id}`, amount: 10 * UNIT, date: '2026-02-01', poNumber: `PO-${c.id}`, moneyAccount: 'ma_bank' }));
    if (c.end === 'cancel') await must('stock cancel', act(S, 'reject-order'));
    if (c.end === 'revert') await must('revert', act(S, 'revert-po', stockPart));
    if (c.end === 'PO cancel') await must('PO cancel', act(S, 'cancel-component-po', stockPart));
    if (c.end === 'delete') await must('stock delete', act(S, 'hard-delete-order'));
    const was = await view(c), before = J(stored(O).items), o = (await call('GET', '/api/v1/orders')).json.find(x => x.id === O), url = `/api/v1/orders/${O}`, others = o.items.filter(l => l.id !== itemId);
    const r = await {
      'line delete': () => call('DELETE', `${url}/items/${itemId}`), 'remove part': () => act(O, 'remove-component', { itemId, compId: taken(O).id }),
      'line edit': () => call('PUT', `${url}/items/${itemId}`, { components: [] }), 'save without the line': () => call('PUT', url, { ...o, items: others }),
      'save without the part': () => call('PUT', url, { ...o, items: o.items.map(l => (l.id === itemId ? { ...l, components: [] } : l)) }),
      'type to TRADING': () => act(O, 'set-production-type', { itemId, type: 'TRADING' }), rollback: () => act(O, 'rollback-to-logged'),
      'save unchanged': () => call('PUT', url, o), 'cancel order': () => act(O, 'reject-order') }[c.way]();
    const now = await view(c), want = { ...was };
    if (c.refused) {
      if (r.code !== 400 || !/[\u0600-\u06FF]/.test(r.json?.errorAr || '')) problems.push(`wanted a refusal in both languages: ${r.code} ${r.text.slice(0, 160)}`);
      if (J(stored(O).items) !== before) problems.push('the order changed');
    } else {
      if (r.code !== 200) problems.push(`${r.code} ${r.text.slice(0, 200)}`);
      if (c.way !== 'save unchanged') want.reserved = 0;
      if (c.way !== 'save unchanged' && c.way !== 'cancel order' && taken(O)) problems.push('the part is still there');
      if (c.back) want.po = 10; else { want.owed = c.owed * UNIT; want.wallet = was.wallet + c.wallet * UNIT; delete want.po; }
      if (c.stock) want.stock = c.stock;
    }
    for (const k of Object.keys(want)) if (now[k] !== want[k]) problems.push(`${k} ${was[k]} -> ${now[k]}, wanted ${want[k]}`);
    if (problems.length) wrong++;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${c.n}${problems.length ? ': ' + problems.join('; ') : ''}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12050-FB12054: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
