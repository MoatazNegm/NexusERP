// node live.mjs <tree> <port>: FB13120 (t228, money). Made-up data; every state is made by the app's own actions. CH=k/n runs one part of the cases.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), T = '2026-01-02T00:00:00.000Z';

// size: units of the stock PO, take: units taken, price 50 + 14% = 57 a unit
const cases = []; const add = (sec, name, o) => { if (!only || only === sec) cases.push({ sec, name, ...o }); };
const ends = ['cancel order','remove part','delete line','save without the part','line edit without parts','rollback to Logged','hard delete','part PO cancelled','part PO reverted','part PO extended','3 by order save','3 by line edit','3 by Update Part'];
for (const src of ['reject','reject+stockback']) for (const got of [0, 1, 4]) for (const e of ends) for (const tail of [[], ['cancel order']]) { if (tail.length && ['cancel order','hard delete'].includes(e)) continue;
 add('R', `${src}, entry got ${got}: ${e}${tail.length ? ' + cancel order' : ''}`, { size: 20, sgot: 3, got, q: ['pay','arrive', ...src.split('+'), e, ...tail], last: e, tail: tail.length }); }
for (const noId of [false, true]) for (const two of [false, true]) for (const [sgot, take, got] of [[1, 3, 0], [1, 3, 1], [1, 3, 3]]) for (const e of ['cancel order', 'remove part', 'rollback to Logged', 'hard delete']) {
 add('T', `stock got ${sgot}, ${take} taken, ${got} of them arrived${noId ? ', part without id' : ''}${two ? ', a second order holds 2' : ''}, stock order cancelled: ${noId && e === 'remove part' ? 'save without the part' : e}`, { size: 4 + (two ? 2 : 0), sgot, got, take, noId, two, q: ['pay', 'arrive', ...(two ? ['second2'] : []), ...(noId ? ['drop id'] : []), 'reject', noId && e === 'remove part' ? 'save without the part' : e, ...(e === 'cancel order' ? ['rollback to Logged', 'cancel order'] : [])], last: e, tail: 1 }); }
