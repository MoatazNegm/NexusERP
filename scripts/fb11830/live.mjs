// FB11830-FB11834: node live.mjs <app tree with its npm packages> [port] [out.json] [case name filter]. Starts the app's own server.js on small made-up data (cloud stores and
// mail off) and saves orders in which several lines hold one line id (older data). Prints the answer, what the suppliers are owed and what is stored; exit code 1 when an expectation fails.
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
const P = (m) => E({ id: 'p1', ...m });
// name: [stored lines (each a list of parts), sent lines from the stored ones, wanted answer, wanted stored parts after an accepted save (optional), 'other ids' when the lines have their own ids]
const CASES = {
    'A empty line dropped, link missing, cheaper': [[[], [E()]], ([, [e]]) => [[bare(e, { unitCost: 10 })]], REFUSED],
    'A part sent on the first line, link missing, cheaper': [[[], [E()]], ([, [e]]) => [[bare(e, { unitCost: 10 })], []], REFUSED],
    'A empty line dropped, unknown source part, cheaper': [[[], [E()]], ([, [e]]) => [[{ ...e, unitCost: 10, allocatedFromStockCompId: 'zz' }]], REFUSED],
    'A empty line dropped, link missing, lower tax': [[[], [E()]], ([, [e]]) => [[bare(e, { taxPercent: 0 })]], REFUSED],
    'A parts of two lines swapped, both links missing, one cheaper': [[[E()], [E2()]], ([[e], [f]]) => [[bare(f)], [bare(e, { unitCost: 10 })]], REFUSED],
    'A three lines, only the last holds the part, cheaper': [[[], [], [E()]], ([, , [e]]) => [[bare(e, { unitCost: 10 })]], REFUSED],
    'B empty line dropped, link missing, same price': [[[], [E()]], ([, [e]]) => [[bare(e)]], OK, 'bolt 4x100 ORDERED link a'],
    'B empty line dropped, unchanged': [[[], [E()]], ([, [e]]) => [[e]], OK, 'bolt 4x100 ORDERED link a'],
    'B part sent on the first line, link missing, higher price': [[[], [E()]], ([, [e]]) => [[bare(e, { unitCost: 120 })], []], OK, 'bolt 4x120 ORDERED link a'],
    'C unchanged': [[[E()], [E2(), B()]], (l) => l, OK, 'bolt 4x100 ORDERED link a | nut 4x10 ORDERED link b | ring 4x50 ORDERED'],
    'C lines in the other order': [[[E()], [E2(), B()]], ([a, b]) => [b, a], OK, 'nut 4x10 ORDERED link b | ring 4x50 ORDERED | bolt 4x100 ORDERED link a'],
    'C lines in the other order, links missing': [[[E()], [E2(), B()]], ([[e], [f, b]]) => [[bare(f), b], [bare(e)]], OK, 'nut 4x10 ORDERED link b | ring 4x50 ORDERED | bolt 4x100 ORDERED link a'],
    'C line with the cheap part dropped': [[[E()], [E2()]], ([a]) => [a], OK, 'bolt 4x100 ORDERED link a'],
    'D a new part on the empty line': [[[], [E()]], ([, b]) => [[fresh()], b], OK, 'pin 1x5 NEW | bolt 4x100 ORDERED link a'],
    'D a new part sent as ordered': [[[], [E()]], ([, b]) => [[fresh({ status: 'ORDERED', supplierId: 's1', supplierName: 'Alpha' })], b], OK, 'pin 1x5 NEW | bolt 4x100 ORDERED link a'],
    'D part with an id, empty line dropped, link missing, cheaper': [[[], [P()]], ([, [e]]) => [[bare(e, { unitCost: 10 })]], REFUSED],
    'D part with an id, unchanged, other order': [[[], [P()]], ([a, b]) => [b, a], OK, 'bolt 4x100 ORDERED link a'],
    'E own line ids: unchanged': [[[], [E()]], (l) => l, OK, 'bolt 4x100 ORDERED link a', 'other ids'],
    'E own line ids: link missing, cheaper': [[[], [E()]], ([a, [e]]) => [a, [bare(e, { unitCost: 10 })]], REFUSED, '', 'other ids'],
    'E own line ids: link missing, same price': [[[], [E()]], ([a, [e]]) => [a, [bare(e)]], OK, 'bolt 4x100 ORDERED link a', 'other ids'],
};
const only = process.argv[5], names = Object.keys(CASES).filter(n => !only || n.includes(only)), orders = [];
const seed = (id, parts, more, own) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [],
    logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }],
    items: parts.map((list, k) => ({ id: `${id}_${own ? k + 1 : 1}`, orderNumber: `INT-${id}-${k + 1}`, description: 'thing', quantity: 2, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components: list })), ...more });
