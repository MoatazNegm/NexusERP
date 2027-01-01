// node orders.mjs <tree> <port>: FB13120 part 2 (t228, money). One stock PO, two orders that took units, every order of the three cancels, repeated and at the same moment; a bystander keeps its figures.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), T = '2026-01-02T00:00:00.000Z';
// stock PO of 8 at 57 a unit: O takes 3, Q takes 2, 3 stay; steps S = stock order cancelled, O = O gives its part up, Q = Q cancelled
const cases = [], perms = ['SOQ', 'SQO', 'OSQ', 'QSO', 'OQS', 'QOS'];
for (const sg of [0, 1]) for (const og of [0, 1, 3]) for (const qg of [0, 2]) {
  for (const perm of perms) for (const mode of ['once', 'twice']) cases.push({ sg, og, qg, perm, mode, end: 'cancel' });
  for (const perm of ['SOQ', 'SQO']) for (const end of ['remove', 'rollback', 'delete']) cases.push({ sg, og, qg, perm, mode: 'once', end });
  cases.push({ sg, og, qg, perm: 'S', mode: 'same moment', end: 'cancel' }, { sg, og, qg, perm: '', mode: 'same moment, stock order too', end: 'cancel' });
  cases.push({ sg, og, qg, perm: 'SOQ', mode: 'arrives after the stock order is cancelled', end: 'cancel' });
}
{ const [k, n] = (process.env.CH || '0/1').split('/').map(Number), keep = cases.filter((_, i) => i % n === k); cases.splice(0, cases.length, ...keep); }
cases.unshift({ by: true, sg: 1, og: 1, qg: 0, perm: '', mode: 'bystander' });
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 20, unit: 'pcs', unitCost: 0, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...m });
const line = (id, k, components) => ({ id: `${id}_${k}`, orderNumber: `INT-${id}-${k}`, description: 'thing ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, items, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }], items, ...more });
const customer = (id, i) => seed(id, [line(id, 1, []), line(id, 2, [part({ id: `k${id}`, description: 'pin' + id, componentNumber: 'N-pin' + id, quantity: 1 })])]);
const orders = cases.flatMap((c, i) => [seed(`S${i}`, [line(`S${i}`, 1, [part({ id: `a${i}`, description: `bolt${i}`, componentNumber: `N-${i}`, quantity: 8 })])], { customerName: 'Internal Stock', isStockOrder: true }), customer(`O${i}`, i), customer(`Q${i}`, i)]);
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
  let by0;
  const byNow = async () => J([(await call('GET', '/api/v1/ap')).json.bySupplier.find((r) => r.supplierId === 's0A')?.committed, ['S0', 'O0', 'Q0'].map((id) => order(id).items), ]);
  for (const [i, c] of cases.entries()) {
    const S = `S${i}`, O = `O${i}`, Q = `Q${i}`, cid = `a${i}`, bad = [];
    const sp = () => order(S).items[0].components[0], en = (id) => (order(id)?.items.find((l) => l.id === `${id}_1`)?.components || []).find((x) => x.allocatedFromStockOrderId);
    const owed = async () => r2((await call('GET', '/api/v1/ap')).json.bySupplier.find((r) => r.supplierId === `s${i}A`)?.committed || 0);
    const ok = (n, a) => { if (a.status > 201) bad.push(`${n} ${a.status} ${String(a.json?.error || a.t).slice(0, 120)}`); };
    const arrive = async () => { for (const [id, n] of [[O, c.og], [Q, c.qg]]) if (n) ok('arrive', await act(id, 'receive-component', { itemId: `${id}_1`, compId: en(id).id, qty: n })); };
    ok('award', await act(S, 'award-tender-batch', { components: [{ id: cid, unitCost: 50, taxPercent: 14 }], supplierId: `s${i}A`, supplierName: `Sup${i}A` }));
    ok('issue', await act(S, 'issue-po-batch', { components: [cid], poNumber: `PO-${i}` }));
    if (c.sg) ok('srecv', await act(S, 'receive-component', { itemId: `${S}_1`, compId: cid, qty: c.sg }));
    for (const [id, n] of [[O, 3], [Q, 2]]) ok('take', await act(id, 'allocate-stock-component', { itemId: `${id}_1`, stockOrderId: S, stockCompId: cid, allocateQty: n }));
    const late = c.mode.startsWith('arrives'); if (!late) await arrive();
    if (c.by) { by0 = await byNow(); continue; }
    const cancel = (id) => act(id, 'reject-order', { reason: 'r' });
    const doO = () => c.end === 'cancel' ? cancel(O) : c.end === 'remove' ? act(O, 'remove-component', { itemId: `${O}_1`, compId: en(O).id }) : c.end === 'rollback' ? act(O, 'rollback-to-logged', { reason: 'r' }) : act(O, 'hard-delete-order', {});
    const gone = new Set(), tr = [`start ${await owed()}`];
    const check = async (at) => {
      const z = await owed(), live = (id, q, g) => gone.has(id) ? g : q, want = 57 * (gone.has('S') ? c.sg + live('O', 3, c.og) + live('Q', 2, c.qg) : 8), p = sp();
      tr.push(`${at} ${z} [S ${p?.status} q${p?.quantity} a${p?.allocatedQty}]`); if (z !== want) bad.push(`after ${at}: owed ${z}, expected ${want}`);
      const ho = (gone.has('O') ? 0 : 3) + (gone.has('Q') ? 0 : 2); if (gone.has('S') && c.sg && c.perm.startsWith('S') && p?.allocatedQty !== undefined && p.allocatedQty !== ho) bad.push(`after ${at}: kept stock part says ${p.allocatedQty} taken, other orders hold ${ho}`);
    };
    for (const s of c.perm) {
      const run = { S: () => cancel(S), O: doO, Q: () => cancel(Q) }[s];
      ok(s, await run()); if (c.mode === 'twice') await run(); gone.add(s); await check(s); if (s === 'S' && late) { await arrive(); await check('arrival'); }
    }
    if (c.mode.startsWith('same')) { const all = [() => cancel(O), () => cancel(Q), () => cancel(O), () => cancel(Q), ...(c.perm ? [] : [() => cancel(S), () => cancel(S)])]; await Promise.all(all.map((f) => f())); ['S', 'O', 'Q'].forEach((x) => gone.add(x)); await check('all'); }
    if (bad.length) console.log(`FAIL stock got ${c.sg}, O got ${c.og}, Q got ${c.qg}, ${c.perm} ${c.mode} ${c.end}: ${bad.join('; ')} | ${tr.join(' > ')}`); else pass++;
  }
  if (by0 === await byNow()) pass++; else console.log('FAIL bystander: its figures changed');
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
