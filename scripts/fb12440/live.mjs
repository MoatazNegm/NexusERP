// node live.mjs <tree> <port> [section]: FB12440-FB12445 (t163, money, stored stock). Made-up data; every state is made by the app's own actions.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), T = '2026-01-02T00:00:00.000Z';
const bare = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('allocatedFrom')));
// a stock PO of 20 at 100 + 14% (114 a unit); the customer order takes 4 of them, they arrive, some are used in production, the order is cancelled
const cases = [], add = (sec, name, o) => { if (!only || only === sec) cases.push({ sec, name, used: 2, ...o }); };
// with 2 of 4 used the older rule on money owed to a supplier refuses first; with all 4 used only the rule of t163 does
const OWED = { refused: /owed to a supplier/ }, TAKEN = { refused: /taken from stock cannot be dropped/ }, WAYS = ['save', 'line edit'];
for (const used of [2, 4]) for (const way of WAYS) {
  const no = used === 4 ? TAKEN : OWED;
  add('A', `new id, 40 units, by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...p, id: 'new', quantity: 40 }], want: no });
  add('A', `new id, 40 units, link fields left out, by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...bare(p), id: 'new', quantity: 40 }], want: no });
  add('A', `no id, 40 units, by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...bare(p), id: undefined, quantity: 40 }], want: no });
  add('A', `new id, same units, by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...p, id: 'new' }], want: no });
  add('B', `part dropped by ${way}, ${used} used`, { used, way, change: () => [], want: no });
  add('B', `one of two taken parts dropped by ${way}, ${used} used`, { used, two: true, way, change: (ps) => ps.slice(0, 1), want: no });
  add('C', `description changed by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...p, description: p.description + ' x' }], want: { same: true } });
  add('C', `saved unchanged by ${way}, ${used} used`, { used, way, change: (ps) => ps, want: { same: true } });
  add('C', `saved without its link by ${way}, ${used} used`, { used, way, change: ([p]) => [bare(p)], want: { same: true } });
  add('D', `same id raised to 40 by ${way}, ${used} used`, { used, way, change: ([p]) => [{ ...p, quantity: 40 }], want: { refused: /./ } });
}
for (const used of [2, 4]) {
  add('B', `line dropped by save, ${used} used`, { used, way: 'without line', want: used === 4 ? TAKEN : OWED });
  add('D', `unit cost 200 by update component, ${used} used`, { used, way: 'update', updates: { unitCost: 200 }, want: { refused: /kept parts cannot be raised/ } });
  add('D', `description by update component, ${used} used`, { used, way: 'update', updates: { description: 'bolt other' }, want: { same: true } });
  add('E', `Remove on the part, ${used} used`, { used, way: 'remove', want: used === 4 ? { gone: true } : OWED });
  add('E', `Return to Logged, ${used} used`, { used, way: 'rollback', want: { gone: true } });
}
for (const way of WAYS) add('F', `order not cancelled, unused part dropped by ${way}`, { used: 0, live: true, way, change: () => [], want: { gone: true } });
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 20, unit: 'pcs', unitCost: 0, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...m });
const line = (id, k, components) => ({ id: `${id}_${k}`, orderNumber: `INT-${id}-${k}`, description: 'thing ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }], items, ...more });
const customer = (id, i) => seed(id, [line(id, 1, []), line(id, 2, [part({ id: `k${id}`, description: 'pin' + id, componentNumber: 'N-pin' + id, quantity: 1 })])]);
const orders = cases.flatMap((c, i) => [seed(`S${i}`, [line(`S${i}`, 1, [part({ id: `a${i}`, description: `bolt${i}`, componentNumber: `N-${i}` })])], { customerName: 'Internal Stock', isStockOrder: true }), customer(`O${i}`, i)]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12440-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [],
  suppliers: cases.flatMap((_, i) => ['A', 'B'].map((n) => ({ id: `s${i}${n}`, name: `Sup${i}${n}`, priceList: [], logs: [] }))), customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP|SEED/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie; for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => { out = (out + d).slice(-9000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); const t = await r.text(); let json; try { json = JSON.parse(t); } catch {} return { status: r.status, json, t }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }), order = (id) => read().orders.find((o) => o.id === id);
let pass = 0;
try {
  for (let i = 0; i < 150 && !cookie && srv.exitCode === null; i++) {
    await new Promise((k) => setTimeout(k, 400));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; '); } catch {}
  }
  if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
  for (const [i, c] of cases.entries()) {
    const S = `S${i}`, O = `O${i}`, cid = `a${i}`, bad = [], w = c.want, url = `/api/v1/orders/${O}`, itemId = `${O}_1`;
    const taken = () => (order(O).items.find((l) => l.id === itemId)?.components || []).filter((x) => x.allocatedFromStockOrderId);
    const step = async (name, p) => { const a = await p; if (a.status > 201) bad.push(`${name} ${a.status} ${String(a.json?.error || a.t).slice(0, 160)}`); };
    const look = async () => ({ owed: r2((await call('GET', '/api/v1/ap')).json.bySupplier.find((r) => r.supplierId === `s${i}A`)?.committed || 0), ledger: r2((await call('GET', `/api/v1/supplier-ledger/s${i}A`)).json.summary.totalCommitted) });
    const kept = () => J([order(O).items, order(S).items]);
    await step('award', act(S, 'award-tender-batch', { components: [{ id: cid, unitCost: 100, taxPercent: 14 }], supplierId: `s${i}A`, supplierName: `Sup${i}A` }));
    await step('issue', act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}` }));
    for (let n = 0; n < (c.two ? 2 : 1); n++) await step('take', act(O, 'allocate-stock-component', { itemId, stockOrderId: S, stockCompId: cid, allocateQty: 4 }));
    for (const p of taken()) { await step('arrive', act(O, 'receive-component', { itemId, compId: p.id, qty: 4 })); if (c.used) await step('use', act(O, 'consume-factory-component', { itemId, compId: p.id, qty: c.used })); }
    if (!c.live) await step('cancel', act(O, 'reject-order', { reason: 'r' }));
    if (taken().length !== (c.two ? 2 : 1)) bad.push(`${taken().length} taken parts before the change`);
    if (process.env.SHOW) console.log(c.name, J(taken().map((p) => [p.id, p.status, p.quantity, p.consumedQty, p.unitCost])), J(await look()));
    const b = await look(), was = kept(), o = order(O), ps = taken(), parts = c.change && ps.length ? c.change(ps) : [];
    const a = ps.length ? await { save: () => call('PUT', url, { ...o, items: o.items.map((l) => (l.id === itemId ? { ...l, components: parts } : l)) }), 'line edit': () => call('PUT', `${url}/items/${itemId}`, { ...o.items.find((l) => l.id === itemId), components: parts }),
      'without line': () => call('PUT', url, { ...o, items: o.items.filter((l) => l.id !== itemId) }), update: () => act(O, 'update-component', { itemId, compId: ps[0].id, updates: c.updates }),
      remove: () => act(O, 'remove-component', { itemId, compId: ps[0].id }), rollback: () => act(O, 'rollback-to-logged', { reason: 'r' }) }[c.way]() : { status: 0, t: '' };
    const n = await look(), text = String(a.json?.error || a.t).slice(0, 200);
    if (w.refused) { if (a.status !== 400 || !w.refused.test(text) || !a.json?.errorAr) bad.push(`answer ${a.status} ${text.slice(0, 160)}`); if (kept() !== was) bad.push('the orders changed'); }
    else if (a.status !== 200) bad.push(`answer ${a.status} ${text}`);
    if ([OWED, TAKEN].includes(w) && !(text.includes(`INT-${O}`) && text.includes('bolt'))) bad.push('order or part not named');
    if (w.same && J(taken().map((p) => [p.id, p.quantity, p.allocatedFromStockOrderId])) !== J(ps.map((p) => [p.id, p.quantity, p.allocatedFromStockOrderId]))) bad.push('the part changed');
    if (w.gone && taken().length) bad.push('the part is still there');
    if (J(n) !== J(b) || n.owed !== n.ledger) bad.push(`owed ${J(b)} became ${J(n)}`);
    if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
  }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