names.forEach((n, i) => {
    const so = `S${i}`, id = `O${i}`, lines = copy(CASES[n][0]).map(l => l.map(c => (c.allocatedFromStockOrderId ? { ...c, allocatedFromStockOrderId: so, allocatedFromStockItemId: `${so}_1`, allocatedFromStockOrderRef: `REF-${so}`, ...(c.id ? { id: `${id}-${c.id}` } : {}) } : c)));
    const held = (k) => lines.flat().filter(c => c.allocatedFromStockCompId === k).reduce((t, c) => t + c.quantity, 0);
    orders.push(seed(so, [['a', 'b'].map(k => part({ id: k, description: k === 'a' ? 'bolt' : 'nut', componentNumber: k === 'a' ? 'N-bolt' : 'N-nut', unitCost: k === 'a' ? 100 : 10, quantity: 20 - held(k), poNumber: 'PO-E', originalQuantity: 20, allocatedQty: held(k) }))], { customerName: 'Internal Stock', isStockOrder: true }));
    orders.push(seed(id, lines, {}, CASES[n][4]));
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, failed = 0; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); const t = await r.text(); let json; try { json = JSON.parse(t); } catch {} return { status: r.status, json, t }; };
const owed = async () => Math.round((await call('GET', '/api/v1/ap')).json.total * 100) / 100;
const lines = (id) => read().orders.find(o => o.id === id).items.map(l => l.components);
const show = (l) => l.map(c => `${c.description} ${c.quantity}x${c.unitCost} ${c.status ?? '-'}${c.allocatedFromStockOrderId ? ' link ' + c.allocatedFromStockCompId : ''}`).join(' | ');
const result = {};
try {
    for (let i = 0; i < 80 && !cookie; i++) {
        await new Promise(k => setTimeout(k, 400));
        try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {}
        if (srv.exitCode !== null) break;
    }
    if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
    // each sent list of parts goes on the stored line at its place
    const send = (id, sent) => { const o = read().orders.find(x => x.id === id); return call('PUT', `/api/v1/orders/${id}`, { ...o, items: sent.map((components, k) => ({ ...o.items[k], components })) }); };
    for (const [i, n] of names.entries()) {
        const id = `O${i}`, [, edit, want, wantStored] = CASES[n], was = show(lines(id).flat()), before = await owed();
        const a = await send(id, edit(copy(lines(id)))), after = await owed(), stored = show(lines(id).flat());
        let second = '';
        if (a.status === 200) { // the price lowered in a second save, sent as stored
            const b = await send(id, lines(id).map(l => l.map(c => (c.unitCost >= 100 ? { ...c, unitCost: 10 } : c))));
            second = `then cheaper: ${b.status} ${Math.round((await owed() - after) * 100) / 100}`;
        }
        const wrong = a.status !== want || (want === REFUSED ? after !== before || stored !== was : stored !== wantStored || second !== 'then cheaper: 400 0');
        if (wrong) failed++;
        result[n] = [a.status, Math.round((after - before) * 100) / 100, stored, second];
        console.log(`${wrong ? 'FAIL' : 'ok  '} ${n}: ${a.status}, owed ${result[n][1]}; ${stored}; ${second}${a.status === 200 ? '' : ' ' + String(a.json?.error || a.t).slice(0, 90)}`);
    }
    const errors = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (errors.length) { failed++; console.log('server errors:', errors[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); }
if (process.argv[4]) fs.writeFileSync(process.argv[4], J(result, null, 1));
console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
