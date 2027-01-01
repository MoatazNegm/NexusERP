// FB13360-FB13365 (t227): node live.mjs <app tree with its npm packages> [port] [section letter]: a part taken from a stock order leaves its customer order.
// Runs the app's own server.js with small made-up data (cloud stores and mail off). Every case has its own supplier, a stock order with a purchase of 10 at 114
// with tax and a customer order that took units of it. Parts without a stock row are older data, so they are stored as they were then. Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5491), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-12-02T00:00:00.000Z', UNIT = 114;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const WAYS = ['line delete', 'remove part', 'line edit', 'save without the line', 'save without the part', 'type change'];
const cases = [], add = (n, c) => cases.push({ n, end: 'cancel', type: 'MANUFACTURING', got: 4, kind: 'id', steps: [], own: 0, parts: 1, ...c });
const fits = (kind, way) => kind === 'id' || way !== 'remove part'; // a part without an id cannot be named there

// A, B: 4 units of an older part without a stock row arrived; it leaves: 4 in stock, the debt as before
for (const [s, type] of [['A', 'MANUFACTURING'], ['B', 'TRADING']]) for (const kind of ['id', 'no id']) for (const end of ['none', 'cancel', 'revert']) for (const way of WAYS) if (fits(kind, way))
  add(`${s}: ${type} line, part with ${kind}, stock order ${end === 'none' ? 'open' : end}, ${way}`, { type, kind, end, steps: [way], stock: 4, sameDebt: true });
// C: nothing arrived, stock order cancelled: its part and line plan 10 again, and the line after it is reopened
for (const kind of ['id', 'no id']) for (const way of WAYS) if (fits(kind, way)) add(`C: nothing arrived, part with ${kind}, ${way}`, { kind, got: 0, steps: [way], stock: 0, back: true });
// D: two parts of one number on two lines; a used unit is not put into stock (on a TRADING line the hub count decides, used units are not read there)
for (const type of ['MANUFACTURING', 'TRADING']) for (const kind of ['id', 'no id']) for (const [name, steps] of Object.entries({ 'one after the other': ['line delete', 'second line delete'], 'the other order': ['second line delete', 'line delete'], 'one save': ['save without both'], 'at the same moment': ['both at once'], 'part removed twice at once': ['twice at once', 'second line delete'] }))
  for (const used of type === 'TRADING' ? [0] : [0, 1]) add(`D: two parts of one number, ${type}, ${kind}, ${name}${used ? ', 1 of the first used' : ''}`, { type, kind, parts: 2, used, steps, stock: 8 - used, sameDebt: true });
// E: after the removal the order is cancelled or rolled back, or the line is sent again from an old copy: in stock once
for (const type of ['MANUFACTURING', 'TRADING']) for (const kind of ['id', 'no id']) for (const [name, steps] of Object.entries({ 'then the order is cancelled': ['line edit', 'cancel order'], 'then the order is rolled back': ['line edit', 'rollback'], 'then saved unchanged': ['line edit', 'save unchanged'], 'rollback alone': ['rollback'], 'cancel alone': ['cancel order'] }))
  add(`E: ${type}, ${kind}, ${name}`, { type, kind, steps, stock: 4, sameDebt: true });
// F: 3 units of the stock order's own arrived, 4 of the customer order's: 7 x 114 = 798 stay owed, not 1,254
for (const kind of ['id', 'no id']) for (const way of ['cancel order', 'rollback', 'line delete', 'line edit', 'save without the line', 'save without the part']) add(`F: 798 owed, part with ${kind}, ${way}`, { kind, own: 3, steps: [way], owed: 798 });

