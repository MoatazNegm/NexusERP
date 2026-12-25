// A stored LOGGED in another spelling, sent back on a plain save, is no rollback to Logged.
// Runs the real server.js on made-up data: own data folder, own port, Turso off, mail off.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import { createServer } from 'node:net';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NOW = '2030-01-01T10:00:00.000Z';
const ROLES = { wh1: ['warehouse'], proc1: ['procurement'], om1: ['order_management'], adm1: ['admin'] };
const SPELLINGS = ['logged', 'Logged', ' LOGGED '];
const OTHERS = ['WAITING_SUPPLIERS', 'waiting suppliers', undefined, null, '', '   '];
const ROLLBACK = /no permission to roll the order back to Logged/;
const LINES = /your role may not change the lines or prices/;

const part = (k) => ({ id: 'p' + k, componentNumber: 'CMP-' + k, description: 'part', quantity: 2, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'PROCUREMENT', status: 'NEW', statusUpdatedAt: NOW });
const order = (k, status, type = 'TRADING') => ({
    id: 'o' + k, internalOrderNumber: 'ORD-' + k, customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status, orderDate: NOW, dataEntryTimestamp: NOW, logs: [],
    items: [{ id: 'i' + k, description: 'widget', quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: type, isAccepted: false, components: [part(k)] }]
});
const seed = () => ({
    settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: [], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, storageBackend: 'local', useTurso: false, roleMappings: { orders: ['order_management'], procurement: ['procurement'], inventory: ['inventory'] } }],
    users: Object.entries(ROLES).map(([username, roles]) => ({ id: 'u-' + username, username, name: username, email: username + '@example.invalid', roles, groupIds: [], sandboxAccess: false, liveAccess: true, password: createHash('sha256').update('MADE-' + username).digest('hex') })),
    userGroups: [], modules: [{ id: 'system_modules', orderManagement: true, procurement: true, inventory: true, technicalReview: true, suppliers: true }],
    notifications: [], contracts: [], apiKeys: [], supplierPayments: [], ledger: [], inventory: [], moneyAccounts: [],
    customers: [{ id: 'c1', name: 'Alpha Trading', walletBalances: {}, walletBalance: 0, logs: [] }], suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
    orders: [
        ...SPELLINGS.flatMap((s, i) => [order('own' + i, s), order('canon' + i, s), order('refused' + i, s), order('buy' + i, s), order('sheet' + i, s, 'OUTSOURCING')]),
        ...OTHERS.map((s, i) => order('other' + i, s)), order('om', 'waiting suppliers')
    ]
});

