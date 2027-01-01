// node live.mjs <tree> <port> [section]: FB12090-FB12096 (t209, money). Made-up data. A-C and E start from stored parts as older data can hold them, D, F and G are made by the app's own actions.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), T = '2026-01-02T00:00:00.000Z';
// every part is 2 units at 100 + 14% = 228 at its own supplier
const DEAD = { allocatedFromStockOrderId: 'gone', allocatedFromStockCompId: 'x' }, SHAPES = [['with a PO number', {}], ['no PO number', { poNumber: '' }], ['no supplier', { supplierId: '', supplierName: '' }], ['link to nothing', DEAD]];
const all = (ap) => r2(ap.bySupplier.reduce((t, r) => t + (Number(r.committed) || 0), 0));
const cases = [], add = (sec, name, o) => { if (!only || only === sec) cases.push({ sec, name, paid: 0, ...o }); };
// steps: [action, expected answer, expected owed]; D: [action, expected answer] and what is owed at the end
for (const status of ['AVAILABLE', 'ORDERED', 'PARTIALLY_RECEIVED', 'RUNNING_CONTRACT', 'WAITING_CONTRACT_START', 'ORDERED_FOR_STOCK', 'IN_MANUFACTURING', 'QC_PENDING']) for (const paid of [0, 50])
  add('A', `${status}, paid ${paid}`, { paid, part: { source: 'CONSUMED', status, ...DEAD }, steps: [['hard-delete-order', 400, 228]], pays: paid });
for (const [n, more] of SHAPES.slice(0, 3)) for (const paid of [0, 50]) for (const again of [false, true]) add('B', `${n}, paid ${paid}${again ? ', reopened and cancelled again' : ''}`, { paid, part: { source: 'PROCUREMENT', status: 'ORDERED', ...more },
  steps: [['finish-production', 200, 228], ['reject-order', 200, 228], ...(again ? [['rollback-to-logged', 200, 228], ['reject-order', 200, 228]] : []), ['hard-delete-order', 400, 228]], pays: n === 'no supplier' ? undefined : paid });
for (const status of ['RESERVED', 'Manufactured', 'CONSUMED', 'DEPLETED']) for (const source of ['PROCUREMENT', 'CONSUMED']) for (const [n, more] of SHAPES) for (const paid of [0, 50]) {
  if (source === 'CONSUMED' && n === 'no PO number') continue; // no supplier PO: owes nothing
  if (source === 'PROCUREMENT' && n === 'link to nothing') continue; // shared/deadLink.js reads only a consumed part's link as pointing to nothing
  add('C', `${source} ${status}, ${n}, paid ${paid}`, { paid, part: { source, status, ...more }, steps: [['reject-order', 200, 228], ['hard-delete-order', 400, 228]], pays: n === 'no supplier' ? undefined : paid });
}
for (const paid of [0, 100, 228]) for (const [n, take, arrive] of [['all 2 units', 2, 0], ['all 2 units, 1 arrived there', 2, 1], ['all 2 units, both arrived there', 2, 2], ['1 of 2 units', 1, 0]])
  for (const [m, order] of [['stock order first', ['S', 'O']], ['customer order first', ['O', 'S']]]) for (const finish of arrive ? [false] : [false, true]) add('D', `${n}, ${m}${finish ? ', production finished before' : ''}, paid ${paid}`, { paid, take, arrive, order, finish });
