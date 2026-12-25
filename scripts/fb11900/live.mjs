// FB11900-FB11905: node live.mjs <app tree with its npm packages> [port] [case name filter]. Starts the app's own server.js on small made-up data (cloud stores and mail off),
// sends each case through the whole-order save (section F: the line edit) and compares the answer, the amount owed to suppliers and the stored order. Exit code 1 when an expectation fails.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5456), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z', J = JSON.stringify, copy = (v) => JSON.parse(J(v));
const SUP = { supplierId: 's1', supplierName: 'Alpha' }, RUN = 'RUNNING_OUTSOURCING_CONTRACT';
// a part that owes nothing: no supplier, no PO number, one mark; 2 x 100 plus 14 % = 228 when it becomes owed
const bare = (m) => ({ id: 'c1', description: 'Fitting work', componentNumber: 'N-1', quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', ...m });
const part = (m) => bare({ noRfpNeeded: true, ...m });
const less = (p, ...f) => { const c = { ...p }; f.forEach(k => delete c[k]); return c; };
const lines = (...ls) => ls.map(components => ({ components }));
const off = (p, m) => ({ ...p, noRfpNeeded: false, ...m });
const NO = 'refused', OK = 'accepted';
// name: [stored lines, change of the stored lines, wanted, options]
const one = (stored, change, want, o) => [lines([].concat(stored)), (ls) => { ls[0].components = [].concat(change(...ls[0].components)); return ls; }, want, o];
const CASES = {
    'A mark false': one(part(), (p) => off(p), NO),
    'A mark left out': one(part(), (p) => less(p, 'noRfpNeeded'), NO),
    'A mark false, part received': one(part({ status: 'RECEIVED', receivedQty: 2 }), (p) => off(p), NO),
    'A outsourcing request mark cleared': one(bare({ isOutsourcingRequest: true, noRfpNeeded: false }), (p) => ({ ...p, isOutsourcingRequest: false }), NO),
    'A contract number cleared': one(bare({ contractNumber: 'K-1', noRfpNeeded: false }), (p) => ({ ...p, contractNumber: '' }), NO),
    'A running contract sent as ORDERED (the server keeps the stored status)': one(bare({ status: RUN, noRfpNeeded: false }), (p) => ({ ...p, status: 'ORDERED' }), OK, { keeps: ['status', RUN] }),
    'B mark false, supplier added': one(part(), (p) => off(p, SUP), NO, { text: false }),
    'B mark false, renamed and price changed': one(part(), (p) => off(p, { description: 'Other work', unitCost: 5 }), NO, { text: false }),
    'B mark false, moved to another line': [lines([part(), bare({ id: 'k1', description: 'pin', status: 'NEW' })], [bare({ id: 'k2', description: 'cap', status: 'NEW' })]), (ls) => { const [p, k] = ls[0].components; ls[0].components = [k]; ls[1].components.push(off(p)); return ls; }, NO],
    'B mark false on the second part of the second line': [lines([part()], [part({ id: 'c2', description: 'Paint' }), part({ id: 'c3', description: 'Polish' })]), (ls) => { ls[1].components[1].noRfpNeeded = false; return ls; }, NO, { names: 'Polish' }],
    'C unchanged': one(part(), (p) => p, OK),
    'C unchanged, all four marks and two lines': [lines([part({ contractNumber: 'K-1' })], [bare({ id: 'c2', isOutsourcingRequest: true }), bare({ id: 'c3', status: RUN })]), (ls) => ls, OK],
    'C description changed, mark kept': one(part(), (p) => ({ ...p, description: 'Fitting work, day 2' }), OK),
    'C mark false, contract number kept': one(part({ contractNumber: 'K-1' }), (p) => off(p), OK),
    'C new part to be bought added': one(part(), (p) => [p, less(bare({ id: 'n1', description: 'pin', status: 'NEW' }), 'componentNumber')], OK),
    'C already owed, mark false': one(part(SUP), (p) => off(p), OK, { delta: 0 }),
    'C mark false on a part not ordered yet': one(part({ status: 'PENDING_OFFER' }), (p) => off(p), OK),
    'D two parts with one id, one mark false': one([part({ description: 'First' }), part({ description: 'Second' })], (a, b) => [a, off(b)], NO, { names: 'Second' }),
    'D two parts without an id, one mark false': one([less(part({ description: 'First' }), 'id'), less(part({ description: 'Second' }), 'id')], (a, b) => [a, off(b)], NO, { names: 'Second' }),
    'D one owed and one marked part without an id, other order': one([less(part({ description: 'First' }), 'id'), less(bare({ description: 'Second', ...SUP }), 'id')], (a, b) => [b, a], OK),
    'E outsourcing line unchanged': one(part({ status: RUN, contractNumber: 'K-1' }), (p) => p, OK, { type: 'OUTSOURCING' }),
    'E outsourcing line, ordered part, both marks cleared': one(part({ contractNumber: 'K-1' }), (p) => off(p, { contractNumber: '' }), NO, { type: 'OUTSOURCING' }),
    'E outsourcing line, running contract, marks cleared (the server keeps the stored status)': one(part({ status: RUN, contractNumber: 'K-1' }), (p) => off(p, { status: 'ORDERED', contractNumber: '' }), OK, { type: 'OUTSOURCING', keeps: ['status', RUN] }),
    'E under technical review, mark false (put back by the server)': one(part(), (p) => off(p), OK, { status: 'TECHNICAL_REVIEW', keeps: ['noRfpNeeded', true] }),
    'E unreadable fields and mark false': one(part(), (p) => off(p, { contractNumber: { toString: 1 }, supplierId: { toString: 1 }, status: 'ORDERED' }), 'not stored'),
    'E parts that are no list': [lines([part()]), (ls) => { ls[0].components = { 0: 'x' }; return ls; }, 'not stored'],
    'F line edit, mark false': one(part(), (p) => off(p), NO, { line: true, text: false }),
    'F line edit, unchanged': one(part(), (p) => p, OK, { line: true }),
};
const names = Object.keys(CASES).filter(n => !process.argv[4] || n.includes(process.argv[4]));
const orders = names.map((n, i) => { const [stored, , , o = {}] = CASES[n], id = `O${i}`, status = o.status || 'WAITING_SUPPLIERS';
    return { id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status, currency: 'L.E.', conversionRate: 1, payments: [],
        logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, ...(o.status ? [] : [{ timestamp: T, message: 'Technical study finalized and pushed to Procurement', status, user: 'u' }])],
        items: copy(stored).map((l, k) => ({ id: `${id}_${k + 1}`, orderNumber: `INT-${id}-${k + 1}`, description: `thing ${k + 1}`, quantity: 2, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: o.type || 'MANUFACTURING', isAccepted: !o.status, logs: [], components: l.components })) }; });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb11900-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, failed = 0; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); const t = await r.text(); let json; try { json = JSON.parse(t); } catch { /* not JSON */ } return { status: r.status, json, t }; };
