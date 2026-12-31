// t158: the number of an order line comes from the server only; what a caller sends as orderNumber is never stored and never refused.
// Runs the real server.js on made-up data: own data folder, own port, Turso off, mail off.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import { createServer } from 'node:net';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NOW = '2030-01-01T10:00:00.000Z';
const line = (id, orderNumber, more = {}) => ({ id, orderNumber, description: 'thing ' + id, quantity: 2, unit: 'pcs', pricePerUnit: 10, taxPercent: 0, productionType: 'TRADING', isAccepted: false, logs: [], components: [], ...more });
const fresh = (orderNumber, more = {}) => { const { id, ...l } = line('new', orderNumber, more); return l; };
const order = (k, items) => ({ id: 'o' + k, internalOrderNumber: k, customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status: 'LOGGED', orderDate: NOW, dataEntryTimestamp: NOW, logs: [], payments: [], items });
const PLAIN = ['TAKEN', 'FREE', 'SWAP', 'EMPTY', 'EDIT', 'ROUTE', 'NOID', 'GONE', 'UNKNOWN', 'TWICE', 'NOLIST'];
const seed = () => ({
    settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: [], emailAlertsEnabled: false, minimumMarginPct: 5, storageBackend: 'local', useTurso: false }],
    users: [{ id: 'u1', username: 'adm1', name: 'adm1', email: 'adm1@example.invalid', roles: ['admin'], groupIds: [], sandboxAccess: false, liveAccess: true, password: createHash('sha256').update('MADE-adm1').digest('hex') }],
    userGroups: [], notifications: [], contracts: [], apiKeys: [], supplierPayments: [], ledger: [], inventory: [], moneyAccounts: [], suppliers: [],
    customers: [{ id: 'c1', name: 'Alpha Trading', walletBalances: {}, walletBalance: 0, logs: [] }],
    orders: [...PLAIN.map((k) => order(k, [line(k + 'a', k + '-1'), line(k + 'b', k + '-2')])),
        order('SHARED', [line('sa', 'SHARED-1'), line('sb', 'SHARED-1')]), order('OWN', [line('wa', 'HAND 7'), line('wb', 12)])]
});

