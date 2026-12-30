// node live.mjs <tree> <port> [section] : FB12270-FB12275 (t208 g1), started by run.sh. Made-up data in an own temp folder.
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual as eq } from 'node:util';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [tree, port, only] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}/api/v1`, PW = randomUUID();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12270-')), DB = path.join(dir, 'db.json');
fs.writeFileSync(DB, JSON.stringify({ settings: [{ id: 'system_settings' }], userGroups: [{ id: 'g1', name: 'a', roles: ['admin'] }],
    users: [{ id: 'u1', username: 'boss', password: createHash('sha256').update(PW).digest('hex'), roles: ['admin'], groupIds: ['g1'] }],
    customers: [], suppliers: [{ id: 'v', name: 'Deleted Suppliers', isDeletedSupplier: true, priceList: [], logs: [] }], orders: [] }));
let proc, cookie, n = 0;
const call = async (m, u, b) => {
    const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', 'x-user': 'boss', cookie }, body: b && JSON.stringify(b) });
    return { s: r.status, j: await r.json().catch(() => null) };
};
const start = async () => {
    proc = spawn('node', ['server.js'], { cwd: tree, env: { ...process.env, DB_PATH: DB, PORT: port }, stdio: 'ignore' });
    for (let i = 0; i < 150; i++) { try { await fetch(base + '/customers'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
    const li = await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: PW }) });
    cookie = (li.headers.get('set-cookie') || '').split(';')[0];
};
const stop = () => new Promise(r => { proc.once('exit', r); proc.kill(); });
const P = o => ({ partNumber: 'PN-1', description: 'Bolt', price: 5, currency: 'L.E.', ...o });
const NONE = '(no part number or description)';
// a supplier stored with `list`, saved with `sent`: status, the parts named as added, the list stored as sent, 'Profile updated' last
const save = async (list, sent, more) => {
    const c = await call('POST', '/suppliers', { name: `Supp ${++n}`, priceList: list });
    const r = await call('PUT', `/suppliers/${c.j.id}`, { priceList: sent, ...more });
    if (r.s !== 200) return { s: r.s };
    const m = r.j.logs.map(l => l.message);
    return { id: c.j.id, s: r.s, m, logs: r.j.logs, added: m.filter(x => x.startsWith('Part added')).map(x => x.replace('Part added to price list: ', '')), kept: eq(r.j.priceList, sent) && m.at(-1) === 'Profile updated' };
};
let ok = 0, all = 0;
const check = (name, got, want) => { all++; if (eq(got, want)) ok++; else console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const lines = async (name, list, sent, want) => { const r = await save(list, sent); check(name, [r.s, r.added, r.kept], [200, want, true]); return r; };
const S = {
    A: async () => { // FB12270 nothing new, the part has no id in one of the two lists
        await lines('A1 price change', [P()], [P({ price: 6 })], []);
        await lines('A2 uploaded again with new ids', [P(), P({ partNumber: 'PN-2' })], [P({ id: 'x1', price: 6 }), P({ id: 'x2', partNumber: 'PN-2' })], []);
        await lines('A3 number in other case and blanks', [P()], [P({ partNumber: ' pn-1 ' })], []);
        await lines('A4 id lost', [P({ id: 'a' })], [P({ price: 7 })], []);
        await lines('A5 number added to a part that had only a description', [{ description: 'Nut', price: 1 }], [{ partNumber: 'PN-9', description: 'nut', price: 1 }], []);
        await lines('A6 other order of parts', [P(), P({ partNumber: 'PN-2' })], [P({ partNumber: 'PN-2', price: 1 }), P({ price: 2 })], []);
        await lines('A7 id 5 sent as "5"', [P({ id: 5 })], [P({ id: '5' })], []);
        await lines('A8 part number 5 sent as "5"', [P({ partNumber: 5 })], [P({ partNumber: '5' })], []);
    },
    B: async () => { // FB12271 really new parts get one line each, in the order sent
        await lines('B1 new beside a changed one', [P()], [P({ price: 6 }), P({ id: 'a', partNumber: 'PN-2' }), { id: 'b', description: 'Nut' }], ['PN-2', 'Nut']);
        await lines('B2 other id, same number', [P({ id: 'a' })], [P({ id: 'a' }), P({ id: 'b' })], ['PN-1']);
        await lines('B3 other number, same description', [P()], [P(), P({ partNumber: 'PN-2' })], ['PN-2']);
        await lines('B4 second copy', [P()], [P(), P()], ['PN-1']);
        await lines('B5 ids "a" and "A"', [P({ id: 'a' })], [P({ id: 'A' })], ['PN-1']);
        await lines('B6 first parts', [], [P({ id: 'a' }), P({ id: 'b', partNumber: 'PN-2' })], ['PN-1', 'PN-2']);
    },
    C: async () => { // FB12272 the name in the line
        await lines('C1 neither number nor description', [], [{ id: 'n', price: 1 }], [NONE]);
        await lines('C2 blanks only', [], [{ id: 'n', partNumber: '  ', description: ' ' }], [NONE]);
        await lines('C3 number that is an object', [], [P({ id: 'n', partNumber: { toString: 'x' } })], ['Bolt']);
        await lines('C4 both are objects', [], [{ id: 'n', partNumber: { toString: 'x' }, description: { a: 1 } }], [NONE]);
        await lines('C5 number 0', [], [P({ id: 'n', partNumber: 0 })], ['0']);
        await lines('C6 null number', [], [P({ id: 'n', partNumber: null })], ['Bolt']);
    },
    D: async () => { // FB12273 odd lists are saved as before, without a line and without an error
        for (const [i, v] of [null, 'x', 5, {}, [null, 'x', 5, [P()]]].entries()) { const r = await save([P()], v); check(`D${i + 1} ${JSON.stringify(v)}`, [r.s, r.added], [200, []]); }
        const r = await save([P()], undefined); check('D6 no list sent', [r.s, r.added], [200, []]);
    },
    E: async () => { // FB12274 only the server writes the history; it stays after a restart
        const r = await save([P()], [P({ price: 6 }), P({ id: 'n', partNumber: 'PN-2' })], { logs: [{ message: 'forged' }] });
        check('E1 forged history ignored', [r.s, r.added, r.m.includes('forged')], [200, ['PN-2'], false]);
        const w = await call('PUT', `/suppliers/${r.id}`, { logs: [] });
        check('E2 history not wiped', [w.s, w.j.logs.slice(0, r.logs.length).map(l => l.message)], [200, r.m]);
        await new Promise(x => setTimeout(x, 1500)); await stop(); await start();
        const g = (await call('GET', '/suppliers')).j, one = (Array.isArray(g) ? g : g.data || []).find(s => s.id === r.id);
        check('E3 same after a restart', one?.logs.map(l => l.message), w.j.logs.map(l => l.message));
    },
    F: async () => { // FB12275 neighbours: the deleted suppliers record, the add and delete part buttons, a customer
        const v = await call('PUT', '/suppliers/v', { priceList: [P({ id: 'z' })] });
        check('F1 deleted suppliers record', v.j.logs.map(l => l.message), ['Profile updated']);
        const r = await save([], []);
        const a = await call('POST', `/suppliers/${r.id}/parts`, P({ partNumber: 'PN-7' }));
        const s1 = (await call('PUT', `/suppliers/${r.id}`, { name: 'Renamed' })).j;
        check('F2 add part gives one line', [a.s < 300, s1.logs.filter(l => /PN-7/.test(l.message)).length], [true, 1]);
        const s2 = (await call('PUT', `/suppliers/${r.id}`, { priceList: s1.priceList.map(p => ({ ...p, price: 9 })) })).j;
        check('F3 price change after it gives none', [s2.logs.filter(l => /PN-7/.test(l.message)).length, s2.priceList[0].price], [1, 9]);
        const c = await call('POST', '/customers', { name: 'Cust' });
        const u = await call('PUT', `/customers/${c.j.id}`, { priceList: [P()] });
        check('F4 a customer gets no part line', [u.s, u.j.logs.some(l => l.message.startsWith('Part added'))], [200, false]);
    },
};
try { await start(); for (const k of Object.keys(S)) if (!only || only === k) await S[k](); } catch (e) { all++; console.log('ERROR', e.message); } finally { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${ok} of ${all} cases passed`);
process.exit(ok === all ? 0 : 1);
