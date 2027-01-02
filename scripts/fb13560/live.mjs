// FB13560-FB13566: node live.mjs <app tree with its npm packages> [case filter]. Starts the app's own server.js on small made-up data (cloud stores and
// mail off) and sends each case as an order save (one-line cases also as a line edit). Prints the answer, the change of what the suppliers are owed and
// what is stored. Exit code 1 when an expectation fails.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), only = process.argv[3], port = 5487, BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z', J = JSON.stringify, copy = (v) => JSON.parse(J(v));
const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 4, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's1', supplierName: 'Alpha', poNumber: 'PO-E', ...m });
const S = (m) => part({ allocatedFromStockOrderId: 'SO', allocatedFromStockOrderRef: 'REF-SO', allocatedFromStockCompId: 'a', allocatedFromStockItemId: 'SO_1', ...m });
const nut = (m) => part({ description: 'nut', componentNumber: 'N-nut', poNumber: 'PO-N', unitCost: 10, ...m });
const bare = (c, m) => { const p = { ...c, ...m }; LINK.forEach(f => { if (!m || !(f in m)) delete p[f]; }); return p; };
const REFUSED = 400, OK = 200, GONE = null;
// name: [stored lines, sent lines from the stored ones, answer, check of the stored lines]. A sent line GONE is not sent; one after the stored lines is new.
const CASES = {};
const add = (name, ...c) => { CASES[name] = c; };
const K = (k, m) => S({ allocatedFromStockCompId: k, ...m });
// Everything as before, apart from the ids and the time stamp the save gives.
const rest = ({ id, statusUpdatedAt, ...c }) => J(Object.keys(c).sort().map(f => [f, c[f]]));
const same = (lines, was) => J(lines.map(l => l.map(rest))) === J(was.map(l => l.map(rest)));
const sameParts = (lines, was) => J(lines.flat().map(rest).sort()) === J(was.flat().map(rest).sort());
const asIs = (l) => l, B = part;
// Refused, or stored as a NEW part that nobody is owed for.
const EITHER = 0, notOrdered = (lines) => lines[0].at(-1).status === 'NEW';
const used = (m) => part({ source: 'CONSUMED', status: 'RECEIVED', receivedQty: 4, consumedQty: 4, ...m });
// A: a part taken from stock and a bought one, same name and PO number
for (const [w, m] of Object.entries({ 'alike': {}, 'other quantity': { quantity: 9 }, 'other cost': { unitCost: 10 }, 'no status': { status: undefined } })) {
    add(`A stock part (${w}), then bought part`, [[S(m), B()]], asIs, OK, same);
    add(`A bought part, then stock part (${w})`, [[B(), S(m)]], asIs, OK, same);
    add(`A stock part (${w}) and bought part on two lines`, [[S(m)], [B()]], asIs, OK, same);
}
// B: an older part that is not on order beside the one that is
for (const [w, m] of Object.entries({ 'no status': { status: undefined }, 'NEW': { status: 'NEW' }, 'CANCELLED': { status: 'CANCELLED' }, 'AWARDED': { status: 'AWARDED' } })) {
    add(`B part with ${w}, then ordered part`, [[B(m), B()]], asIs, OK, same);
    add(`B part with ${w} and ordered part on two lines`, [[B(m)], [B()]], asIs, OK, same);
}
add('B part with no status alone', [[B({ status: undefined })]], asIs, OK, same);
// C: parts used up by production
add('C used part alone', [[used()]], asIs, OK, same);
add('C used part, then ordered part', [[used(), B()]], asIs, OK, same);
add('C stock part, then used part', [[S(), used()]], asIs, OK, same);
add('C used part on another PO', [[B(), used({ poNumber: 'PO-U' })]], asIs, OK, same);
add('C a new used part is not let in', [[B()]], ([[b]]) => [[b, used({ poNumber: 'PO-U' })]], EITHER, notOrdered);
add('C a second copy of the used part is not let in', [[used(), B()]], ([[u, b]]) => [[u, b, { ...u }]], EITHER, notOrdered);
// D: two PO groups, partly received parts, three parts on one PO
add('D two PO groups', [[B(), B({ sendPoId: 'g2', quantity: 9 })]], asIs, OK, same);
add('D ordered and partly received', [[B(), B({ status: 'PARTIALLY_RECEIVED', receivedQty: 2 })]], asIs, OK, same);
add('D three parts on two lines', [[S(), B({ status: undefined })], [B()]], asIs, OK, same);
add('D three parts, two taken from stock', [[S(), B(), S({ allocatedFromStockCompId: 'b', quantity: 2 })]], asIs, OK, same);
// E: the same parts in another order, and a note on one of them
add('E other order in the line', [[S({ quantity: 9 }), B()]], ([[a, b]]) => [[b, a]], OK, sameParts);
add('E note on the bought part', [[S(), B()]], ([[a, b]]) => [[a, { ...b, notes: 'x' }]], OK, (l, was) => l[0][1].notes === 'x' && same([[l[0][0]]], [[was[0][0]]]));
// F: real changes stay refused, and nothing changes
const LINKS = (a) => Object.fromEntries(LINK.map(f => [f, a[f]]));
add('F bought part turned into a stock part', [[S(), B()]], ([[a, b]]) => [[a, { ...b, ...LINKS(a) }]], REFUSED);
add('F link put on the other part', [[S({ quantity: 9 }), B()]], ([[a, b]]) => [[bare(a), { ...b, ...LINKS(a) }]], REFUSED);
add('F bought part left out', [[S(), B()]], ([[a]]) => [[a]], REFUSED);
add('F bought part set back to NEW', [[S(), B()]], ([[a, b]]) => [[a, { ...b, status: 'NEW' }]], REFUSED);
add('F bought part cheaper', [[S(), B()]], ([[a, b]]) => [[a, { ...b, unitCost: 1 }]], REFUSED);
add('F stock part cheaper', [[S(), B()]], ([[a, b]]) => [[{ ...a, unitCost: 1 }, b]], REFUSED);
add('F ordered part left out, the one without status stays', [[B({ status: undefined }), B()]], ([[a]]) => [[a]], REFUSED);
add('F status of the ordered part taken off', [[B({ status: undefined }), B()]], ([[a, b]]) => [[a, { ...b, status: undefined }]], REFUSED);
// G: the same with ids, as before
const id = (k, c) => ({ ...c, id: k });
add('G with ids, unchanged', [[id('x1', S()), id('x2', B())]], asIs, OK, same);
add('G with ids, bought part left out', [[id('x1', S()), id('x2', B())]], ([[a]]) => [[a]], REFUSED);