let dir, dbFile, server, base, cookie = '';
const send = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    if (url.endsWith('/login')) cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const answer = await r.json().catch(() => ({}));
    assert.ok(r.ok, `${method} ${url}: ${r.status} ${JSON.stringify(answer).slice(0, 300)}`);
    return answer;
};
const stored = (k) => JSON.parse(fs.readFileSync(dbFile, 'utf8')).orders.find((o) => o.id === 'o' + k || o.id === k);
const numbers = (k) => stored(k).items.map((l) => l.orderNumber);
const save = async (k, change) => { await send('PUT', '/api/v1/orders/o' + k, { ...stored(k), items: change(stored(k).items) }); return numbers(k); };

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-numbers-'));
    dbFile = path.join(dir, 'db.json');
    fs.mkdirSync(path.join(dir, 'uploads'));
    fs.writeFileSync(dbFile, JSON.stringify(seed()));
    const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: dir, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DB_PATH: dbFile, UPLOADS_PATH: path.join(dir, 'uploads'), TURSO_ENABLED: '0' } });
    for (let i = 0; i < 240; i++) {
        if (server.exitCode !== null) throw new Error('server.js ended with code ' + server.exitCode);
        if (await fetch(base + '/api/health').then((r) => r.ok, () => false)) return send('POST', '/api/v1/login', { username: 'adm1', password: 'MADE-adm1', environment: 'live' });
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('server.js did not answer');
});
after(async () => {
    if (server && server.exitCode === null) { const ended = new Promise((r) => server.once('exit', r)); server.kill(); await ended; }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('order save: a new line sent with the number of another line gets its own', async () => {
    assert.deepEqual(await save('TAKEN', (l) => [...l, fresh('TAKEN-1')]), ['TAKEN-1', 'TAKEN-2', 'TAKEN-3']);
});

test('order save: a new line sent with a free number, one of another order or odd data gets a number of the server', async () => {
    assert.deepEqual(await save('FREE', (l) => [...l, fresh('MINE'), fresh('TAKEN-2'), fresh({ x: 1 }), fresh(0)]), ['FREE-1', 'FREE-2', 'FREE-3', 'FREE-4', 'FREE-5', 'FREE-6']);
});

test('order save: stored lines keep their numbers when these are sent swapped, changed, empty or not at all', async () => {
    assert.deepEqual(await save('SWAP', ([a, b]) => [{ ...a, orderNumber: 'SWAP-2' }, { ...b, orderNumber: 'SWAP-1' }]), ['SWAP-1', 'SWAP-2']);
    assert.deepEqual(await save('SWAP', ([a, b]) => [{ ...b, orderNumber: 'x' }, { ...a, orderNumber: 'x' }]), ['SWAP-2', 'SWAP-1']);
    assert.deepEqual(await save('EMPTY', ([a, b]) => [{ ...a, orderNumber: '' }, { ...b, orderNumber: undefined }]), ['EMPTY-1', 'EMPTY-2']);
});

test('line edit, line added and line removed by the line routes', async () => {
    await send('PUT', '/api/v1/orders/oEDIT/items/EDITb', { orderNumber: 'EDIT-1', quantity: 3 });
    assert.deepEqual(numbers('EDIT'), ['EDIT-1', 'EDIT-2']);
    assert.equal(stored('EDIT').items[1].quantity, 3);
    await send('POST', '/api/v1/orders/oROUTE/items', { description: 'n', unit: 'pcs', quantity: 1, orderNumber: 'ROUTE-1' });
    assert.deepEqual(numbers('ROUTE'), ['ROUTE-1', 'ROUTE-2', 'ROUTE-3']);
    await send('DELETE', '/api/v1/orders/oROUTE/items/ROUTEa');
    assert.deepEqual(numbers('ROUTE'), ['ROUTE-2', 'ROUTE-3']);
});

test('a new order gets the numbers of the server only', async () => {
    const { id, internalOrderNumber, ...sent } = order('NEW', [fresh('TAKEN-1'), fresh('TAKEN-1'), line('q', 'mine')]);
    const made = await send('POST', '/api/v1/orders', sent);
    assert.deepEqual(numbers(made.id), [1, 2, 3].map((n) => `${made.internalOrderNumber}-${n}`));
});

test('lines sent back without their ids are known by their number; a line with an unknown id is new', async () => {
    assert.deepEqual(await save('NOID', ([a, b]) => [fresh(' NOID-2 ', { description: b.description }), fresh('NOID-1', { description: a.description }), fresh('NOID-1')]), ['NOID-2', 'NOID-1', 'NOID-3']);
    assert.deepEqual(await save('UNKNOWN', ([a]) => [a, line('other', 'UNKNOWN-9')]), ['UNKNOWN-1', 'UNKNOWN-2']);
});

test('a removed line, a line sent twice and a save without lines', async () => {
    assert.deepEqual(await save('GONE', (l) => [l[1]]), ['GONE-2']);
    assert.deepEqual(await save('TWICE', ([a, b]) => [a, b, { ...a, id: '' }]), ['TWICE-1', 'TWICE-2', 'TWICE-3']);
    await send('PUT', '/api/v1/orders/oNOLIST', { projectName: 'new' });
    assert.deepEqual(numbers('NOLIST'), ['NOLIST-1', 'NOLIST-2']);
});

test('older numbers stay as they are: shared by two lines, written by hand, a number', async () => {
    assert.deepEqual(await save('SHARED', (l) => l), ['SHARED-1', 'SHARED-1']);
    assert.deepEqual(await save('OWN', ([a, b]) => [{ ...a, orderNumber: 'OWN-1' }, { ...b, orderNumber: '12' }, fresh('HAND 7')]), ['HAND 7', 12, 'OWN-3']);
});