for (const got of [0, 1, 3]) add('T', `the order is cancelled first, then the stock order, ${got} arrived`, { size: 4, sgot: 1, got, take: 3, q: ['pay', 'arrive', 'cancel order', 'reject'], tail: 1 });
{ const [k, n] = (process.env.CH || '0/1').split('/').map(Number), keep = cases.filter((_, i) => i % n === k); cases.splice(0, cases.length, ...keep); }
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 20, unit: 'pcs', unitCost: 0, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...m });
const line = (id, k, components) => ({ id: `${id}_${k}`, orderNumber: `INT-${id}-${k}`, description: 'thing ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }], items, ...more });
const customer = (id, i) => seed(id, [line(id, 1, []), line(id, 2, [part({ id: `k${id}`, description: 'pin' + id, componentNumber: 'N-pin' + id, quantity: 1 })])]);
const orders = cases.flatMap((c, i) => [seed(`S${i}`, [line(`S${i}`, 1, [part({ id: `a${i}`, description: `bolt${i}`, componentNumber: `N-${i}`, quantity: c.size })])], { customerName: 'Internal Stock', isStockOrder: true }), customer(`O${i}`, i), ...(c.two ? [customer(`Q${i}`, i)] : [])]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb13120-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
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
    const sp = () => order(S).items[0].components[0], en = () => (order(O)?.items.find((l) => l.id === `${O}_1`)?.components || []).find((x) => x.allocatedFromStockOrderId);
    const award = (unitCost, n) => act(S, 'award-tender-batch', { components: [{ id: cid, unitCost, taxPercent: 14 }], supplierId: `s${i}${n}`, supplierName: `Sup${i}${n}` });
    const take = (id, allocateQty) => act(id, 'allocate-stock-component', { itemId: `${id}_1`, stockOrderId: S, stockCompId: cid, allocateQty });
    const put = (components) => { const o = order(O); return call('PUT', `/api/v1/orders/${O}`, { ...o, items: [{ ...o.items[0], components }, ...o.items.slice(1)] }); };
    let po = 0;
    const does = { issue: () => act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}-${++po}` }), issueSame: () => act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}-1` }),
      award10A: () => award(10, 'A'), award100A: () => award(100, 'A'), award100B: () => award(100, 'B'), revert: () => act(S, 'revert-po', { itemId: L, componentId: cid, reason: 'r' }), cancelPo: () => act(S, 'cancel-component-po', { itemId: L, compId: cid, reason: 'r' }),
      reject: () => act(S, 'reject-order', { reason: 'r' }), recvS3: () => act(S, 'receive-component', { itemId: L, compId: cid, qty: 3 }), amend: () => act(S, 'amend-po-extension', { itemId: L, compId: cid, reason: 'r' }), second: () => take(Q, 5),
      pay: () => call('POST', '/api/v1/supplierPayments', { supplierId: `s${i}A`, amount: 228, orderId: O }), use4: () => act(O, 'consume-factory-component', { itemId: `${O}_1`, compId: en().id, qty: 4 }),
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
    does.reject = () => act(S, 'reject-order', { reason: 'r' }); does.stockback = () => act(S, 'rollback-to-logged', { reason: 'r' }); does['hard delete'] = () => act(O, 'hard-delete-order', {}); does['part PO cancelled'] = () => act(O, 'cancel-component-po', { itemId: `${O}_1`, compId: en().id, reason: 'r' }); does['part PO reverted'] = () => act(O, 'revert-po', { itemId: `${O}_1`, componentId: en().id, reason: 'r' }); does['part PO extended'] = () => act(O, 'amend-po-extension', { itemId: `${O}_1`, compId: en().id, reason: 'r' });
    does.arrive = () => c.got ? act(O, 'receive-component', { itemId: `${O}_1`, compId: en().id, qty: c.got }) : { status: 200 };
    does['drop id'] = async () => { const db = read(); delete db.orders.find((o) => o.id === O).items.find((l) => l.id === `${O}_1`).components.find((x) => x.allocatedFromStockOrderId).id; fs.writeFileSync(file, J(db)); await new Promise((k) => setTimeout(k, 30)); return { status: 200 }; };
    does.second2 = () => take(Q, 2);
    await step('award', award(50, 'A')); await step('issue', does.issue()); if (c.sgot) await step('srecv', act(S, 'receive-component', { itemId: L, compId: cid, qty: c.sgot })); await step('take', take(O, c.take || 4));
    const tr = [`start ${(await look()).A}`];
    for (const k of c.q) { const h = await does[k](); if (h.status > 201) tr.push(`${k}!${h.status} ${String(h.json?.error || h.t).slice(0, 90)}`); const z = await look(); const e = en(); tr.push(`${k} owed ${z.A} w ${z.wallet} [S ${sp()?.status} q${sp()?.quantity} r${sp()?.receivedQty}${sp()?.poNumber ? ' po' : ''}${sp()?.keptOnOrderCancel ? ' kept' : ''}; E ${e?.status} q${e?.quantity} r${e?.receivedQty}${e?.poNumber ? ' po' : ''}${e?.keptOnOrderCancel ? ' kept' : ''}]`); }
    const z = await look(), still = en(), refusedLast = tr.some((x) => x.includes('!400')), want = 57 * ((c.two ? 2 : 0) + c.sgot + (still && !c.tail && !still.keptOnOrderCancel && ['ORDERED','RESERVED','RECEIVED'].includes(still.status) && order(O).status !== 'REJECTED' ? Math.max(still.quantity, c.got) : c.got)); if (z.A !== want) bad.push(`owed ${z.A}, expected ${want} | ${tr.join(' > ')}`); else if (process.env.V) console.log('ok', c.name, tr.join(' > '));
    if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
  }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
