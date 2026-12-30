// FB12250-FB12254 (t194): node live.mjs <app tree with its npm packages> [port] [section letter]: an order takes no more own-stock units than
// the stock row has free, on the app's own server.js with small made-up data (cloud stores and mail off). Every case has its own stock row
// (14 in stock, 8 reserved, so 6 free, when not said otherwise) and its own order. Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5497), only = process.argv[4] || '';
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);

// want: 'refused' (400 in both languages, nothing changed) or the units reserved on the row after the accepted call
const cases = [], add = (n, want, send, c = {}) => cases.push({ n, want, send, row: [14, 8], type: 'MANUFACTURING', ...c });
const own = (c, o = {}) => ({ id: `p${c.id}`, description: `bolt ${c.id}`, componentNumber: `PN-${c.id}`, quantity: 4, unit: 'pcs', unitCost: 1, taxPercent: 14, source: 'STOCK', status: 'RESERVED', inventoryItemId: `r${c.id}`, ...o });
const bought = (c, o = {}) => own(c, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: `PO-${c.id}`, supplierId: 's1', supplierName: 'Sup', receivedQty: 0, ...o });
const line = (id, components, o = {}) => ({ id, description: `goods ${id}`, quantity: 1, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'MANUFACTURING', components, ...o });
const save = (parts) => (c) => call('PUT', `/orders/${c.O}`, { items: [{ ...stored(c).items[0], components: parts(c) }, ...stored(c).items.slice(1)] });
const edit = (parts) => (c) => call('PUT', `/orders/${c.O}/items/${c.L}`, { components: parts(c) });
const act = (action, payload) => (c) => call('POST', `/orders/${c.O}/dispatch-action`, { action, payload: { reason: 'made-up', itemId: c.L, compId: `p${c.id}`, ...(typeof payload === 'function' ? payload(c) : payload) } });

const NOID = { id: undefined };
for (const [way, how] of [['order save', save], ['line edit', edit]]) {
  for (const [kind, k] of [['with an id', {}], ['without an id', NOID]]) {
    const c = { parts: (x) => [own(x, k)] };
    for (const [q, want] of [[11, 'refused'], [900, 'refused'], ['900', 'refused'], [10, 14], [4, 8], [2, 6]]) add(`A: ${way}, part ${kind} from 4 to ${J(q)}`, want, how(x => [own(x, { ...k, quantity: q })]), c);
  }
  const got = (x, o) => bought(x, { ...NOID, status: 'RECEIVED', receivedQty: 4, ...o }), copy = (x, q) => got(x, { source: 'STOCK', status: 'RESERVED', poNumber: undefined, quantity: q });
  add(`B: ${way}, copy of a received part without an id, 900 more`, 'refused', how(x => [got(x), copy(x, 900)]), { parts: x => [got(x)] });
  add(`B: ${way}, a second part of 7`, 'refused', how(x => [own(x), own(x, { id: `n${x.id}`, quantity: 7 })]));
  add(`B: ${way}, a second part of 6`, 14, how(x => [own(x), own(x, { id: `n${x.id}`, quantity: 6 })]));
  add(`B: ${way}, part not bought yet switched to own stock, 7 units`, 'refused', how(x => [own(x, { quantity: 7 })]), { parts: x => [bought(x, { status: 'NEW', poNumber: undefined })] });
  add(`D: ${way}, two parts raised by 4 each`, 'refused', how(x => [own(x, { quantity: 8 }), own(x, { id: `n${x.id}`, quantity: 8 })]), { row: [14, 8], parts: x => [own(x), own(x, { id: `n${x.id}` })] });
  add(`D: ${way}, units moved between two parts, nothing free`, 8, how(x => [own(x, { quantity: 1 }), own(x, { id: `n${x.id}`, quantity: 7 })]), { row: [8, 8], parts: x => [own(x), own(x, { id: `n${x.id}` })] });
  add(`E: ${way}, own part raised by 2, the row still holds 2 used units of older data`, 6, how(x => [own(x, { quantity: 4 }), bought(x, { id: `b${x.id}`, quantity: 10, status: 'ORDERED', receivedQty: 4, consumedQty: 2 })]),
    { row: [6, 6], parts: x => [own(x, { quantity: 2 }), bought(x, { id: `b${x.id}`, quantity: 10, status: 'ORDERED', receivedQty: 4, consumedQty: 2 })] });
  add(`E: ${way}, null part and a line without parts`, 'refused', how(x => [null, own(x, { quantity: 900 })]), { parts: x => [null, own(x)], more: x => [line(`m${x.id}`, undefined)] });
}
for (const [q, want] of [[11, 'refused'], [900, 'refused'], [10, 14], [2, 6]]) add(`A: update part from 4 to ${q}`, want, act('update-component', { updates: { quantity: q } }));
add('B: update part, switched to own stock with 7 units', 'refused', act('update-component', { updates: { source: 'STOCK', quantity: 7 } }), { parts: x => [bought(x, { status: 'NEW', poNumber: undefined })] });
for (const [q, want] of [[7, 'refused'], [6, 14]]) {
  add(`B: add part of ${q}`, want, act('add-component', x => ({ component: own(x, { id: undefined, quantity: q }) })));
  add(`B: add line with a part of ${q}`, want, c => call('POST', `/orders/${c.O}/items`, line(`n${c.id}`, [own(c, { id: `n${c.id}`, quantity: q })])));
  add(`B: new order with a part of ${q}`, want, c => call('POST', '/orders', { ...order(`N${c.id}`, [line(`n${c.id}`, [own(c, { id: `n${c.id}`, quantity: q })])]), status: 'LOGGED' }));
}
add('B: new order, two lines of 4', 'refused', c => call('POST', '/orders', { ...order(`N${c.id}`, [1, 2].map(i => line(`n${c.id}${i}`, [own(c, { id: `n${c.id}${i}` })]))), status: 'LOGGED' }));

