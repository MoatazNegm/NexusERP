// node live.mjs <tree> <port> [section]: FB12800-FB12806 (t222, money). Made-up data; every state is made by the app's own actions.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), T = '2026-01-02T00:00:00.000Z';
// a stock PO of 20 at 100 + 14% (114 a unit) at supplier A; the customer order takes 4 of them before they arrive
const AGAIN = { 'cheaper, same supplier': ['revert', 'award10A', 'issue'], 'other supplier': ['revert', 'award100B', 'issue'], 'same price': ['revert', 'award100A', 'issue'], 'same PO number': ['revert', 'award10A', 'issueSame'], 'PO cancelled first': ['cancelPo', 'award10A', 'issue'], 'bought again twice': ['revert', 'award100B', 'issue', 'revert', 'award10A', 'issue'] };
const RAISE = ['order save', 'line edit', 'Update Part'], REBUY = ['cheaper, same supplier', 'other supplier', 'same price', 'same PO number'];
const cases = [], add = (sec, name, o) => { if (!only || only === sec) cases.push({ sec, name, got: 0, mid: [], ...o }); };
for (const got of [0, 2, 4]) for (const k of REBUY) for (const w of RAISE) add('A', `${k}, ${got} of 4 arrived, 4 raised to 6 by ${w}`, { got, mid: AGAIN[k], end: `6 by ${w}`, want: { refused: true } });
for (const m of ['revert', 'reject']) for (const w of RAISE) add('B', `${m === 'revert' ? 'PO reverted, not bought again' : 'stock order cancelled'}, 4 raised to 6 by ${w}`, { mid: [m], end: `6 by ${w}`, want: { refused: true } });
for (const w of RAISE) add('B', `still on the same PO, 4 raised to 6 by ${w}`, { end: `6 by ${w}`, want: { owed: 0, stock: 14 } });
for (const k of REBUY) add('B', `${k}, saved with the same quantity`, { got: 2, mid: AGAIN[k], end: '4 by order save', want: { owed: 0, stock: 16 } });
for (const k of REBUY) add('B', `${k}, lowered to 3`, { mid: AGAIN[k], end: '3 by order save', want: { refused: true } });
for (const got of [0, 2, 4]) for (const k of REBUY) add('C', `${k}, ${got} of 4 arrived, cancel order`, { got, mid: AGAIN[k], end: 'cancel order', want: { owed: -(4 - got) * 114, stock: 16 } });
for (const got of [0, 2, 4]) for (const k of ['cheaper, same supplier', 'other supplier']) add('D', `paid, ${k}, ${got} of 4 arrived, cancel order`, { got, mid: ['pay', ...AGAIN[k]], end: 'cancel order', want: { owed: -(4 - got) * 114, stock: 16, wallet: got === 0 && k !== 'other supplier' ? r2(456 - 16 * 11.4) : (4 - got) * 114 } }); // none arrived, same supplier: the freed money pays the new purchase of 16, as before
for (const got of [0, 2, 4]) { add('E', `still on the same PO, ${got} of 4 arrived, cancel order`, { got, end: 'cancel order', want: { owed: 0, stock: 20 - got } });
  add('E', `the same PO amended after 3 arrived, ${got} of 4 arrived, cancel order`, { got, mid: ['recvS3', 'amend'], end: 'cancel order', want: { owed: 0, stock: 'any' } });
  add('E', `PO reverted, not bought again, ${got} of 4 arrived, cancel order`, { got, mid: ['revert'], end: 'cancel order', want: { owed: -(4 - got) * 114, stock: 20 - got } }); }