const owed = async () => Math.round((await call('GET', '/api/v1/ap')).json.total * 100) / 100;
const order = (id) => read().orders.find(o => o.id === id);
try {
    for (let i = 0; i < 80 && !cookie; i++) {
        await new Promise(k => setTimeout(k, 400));
        try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch { /* not up yet */ }
        if (srv.exitCode !== null) break;
    }
    if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
    for (const [i, n] of names.entries()) {
        const id = `O${i}`, [, change, want, o = {}] = CASES[n], was = order(id), before = await owed();
        const items = change(copy(was.items));
        const a = o.line ? await call('PUT', `/api/v1/orders/${id}/items/${id}_1`, { components: items[0].components, recordRev: was.recordRev }) : await call('PUT', `/api/v1/orders/${id}`, { ...was, items });
        const delta = Math.round((await owed() - before) * 100) / 100, now = order(id), same = J(now) === J(was), why = [];
        if (want === NO || want === 'not stored') {
            if (a.status !== 400) why.push('not a 400');
            if (!same) why.push('the stored order changed');
        }
        if (want === NO && o.text !== false) {
            const { error = '', errorAr = '' } = a.json || {};
            if (!/has no supplier purchase order, so its .* cannot be removed\. Nothing was changed\.$/.test(error) || !error.includes(`INT-${id}`)) why.push('English text');
            if (!/لا يمكن إزالة/.test(errorAr) || !errorAr.includes(`INT-${id}`)) why.push('Arabic text');
            if (o.names && !(error.includes(o.names) && errorAr.includes(o.names))) why.push(`does not name ${o.names}`);
        }
        if (want === OK && a.status !== 200) why.push('not accepted');
        if (delta !== 0) why.push(`owed changed by ${delta}`);
        if (o.keeps && now.items[0].components[0][o.keeps[0]] !== o.keeps[1]) why.push(`${o.keeps[0]} not kept`);
        if (why.length) failed++;
        console.log(`${why.length ? 'FAIL' : 'ok  '} ${n}: ${a.status}, owed ${delta}${why.length ? ' <- ' + why.join('; ') : ''}${a.status === 200 ? '' : ' | ' + String(a.json?.error || a.t).slice(0, 90)}`);
    }
    const errors = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (errors.length) { failed++; console.log('server errors:', errors[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); }
console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
