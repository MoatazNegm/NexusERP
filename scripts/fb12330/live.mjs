// FB12330-FB12335 (t213): node live.mjs <app tree with its npm packages> [port] [section letter]: a stock part that is ADDED already cancelled
// stays cancelled and holds nothing, on the app's own server.js with small made-up data (cloud stores and mail off). Every case has its own
// stock row (10 on hand, 2 held by another order: 8 free) and its own order. Exit code 1 when a case fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5493), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const WAYS = ['order save', 'line edit', 'add-component', 'new line', 'new order'];
const C = { status: 'CANCELLED', holdReleased: false }, DROP = /not stored|server owns|were dropped|dropped/i;

const cases = [], add = (n, c) => cases.push({ n, ...c });
const kept = { code: 200, status: 'CANCELLED', mark: true, reserved: 2, log: false };
for (const way of WAYS) {
  add(`A: cancelled part added by ${way}`, { way, part: C, want: kept });
  add(`A: status ' Cancelled ' added by ${way}`, { way, part: { status: ' Cancelled ' }, want: kept });
  for (const h of [true, 'no', 0]) add(`A: holdReleased ${J(h)} sent by ${way}`, { way, part: { status: 'cancelled', holdReleased: h }, want: kept });
  add(`B: 50 units, 8 free, by ${way}`, { way, part: { ...C, quantity: 50 }, want: kept });
  add(`C: received and used figures sent by ${way}`, { way, part: { ...C, receivedQty: 3, consumedQty: 2, usedUp: true }, want: { ...kept, log: true, clean: true } });
  add(`D: cancelled part that is not from a stock row, by ${way}`, { way, part: { ...C, source: 'PROCUREMENT', inventoryItemId: undefined }, want: { code: 200, notCancelled: true, reserved: 2, log: true } });
  add(`D: cancelled part from stock without a row, by ${way}`, { way, part: { ...C, inventoryItemId: undefined }, want: { code: 200, notCancelled: true, reserved: 2, log: true } });
  add(`D: live part of 5, by ${way}`, { way, part: { status: 'NEW', holdReleased: true }, want: { code: 200, status: 'RESERVED', mark: undefined, reserved: 7, log: false } });
  add(`D: live part of 9, 8 free, by ${way}`, { way, part: { status: 'NEW', quantity: 9 }, want: { code: 400, reserved: 2 } });
}
for (const way of ['order save', 'line edit', 'add-component']) {
  const seq = (n, then, want) => add(`E: added cancelled by ${way}, then ${n}`, { way, part: C, then, want: { ...kept, ...want } });
  seq('saved again', ['save'], {}); seq('removed', ['remove'], { gone: true }); seq('order cancelled', ['reject'], {});
  seq('order deleted', ['delete'], { gone: true }); seq('set back to live', ['live'], { status: 'RESERVED', mark: undefined, reserved: 7 });
  seq('set back to live and cancelled again', ['live', 'cancel'], {});
}
add('F: cancelled part of 50 set back to live, 8 free', { way: 'order save', part: { ...C, quantity: 50 }, then: ['live'], want: { ...kept, code: 400 } });
add('F: a live part and a cancelled one in one save', { way: 'order save', part: C, more: [{ status: 'NEW', quantity: 3 }], want: { ...kept, reserved: 5 } });

const run = cases.filter(c => c.n.startsWith(only)), inventory = [], orders = [];
const line = (id, components = []) => ({ id, orderNumber: `L-${id}`, description: `goods ${id}`, quantity: 1, unit: 'pcs', pricePerUnit: 9000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: false, hubReceivedQty: 0, manufacturedQty: 0, logs: [], components });
const order = (id, items) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
  status: 'TECHNICAL_REVIEW', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items });
