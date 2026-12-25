// FB11690-FB11694: node live.mjs <app tree with its npm packages> [port] [out.json] [case name filter]. Starts the app's own server.js on small made-up data (cloud stores and mail off), sends
// each case through the order save, the line edit and the order save with an ordinary order as the source, then (when it was accepted) a second save that lowers the price again.
// Prints what was answered, what the suppliers are owed before and after, and what is stored. Exit code 1 when an expectation fails.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5455), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z', J = JSON.stringify, copy = (v) => JSON.parse(J(v));
const sup = { supplierId: 's1', supplierName: 'Alpha' };
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 4, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', ...sup, ...m });
const E = (m) => part({ poNumber: 'PO-E', allocatedFromStockOrderId: 'SO', allocatedFromStockOrderRef: 'REF-SO', allocatedFromStockCompId: 'a', allocatedFromStockItemId: 'SO_1', ...m });
const E2 = (m) => E({ description: 'nut', componentNumber: 'N-nut', unitCost: 10, allocatedFromStockCompId: 'b', ...m });
const twin = (m) => E({ unitCost: 10, ...m });
const B = (m) => part({ description: 'ring', componentNumber: 'N-ring', poNumber: 'PO-B', unitCost: 50, ...m });
const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const bare = (c, m) => { const p = { ...c, ...m }; LINK.forEach(f => delete p[f]); return p; };
const fresh = (m) => ({ description: 'pin', quantity: 1, unit: 'pcs', unitCost: 5, taxPercent: 14, source: 'PROCUREMENT', status: 'NEW', ...m });
const REFUSED = 400, OK = 200;
const OUT = { source: 'OUTSOURCING' };
const cheap = (e, m) => bare(e, { unitCost: 10, ...m });
const drop = (p, ...f) => { f.forEach(k => delete p[k]); return p; };
const nut = (m) => part({ description: 'other', componentNumber: 'N-other', unitCost: 10, ...m });
// name: [stored parts, sent parts from the stored ones, wanted answer]; no wanted answer: compare only
const CASES = {
    'A sent as OUTSOURCING, cheaper': [[E()], ([e]) => [cheap(e, OUT)], REFUSED],
    'A sent as OUTSOURCING, lower tax': [[E()], ([e]) => [bare(e, { ...OUT, taxPercent: 0 })], REFUSED],
    'A sent as OUTSOURCING, cheaper, no PO number': [[E()], ([e]) => [drop(cheap(e, OUT), 'poNumber')], REFUSED],
    'A sent as OUTSOURCING, cheaper, other supplier': [[E()], ([e]) => [cheap(e, { ...OUT, supplierId: 's2', supplierName: 'Beta' })], REFUSED],
    'A sent as WAREHOUSE, cheaper': [[E()], ([e]) => [cheap(e, { source: 'WAREHOUSE' })], REFUSED],
    'A sent without a source, cheaper': [[E()], ([e]) => [drop(cheap(e), 'source')], REFUSED],
    'A sent as CANCELLED, cheaper': [[E()], ([e]) => [cheap(e, { status: 'CANCELLED' })], REFUSED],
    'A sent as NEW, cheaper': [[E()], ([e]) => [cheap(e, { status: 'NEW' })], REFUSED],
    'A sent without a status, cheaper': [[E()], ([e]) => [drop(cheap(e), 'status')], REFUSED],
    'A received, sent as OUTSOURCING, cheaper': [[E({ status: 'RECEIVED', receivedQty: 4 })], ([e]) => [cheap(e, OUT)], REFUSED],
    'B other cheaper part, ORDERED': [[E()], () => [nut()], REFUSED],
    'B other cheaper part, RECEIVED': [[E()], () => [nut({ status: 'RECEIVED' })], REFUSED],
    'B other cheaper part, OUTSOURCING': [[E()], () => [nut(OUT)], REFUSED],
    'B other cheaper part, no status': [[E()], () => [drop(nut(), 'status')], REFUSED],
    'B other cheaper part, NEW': [[E()], () => [nut({ status: 'NEW' })], OK],
    'B other cheaper part, stored part without a PO number': [[drop(E(), 'poNumber')], () => [nut({ status: 'NEW' })], OK],
    'C sent as OUTSOURCING, same price': [[E()], ([e]) => [bare(e, OUT)], undefined],
    'C sent as CANCELLED, higher price': [[E()], ([e]) => [bare(e, { unitCost: 120, status: 'CANCELLED' })], undefined],
    'C link missing, same price': [[E()], ([e]) => [bare(e)], OK],
    'C link missing, higher price': [[E()], ([e]) => [bare(e, { unitCost: 120 })], OK],
    'D unchanged': [[E(), E2(), B()], (l) => l, OK],
    'D unchanged beside a cheaper cancelled twin': [[E(), twin({ status: 'CANCELLED' })], (l) => l, OK],
    'D links missing beside a cheaper cancelled twin, other order': [[E(), twin({ status: 'CANCELLED' })], ([e, f]) => [bare(f), bare(e)], OK],
    'D dear part removed, cheaper one kept': [[E(), E2()], ([, f]) => [bare(f)], OK],
    'D removed': [[E()], () => [], OK],
    'D kept beside a new cheaper part': [[E()], ([e]) => [fresh({ description: 'bolt', componentNumber: 'N-bolt' }), bare(e)], OK],
    'D not owed (NEW), sent as OUTSOURCING, cheaper': [[E({ status: 'NEW' })], ([e]) => [cheap(e, OUT)], OK],
    'E dear one becomes the cheaper one, OUTSOURCING': [[E(), E2()], ([e, f]) => [cheap(e, OUT), f], REFUSED],
    'E replaced beside a bought part': [[E(), B()], ([e, b]) => [b, cheap(e, OUT)], REFUSED],
    'E replaced beside a cheaper cancelled twin': [[E(), twin({ status: 'CANCELLED' })], ([e]) => [cheap(e, OUT)], REFUSED],
    'E with an id, sent as OUTSOURCING, cheaper (compare)': [[E({ id: 'p1' })], ([e]) => [cheap(e, OUT)], undefined],
};
// save: order save; line: line edit; plain: order save, the source is an ordinary order that takes no units back (as in the validator's report)
const ROUTES = ['save', 'line', 'plain'];
const only = process.argv[5], names = Object.keys(CASES).filter(n => !only || n.includes(only)), orders = [];
const seed = (id, parts, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [],
    logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }],
    items: [{ id: `${id}_1`, orderNumber: `INT-${id}-1`, description: 'thing', quantity: 2, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components: parts }], ...more });
