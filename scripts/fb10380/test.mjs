// FB10380 (t149): cancelling an order keeps what is owed for a delivered unit of a part that has no PO number. Made-up data only.
// node test.mjs <app tree with node_modules> [port]. Signs in as a made-up user; cloud stores and mail off.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5496), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const CURRENT = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', orders = [], pays = [], SUPS = [{ id: 's1', name: 'Alpha' }];
// one order, one part of 2 units at 100 + 14% = 228
const add = (id, over, paid = 0) => {
    const c = { id: id + '_p', description: 'thing ' + id, quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', componentNumber: 'C-' + id, statusUpdatedAt: T, status: 'ORDERED', ...over };
    if (paid) pays.push({ id: 'sp_' + id, supplierId: 's1', supplierName: 'Alpha', amount: paid, date: T, unallocatedAdvance: 0, allocations: [{ orderId: id, orderNumber: 'INT-' + id, componentId: c.id, amount: paid }] });
    orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [], logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], status: 'WAITING_SUPPLIERS',
        items: [{ id: id + '_l', orderNumber: id, description: 'line', quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', logs: [], isAccepted: true, components: [c] }] });
};
add('a', { receivedQty: 1 });
add('b1', { receivedQty: 1, poNumber: null }); add('b2', { receivedQty: 1, poNumber: '' }); add('b3', { receivedQty: 1, poNumber: 0 });
add('c0', {}); add('c2', { receivedQty: 2 }); add('cs', { status: 'RECEIVED' });
add('d', { receivedQty: 1 }, 228);
add('e1', { receivedQty: 1 }); add('e2', { receivedQty: 1, poNumber: 'PO-1' });
add('f', { receivedQty: 1 });
add('g', { receivedQty: 1 }, 114);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb10380-')), file = path.join(dir, 'db.json');
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: CURRENT, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], suppliers: SUPS, customers: [{ id: 'c1', name: 'Customer One' }], supplierPayments: pays,
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, bad = 0;
srv.stdout.on('data', d => { out = (out + d).slice(-2000); }); srv.stderr.on('data', d => { out = (out + d).slice(-2000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); await r.clone().text(); return { code: r.status, body: await r.json().catch(() => ({})) }; };
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const order = (id) => read().orders.find(o => o.id === id);
const partOf = (id) => order(id)?.items[0].components[0];
const owed = async (id) => {
    const db = read(), o = db.orders.filter(x => x.id === id);
    const ledger = (await call('GET', '/api/v1/supplier-ledger/all')).body.components.filter(x => x.orderId === id).reduce((t, x) => t + x.totalCost, 0);
    const ap = computePayables({ orders: o, supplierPayments: db.supplierPayments.filter(p => p.id === 'sp_' + id), suppliers: SUPS }).byOrderSupplier.reduce((t, r) => t + r.committed, 0);
    return [Math.round(ledger * 100) / 100, Math.round(ap * 100) / 100];
};
const act = (id, action) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'r' } });
const check = (name, got, want) => { const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got) + ' want ' + J(want)}`); };
const cancel = async (id, want) => { check(id + ' cancel accepted', (await act(id, 'reject-order')).code, 200); check(id + ' owed [ledger, AP]', await owed(id), [want, want]); };
try {
    for (let i = 0; i < 150 && !cookie && srv.exitCode === null; i++) { await new Promise(k => setTimeout(k, 200)); try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {} }
    if (!cookie) throw new Error('server did not start\n' + out);
    console.log('-- A: 1 of 2 units delivered, no PO number'); await cancel('a', 114);
    console.log('-- B: PO number null, empty, 0'); for (const id of ['b1', 'b2', 'b3']) await cancel(id, 114);
    console.log('-- C: nothing, everything, delivered by status'); await cancel('c0', 0); await cancel('c2', 228); await cancel('cs', 228);
    console.log('-- D: paid in full'); await cancel('d', 114);
    check('d supplier wallet', read().supplierPayments.find(p => p.id === 'sp_d').unallocatedAdvance, 114);
    console.log('-- E: same figures with and without a PO number, also cancel, reopen, cancel');
    for (const id of ['e1', 'e2']) { await cancel(id, 114); check(id + ' reopen accepted', (await act(id, 'rollback-to-logged')).code, 200); check(id + ' owed after reopen', await owed(id), [114, 114]); }
    console.log('-- F: a sent keptNoPo is not stored');
    const o = order('f'); o.items[0].components[0].keptNoPo = true; await call('PUT', '/api/v1/orders/f', o);
    check('f stored keptNoPo after a save', partOf('f').keptNoPo ?? null, null); await cancel('f', 114); check('f mark written by the cancel', partOf('f').keptNoPo, true);
    console.log('-- G: a cancelled order with a paid delivered part cannot be deleted'); await cancel('g', 114);
    check('g delete refused', (await act('g', 'hard-delete-order')).code, 400); check('g still there, still owed', await owed('g'), [114, 114]);
} catch (e) { bad++; console.log('ERROR ' + e.message); } finally { srv.kill('SIGTERM'); }
console.log(bad ? bad + ' FAILED' : 'ALL OK'); process.exit(bad ? 1 : 0);