for (const got of [0, 2, 4]) for (const k of ['cheaper, same supplier', 'other supplier']) add('F', `a second order holds 5, ${k}, ${got} of 4 arrived, cancel order`, { got, mid: ['second', ...AGAIN[k]], end: 'cancel order', want: { owed: -(4 - got) * 114, stock: 11, second: 5 } });
for (const got of [0, 2, 4]) for (const k of ['cheaper, same supplier', 'other supplier']) add('G', `${k}, ${got} of 4 arrived, cancel, back to Logged, cancel again`, { got, mid: AGAIN[k], end: 'cancel order', want: { owed: -(4 - got) * 114, stock: 16, again: true } });
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 20, unit: 'pcs', unitCost: 0, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...m });
const line = (id, k, components) => ({ id: `${id}_${k}`, orderNumber: `INT-${id}-${k}`, description: 'thing ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }], items, ...more });
const customer = (id, i) => seed(id, [line(id, 1, []), line(id, 2, [part({ id: `k${id}`, description: 'pin' + id, componentNumber: 'N-pin' + id, quantity: 1 })])]);
const orders = cases.flatMap((c, i) => [seed(`S${i}`, [line(`S${i}`, 1, [part({ id: `a${i}`, description: `bolt${i}`, componentNumber: `N-${i}` })])], { customerName: 'Internal Stock', isStockOrder: true }), customer(`O${i}`, i), ...(c.sec === 'F' ? [customer(`Q${i}`, i)] : [])]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12800-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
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
    const S = `S${i}`, O = `O${i}`, Q = `Q${i}`, cid = `a${i}`, L = `${S}_1`, bad = [];
    const sp = () => order(S).items[0].components[0], en = () => (order(O).items.find((l) => l.id === `${O}_1`)?.components || []).find((x) => x.allocatedFromStockOrderId);
    const award = (unitCost, n) => act(S, 'award-tender-batch', { components: [{ id: cid, unitCost, taxPercent: 14 }], supplierId: `s${i}${n}`, supplierName: `Sup${i}${n}` });
    const take = (id, allocateQty) => act(id, 'allocate-stock-component', { itemId: `${id}_1`, stockOrderId: S, stockCompId: cid, allocateQty });
    const put = (components) => { const o = order(O); return call('PUT', `/api/v1/orders/${O}`, { ...o, items: [{ ...o.items[0], components }, ...o.items.slice(1)] }); };
    let po = 0;
    const does = { issue: () => act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}-${++po}` }), issueSame: () => act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}-1` }),
      award10A: () => award(10, 'A'), award100A: () => award(100, 'A'), award100B: () => award(100, 'B'), revert: () => act(S, 'revert-po', { itemId: L, componentId: cid, reason: 'r' }), cancelPo: () => act(S, 'cancel-component-po', { itemId: L, compId: cid, reason: 'r' }),
      reject: () => act(S, 'reject-order', { reason: 'r' }), recvS3: () => act(S, 'receive-component', { itemId: L, compId: cid, qty: 3 }), amend: () => act(S, 'amend-po-extension', { itemId: L, compId: cid, reason: 'r' }), second: () => take(Q, 5),
      pay: () => call('POST', '/api/v1/supplierPayments', { supplierId: `s${i}A`, amount: 456, orderId: O }), use4: () => act(O, 'consume-factory-component', { itemId: `${O}_1`, compId: en().id, qty: 4 }),
      'save without the part': () => put([]), 'remove part': () => act(O, 'remove-component', { itemId: `${O}_1`, compId: en().id }), 'delete line': () => call('DELETE', `/api/v1/orders/${O}/items/${O}_1`),
      'line edit without parts': () => call('PUT', `/api/v1/orders/${O}/items/${O}_1`, { ...order(O).items[0], components: [] }), 'rollback to Logged': () => act(O, 'rollback-to-logged', { reason: 'r' }), 'cancel order': () => act(O, 'reject-order', { reason: 'r' }), lower: () => put([{ ...en(), quantity: Math.max(c.got, 1) }]) };
    for (const q of [3, 4, 6]) Object.assign(does, { [`${q} by order save`]: () => put([{ ...en(), quantity: q }]), [`${q} by line edit`]: () => call('PUT', `/api/v1/orders/${O}/items/${O}_1`, { ...order(O).items[0], components: [{ ...en(), quantity: q }] }),
      [`${q} by Update Part`]: () => act(O, 'update-component', { itemId: `${O}_1`, compId: en().id, updates: { quantity: q }, quantity: q }) });
    for (const s of ['NEW', 'CANCELLED']) does['cheap ' + s] = () => { const p = { ...en(), unitCost: 10, status: s }; Object.keys(p).filter((k) => /^allocatedFrom|^id$/.test(k)).forEach((k) => delete p[k]); return put([p]); };
    const look = async () => {
      const ap = (await call('GET', '/api/v1/ap')).json, s = {};
      for (const n of ['A', 'B']) { s[n] = r2(ap.bySupplier.find((r) => r.supplierId === `s${i}${n}`)?.committed || 0); const l = r2((await call('GET', `/api/v1/supplier-ledger/s${i}${n}`)).json.summary.totalCommitted); if (l !== s[n]) bad.push(`ledger ${l} is not AP ${s[n]}`); }
      const pays = (read().supplierPayments || []).filter((p) => p.supplierId === `s${i}A`); s.wallet = r2(pays.reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0)); s.on = r2(pays.reduce((t, p) => t + (p.allocations || []).reduce((u, x) => u + (Number(x.amount) || 0), 0), 0));
      s.stock = sp()?.quantity; s.inv = r2((read().inventory || []).filter((x) => x.description === `bolt${i}`).reduce((t, x) => t + (Number(x.quantityInStock ?? x.quantity) || 0), 0)); return s;
    };
    const step = async (name, p) => { const a = await p; if (a.status > 201) bad.push(`${name} ${a.status} ${String(a.json?.error || a.t).slice(0, 120)}`); };
    if (c.pre !== 'before the award') await step('award', award(100, 'A')); if (!c.pre) await step('issue', does.issue()); await step('take', take(O, 4));
    if (c.got) await step('arrive', act(O, 'receive-component', { itemId: `${O}_1`, compId: en().id, qty: c.got }));
    for (const k of c.mid) await step(k, does[k]());
    const b = await look(), a = await does[c.end](), n = await look(), w = c.want, ok = a.status === 200, dA = r2(n.A - b.A), dB = r2(n.B - b.B), is = (what, got, want) => { if (got !== want) bad.push(`${what} ${got}, expected ${want}`); };
    if (w.refused) { is('answer', a.status, 400); if (!a.json?.error || !a.json?.errorAr) bad.push('no message in English and Arabic'); is('changes', J(n), J(b)); }
    else {
      if (!ok && !(w.either && a.status === 400)) bad.push(`answer ${a.status} ${String(a.json?.error || a.t).slice(0, 120)}`);
      is('owed to the first supplier changed by', dA, w.owed); is('owed to the other supplier changed by', dB, 0); is('units in the warehouse', n.inv, b.inv);
      if (w.stock !== 'any') is('stock part', n.stock, w.stock);
      if (w.wallet !== undefined) { is('wallet', r2(n.wallet - b.wallet), w.wallet); is('paid money', r2(n.wallet + n.on), 456); }
      if (w.second !== undefined) is('second order', order(Q).items[0].components[0]?.quantity, w.second);
      if (w.again) for (const e of ['rollback to Logged', 'cancel order']) { await step(e, does[e]()); const z = await look(); for (const k of ['A', 'B', 'stock']) is(`${k} after ${e}`, z[k], n[k]); }
      if (ok && c.end !== 'cancel order') { await step('save again', call('PUT', `/api/v1/orders/${O}`, order(O))); is('after saving again', J(await look()), J(n)); }
    }
    if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
  }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