names.forEach((n, i) => ROUTES.forEach(r => {
    const so = `S${i}${r}`, id = `O${i}${r}`, parts = copy(CASES[n][0]).map(c => (c.allocatedFromStockOrderId ? { ...c, allocatedFromStockOrderId: so, allocatedFromStockItemId: `${so}_1`, allocatedFromStockOrderRef: `REF-${so}` } : c));
    const held = (k) => parts.filter(c => c.allocatedFromStockCompId === k).reduce((t, c) => t + c.quantity, 0);
    orders.push(seed(so, ['a', 'b'].map(k => part({ id: k, description: k === 'a' ? 'bolt' : 'nut', componentNumber: k === 'a' ? 'N-bolt' : 'N-nut', unitCost: k === 'a' ? 100 : 10, quantity: 20 - held(k), poNumber: 'PO-E', ...(r === 'plain' ? {} : { originalQuantity: 20, allocatedQty: held(k) }) })), r === 'plain' ? {} : { customerName: 'Internal Stock', isStockOrder: true }));
    orders.push(seed(id, parts));
}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb11690-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }, { id: 's2', name: 'Beta', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, failed = 0; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); const t = await r.text(); let json; try { json = JSON.parse(t); } catch {} return { status: r.status, json, t }; };
const owed = async () => Math.round((await call('GET', '/api/v1/ap')).json.total * 100) / 100;
const comps = (id) => read().orders.find(o => o.id === id).items[0].components;
const show = (l) => l.map(c => `${c.description} ${c.quantity}x${c.unitCost} ${c.status ?? '-'}${c.allocatedFromStockOrderId ? ' link ' + c.allocatedFromStockCompId : ''}`).join(' | ');
const result = {};
try {
    for (let i = 0; i < 80 && !cookie; i++) {
        await new Promise(k => setTimeout(k, 400));
        try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {}
        if (srv.exitCode !== null) break;
    }
    if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
    const send = (r, id, parts) => { const o = read().orders.find(x => x.id === id); return r !== 'line' ? call('PUT', `/api/v1/orders/${id}`, { ...o, items: [{ ...o.items[0], components: parts }] }) : call('PUT', `/api/v1/orders/${id}/items/${id}_1`, { components: parts, recordRev: o.recordRev }); };
    for (const [i, n] of names.entries()) for (const r of ROUTES) {
        const id = `O${i}${r}`, want = CASES[n][2], before = await owed(), was = J(comps(id));
        const a = await send(r, id, CASES[n][1](copy(comps(id)))), after = await owed(), stored = show(comps(id));
        let second = '';
        if (a.status === 200 && comps(id).some(c => c.unitCost >= 100 && c.status !== 'NEW')) { // the price lowered in a second save, sent as stored
            const b = await send(r, id, comps(id).map(c => (c.unitCost >= 100 ? { ...c, unitCost: 10 } : c)));
            second = `then cheaper: ${b.status} ${Math.round((await owed() - after) * 100) / 100}`;
        }
        const wrong = (want && a.status !== want) || (want === REFUSED && (after !== before || J(comps(id)) !== was)) || (want === OK && second && !second.includes(': 400') && !/not owed|bought part/.test(n));
        if (wrong) failed++;
        result[`${n} [${r}]`] = [a.status, Math.round((after - before) * 100) / 100, stored, second];
        console.log(`${wrong ? 'FAIL' : 'ok  '} ${n} [${r}]: ${a.status}, owed ${Math.round((after - before) * 100) / 100}; ${stored}; ${second}${a.status === 200 ? '' : ' ' + String(a.json?.error || a.t).slice(0, 70)}`);
    }
    const errors = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (errors.length) { failed++; console.log('server errors:', errors[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); }
if (process.argv[4]) fs.writeFileSync(process.argv[4], J(result, null, 1));
console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