const run = cases.filter(c => c.n.startsWith(only)), suppliers = [], orders = [];
const order = (id, customerName, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName, customerReferenceNumber: `REF-${id}`, orderDate: '2026-12-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [], status: 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items, ...more });
const line = (id, quantity, productionType, components, more) => ({ id, orderNumber: `L-${id}`, description: `goods ${id}`, quantity, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType, isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [], components, ...more });
run.forEach((c, i) => {
  c.id = `X${i}`;
  const base = { componentNumber: `PN-${c.id}`, description: `piece ${c.id}`, unit: 'pcs', unitCost: 100, taxPercent: 14, supplierId: `s${c.id}`, supplierName: `Sup ${c.id}`, source: 'PROCUREMENT', poNumber: `PO-${c.id}`, sendPoId: `SP-${c.id}` };
  const left = 10 - 4 * c.parts, sizes = { quantity: left, allocatedQty: 10 - left, originalQuantity: 10 };
  suppliers.push({ id: `s${c.id}`, name: `Sup ${c.id}`, priceList: [], logs: [] });
  orders.push(order(`S${c.id}`, 'Internal Stock', [line(`ls${c.id}`, left, 'TRADING', [{ ...base, id: `sp${c.id}`, ...sizes, status: 'ORDERED', receivedQty: 0 }], sizes)], { isStockOrder: true }));
  const taken = (n) => ({ ...base, ...(c.kind === 'id' ? { id: `e${n}${c.id}` } : {}), quantity: 4, receivedQty: c.got, status: c.got >= 4 ? 'RECEIVED' : 'ORDERED', ...(c.used && n === 1 ? { consumedQty: c.used } : {}),
    allocatedFromStockOrderId: `S${c.id}`, allocatedFromStockOrderRef: `INT-S${c.id}`, allocatedFromStockItemId: `ls${c.id}`, allocatedFromStockCompId: `sp${c.id}` });
  const lines = []; for (let n = 1; n <= 2; n++) lines.push(line(`l${n}${c.id}`, 4, c.type, n <= c.parts ? [taken(n)] : [], c.type === 'TRADING' && n <= c.parts ? { hubReceivedQty: c.got, orderNumber: base.componentNumber, description: base.description } : {}));
  orders.push(order(`T${c.id}`, 'Customer One', lines));
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb13360-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  moneyAccounts: [], suppliers, customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory: [], orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const round = (x) => Math.round((Number(x) || 0) * 100) / 100, sum = (list, f) => round(list.reduce((t, x) => t + (Number(x[f]) || 0), 0));
const view = async (c) => {
  const l = (await call('GET', `/api/v1/supplier-ledger/s${c.id}`)).json, d = read(), rows = d.inventory.filter(r => r.sku === `PN-${c.id}` || r.description === `piece ${c.id}`), so = d.orders.find(o => o.id === `S${c.id}`).items[0];
  const size = (x) => x ? `${x.quantity} planned, ${Number(x.allocatedQty) || 0} away` : 'gone';
  return { owed: round(l.summary.totalCommitted), stock: sum(rows, 'quantityInStock'), reserved: sum(rows, 'quantityReserved'), part: size(so.components[0]), line: size(so) };
};
try {
  for (let i = 0; i < 200 && !cookie; i++) { await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ } }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    const S = `S${c.id}`, O = `T${c.id}`, url = `/api/v1/orders/${O}`, l1 = `l1${c.id}`, l2 = `l2${c.id}`, sp = { itemId: `ls${c.id}`, compId: `sp${c.id}`, componentId: `sp${c.id}` }, problems = [];
    const must = async (what, p) => { const r = await p; if (r.code >= 300) problems.push(`${what} ${r.code} ${r.text.slice(0, 160)}`); };
    if (c.own) await must('receive', act(S, 'receive-component', { ...sp, qty: c.own }));
    if (c.end === 'cancel') await must('stock cancel', act(S, 'reject-order'));
    if (c.end === 'revert') await must('revert', act(S, 'revert-po', sp));
    const was = await view(c), get = async () => (await call('GET', '/api/v1/orders')).json.find(x => x.id === O);
    for (const step of c.steps) {
      const o = await get(), del = (id) => call('DELETE', `${url}/items/${id}`);
      const answers = await Promise.all({
        'line delete': () => [del(l1)], 'second line delete': () => [del(l2)], 'both at once': () => [del(l1), del(l2)], 'twice at once': () => [del(l1), del(l1)],
        'remove part': () => [act(O, 'remove-component', { itemId: l1, compId: o.items[0].components[0].id })], 'line edit': () => [call('PUT', `${url}/items/${l1}`, { components: [] })],
        'save without the line': () => [call('PUT', url, { ...o, items: o.items.filter(l => l.id !== l1) })], 'save without the part': () => [call('PUT', url, { ...o, items: o.items.map(l => (l.id === l1 ? { ...l, components: [] } : l)) })],
        'save without both': () => [call('PUT', url, { ...o, items: o.items.map(l => ({ ...l, components: [] })) })], 'save unchanged': () => [call('PUT', url, o)],
        'type change': () => [act(O, 'set-production-type', { itemId: l1, type: c.type === 'TRADING' ? 'MANUFACTURING' : 'TRADING' })], 'cancel order': () => [act(O, 'reject-order')], rollback: () => [act(O, 'rollback-to-logged')] }[step]());
      if (!answers.some(r => r.code === 200) || (step !== 'twice at once' && answers.some(r => r.code !== 200))) problems.push(`${step}: ${answers.map(r => `${r.code} ${r.text.slice(0, 120)}`).join(' / ')}`);
    }
    const now = await view(c), want = {};
    if (c.stock !== undefined) { want.stock = c.stock; want.reserved = 0; }
    if (c.sameDebt) want.owed = was.owed;
    if (c.owed !== undefined) { want.owed = c.owed; if (was.owed !== c.owed) problems.push(`owed before ${was.owed}, wanted ${c.owed}`); }
    if (c.back) { want.owed = 0; want.part = want.line = '10 planned, 0 away'; }
    for (const k of Object.keys(want)) if (now[k] !== want[k]) problems.push(`${k} ${was[k]} -> ${now[k]}, wanted ${want[k]}`);
    if (c.back) { await must('reopen', act(S, 'rollback-to-logged')); const open = await view(c); if (open.line !== want.line) problems.push(`reopened: line ${open.line}, wanted ${want.line}`); }
    if (problems.length) wrong++;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${c.n}${problems.length ? ': ' + problems.join('; ') : ''}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB13360-FB13365: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong || !run.length ? 1 : 0;
