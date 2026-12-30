// The history lines of the supplier part routes (add, change, remove) name the part by its number, else its description.
// Runs the real server.js on made-up data: own data folder, own port, Turso off, mail off.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { createHash, randomUUID } from 'node:crypto'; import { createServer } from 'node:net';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PW = randomUUID();
const NONE = '(no part number or description)';
let dir, server, base, cookie;
const call = async (method, url, body) => {
    const r = await fetch(base + '/api/v1' + url, { method, headers: { 'content-type': 'application/json', 'x-user': 'boss', cookie }, body: body && JSON.stringify(body) });
    return { code: r.status, body: await r.json().catch(() => ({})), headers: r.headers };
};
const newSupplier = async () => (await call('POST', '/suppliers', { name: 'Supp ' + randomUUID(), priceList: [] })).body.id;
const lines = s => (s.logs || []).filter(l => l.message.startsWith('Part ')).map(l => l.message);

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-names-'));
    const dbFile = path.join(dir, 'db.json');
    fs.writeFileSync(dbFile, JSON.stringify({
        settings: [{ id: 'system_settings', emailAlertsEnabled: false, useTurso: false, storageBackend: 'local' }], userGroups: [{ id: 'g1', name: 'a', roles: ['admin'] }],
        users: [{ id: 'u1', username: 'boss', password: createHash('sha256').update(PW).digest('hex'), roles: ['admin'], groupIds: ['g1'] }], customers: [], suppliers: [], orders: []
    }));
    const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: dir, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DB_PATH: dbFile, UPLOADS_PATH: path.join(dir, 'uploads'), TURSO_ENABLED: '0' } });
    let up = false;
    for (let i = 0; i < 240 && !up; i++) {
        if (server.exitCode !== null) throw new Error('server.js ended with code ' + server.exitCode);
        up = await fetch(base + '/api/health').then(r => r.ok, () => false);
        if (!up) await new Promise(r => setTimeout(r, 500));
    }
    assert.ok(up, 'server.js did not answer');
    const r = await call('POST', '/login', { username: 'boss', password: PW });
    assert.equal(r.code, 200);
    cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
});
after(async () => {
    if (server && server.exitCode === null) { const end = new Promise(r => server.once('exit', r)); server.kill('SIGKILL'); await end; }
    fs.rmSync(dir, { recursive: true, force: true });
});

for (const [name, body, label] of [
    ['a part number', { partNumber: 'PN-1', description: 'Bolt' }, 'PN-1'],
    ['only a description', { description: 'Bolt' }, 'Bolt'],
    ['a blank number and a description', { partNumber: '  ', description: ' Bolt ' }, 'Bolt'],
    ['neither number nor description', {}, NONE]
]) {
    test('add, change and remove name a part with ' + name, async () => {
        const id = await newSupplier();
        const add = await call('POST', `/suppliers/${id}/parts`, { id: 'p1', ...body });
        assert.equal(add.code, 201);
        const put = await call('PUT', `/suppliers/${id}/parts/p1`, { unitCost: 5 });
        assert.equal(put.code, 200);
        assert.equal(put.body.priceList[0].partNumber, (body.partNumber || '').trim());
        assert.equal(put.body.priceList[0].description, (body.description || '').trim());
        const del = await call('DELETE', `/suppliers/${id}/parts/p1`);
        assert.equal(del.code, 200);
        assert.deepEqual(lines(del.body.supplier), [`Part added to price list: ${label}`, `Part updated in price list: ${label}`, `Part removed from price list: ${label}`]);
    });
}

test('a change is named by the part after the change', async () => {
    const id = await newSupplier();
    await call('POST', `/suppliers/${id}/parts`, { id: 'p1', partNumber: 'A-1', description: 'Bolt' });
    let r;
    for (const b of [{ partNumber: 'B-2' }, { partNumber: '' }, { description: '' }]) r = await call('PUT', `/suppliers/${id}/parts/p1`, b);
    assert.deepEqual(lines(r.body).slice(1), ['B-2', 'Bolt', NONE].map(l => `Part updated in price list: ${l}`));
});

test('a refused call writes no history line', async () => {
    const id = await newSupplier();
    await call('POST', `/suppliers/${id}/parts`, { id: 'p1', partNumber: 'A-1' });
    assert.equal((await call('POST', `/suppliers/${id}/parts`, { partNumber: 'a-1' })).code, 400);
    assert.equal((await call('PUT', `/suppliers/${id}/parts/no`, {})).code, 404);
    assert.equal((await call('DELETE', `/suppliers/${id}/parts/no`)).code, 404);
    const r = await call('PUT', `/suppliers/${id}`, { name: 'Renamed ' + id });
    assert.deepEqual(lines(r.body), ['Part added to price list: A-1']);
});
