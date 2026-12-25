// FB10401 (t178, money): two supplier parts that carry the same part id read the money paid on that id once. Made-up data only.
// node test.mjs <app tree with node_modules> [port]. Signs in as a made-up user; cloud stores and mail off.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5498), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const { computePayables, supplierAllocViewAP } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const CURRENT = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', orders = [], pays = [], suppliers = [];
const r2 = (x) => Math.round(x * 100) / 100;
// each section has its own suppliers, so its figures stand alone. One part = 2 units at 100 + 14% = 228
const sup = (id) => { if (!suppliers.some(s => s.id === id)) suppliers.push({ id, name: 'Supplier ' + id }); return id; };
const part = (id, s, over) => ({ id, description: 'thing ' + id, quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', supplierId: sup(s), supplierName: 'Supplier ' + s, componentNumber: 'C-' + id, poNumber: 'PO-' + s, procurementStartedAt: T, statusUpdatedAt: T, status: 'ORDERED', ...over });
const order = (id, comps, over) => orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, currency: 'L.E.', conversionRate: 1, payments: [], logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], status: 'WAITING_SUPPLIERS',
    items: comps.map((c, i) => ({ id: id + '_l' + i, orderNumber: String(id), description: 'line ' + i, quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', logs: [], isAccepted: true, components: [c] })), ...over });
const pay = (id, s, amount, allocations, date = T) => pays.push({ id, supplierId: s, supplierName: 'Supplier ' + s, amount, date, unallocatedAdvance: r2(amount - allocations.reduce((t, a) => t + Number(a[2]), 0)), allocations: allocations.map(([orderId, componentId, amt]) => ({ orderId, orderNumber: 'INT-' + orderId, componentId, amount: amt })) });
order('a', [part('pa', 'sa'), part('pa', 'sa')]); pay('sp_a', 'sa', 114, [['a', 'pa', 114]]);
order('b1', [part('pb', 'sb')]); order('b2', [part('pb', 'sb')]); pay('sp_b', 'sb', 114, [['b2', 'pb', 114]]);
order('c1', [part('pc', 'sc1')]); order('c2', [part('pc', 'sc2')]); pay('sp_c', 'sc2', 300, [['c2', 'pc', 300]]);
// D: the first part is a stock part, 1 of its 2 units went to order d2 out of received stock; its twin sits on order d3
order('d1', [part('pd', 'sd', { quantity: 1, allocatedQty: 1, status: 'STOCKED', receivedQty: 2 })], { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-d1' });
order('d2', [part('pde', 'sd', { quantity: 1, source: 'STOCK', status: 'RESERVED', poNumber: undefined, allocatedFromStockOrderId: 'd1', allocatedFromStockCompId: 'pd' })]);
order('d3', [part('pd', 'sd')]); pay('sp_d', 'sd', 456, [['d1', 'pd', 228], ['d3', 'pd', 228]]);
// E: the same shape, one unit still in transit on order e2 (a supplier PO row of its own)
order('e1', [part('pe', 'se', { quantity: 1, allocatedQty: 1 })], { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-e1' });
order('e2', [part('pee', 'se', { quantity: 1, allocatedFromStockOrderId: 'e1', allocatedFromStockCompId: 'pe' })]);
order('e3', [part('pe', 'se')]); pay('sp_e', 'se', 342, [['e1', 'pe', 228], ['e3', 'pe', 114]]);
order('k1', [part('pk', 'sk', { quantity: 1, allocatedQty: 1 })], { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-k1' });
order('k2', [part('pke', 'sk', { quantity: 1, allocatedFromStockOrderId: 'k1', allocatedFromStockCompId: 'pk' })]);
order('k3', [part('pk', 'sk')]); pay('sp_k', 'sk', 342, [['k1', 'pk', 114], ['k3', 'pk', 228]]);
order('f1', [part('pf', 'sf')]); order('f2', [part('pf', 'sf')]); pay('sp_f', 'sf', 500, []);
order('g1', [part('pg', 'sg')]); order('g2', [part('pg', 'sg')]); pay('sp_g', 'sg', 114, [['g2', 'pg', '114']]); // the amount stored as text
order(71, [part('ph', 'sh')]); order(72, [part('ph', 'sh')]); pay('sp_h', 'sh', 114, [['72', 'ph', 114]]); // the order id stored as a number on the order, as text on the payment
order('i', [part('pi1', 'si'), part('pi2', 'si')]); pay('sp_i', 'si', 300, [['i', 'pi1', 100], ['i', 'pi2', 200]]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb10401-')), file = path.join(dir, 'db.json');
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: CURRENT, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], suppliers, customers: [{ id: 'c1', name: 'Customer One' }], supplierPayments: pays,
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management', 'finance'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, bad = 0, n = 0;
srv.stdout.on('data', d => { out = (out + d).slice(-2000); }); srv.stderr.on('data', d => { out = (out + d).slice(-2000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); return { code: r.status, body: await r.json().catch(() => ({})) }; };
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got) + ' want ' + J(want)}`); };
const ap = async (s) => { const r = (await call('GET', '/api/v1/ap')).body, x = r.bySupplier.find(e => e.supplierId === s) || {}; return [x.committed, x.paid, x.payable]; };
const apOrders = async (s) => (await call('GET', '/api/v1/ap')).body.byOrderSupplier.filter(e => e.supplierId === s).map(e => [String(e.orderId), e.paid]);
const excess = async (s) => (await call('GET', '/api/v1/ap')).body.stockPoExcess.bySupplier[s] || 0;
const ledger = async (s) => (await call('GET', '/api/v1/supplier-ledger/' + s)).body.components.map(c => [String(c.orderId), r2(c.allocatedPayments), r2(c.unallocatedBalance)]).sort();
const statement = async (s) => { const b = (await call('GET', `/api/v1/finance/statement?kind=supplier&id=${s}&from=2026-01-01&to=2026-12-31`)).body; return [b.closingBalance, b.undated]; };
const allocate = (sp, body) => call('POST', `/api/v1/supplierPayments/${sp}/allocate`, body);
const free = (sp) => read().supplierPayments.find(p => p.id === sp).unallocatedAdvance;
try {
    for (let i = 0; i < 600 && !cookie && srv.exitCode === null; i++) { await new Promise(k => setTimeout(k, 200)); try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {} }
    if (!cookie) throw new Error('server did not start\n' + out);
    console.log('-- A: two parts with one id on one order, 114 paid of 456');
    check('A payables [owed, paid, open]', await ap('sa'), [456, 114, 342]); check('A supplier ledger [order, paid, open] per part', await ledger('sa'), [['a', 0, 228], ['a', 114, 114]]);
    check('A supplier statement [closing, undated]', await statement('sa'), [342, 0]);
    console.log('-- B: on two orders, 114 paid on the second');
    check('B payables', await ap('sb'), [456, 114, 342]); check('B payables per order', await apOrders('sb'), [['b1', 0], ['b2', 114]]); check('B ledger', await ledger('sb'), [['b1', 0, 228], ['b2', 114, 114]]);
    console.log('-- C: bought from two suppliers, the second one overpaid (300 on 228)');
    check('C first supplier still owed in full', await ap('sc1'), [228, 0, 228]); check('C second supplier', await ap('sc2'), [228, 228, 0]);
    check('C ledger of both together', await ledger('sc1,sc2'), [['c1', 0, 228], ['c2', 300, 0]]); check('C ledger of the first', await ledger('sc1'), [['c1', 0, 228]]);
    console.log('-- D: one of the two is a stock part with a unit allocated away, both paid in full (456 of 456)');
    check('D payables', await ap('sd'), [456, 456, 0]); check('D nothing goes to the supplier wallet', await excess('sd'), 0); check('D ledger', await ledger('sd'), [['d1', 228, 0], ['d3', 228, 0]]);
    let r = await call('POST', '/api/v1/supplierPayments', { supplierId: 'sd', amount: 50, orderId: 'd3', date: '2026-02-01' });
    check('D a further payment is an advance', [r.code, r.body.allocations, r.body.unallocatedAdvance], [200, [], 50]); check('D payables unchanged', await ap('sd'), [456, 456, 0]); check('D wallet excess still 0', await excess('sd'), 0);
    console.log('-- E: the stock part paid in full, one unit moved in transit, its twin half paid (342 of 456)');
    check('E payables', await ap('se'), [456, 342, 114]); check('E wallet excess', await excess('se'), 0);
    check('E the stock PO covers its moved unit', await apOrders('se'), [['e1', 114], ['e2', 114], ['e3', 114]]);
    check('E the twin keeps its own money when the moved unit is unpaid', await apOrders('sk'), [['k1', 114], ['k2', 0], ['k3', 228]]);
    r = await call('POST', '/api/v1/supplierPayments', { supplierId: 'se', amount: 200, poNumber: 'PO-se', date: '2026-02-01' });
    check('E paying the rest: 114 used, 86 advance', [r.code, r.body.allocations.reduce((t, a) => t + a.amount, 0), r.body.unallocatedAdvance], [200, 114, 86]); check('E settled', await ap('se'), [456, 456, 0]); check('E wallet excess after', await excess('se'), 0);
    console.log('-- F: an advance of 500 is allocated to the second part by order and part id, then to the rest');
    r = await allocate('sp_f', { orderId: 'f2', componentId: 'pf', amount: 114 }); check('F accepted', r.code, 200); check('F lands on the second order', await apOrders('sf'), [['f1', 0], ['f2', 114]]);
    r = await allocate('sp_f', { orderId: 'f2' }); check('F rest of the second order', [r.code, free('sp_f')], [200, 272]); check('F first still open', await ledger('sf'), [['f1', 0, 228], ['f2', 228, 0]]);
    check('F second order is full', (await allocate('sp_f', { orderId: 'f2' })).code, 400);
    r = await allocate('sp_f', { componentId: 'pf' }); check('F the first can be paid too', [r.code, free('sp_f')], [200, 44]); check('F settled', await ap('sf'), [456, 456, 0]);
    check('F nothing left to cover', (await allocate('sp_f', { componentId: 'pf' })).code, 400); check('F stored allocations hold no extra field', [...new Set(read().supplierPayments.find(p => p.id === 'sp_f').allocations.flatMap(Object.keys))].sort(), ['amount', 'componentId', 'date', 'itemDescription', 'orderId', 'orderNumber']);
    console.log('-- G: a stored amount that is text ("114") counts on the order it names');
    check('G payables per order', await apOrders('sg'), [['g1', 0], ['g2', 114]]); check('G ledger', await ledger('sg'), [['g1', 0, 228], ['g2', 114, 114]]);
    console.log('-- H: the order id is a number on the order and text on the payment');
    check('H payables per order', await apOrders('sh'), [['71', 0], ['72', 114]]); check('H ledger', await ledger('sh'), [['71', 0, 228], ['72', 114, 114]]);
    console.log('-- I: different part ids read as before');
    check('I payables', await ap('si'), [456, 300, 156]); check('I ledger', await ledger('si'), [['i', 100, 128], ['i', 200, 28]]); check('I statement', await statement('si'), [156, 0]);
    console.log('-- J: the Finance screen reads the same figures (its own calculation on the stored data)');
    const db = read(), srvAp = (await call('GET', '/api/v1/ap')).body; check('J total', computePayables(db).total, srvAp.total);
    const v = supplierAllocViewAP(db.orders, db.supplierPayments), share = (o, i) => { const m = v.paidByPaymentOf(db.orders.find(x => String(x.id) === o).items[i].components[0]); return m && [...m]; };
    check('J payment split per part', [share('a', 0), share('a', 1), share('b2', 0), share('i', 0)], [[['sp_a', 114]], [], [['sp_b', 114]], null]);
} catch (e) { bad++; console.log('ERROR ' + e.message); } finally { srv.kill('SIGTERM'); }
console.log(bad ? `${bad} of ${n} FAILED` : `ALL OK (${n} checks)`); process.exit(bad ? 1 : 0);