add('E', 'received and reserved', { part: { source: 'PROCUREMENT', status: 'RESERVED', receivedQty: 2 }, steps: [['reject-order', 200, 228], ['hard-delete-order', 400, 228]], status: 'IN_STOCK' });
add('E', 'ordered, never used: cancel', { part: { source: 'PROCUREMENT', status: 'ORDERED' }, steps: [['reject-order', 200, 0], ['hard-delete-order', 200, 0]] });
add('E', 'ordered, never used: delete', { part: { source: 'PROCUREMENT', status: 'ORDERED' }, steps: [['hard-delete-order', 200, 0]] });
add('E', 'ordered, never used, paid: cancel', { paid: 50, part: { source: 'PROCUREMENT', status: 'ORDERED' }, steps: [['reject-order', 200, 0]], pays: 0 });
add('E', 'only offered', { part: { source: 'PROCUREMENT', status: 'PENDING_OFFER', poNumber: '' }, steps: [['reject-order', 200, 0], ['hard-delete-order', 200, 0]] });
add('E', 'own stock', { base: 0, part: { source: 'STOCK', status: 'RESERVED', poNumber: '', supplierId: '', supplierName: '' }, steps: [['reject-order', 200, 0], ['hard-delete-order', 200, 0]] });
// F: units lent before they arrive. S is a stock order with one part of 3 units on a PO (342 = 3 x 114), O and Q are customer orders that take units of it.
// Expected owed: 114 for every unit that arrived, was used up, or is still held by an order that is not cancelled. steps: [what, answer, owed]
const LEND = [
  ['all 3 lent, stock order finished, customer order cancelled first', [['take O 3', 200, 342], ['finish S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 0], ['delete S', 200, 0]]],
  ['all 3 lent, stock order finished, stock order cancelled first', [['take O 3', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['cancel O', 200, 0], ['delete S', 200, 0]]],
  ['2 lent, the stock order used 1, customer order cancelled first', [['take O 2', 200, 342], ['finish S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 114], ['delete S', 400, 114]]],
  ['2 lent, the stock order used 1, stock order cancelled first', [['take O 2', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['cancel O', 200, 114], ['delete S', 400, 114]]],
  ['the stock order used all 3: nothing left to take', [['finish S', 200, 342], ['take O 3', 400, 342], ['take O 1', 400, 342], ['cancel S', 200, 342], ['delete S', 400, 342]]],
  ['the customer order used all 3 it took', [['take O 3', 200, 342], ['finish O', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 342], ['delete O', 200, 342], ['delete S', 400, 342]]],
  ['both orders used what they held', [['take O 2', 200, 342], ['finish O', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['cancel O', 200, 342]]],
  ['taken unit removed after the stock order was cancelled', [['take O 1', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['remove O', 200, 228], ['cancel O', 200, 228], ['delete S', 400, 228]]],
  ['customer order deleted after the stock order was cancelled', [['take O 1', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['delete O', 200, 228], ['delete S', 400, 228]]],
  ['two borrowers of 1 unit each', [['take O 1', 200, 342], ['take Q 1', 200, 342], ['finish S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 228], ['cancel Q', 200, 114], ['delete S', 400, 114]]],
  ['1 of 2 lent units arrived', [['take O 2', 200, 342], ['receive O 1', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 342], ['cancel O', 200, 228]]],
  ['units given back unused can be taken again', [['take O 3', 200, 342], ['finish S', 200, 342], ['remove O', 200, 342], ['take Q 3', 200, 342], ['cancel Q', 200, 342], ['cancel S', 200, 0]]],
  ['stock order reopened and cancelled again', [['take O 2', 200, 342], ['finish S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 114], ['reopen S', 200, 114], ['cancel S', 200, 114], ['delete S', 400, 114]]],
  // the stock part is bought again at half the price (57 a unit) after units were taken on its first PO (t186)
  ['bought again and its 1 unit arrived, the customer order used 2, stock order cancelled first', [['take O 2', 200, 342], ['revert S', 200, 228], ['rebuy S', 200, 285], ['receive S 1', 200, 285], ['finish O', 200, 285], ['cancel S', 200, 285], ['cancel O', 200, 285], ['delete S', 400, 285]]],
  ['bought again and its 1 unit arrived, stock order cancelled first', [['take O 2', 200, 342], ['revert S', 200, 228], ['rebuy S', 200, 285], ['receive S 1', 200, 285], ['cancel S', 200, 285], ['cancel O', 200, 57], ['delete S', 400, 57]]],
  ['bought again, the customer order used 2, customer order cancelled first', [['take O 2', 200, 342], ['revert S', 200, 228], ['rebuy S', 200, 285], ['finish O', 200, 285], ['cancel O', 200, 285], ['cancel S', 200, 228], ['delete O', 200, 228]]],
  ['bought again and its 1 unit arrived, taken units removed, stock order cancelled', [['take O 2', 200, 342], ['revert S', 200, 228], ['rebuy S', 200, 285], ['receive S 1', 200, 285], ['remove O', 200, 57], ['cancel S', 200, 57], ['delete S', 400, 57]]],
];
for (const [n, lend] of LEND) for (const paid of [0, 300]) add('F', `${n}, paid ${paid}`, { paid, lend });
// G: the units are taken while the stock part is only awarded (no PO). 'issue S' puts it on a PO, 'pay S 100' pays 100 on it. owed null: not read
// (a part that is only awarded and taken whole still reads as owed while both orders are open: older, not part of this sheet)
const EARLY = [
  ['never ordered, all 3 taken, stock order cancelled first', [['take O 3', 200, null], ['cancel S', 200, 0], ['cancel O', 200, 0], ['delete S', 200, 0], ['delete O', 200, 0]]],
  ['never ordered, all 3 taken, customer order cancelled first', [['take O 3', 200, null], ['cancel O', 200, 0], ['cancel S', 200, 0], ['delete S', 200, 0]]],
  ['never ordered, all 3 taken and 100 paid', [['take O 3', 200, null], ['pay S 100', 200, null], ['cancel S', 200, 0], ['cancel O', 200, 0], ['delete S', 200, 0]]],
  ['never ordered, two orders take 2 and 1', [['take O 2', 200, 0], ['take Q 1', 200, null], ['cancel S', 200, 0], ['cancel O', 200, 0], ['cancel Q', 200, 0], ['delete S', 200, 0]]],
  ['PO issued and reverted, then all 3 taken', [['issue S', 200, 342], ['revert S', 200, 0], ['take O 3', 200, null], ['cancel S', 200, 0], ['cancel O', 200, 0], ['delete S', 200, 0]]],
  ['1 taken before the PO, 2 after it, stock order cancelled first', [['take O 1', 200, 0], ['issue S', 200, 342], ['take Q 2', 200, 342], ['cancel S', 200, 228], ['cancel O', 200, 228], ['cancel Q', 200, 0], ['delete S', 200, 0]]],
  ['1 taken before the PO, 2 after it, stock order cancelled first, 100 paid', [['take O 1', 200, 0], ['issue S', 200, 342], ['take Q 2', 200, 342], ['pay S 100', 200, 342], ['cancel S', 200, 228], ['cancel O', 200, 228], ['cancel Q', 200, 0], ['delete S', 200, 0]]],
  ['1 taken before the PO, 2 after it, stock order cancelled last', [['take O 1', 200, 0], ['issue S', 200, 342], ['take Q 2', 200, 342], ['cancel O', 200, 342], ['cancel Q', 200, 342], ['cancel S', 200, 0], ['delete S', 200, 0]]],
  ['1 taken before the PO, the stock order used 2, stock order cancelled first', [['take O 1', 200, 0], ['issue S', 200, 342], ['finish S', 200, 342], ['cancel S', 200, 228], ['cancel O', 200, 228], ['delete S', 400, 228]]],
  ['1 taken before the PO, the stock order used 2, customer order cancelled first, 100 paid', [['take O 1', 200, 0], ['issue S', 200, 342], ['pay S 100', 200, 342], ['finish S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 228], ['delete S', 400, 228]]],
  ['finished before the PO: nothing of it was used', [['take O 1', 200, 0], ['finish S', 200, 0], ['issue S', 200, 342], ['cancel O', 200, 342], ['cancel S', 200, 0], ['delete S', 200, 0]]],
];
for (const [n, lend] of EARLY) add('G', n, { paid: 0, early: true, lend });
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 20, unit: 'pcs', unitCost: 0, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...m });
const line = (id, k, components) => ({ id: `${id}_${k}`, orderNumber: `INT-${id}-${k}`, description: 'thing ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }], items, ...more });
const customer = (id, more) => seed(id, [line(id, 1, []), line(id, 2, [part({ id: `k${id}`, description: 'pin' + id, componentNumber: 'N-pin' + id, quantity: 1 })])], more);
const making = (c) => (c.lend ? { status: 'MANUFACTURING' } : {});
const orders = cases.flatMap((c, i) => c.part
  ? [seed(`O${i}`, [line(`O${i}`, 1, [part({ id: `p${i}`, description: `bolt${i}`, componentNumber: `N-${i}`, quantity: 2, unitCost: 100, poNumber: `PO-${i}`, supplierId: `s${i}A`, supplierName: `Sup${i}A`, ...c.part })])], { status: 'MANUFACTURING' })]
  : [seed(`S${i}`, [line(`S${i}`, 1, [part({ id: `a${i}`, description: `bolt${i}`, componentNumber: `N-${i}`, quantity: c.lend ? 3 : 2 })])], { customerName: 'Internal Stock', isStockOrder: true, ...making(c) }), customer(`O${i}`, making(c)), ...(c.lend ? [customer(`Q${i}`, making(c))] : [])]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12090-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [],
  suppliers: cases.flatMap((_, i) => ['A', 'B'].map((n) => ({ id: `s${i}${n}`, name: `Sup${i}${n}`, priceList: [], logs: [] }))), customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
  supplierPayments: cases.flatMap((c, i) => c.paid && c.part ? [{ id: `sp${i}`, supplierId: `s${i}A`, amount: c.paid, date: '2026-01-03', unallocatedAdvance: 0, allocations: [{ orderId: `O${i}`, componentId: `p${i}`, amount: c.paid }] }] : []),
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
    const S = `S${i}`, O = `O${i}`, cid = `a${i}`, bad = [], sup = `s${i}A`, noSup = c.part?.supplierId === '';
    const is = (what, got, want) => { if (J(got) !== J(want)) bad.push(`${what} ${J(got)}, expected ${J(want)}`); };
    const before = noSup ? all((await call('GET', '/api/v1/ap')).json) : 0;
    const look = async () => {
      const ap = (await call('GET', '/api/v1/ap')).json, pays = (read().supplierPayments || []).filter((p) => p.supplierId === sup);
      const owed = noSup ? r2((c.base ?? 228) + all(ap) - before) : r2(ap.bySupplier.find((r) => r.supplierId === sup)?.committed || 0), ledger = noSup ? owed : r2((await call('GET', `/api/v1/supplier-ledger/${sup}`)).json.summary.totalCommitted);
      if (ledger !== owed) bad.push(`ledger ${ledger} is not AP ${owed}`);
      return { owed, on: r2(pays.reduce((t, p) => t + (p.allocations || []).reduce((u, x) => u + (Number(x.amount) || 0), 0), 0)), wallet: r2(pays.reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0)) };
    };
    const refused = (a) => { if (!a.json?.error || !a.json?.errorAr) bad.push('no message in English and Arabic'); };
    if (c.part) {
      for (const [k, want, owed] of c.steps) { const was = k === 'hard-delete-order' ? J(order(O)) : '', a = await act(O, k, { reason: 'r' }); is(`${k}: answer`, a.status, want); is(`${k}: owed`, (await look()).owed, owed); if (want === 400) { refused(a); is(`${k}: order`, J(order(O)) === was, true); } }
      const n = await look(); if (c.pays !== undefined) is('paid on the part', n.on, c.pays); if (c.paid && !noSup) is('paid money', r2(n.on + n.wallet), c.paid);
      if (c.status) is('part status', order(O).items[0].components[0].status, c.status);
    } else {
      const ok = async (k, p) => { const a = await p; if (a.status > 201) bad.push(`${k} ${a.status} ${String(a.json?.error || a.t).slice(0, 120)}`); return a; };
      const en = (id = O) => order(id).items[0].components.find((x) => x.allocatedFromStockOrderId) || {};
      await ok('award', act(S, 'award-tender-batch', { components: [{ id: cid, unitCost: 100, taxPercent: 14 }], supplierId: sup, supplierName: `Sup${i}A` })); if (!c.early) await ok('issue', act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}` }));
      if (c.paid) await ok('pay', call('POST', '/api/v1/supplierPayments', { supplierId: sup, amount: c.paid, orderId: S }));
      if (c.lend) {
        const ACT = { finish: 'finish-production', cancel: 'reject-order', reopen: 'rollback-to-logged', delete: 'hard-delete-order' };
        const buy = async (cost, po) => { const a = await act(S, 'award-tender-batch', { components: [{ id: cid, unitCost: cost, taxPercent: 14 }], supplierId: sup, supplierName: `Sup${i}A` }); return a.status > 201 ? a : act(S, 'issue-po-batch', { components: [cid], poNumber: po }); };
        let paid = c.paid;
        for (const [n, [k, want, owed]] of c.lend.entries()) {
          const [what, who, q] = k.split(' '), id = `${who}${i}`, at = `step ${n + 1} ${k}`;
          const a = await (what === 'take' ? act(id, 'allocate-stock-component', { itemId: `${id}_1`, stockOrderId: S, stockCompId: cid, allocateQty: Number(q) })
            : what === 'receive' ? act(id, 'receive-component', { itemId: `${id}_1`, compId: who === 'S' ? cid : en(id).id, qty: Number(q) })
            : what === 'revert' ? act(id, 'revert-po', { itemId: `${id}_1`, componentId: cid }) : what === 'rebuy' ? buy(50, `PO-${i}-2`)
            : what === 'issue' ? act(id, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}` }) : what === 'pay' ? call('POST', '/api/v1/supplierPayments', { supplierId: sup, amount: Number(q), orderId: S })
            : what === 'remove' ? act(id, 'remove-component', { itemId: `${id}_1`, compId: en(id).id }) : act(id, ACT[what], { reason: 'r' }));
          is(`${at}: answer`, a.status, want); if (want === 400) refused(a); if (what === 'pay') paid += Number(q);
          const m = await look(); is(`${at}: paid money`, r2(m.on + m.wallet), paid); if (owed === null) continue; is(`${at}: owed`, m.owed, owed); if (/^bought again/.test(c.name)) is(`${at}: not paid above what is owed`, m.on <= owed, true); else is(`${at}: paid on what is owed`, m.on, Math.min(paid, owed)); // bought again: the money the revert put in the wallet stays there
        }
        if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
        continue;
      }
      await ok('take', act(O, 'allocate-stock-component', { itemId: `${O}_1`, stockOrderId: S, stockCompId: cid, allocateQty: c.take }));
      if (c.arrive) await ok('arrive', act(O, 'receive-component', { itemId: `${O}_1`, compId: en().id, qty: c.arrive }));
      if (c.finish) await act(O, 'finish-production', { reason: 'r' });
      is('owed before the cancels', (await look()).owed, 228);
      for (const x of c.order) await ok(`cancel ${x}`, act(x === 'S' ? S : O, 'reject-order', { reason: 'r' }));
      const n = await look(), owed = 114 * c.arrive; is('owed after both cancels', n.owed, owed); is('paid money', r2(n.on + n.wallet), c.paid); is('paid on what is owed', n.on, Math.min(c.paid, owed));
    }
    if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
  }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
