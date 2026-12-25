// FB10340-FB10344 (t156). bash run.sh <app tree>, or node live.mjs <app tree with its npm packages> [port]: starts the app's own server.js on small made-up data, cloud stores and mail off, once for
// each odd stored history, and checks replies, the audit job and what is stored afterwards. Exit code 1 when a check fails.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5393), BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass';
const CURRENT = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const T = '2026-01-02T00:00:00.000Z', good = (message, status = 'LOGGED') => ({ timestamp: T, message, status, user: 'u' }), J = JSON.stringify;
const VALUES = {
    healthy: [good('one'), good('two')], missing: undefined, null: null, emptytext: '', text: 'made-up text', true: true, number: 7, object: { a: 1 }, entry: good('ORDER REJECTED: x', 'REJECTED'),
    messages: [good('one'), ...[{ a: 1 }, 5, null, ['x']].map(m => good(m, 'TECHNICAL_REVIEW')), { timestamp: T, status: 'TECHNICAL_REVIEW', user: 'u' }], entries: [null, 'text', 3, ['y'], good('last')],
};
const IDS = { quiet: 'LOGGED', rev: 'TECHNICAL_REVIEW', inv: 'INVOICED', aud: 'IN_HOLD', neg: 'NEGATIVE_MARGIN', add: 'LOGGED', edit: 'LOGGED', del: 'LOGGED', hold: 'LOGGED', save: 'LOGGED', silent: 'LOGGED', note: 'LOGGED', stop: 'LOGGED', cancel: 'LOGGED', back: 'REJECTED' };
const order = (id, status, logs) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status, currency: 'L.E.', conversionRate: 1, payments: [],
    ...(status === 'INVOICED' ? { invoiceNumber: 'INV-1', einvoiceRequested: true } : {}),
    items: [1, 2].map(j => ({ id: `${id}_${j}`, orderNumber: `INT-${id}-${j}`, description: `thing ${j}`, quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, logs: [], components: [] })), ...(logs === undefined ? {} : { logs }) });
