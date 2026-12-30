// FB12510-FB12515 (t198): node live.mjs <app tree with its npm packages> [port] [section letter]: a bought part that arrived stays owed when its
// status changes, and one that never arrived gets no status of an arrived one, on the app's own server.js with small made-up data (cloud
// stores and mail off). Every case has its own order, supplier and stock row. Exit code 1 when a case fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5497), only = process.argv[4] || '';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const WAYS = ['line edit', 'update-component'];
const ARRIVED = ['RECEIVED', 'RESERVED', 'STOCKED'], LATER = ['IN_STOCK', 'IN_MANUFACTURING', 'MANUFACTURED', 'CONSUMED', 'DEPLETED', 'DELIVERED'];

// 4 units at 50 plus 14 percent tax: 228 owed. `part`: the stored part; `set`: what the write changes; `drop`: fields the write leaves out.
const cases = [], add = (n, c) => cases.push({ n, ...c });
for (const way of WAYS) {
  for (const from of ARRIVED) for (const to of LATER) add(`A: ${from} without a count set to ${to} by ${way}`, { way, part: { status: from }, set: { status: to }, want: { code: 200, status: to, got: 4, owed: 228, kept: 228 } });
  for (const to of [...ARRIVED, ...LATER, ' in-stock ']) add(`B: ORDERED, nothing received, set to ${J(to)} by ${way}`, { way, part: { status: 'ORDERED' }, set: { status: to }, want: { code: 400, status: 'ORDERED', owed: 228, kept: 0 } });
  add(`D: saved unchanged by ${way}`, { way, part: { status: 'RECEIVED' }, set: {}, want: { code: 200, status: 'RECEIVED', got: undefined, owed: 228, kept: 228 } });
  add(`D: ORDERED saved unchanged by ${way}`, { way, part: { status: 'ORDERED' }, set: { status: 'ORDERED' }, want: { code: 200, status: 'ORDERED', owed: 228, kept: 0 } });
  add(`D: ORDERED at cost 0 set to DELIVERED by ${way}`, { way, part: { status: 'ORDERED', unitCost: 0 }, set: { status: 'DELIVERED' }, want: { code: 200, status: 'DELIVERED', owed: 0, kept: 0 } });
  add(`D: 1 of 4 received, set to IN_STOCK by ${way}`, { way, part: { status: 'ORDERED', receivedQty: 1 }, set: { status: 'IN_STOCK' }, want: { code: 200, status: 'IN_STOCK', got: 1, owed: 228 } });
}
for (const way of ['order save', 'line edit']) {
  for (const to of ['IN_STOCK', 'DELIVERED', 'MANUFACTURED']) add(`C: RECEIVED with a count of 4 set to ${to} by ${way}, the count left out`, { way, part: { status: 'RECEIVED', receivedQty: 4 }, set: { status: to }, drop: ['receivedQty'], want: { code: 200, status: way === 'order save' ? 'RECEIVED' : to, got: 4, owed: 228, kept: 228 } });
  add(`C: count of units passed on to free stock left out by ${way}`, { way, part: { status: 'IN_STOCK', releasedToStockQty: 4 }, set: { notes: 'n' }, drop: ['releasedToStockQty'], want: { code: 200, status: 'IN_STOCK', passed: 4, owed: 228, kept: 228 } });
  add(`C: count left out, status unchanged, by ${way}`, { way, part: { status: 'RECEIVED', receivedQty: 4 }, set: { notes: 'n' }, drop: ['receivedQty'], want: { code: 200, status: 'RECEIVED', got: 4, owed: 228, kept: 228 } });
}
add('E: a refused part among good ones: the whole save is refused', { way: 'line edit', part: { status: 'RECEIVED' }, set: { status: 'IN_STOCK' }, more: { status: 'ORDERED' }, moreSet: { status: 'DELIVERED' }, want: { code: 400, status: 'RECEIVED', got: undefined, owed: 456, kept: 228 } });
add('E: two parts, only the arrived one changes', { way: 'line edit', part: { status: 'RECEIVED' }, set: { status: 'IN_STOCK' }, more: { status: 'ORDERED' }, moreSet: {}, want: { code: 200, status: 'IN_STOCK', got: 4, owed: 456, kept: 228 } });
// The order save itself writes none of these statuses: the stored one stays, without an answer of refusal.
for (const from of ARRIVED) for (const to of ['IN_STOCK', 'DELIVERED']) add(`D: ${from} without a count sent as ${to} by order save`, { way: 'order save', part: { status: from }, set: { status: to }, want: { code: 200, status: from, owed: 228, kept: 228 } });
for (const to of ['RECEIVED', 'IN_STOCK', 'DELIVERED']) add(`D: ORDERED sent as ${to} by order save`, { way: 'order save', part: { status: 'ORDERED' }, set: { status: to }, want: { code: 200, status: 'ORDERED', owed: 228, kept: 0 } });
add('F: refused, then received with Receive, then the order cancelled', { way: 'update-component', part: { status: 'ORDERED' }, set: { status: 'IN_STOCK' }, receive: true, want: { code: 400, owed: 228, kept: 228 } });

