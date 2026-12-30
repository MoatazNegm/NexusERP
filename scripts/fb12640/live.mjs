// node live.mjs <tree> <port> [section] : FB12640-FB12645 (t215), started by run.sh. Made-up data in an own temp folder.
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual as eq } from 'node:util';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [tree, port, only] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}/api/v1`, PW = randomUUID();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12640-')), DB = path.join(dir, 'db.json');
const old = [{ timestamp: '2026-01-02T03:04:05.000Z', message: 'opened', user: 'sam' }];
const odd = { empty: [], nul: null, text: 'old', object: { a: 1 } }; // stored histories that are not a filled list
const user = (id, username, roles) => ({ id, username, password: createHash('sha256').update(PW).digest('hex'), roles, groupIds: [] });
fs.writeFileSync(DB, JSON.stringify({ settings: [{ id: 'system_settings' }], userGroups: [],
    users: [user('u1', 'boss', ['admin']), user('u2', 'eve', ['crm']), user('u3', 'none', [])],
    customers: [], suppliers: [], orders: [], modules: [{ id: 'm1', logs: old }], contracts: [{ id: 'c1', logs: old }], notifications: [{ id: 'n1', logs: old }],
    procurement: [{ id: 'p1', note: 'a', logs: old }, { id: 'p2', note: 'a' }, ...Object.entries(odd).map(([k, logs]) => ({ id: k, note: 'a', logs }))] }));
let proc; const cookies = {};
const call = async (m, u, b, who = 'boss') => {
    const headers = { 'content-type': 'application/json', ...(who && { 'x-user': who, cookie: cookies[who] }) };
    const r = await fetch(base + u, { method: m, headers, body: typeof b === 'string' ? b : b && JSON.stringify(b) });
    return { s: r.status, j: await r.json().catch(() => null) };
};
const start = async () => {
    proc = spawn('node', ['server.js'], { cwd: tree, env: { ...process.env, DB_PATH: DB, PORT: port }, stdio: 'ignore' });
    for (let i = 0; i < 150; i++) { try { await fetch(base + '/customers'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
    for (const username of ['boss', 'eve', 'none']) {
        const li = await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PW }) });
        cookies[username] = (li.headers.get('set-cookie') || '').split(';')[0];
    }
};
const stop = () => new Promise(r => { proc.once('exit', r); proc.kill(); });
const one = async (id, col = 'procurement') => { const g = (await call('GET', `/${col}`)).j; return (Array.isArray(g) ? g : g.data || []).find(x => x.id === id); };
const forged = [[{ message: 'forged' }], [], null, 'text', 7, { a: 1 }, false];
let ok = 0, all = 0;
const check = (name, got, want) => { all++; if (eq(got, want)) ok++; else console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const S = {
    A: async () => { // FB12640 a save never changes the stored history
        for (const who of ['boss', 'eve']) for (const [i, logs] of forged.entries()) {
            const r = await call('PUT', '/procurement/p1', { note: `${who}${i}`, logs }, who);
            check(`A ${who} ${JSON.stringify(logs)}`, [r.s, r.j?.logs, await one('p1')], [200, old, { id: 'p1', note: `${who}${i}`, logs: old }]);
        }
    },
    B: async () => { // FB12641 a new record has no history
        for (const [i, logs] of forged.entries()) {
            const r = await call('POST', '/procurement', { id: `new${i}`, note: 'x', logs }, 'eve');
            check(`B ${JSON.stringify(logs)}`, [r.s, r.j && 'logs' in r.j, await one(`new${i}`)], [201, false, { id: `new${i}`, note: 'x' }]);
        }
    },
    C: async () => { // FB12642 records without a history, or with an odd one, stay as they are
        const r = await call('PUT', '/procurement/p2', { note: 'b', logs: forged[0] });
        check('C none stored', [r.s, await one('p2')], [200, { id: 'p2', note: 'b' }]);
        for (const [id, logs] of Object.entries(odd)) {
            const u = await call('PUT', `/procurement/${id}`, { note: 'b', logs: forged[0] });
            check(`C stored ${id}`, [u.s, await one(id)], [200, { id, note: 'b', logs }]);
        }
    },
    D: async () => { // FB12643 a history hidden under the key __proto__
        const hidden = id => `{"id":"${id}","note":"h","__proto__":{"logs":[{"message":"forged"}]}}`;
        const c = await call('POST', '/procurement', hidden('h1')), u = await call('PUT', '/procurement/p2', hidden('p2'));
        check('D statuses', [c.s, u.s], [201, 200]);
        for (const id of ['h1', 'p2']) check(`D ${id}`, JSON.stringify(await one(id)).includes('forged'), false);
    },
    E: async () => { // FB12644 the refusals and the other fields are as before, the history is there after a restart
        const r = await call('PUT', '/procurement/p1', { note: 'kept', extra: { q: 3 } });
        check('E other fields', [r.s, r.j], [200, { id: 'p1', note: 'kept', logs: old, extra: { q: 3 } }]);
        check('E missing id', (await call('PUT', '/procurement/nope', { logs: [] })).s, 404);
        check('E no role', [(await call('PUT', '/procurement/p1', { logs: [] }, 'none')).s, (await call('POST', '/procurement', { logs: [] }, 'none')).s], [403, 403]);
        check('E no identity', [(await call('PUT', '/procurement/p1', { logs: [] }, null)).s, (await call('POST', '/procurement', { logs: [] }, null)).s], [401, 401]);
        await new Promise(x => setTimeout(x, 1500)); await stop(); await start();
        check('E after a restart', await one('p1'), r.j);
    },
    F: async () => { // FB12645 neighbours: the other kinds behave as before
        for (const [col, id] of [['modules', 'm1'], ['contracts', 'c1'], ['notifications', 'n1']]) {
            const r = await call('PUT', `/${col}/${id}`, { note: 'b', logs: [] });
            check(`F ${col}`, [r.s, r.j?.logs], [200, old]);
        }
        for (const col of ['customers', 'suppliers']) {
            const c = await call('POST', `/${col}`, { name: `Made up ${col}`, logs: forged[0] });
            const u = await call('PUT', `/${col}/${c.j.id}`, { logs: [] });
            check(`F ${col}`, [c.j.logs.map(l => l.message), u.j.logs.map(l => l.message)], [['Entity registered'], ['Entity registered', 'Profile updated']]);
        }
    },
};
try { await start(); for (const k of Object.keys(S)) if (!only || only === k) await S[k](); } catch (e) { all++; console.log('ERROR', e.message); } finally { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${ok} of ${all} cases passed`);
process.exit(ok === all ? 0 : 1);