let failed = 0;
const only = process.argv[4];
for (const [name, value] of Object.entries(VALUES).filter(([n]) => !only || n === only)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), file = path.join(dir, 'db.json');
    const read = () => JSON.parse(fs.readFileSync(file, 'utf8')), logsOf = (id) => { const o = read().orders.find(x => x.id === id); return Object.hasOwn(o, 'logs') ? o.logs : undefined; };
    fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: CURRENT, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up', thresholdNotifications: { pendingOfferLimitHrs: ['g1'], defaultPaymentSlaDays: ['g1'] }, technicalReviewLimitHrs: 1, orderEditTimeLimitHrs: 1 }],
        modules: [], userGroups: [{ id: 'g1', name: 'G' }], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha' }], customers: [{ id: 'c1', name: 'Customer One' }],
        users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }],
        orders: Object.entries(IDS).map(([id, st]) => order(id, st, value)) }));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
    const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
    let out = '', cookie; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
    const bad = [], check = (ok, text) => { if (!ok) bad.push(text); };
    const call = async (method, url, body) => {
        const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }), text = await r.text();
        let json; try { json = JSON.parse(text); } catch {}
        check(r.status === 200 || r.status === 201, `${method} ${url} ${J(body?.action) || ''} ${r.status} ${(json ? text : /<pre>([^<]*)/.exec(text)?.[1] || text).slice(0, 90)}`);
        return json;
    };
    try {
        for (let i = 0; i < 60 && !cookie; i++) {
            await new Promise(k => setTimeout(k, 400));
            try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {}
            if (srv.exitCode !== null) break;
        }
        if (!cookie) { console.log(name, 'server did not start\n' + out.slice(-600)); failed++; continue; }
        await new Promise(k => setTimeout(k, 300));
        const kept = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : [value];
        const plus = (id, what) => { const l = logsOf(id); check(Array.isArray(l) && l.length > kept.length && J(l.slice(0, kept.length)) === J(kept) && l.slice(kept.length).every(e => e && typeof e.message === 'string'), `${what}: stored ${J(l)?.slice(0, 160)}`); };
        const same = (id, what) => check(J(logsOf(id)) === J(value), `${what}: stored ${J(logsOf(id))?.slice(0, 160)}`);
        check(!/Error in runThresholdAudit|Uncaught/.test(out), 'audit: ' + (/Error in runThresholdAudit[^\n]*/.exec(out) || [''])[0]);
        plus('aud', 'audit alert'); plus('neg', 'start-up repair');
        same('quiet', 'after the start');
        for (const url of ['/api/v1/orders', '/api/v1/orders/quiet', '/api/v1/orders/rev', '/api/v1/orders/inv', '/api/v1/reports/orders', '/api/v1/reports/orders?query=thing', '/api/v1/finance/operations-log', '/api/v1/finance/account-status', '/api/v1/finance/account-status?from=2026-01-01&to=2026-12-31',
            '/api/v1/finance/statement?kind=customer&id=c1', '/api/v1/finance/statement?kind=supplier&id=s1', '/api/v1/finance/position', '/api/v1/finance/treasury-report', '/api/v1/ar', '/api/v1/ap', '/api/v1/order-wallets', '/api/v1/orders/quiet/wallet', '/api/v1/project-wallets', '/api/v1/procurement/history?description=thing', '/api/v1/wht-missing']) await call('GET', url);
        const got = await call('GET', '/api/v1/orders/quiet');
        check(J(got?.logs) === J(value), 'reply carries ' + J(got?.logs)?.slice(0, 80));
        same('quiet', 'after the reads'); same('rev', 'after the reads');
        await call('POST', '/api/v1/orders/add/items', { description: 'thing 3', quantity: 1, unit: 'pcs', pricePerUnit: 10 }); plus('add', 'line add');
        await call('PUT', '/api/v1/orders/edit/items/edit_1', { description: 'thing 1b' }); plus('edit', 'line edit');
        await call('DELETE', '/api/v1/orders/del/items/del_2'); plus('del', 'line removal');
        await call('POST', '/api/v1/orders/hold/hold', { isHold: true, holdReason: 'r' }); plus('hold', 'hold');
        { const o = read().orders.find(x => x.id === 'save'); await call('PUT', '/api/v1/orders/save', { ...o, status: undefined, notes: 'changed' }); plus('save', 'order save'); }
        { const o = read().orders.find(x => x.id === 'silent'); await call('PUT', '/api/v1/orders/silent', { ...o, notes: 'changed' }); const l = logsOf('silent'); check(J(l) === J(value) || (Array.isArray(l) && l.length > kept.length && J(l.slice(0, kept.length)) === J(kept)), `save without an entry: stored ${J(l)?.slice(0, 160)}`); }
        const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload });
        await act('note', 'void-action', { message: 'a note' }); plus('note', 'note');
        await act('stop', 'toggle-hold', { reason: 'r' }); { const l = logsOf('stop'); check(J(l) === J(value) || (Array.isArray(l) && l.length > kept.length && J(l.slice(0, kept.length)) === J(kept)), `hold action: stored ${J(l)?.slice(0, 160)}`); }
        await act('cancel', 'reject-order', { reason: 'r' }); plus('cancel', 'cancel');
        await act('back', 'rollback-to-logged', { reason: 'r' }); plus('back', 'reopen');
        await call('POST', '/api/v1/customers', { name: 'Customer Two' });
        if (!Array.isArray(value)) { const o = await call('POST', '/api/v1/orders', { ...order('new', 'LOGGED', value), id: undefined, internalOrderNumber: undefined, items: [{ description: 'n', quantity: 1, unit: 'pcs', pricePerUnit: 5, components: [] }] }); check(o && Array.isArray(o.logs), 'new order reply'); }
        // a booking that keeps its parts in one copy of the data until the end
        const money = await call('GET', '/api/v1/finance/money-accounts'), box = (Array.isArray(money) ? money : money?.accounts || [])[0];
        await call('POST', '/api/v1/finance/cnp/party-entry', { payer: { kind: 'customer', id: 'c1' }, receiver: { kind: 'money', id: String(box?.id) }, amount: 100, description: 'made-up', nature: 'INCOME' });
        await call('GET', '/api/v1/finance/account-status'); await call('GET', '/api/v1/orders');
        same('quiet', 'after the saves'); same('rev', 'after the saves');
        const errors = out.split('\n').filter(l => /TypeError|Uncaught/.test(l)); check(!errors.length, `${errors.length} server errors: ${errors[0]?.slice(0, 160)}`);
    } finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); await new Promise(k => setTimeout(k, 200)); }
    failed += bad.length;
    console.log(`${name}: ${bad.length ? bad.length + ' FAILED' : 'ok'}`); bad.forEach(b => console.log('   ' + b));
}
console.log(failed ? `${failed} FAILED` : 'ALL OK');
console.log(failed ? 'see the FAILED lines above' : `${Object.keys(VALUES).filter(n => !only || n === only).length} of ${Object.keys(VALUES).filter(n => !only || n === only).length} stored-history values passed`);
process.exit(failed ? 1 : 0);
