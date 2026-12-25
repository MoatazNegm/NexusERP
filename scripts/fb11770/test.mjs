// FB11770: a hard delete is refused while the order holds something a supplier is owed (or was paid) for delivered units.
// Made-up data only; signs in as a made-up user; cloud stores and mail off.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process';
const app = path.resolve(process.argv[2] || '.'), PORT = Number(process.argv[3] || 5497), B = `http://127.0.0.1:${PORT}/api/v1`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'fb11770-')), dbp = path.join(work, 'db.json');
const sha = (p) => crypto.createHash('sha256').update(p).digest('hex');
const part = (m) => ({ description: 'made rod', quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'RECEIVED', receivedQty: 2, supplierId: 's1', supplierName: 'Made Supplier', ...m });
const order = (id, comps, aside, m) => ({ id, internalOrderNumber: id, customerName: 'Made Customer', status: 'WAITING_SUPPLIERS', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', logs: [], payments: [],
  items: [{ id: 'i-' + id, description: 'item', quantity: 1, unit: 'pcs', pricePerUnit: 500, taxPercent: 14, components: comps }], ...(aside ? { keptSupplierPos: aside } : {}), ...m });
const kept = (m) => part({ keptOnPoRevert: true, ...m });
const pay = (id, orderId, componentId) => ({ id, supplierId: 's1', amount: 228, date: '2026-01-02', unallocatedAdvance: 0, allocations: [{ orderId, componentId, amount: 228 }] });
// section, order, expected delete status
const CASES = [
  ['A', order('A1', [part({ id: 'a1', poNumber: 'PO-A1' })]), 400],
  ['B', order('B1', [part({ id: 'b1' })]), 400],
  ['C', order('C1', [part({ id: 'c1' })]), 400],
  ['D', order('D1', [], [kept({ id: 'd1', poNumber: 'PO-D1' })]), 400],
  ['D', order('D2', [], [kept({ id: 'd2', poNumber: 'PO-D2' })]), 400],
  ['E', order('E1', [], [kept({ id: 'e1', keptNoPo: true })]), 400],
  ['F', order('F1', [part({ id: 'f1', poNumber: 'PO-F1', status: 'ORDERED', receivedQty: 0 })]), 200],
  ['F', order('F2', [part({ id: 'f2', source: 'STOCK', status: 'RESERVED', receivedQty: 0 })]), 200],
  ['F', order('F3', [{ id: 'f3', description: 'made work', quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'RECEIVED', receivedQty: 2, noRfpNeeded: true }]), 200],
  ['F', order('F4', []), 200],
];
fs.writeFileSync(dbp, JSON.stringify({ users: [{ id: 'u1', username: 'boss', name: 'Boss', password: sha('made-pass-1'), roles: ['admin'], groupIds: [] }, { id: 'u2', username: 'clerk', name: 'Clerk', password: sha('made-pass-2'), roles: ['procurement'], groupIds: [] }],
  userGroups: [], customers: [], inventory: [], notifications: [], suppliers: [{ id: 's1', name: 'Made Supplier' }], settings: [{ id: 'system_settings' }],
  orders: CASES.map(c => c[1]), supplierPayments: [pay('p-c', 'C1', 'c1'), pay('p-d', 'D2', 'd2')] }));
const srv = spawn('node', ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: work, TMPDIR: work, DB_PATH: dbp, PORT: String(PORT), TURSO_ENABLED: '0' }, stdio: ['ignore', fs.openSync(path.join(work, 'srv.log'), 'w'), fs.openSync(path.join(work, 'srv.err'), 'w')] });
let bad = 0;
const check = (name, ok, got) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(got)); };
try {
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const signIn = async (u, p) => { const l = await fetch(B + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
    return { 'content-type': 'application/json', cookie: (l.headers.get('set-cookie') || '').split(';')[0], 'x-user': u }; };
  const H = await signIn('boss', 'made-pass-1');
  const del = async (id, h = H) => { const r = await fetch(`${B}/orders/${id}/dispatch-action`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'hard-delete-order', payload: { reason: 'made-up' } }) }); return { status: r.status, body: await r.text() }; };
  const owed = async () => (await (await fetch(B + '/ap', { headers: H })).json()).total;
  const no = await del('F4', await signIn('clerk', 'made-pass-2'));
  check('G a user who is not an admin cannot hard delete', no.status === 403 || no.status === 401, no.status);
  for (const [sec, o, want] of CASES) {
    const before = await owed(), r = await del(o.id), after = await owed();
    // F1: an order that was never delivered takes its own commitment (228) with it
    const drop = o.id === 'F1' ? 228 : 0;
    check(`${sec} ${o.id}: delete answers ${want}, owed ${drop ? 'lower by ' + drop : 'unchanged'}`, r.status === want && before - after === drop, { status: r.status, before, after });
  }
  const db = JSON.parse(fs.readFileSync(dbp, 'utf8'));
  check('C and D: payments stay on their parts', db.supplierPayments.every(p => p.unallocatedAdvance === 0 && p.allocations.length === 1), db.supplierPayments);
} finally { srv.kill('SIGTERM'); }
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exitCode = bad ? 1 : 0;