const names = Object.keys(CASES).filter(n => !only || n.includes(only)), orders = [], runs = [];
const lineOf = (id, i, components) => ({ id: `${id}_${i + 1}`, orderNumber: `INT-${id}-${i + 1}`, description: `thing ${i + 1}`, quantity: 2, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components });
const seed = (id, lines, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', payments: [], documents: [], invoiceNumber: '',
    logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }],
    items: lines.map((l, i) => lineOf(id, i, l)), ...more });
names.forEach((n, i) => (CASES[n][0].length === 1 ? ['save', 'line'] : ['save']).forEach(r => {
    const so = `S${i}${r}`, id = `O${i}${r}`;
    const lines = copy(CASES[n][0]).map(l => l.map(c => (c.allocatedFromStockOrderId ? { ...c, allocatedFromStockOrderId: so, allocatedFromStockItemId: `${so}_1`, allocatedFromStockOrderRef: `REF-${so}` } : c)));
    // The stock order holds one part per link, with the terms of the part taken from it.
    const taken = lines.flat().filter(c => c.allocatedFromStockOrderId).map(c => bare(c, { id: c.allocatedFromStockCompId, status: 'ORDERED', poNumber: c.poNumber || 'PO-E', quantity: 20 - c.quantity, originalQuantity: 20, allocatedQty: c.quantity }));
    orders.push(seed(so, [taken], { customerName: 'Internal Stock', isStockOrder: true }), seed(id, lines));
    runs.push({ n, r, id });
}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb13560-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }],
    customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, failed = 0; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
const call = async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) });
    const t = await r.text(); let json; try { json = JSON.parse(t); } catch { /* text answer */ }
    return { status: r.status, json, t };
};
const owed = async () => Math.round((await call('GET', '/api/v1/ap')).json.total * 100) / 100;
const order = (id) => read().orders.find(o => o.id === id);
const partsOf = (id) => order(id).items.map(l => l.components || []);
const show = (lines) => lines.map(l => `[${l.map(c => `${c.description} ${c.quantity}x${c.unitCost} ${c.status ?? '-'}${c.allocatedFromStockOrderId ? ' link' : ''}${c.id ? '' : ' no id'}`).join(', ')}]`).join(' ');
try {
    for (let i = 0; i < 300 && !cookie; i++) {
        await new Promise(k => setTimeout(k, 400));
        try {
            const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) });
            cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; ');
        } catch { /* not up yet */ }
        if (srv.exitCode !== null) break;
    }
    if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
    for (const { n, r, id } of runs) {
        const [, change, want, check] = CASES[n], o = order(id), was = J(partsOf(id)), before = await owed();
        const so = order(id.replace('O', 'S')), stock = J(so);
        const sent = change(copy(partsOf(id)));
        const items = sent.flatMap((parts, i) => (parts === GONE ? [] : [o.items[i] ? { ...o.items[i], components: parts } : { ...lineOf(id, i, parts), id: undefined, orderNumber: undefined }]));
        const a = r === 'save' ? await call('PUT', `/api/v1/orders/${id}`, { ...o, items }) : await call('PUT', `/api/v1/orders/${id}/items/${o.items[0].id}`, { ...o.items[0], components: sent[0] });
        const after = await owed(), stored = partsOf(id);
        const moved = after !== before || J(order(so.id).items) !== J(JSON.parse(stock).items); // owed, or the units of the stock order
        const wrong = (want === EITHER ? ![OK, REFUSED].includes(a.status) : a.status !== want) || moved || (a.status === REFUSED && J(stored) !== was) || (want === REFUSED && (after !== before || J(stored) !== was)) || (a.status === OK && check && !check(stored, JSON.parse(was)));
        if (wrong) failed++;
        console.log(`${wrong ? 'FAIL' : 'ok  '} ${n} [${r}]: ${a.status}, owed ${Math.round((after - before) * 100) / 100}; ${show(stored)}${a.status === 200 ? '' : ' ' + String(a.json?.error || a.t).slice(0, 80)}`);
    }
    const errors = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l));
    if (errors.length) { failed++; console.log('server errors:', errors[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); }
console.log(`${runs.length - failed} of ${runs.length} passed${failed ? `, ${failed} FAILED` : ', ALL OK'}`);
process.exit(failed ? 1 : 0);