const over = { row: [10, 20] }, wait = { status: 'WAITING_SUPPLIERS' };
add('C: over-held row, order saved unchanged', 20, save(x => [own(x)]), over);
add('C: over-held row, only the customer reference changed', 20, c => call('PUT', `/orders/${c.O}`, { customerReferenceNumber: `NEW-${c.id}` }), over);
add('C: over-held row, part lowered', 18, edit(x => [own(x, { quantity: 2 })]), over);
add('C: over-held row, part raised by 1', 'refused', edit(x => [own(x, { quantity: 5 })]), over);
add('C: over-held row, other line added', 20, c => call('POST', `/orders/${c.O}/items`, line(`n${c.id}`, [])), over);
add('C: over-held row, line deleted', 16, c => call('DELETE', `/orders/${c.O}/items/${c.L}`), over);
add('C: over-held row, part removed', 16, act('remove-component'), over);
add('C: over-held row, order cancelled', 16, act('reject-order'), over);
add('C: over-held row, order rolled back', 16, act('rollback-to-logged'), { ...over, ...wait });
for (const type of ['TRADING', 'MANUFACTURING']) for (const [kind, k] of [['', {}], [' without a PO number', { poNumber: undefined }]]) {
  const c = { ...over, ...wait, type, parts: x => [bought(x, k)] };
  add(`C: over-held row, ${type} part${kind} received in full`, 24, act('receive-component', { qty: 4 }), c);
  add(`C: over-held row, ${type} part${kind}, last 2 received`, 22, act('receive-component', { qty: 2 }), { ...c, parts: x => [bought(x, { ...k, receivedQty: 2, stockBooked: 2, status: 'ORDERED' })] });
}
add('D: line quantity set back up with nothing free', 'refused', async c => { const r = await act('alter-line-item-qty', { newQty: 2 })(c); if (r.code !== 200) return r; const d = stored(c).items[0].components[0].quantity; if (d !== 2) return { code: 0, text: `part ${d}` };
  await act2(c); return act('alter-line-item-qty', { newQty: 4 })(c); }, { type: 'TRADING', qty: 4, row: [4, 4], other: true });
add('D: line quantity set back up, units still free', 4, async c => { await act('alter-line-item-qty', { newQty: 2 })(c); return act('alter-line-item-qty', { newQty: 4 })(c); }, { type: 'TRADING', qty: 4, row: [4, 4] });
add('E: a cancelled own part is saved unchanged', 4, save(x => [own(x, { status: 'CANCELLED', holdReleased: true })]), { row: [4, 4], parts: x => [own(x, { status: 'CANCELLED', holdReleased: true })] });
add('E: a cancelled own part is taken again, nothing free', 'refused', save(x => [own(x)]), { row: [4, 4], parts: x => [own(x, { status: 'CANCELLED', holdReleased: true })] });

const run = cases.filter(c => c.n.startsWith(only)); let n = 0;
const order = (id, items, status = 'LOGGED') => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, status, logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items });
const orders = [], inventory = [];
for (const c of run) {
  c.id = `X${++n}`; c.O = `T${c.id}`; c.L = `l${c.id}`;
  orders.push(order(c.O, [line(c.L, (c.parts || (x => [own(x)]))(c), { productionType: c.type, quantity: c.qty || 1 }), ...(c.more ? c.more(c) : [])], c.status));
  if (c.other) orders.push(order(`Z${c.id}`, [line(`z${c.id}`, [])]));
  inventory.push({ id: `r${c.id}`, sku: `PN-${c.id}`, description: `bolt ${c.id}`, unit: 'pcs', quantityInStock: c.row[0], quantityReserved: c.row[1], lastCost: 1 });
}
// another order takes the 2 units that came free
const act2 = async (c) => { const r = await call('POST', `/orders/Z${c.id}/items`, line(`y${c.id}`, [own(c, { id: `y${c.id}`, quantity: 2 })])); if (r.code >= 300) throw new Error(`other order ${r.text}`); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12250-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], supplierPayments: [],
  suppliers: [{ id: 's1', name: 'Sup', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory, orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
async function call(method, url, body) { const r = await fetch(`${BASE}/api/v1${url}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* no JSON */ } return { code: r.status, text, json }; }
function stored(c) { return read().orders.find(o => o.id === c.O); }
const rowOf = (c, d = read()) => d.inventory.find(r => r.id === `r${c.id}`);
try {
  for (let i = 0; i < 600 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) {
    const problems = [], seen = () => { const d = read(); return J([d.orders.filter(o => o.id === c.O || o.id === `N${c.id}`).map(o => o.items), rowOf(c, d)]); };
    let was = seen(); const parts = c.other ? null : was, r = await c.send(c);
    if (c.want === 'refused') {
      if (r.code !== 400 || !/[\u0600-\u06FF]/.test(r.json?.errorAr || '')) problems.push(`wanted a refusal in both languages: ${r.code} ${r.text.slice(0, 160)}`);
      if (parts && seen() !== parts) problems.push('something changed');
      if (c.other && (stored(c).items[0].components[0].quantity !== 2 || rowOf(c).quantityReserved !== 4)) problems.push('something changed');
    } else {
      if (r.code >= 300) problems.push(`${r.code} ${r.text.slice(0, 220)}`);
      if (rowOf(c).quantityReserved !== c.want) problems.push(`reserved ${c.row[1]} -> ${rowOf(c).quantityReserved}, wanted ${c.want}`);
    }
    if (problems.length) wrong++;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${c.n}${problems.length ? ': ' + problems.join('; ') : ''}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12250-FB12254: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