const piece = (c, m) => ({ componentNumber: `PN-${c.id}`, description: `piece ${c.id}`, quantity: 5, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'STOCK', inventoryItemId: `r${c.id}`, ...m });
run.forEach((c, i) => {
  c.id = `X${i}`;
  inventory.push({ id: `r${c.id}`, sku: `SKU-${c.id}`, description: `row ${c.id}`, category: 'c', unit: 'pcs', quantityInStock: 10, quantityReserved: 2, lastCost: 10, logs: [] });
  orders.push(order(`H${c.id}`, [line(`h${c.id}`, [piece(c, { id: `hp${c.id}`, quantity: 2, status: 'RESERVED' })])]), order(`O${c.id}`, [line(`l${c.id}`)]));
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12330-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments: [],
  moneyAccounts: [], suppliers: [], customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory, orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status === 201 ? 200 : r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const stored = (id) => read().orders.find(o => o.id === id);
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* starting */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    let O = `O${c.id}`, itemId = `l${c.id}`; const problems = [], url = `/api/v1/orders/${O}`, o = stored(O), wasParts = J(o.items), logs = o.logs.length;
    const byId = ['add-component', 'new line', 'new order'].includes(c.way) ? {} : { id: `p${c.id}` };
    const parts = [piece(c, { ...byId, ...c.part }), ...(c.more || []).map((m, i) => piece(c, { id: `m${i}${c.id}`, description: 'more', ...m }))];
    let r = await {
      'order save': () => call('PUT', url, { ...o, items: [{ ...o.items[0], components: parts }] }), 'line edit': () => call('PUT', `${url}/items/${itemId}`, { components: parts }),
      'add-component': () => act(O, 'add-component', { itemId, component: parts[0] }), 'new line': () => call('POST', `${url}/items`, line(`n${c.id}`, parts)),
      'new order': () => call('POST', '/api/v1/orders', { ...order(`N${c.id}`, [line(`n${c.id}`, parts)]), logs: [] }) }[c.way]();
    if (c.way === 'new order') O = `N${c.id}`;
    if (['new line', 'new order'].includes(c.way)) itemId = `n${c.id}`;
    const find = () => ((stored(O) || {}).items || []).flatMap(l => l.components || []).find(p => p.description === `piece ${c.id}`);
    for (const step of c.then || []) {
      if (r.code !== 200) { problems.push(`before ${step}: ${r.code} ${r.text.slice(0, 160)}`); break; }
      const now = stored(O), id = find().id, set = (m) => call('PUT', url, { ...now, items: now.items.map(l => ({ ...l, components: l.components.map(p => (p.id === id ? { ...p, ...m } : p)) })) });
      r = await { save: () => set({}), live: () => set({ status: 'RESERVED' }), cancel: () => set({ status: 'CANCELLED' }), remove: () => act(O, 'remove-component', { itemId, compId: id }), reject: () => act(O, 'reject-order'), delete: () => act(O, 'hard-delete-order') }[step]();
    }
    const p = find(), row = read().inventory.find(x => x.id === `r${c.id}`), w = c.want, rows = read().inventory.filter(x => x.sku === `SKU-${c.id}`).length;
    const is = (what, got, want) => { if (got !== want) problems.push(`${what} ${J(got)} instead of ${J(want)}`); };
    is('answer', r.code, w.code); is('reserved', row.quantityReserved, w.reserved); is('on hand', row.quantityInStock, 10); is('rows', rows, 1);
    if (w.code !== 200 && !(r.json && r.json.error)) problems.push('no error text');
    if (w.gone) is('part', p === undefined, true);
    else if (w.status) { is('status', p && p.status, w.status); is('mark', p && p.holdReleased, w.mark); }
    if (w.notCancelled && (!p || p.status === 'CANCELLED' || p.holdReleased !== undefined)) problems.push(`part ${J(p && [p.status, p.holdReleased])}`);
    if (w.clean && (Number(p && p.receivedQty) || p?.consumedQty || p?.usedUp)) problems.push('client figures stored');
    if (w.code === 400 && !c.then) is('order unchanged', c.way === 'new order' ? stored(O) === undefined : J(stored(O).items) === wasParts, true);
    if (w.log !== undefined && w.code === 200 && stored(O) && !c.then) { const l = stored(O).logs.slice(c.way === 'new order' ? 0 : logs).map(x => x.message); is('drop line in the history', l.some(m => DROP.test(m)), w.log); }
    if (problems.length) { wrong++; console.log(`WRONG ${c.n}: ${problems.join('; ')} ${r.code >= 400 ? r.text.slice(0, 200) : ''}`); }
  }
  console.log(`${run.length - wrong} of ${run.length} cases passed`);
} catch (e) { wrong++; console.log(String(e && e.stack).slice(0, 2500)); }
finally { srv.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(wrong ? 1 : 0);
