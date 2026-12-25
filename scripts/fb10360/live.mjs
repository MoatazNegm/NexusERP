// FB10360-FB10364: node live.mjs <app tree with its npm packages> [port] [out.json] [case name filter]. Starts the app's own server.js on small made-up data (cloud stores and mail off), sends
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
// name: [stored parts, sent parts from the stored ones, wanted answer of the save, of the line edit]; no wanted answer: compare only
const CASES = {
    'link missing, cheaper': [[E()], ([e]) => [bare(e, { unitCost: 10 })], REFUSED],
    'link null, cheaper': [[E()], ([e]) => [{ ...e, unitCost: 10, allocatedFromStockOrderId: null }], REFUSED],
    'link empty, cheaper': [[E()], ([e]) => [{ ...e, unitCost: 10, allocatedFromStockOrderId: '' }], REFUSED],
    'link false, cheaper': [[E()], ([e]) => [{ ...e, unitCost: 10, allocatedFromStockOrderId: false }], REFUSED],
    'only the order key missing, cheaper': [[E()], ([e]) => { const p = { ...e, unitCost: 10 }; delete p.allocatedFromStockOrderId; return [p]; }, REFUSED],
    'unknown source part, cheaper': [[E()], ([e]) => [{ ...e, unitCost: 10, allocatedFromStockCompId: 'zz' }], REFUSED],
    'unknown source part beside a cheaper part': [[E(), E2()], ([e, f]) => [{ ...e, unitCost: 10, allocatedFromStockCompId: 'zz' }, f], REFUSED],
    'unknown source order beside a cheaper part': [[E(), E2()], ([e, f]) => [{ ...e, unitCost: 10, allocatedFromStockOrderId: 'zz' }, f], REFUSED],
    'link missing beside a cheaper part': [[E(), E2()], ([e, f]) => [bare(e, { unitCost: 10 }), f], REFUSED],
    'link missing beside a cheaper twin': [[E(), twin()], ([e, f]) => [bare(e, { unitCost: 10 }), f], REFUSED],
    'both links missing beside a cheaper twin': [[E(), twin()], ([e, f]) => [bare(e, { unitCost: 10 }), bare(f)], REFUSED],
    'the same, other order': [[E(), twin()], ([e, f]) => [bare(f), bare(e, { unitCost: 10 })], REFUSED],
    'link missing beside a bought part': [[E(), B()], ([e, b]) => [bare(e, { unitCost: 10 }), b], REFUSED],
    'link missing beside a dearer bought part, other order': [[E(), B({ unitCost: 200 })], ([e, b]) => [b, bare(e, { unitCost: 10 })], REFUSED],
    'link missing, other description, cheaper': [[E()], ([e]) => [bare(e, { unitCost: 10, description: 'other' })], REFUSED],
    'link and PO missing, cheaper': [[E()], ([e]) => { const p = bare(e, { unitCost: 10 }); delete p.poNumber; return [p]; }, REFUSED],
    'link missing, lower tax': [[E()], ([e]) => [bare(e, { taxPercent: 0 })], REFUSED],
    'link missing, quantity 0': [[E()], ([e]) => [bare(e, { quantity: 0 })], undefined],
    'link missing, lower quantity': [[E()], ([e]) => [bare(e, { quantity: 1 })], OK],
    'link kept, lower quantity (as today)': [[E()], ([e]) => [{ ...e, quantity: 1 }], OK],
    'link missing, same price': [[E()], ([e]) => [bare(e)], OK],
    'link missing, higher price': [[E()], ([e]) => [bare(e, { unitCost: 120 })], OK],
    'link kept, higher price (as today)': [[E()], ([e]) => [{ ...e, unitCost: 120 }], OK],
    'link kept, cheaper (as today)': [[E()], ([e]) => [{ ...e, unitCost: 10 }], REFUSED],
    'unchanged': [[E(), E2(), B()], (l) => l, OK],
    'other order': [[E(), E2(), B()], ([e, f, b]) => [b, f, e], OK],
    'other order, links missing': [[E(), E2(), B()], ([e, f, b]) => [b, bare(f), bare(e)], OK],
    'dear one removed': [[E(), E2()], ([, f]) => [f], OK],
    'dear one removed, link missing on the other': [[E(), E2()], ([, f]) => [bare(f)], OK],
    'cheap one removed, link missing on the other': [[E(), E2()], ([e]) => [bare(e)], OK],
    'cheap one removed, the other cheaper without link': [[E(), E2()], ([e]) => [bare(e, { unitCost: 10 })], REFUSED],
    'dear twin removed, link missing on the other': [[E(), twin()], ([, f]) => [bare(f)], OK],
    'both removed': [[E(), E2()], () => [], OK],
    'removed, bought part stays': [[E(), B()], ([, b]) => [b], OK],
    'removed, bought twin with its own PO stays': [[E(), E({ poNumber: 'PO-B', unitCost: 100 })].map((c, i) => i ? bare(c) : c), ([, b]) => [b], OK],
    'a new part beside': [[E()], ([e]) => [e, fresh()], OK],
    'a new part in its place': [[E()], () => [fresh()], OK],
    'a new part with the same name in its place': [[E()], () => [fresh({ description: 'bolt' })], REFUSED], // cheaper: refused since t169
    'a new part without status in its place': [[E()], () => { const p = fresh(); delete p.status; return [p]; }, REFUSED], // cheaper: refused since t169
    'a new part before it, link missing on it': [[E()], ([e]) => [fresh(), bare(e)], OK],
    'not owed (NEW), link missing, cheaper': [[E({ status: 'NEW' })], ([e]) => [bare(e, { unitCost: 10 })], OK],
    'not owed (CANCELLED), link missing, cheaper': [[E({ status: 'CANCELLED' })], ([e]) => [bare(e, { unitCost: 10 })], OK],
    'sent as CANCELLED, link missing, cheaper (compare)': [[E()], ([e]) => [bare(e, { unitCost: 10, status: 'CANCELLED' })], undefined],
    'status missing, link missing, cheaper (compare)': [[E()], ([e]) => { const p = bare(e, { unitCost: 10 }); delete p.status; return [p]; }, undefined],
    'sent as CONSUMED, link missing, cheaper (compare)': [[E()], ([e]) => [bare(e, { unitCost: 10, source: 'CONSUMED' })], undefined],
    'sent as CONSUMED, link kept, cheaper (compare)': [[E()], ([e]) => [{ ...e, unitCost: 10, source: 'CONSUMED' }], undefined],
    'bought part alone, cheaper (compare)': [[B()], ([b]) => [{ ...b, unitCost: 10 }], undefined],
    'received entry, link missing, cheaper': [[E({ status: 'RECEIVED', receivedQty: 4 })], ([e]) => [bare(e, { unitCost: 10 })], REFUSED],
    'two on lines of an order, one cheaper': [[E(), E()], ([e, f]) => [e, bare(f, { unitCost: 10 })], REFUSED],
    'with an id: link missing, cheaper (as today)': [[E({ id: 'p1' })], ([e]) => [bare(e, { unitCost: 10 })], REFUSED],
    'with an id: link missing, same price (as today)': [[E({ id: 'p1' })], ([e]) => [bare(e)], OK],
    'with an id: unchanged': [[E({ id: 'p1' }), B({ id: 'p2' })], (l) => l, OK],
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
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
        const id = `O${i}${r}`, want = CASES[n][2], before = await owed();
        const a = await send(r, id, CASES[n][1](copy(comps(id)))), after = await owed(), stored = show(comps(id));
        let second = '';
        if (a.status === 200 && comps(id).some(c => c.unitCost >= 100 && c.status !== 'NEW')) { // the price lowered in a second save, sent as stored
            const b = await send(r, id, comps(id).map(c => (c.unitCost >= 100 ? { ...c, unitCost: 10 } : c)));
            second = `then cheaper: ${b.status} ${Math.round((await owed() - after) * 100) / 100}`;
        }
        const wrong = (want && a.status !== want) || (want === OK && second && !second.includes(': 400') && !/not owed|bought part/.test(n));
        if (wrong) failed++;
        result[`${n} [${r}]`] = [a.status, Math.round((after - before) * 100) / 100, stored, second];
        console.log(`${wrong ? 'FAIL' : 'ok  '} ${n} [${r}]: ${a.status}, owed ${Math.round((after - before) * 100) / 100}; ${stored}; ${second}${a.status === 200 ? '' : ' ' + String(a.json?.error || a.t).slice(0, 70)}`);
    }
    const errors = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (errors.length) { failed++; console.log('server errors:', errors[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); }
if (process.argv[4]) fs.writeFileSync(process.argv[4], J(result, null, 1));
console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