let dir, dbFile, server, base;
const cookies = {};
const stored = (k) => JSON.parse(fs.readFileSync(dbFile, 'utf8')).orders.find(o => o.id === 'o' + k);
const send = async (user, method, url, body) => {
    if (!cookies[user]) {
        const r = await fetch(base + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user, password: 'MADE-' + user, environment: 'live' }) });
        assert.equal(r.status, 200, 'sign-in of ' + user);
        cookies[user] = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    }
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: cookies[user] }, body: JSON.stringify(body) });
    return { code: r.status, body: await r.json().catch(() => ({})) };
};
const save = (user, k, body) => send(user, 'PUT', '/api/v1/orders/o' + k, body);
const act = (user, k, action, payload) => send(user, 'POST', `/api/v1/orders/o${k}/dispatch-action`, { action, payload });

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-save-'));
    dbFile = path.join(dir, 'db.json');
    fs.mkdirSync(path.join(dir, 'uploads'));
    fs.writeFileSync(dbFile, JSON.stringify(seed()));
    const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: dir, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DB_PATH: dbFile, UPLOADS_PATH: path.join(dir, 'uploads'), TURSO_ENABLED: '0' } });
    for (let i = 0; i < 240; i++) {
        if (server.exitCode !== null) throw new Error('server.js ended with code ' + server.exitCode);
        if (await fetch(base + '/api/health').then(r => r.ok, () => false)) return;
        await new Promise(r => setTimeout(r, 500));
    }
    throw new Error('server.js did not answer');
});
after(async () => {
    if (server && server.exitCode === null) { const ended = new Promise(r => server.once('exit', r)); server.kill(); await ended; }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('a stored LOGGED in another spelling, sent back as stored or as LOGGED, is saved and keeps its spelling', async () => {
    for (const [i, s] of SPELLINGS.entries()) {
        for (const [k, sent] of [['own' + i, s], ['canon' + i, 'LOGGED']]) {
            const r = await save('wh1', k, { status: sent, projectName: 'new' });
            const what = JSON.stringify({ stored: s, sent, error: r.body.error });
            assert.equal(r.code, 200, what);
            assert.equal(stored(k).status, s, what);
            assert.equal(stored(k).projectName, 'new', what);
        }
    }
});

test('on such an order an old copy answers 409 and lines from this role 403 with the text for the lines', async () => {
    for (const [i, s] of SPELLINGS.entries()) {
        const k = 'refused' + i, was = stored(k);
        for (const sent of [s, 'LOGGED']) {
            const old = await save('wh1', k, { status: sent, recordRev: 'made-up-old' });
            assert.equal(old.code, 409, JSON.stringify({ s, sent, error: old.body.error }));
            const lines = await save('wh1', k, { status: sent, items: was.items });
            assert.equal(lines.code, 403, JSON.stringify({ s, sent }));
            assert.match(lines.body.error, LINES);
        }
        assert.deepEqual(stored(k), was);
    }
});

test('a real rollback, or a missing or blank stored status, is still refused first, with lines and with an old copy too', async () => {
    for (const [i, s] of OTHERS.entries()) {
        const k = 'other' + i, was = stored(k);
        for (const sent of ['LOGGED', 'logged']) {
            for (const extra of [{}, { recordRev: 'made-up-old' }, { items: was.items }]) {
                const r = await save('wh1', k, { status: sent, ...extra });
                const what = JSON.stringify({ stored: s, sent, extra: Object.keys(extra), error: r.body.error });
                assert.equal(r.code, 403, what);
                assert.match(r.body.error, ROLLBACK, what);
            }
        }
        assert.deepEqual(stored(k), was);
    }
});

test('order management may still take an order back to Logged', async () => {
    const r = await save('om1', 'om', { status: 'LOGGED' });
    assert.equal(r.code, 200, r.body.error);
    assert.notEqual(stored('om').status, 'waiting suppliers');
});

test('nothing is bought on such an order before its review ended, and a cost sheet moves no status', async () => {
    for (const [i, s] of SPELLINGS.entries()) {
        const k = 'buy' + i, items = stored(k).items;
        const bought = { ...items[0].components[0], status: 'ORDERED', supplierId: 's1' };
        const tries = [
            ['update-component', await act('proc1', k, 'update-component', { itemId: 'i' + k, compId: 'p' + k, updates: { status: 'ORDERED', supplierId: 's1' } })],
            ['line edit', await send('proc1', 'PUT', `/api/v1/orders/o${k}/items/i${k}`, { ...items[0], components: [bought] })],
            ['send-rfp-batch', await act('proc1', k, 'send-rfp-batch', { components: ['p' + k], rfpSupplierIds: ['s1'] })]
        ];
        for (const [name, r] of tries) {
            assert.equal(r.code, 400, JSON.stringify({ s, name, error: r.body.error }));
            assert.match(r.body.error, /the review of this record is not finished|is not possible in status/, name);
        }
        assert.equal(stored(k).status, s);
        assert.equal(stored(k).items[0].components[0].status, 'NEW');

        const sheet = await act('proc1', 'sheet' + i, 'upload-cost-sheet', { itemId: 'isheet' + i, costSheetFile: 'uploads/cost-sheets/made-up.xlsx', costSheetFileName: 'made-up.xlsx' });
        assert.equal(sheet.code, 200, sheet.body.error);
        assert.equal(stored('sheet' + i).status, s);
        assert.equal(stored('sheet' + i).items[0].components[0].status, 'NEW');
    }
});