const run = cases.filter(c => c.n.startsWith(only)), inventory = [], orders = [], suppliers = [];
const piece = (c, k, m) => ({ id: `${k}${c.id}`, componentNumber: `PN-${k}${c.id}`, description: `piece ${k}${c.id}`, quantity: 4, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: `s${c.id}`, supplierName: `Supplier ${c.id}`, poNumber: `PO-${k}${c.id}`, statusUpdatedAt: T, ...m });
run.forEach((c, i) => {
  c.id = `X${i}`; suppliers.push({ id: `s${c.id}`, name: `Supplier ${c.id}`, logs: [] });
  orders.push({ id: `O${c.id}`, internalOrderNumber: `INT-O${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [], status: 'WAITING_SUPPLIERS',
    logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items: [{ id: `l${c.id}`, orderNumber: `L-${c.id}`, description: `goods ${c.id}`, quantity: 1, unit: 'pcs', pricePerUnit: 9000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [],
      components: [piece(c, 'p', c.part), ...(c.more ? [piece(c, 'q', c.more)] : [])] }] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12510-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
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
  for (const c of run) {
    const O = `O${c.id}`, itemId = `l${c.id}`, url = `/api/v1/orders/${O}`, problems = [], o = stored(O), was = J(o.items), w = c.want;
    const is = (what, got, want) => { if (got !== want) problems.push(`${what} ${J(got)} instead of ${J(want)}`); };
    const change = (p) => { const n = { ...p, ...(p.id[0] === 'p' ? c.set : c.moreSet) }; if (p.id[0] === 'p') for (const f of c.drop || []) delete n[f]; return n; };
    const parts = o.items[0].components.map(change), find = () => stored(O).items[0].components.find(p => p.id === `p${c.id}`);
    const r = await { 'order save': () => call('PUT', url, { ...o, items: [{ ...o.items[0], components: parts }] }), 'line edit': () => call('PUT', `${url}/items/${itemId}`, { components: parts }), 'update-component': () => act(O, 'update-component', { itemId, compId: `p${c.id}`, updates: c.set }) }[c.way]();
    is('answer', r.code, w.code);
    if (w.code === 400) { is('stored parts unchanged', J(stored(O).items) === was, true); is('both texts', Boolean(r.json && r.json.error && r.json.errorAr), true); }
    if (w.status) is('status', String(find().status).toUpperCase(), w.status);
    if ('got' in w) is('received', find().receivedQty, w.got);
    if ('passed' in w) is('passed on', find().releasedToStockQty, w.passed);
    is('owed', owed(c), w.owed);
    if (c.receive) { const x = await act(O, 'receive-component', { itemId, compId: `p${c.id}`, qty: 4, receivedQty: 4, quantity: 4 }); is('receive', x.code, 200); if (x.code !== 200) problems.push(x.text.slice(0, 200)); }
    if ('kept' in w) { const x = await act(O, 'reject-order'); is('cancel', x.code, 200); if (x.code !== 200) problems.push(x.text.slice(0, 200)); is('owed after the order is cancelled', owed(c), w.kept); }
    if (problems.length) { wrong++; console.log(`WRONG ${c.n}: ${problems.join('; ')} ${r.code >= 400 ? r.text.slice(0, 200) : ''}`); }
  }
  console.log(`${run.length - wrong} of ${run.length} cases passed`);
} catch (e) { wrong++; console.log(String(e && e.stack).slice(0, 2500)); }
finally { srv.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(wrong ? 1 : 0);
