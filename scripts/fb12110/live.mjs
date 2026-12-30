// FB12110-FB12116 (t158): an entry of an order's lines that is no line never costs stored data. node live.mjs <tree> [sections]
// Runs a copy of the tree (the start-up sweep reads files beside server.js). Made-up data, sign-in made at run time.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const src = path.resolve(process.argv[2]); const only = process.argv[3] || 'ABCDEFG';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12110-')); const app = path.join(dir, 'app');
fs.cpSync(src, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets)$/.test(path.relative(src, f)) && !/^db\./.test(path.relative(src, f)) });
fs.symlinkSync(fs.realpathSync(path.join(src, 'node_modules')), path.join(app, 'node_modules'));
const DB = path.join(dir, 'db.json'), BAK = DB + '.local.bak';
const secret = crypto.randomBytes(12).toString('hex');
const boss = { id: 'u1', username: 'boss', password: crypto.createHash('sha256').update(secret).digest('hex'), roles: ['admin'], role: 'admin' };
let child, base, cookie = '', log = '', ok = 0, all = 0;
const write = (f, d) => fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d));
const read = (f = DB) => JSON.parse(fs.readFileSync(f, 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (name, good, seen) => { all += 1; if (good) ok += 1; else console.log(`FAIL ${name} ${seen === undefined ? '' : JSON.stringify(seen).slice(0, 200)}`); };
async function call(method, url, body) {
  const r = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', 'x-user': 'boss', cookie }, body: body && JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); }
  return { status: r.status, body: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
async function start() {
  const port = 20000 + Math.floor(Math.random() * 20000); base = `http://127.0.0.1:${port}/api/v1`; log = '';
  child = spawn('node', ['server.js'], { cwd: app, env: { ...process.env, DB_PATH: DB, PORT: String(port), UPLOADS_PATH: path.join(dir, 'up') } });
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 300; i++) { await new Promise(r => setTimeout(r, 100)); try { await fetch(`${base}/none`); return; } catch {} }
  throw new Error('no start: ' + log.slice(-1500));
}
const stop = () => new Promise(r => { child.once('exit', r); child.kill(); });
async function signIn() { const r = await call('POST', '/login', { username: 'boss', password: secret }); if (r.cookie) cookie = r.cookie; return r.status; }

const part = (o = {}) => ({ id: 'c1', description: 'bolt', componentNumber: 'B1', quantity: 4, unit: 'pcs', unitCost: 1, source: 'STOCK', status: 'RESERVED', inventoryItemId: 'r1', ...o });
const line = (id, o = {}) => ({ id, description: 'frame ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 10, productionType: 'MANUFACTURING', components: [], ...o });
const order = (id, items, o = {}) => ({ id, internalOrderNumber: 'N-' + id, customerName: 'Acme', customerReferenceNumber: 'R-' + id, status: 'LOGGED', orderDate: '2026-01-05', items, logs: [], ...o });
const data = (orders, version) => ({ users: [boss], settings: version === undefined ? [] : [{ id: 'system_settings', dbSchemaVersion: version }], customers: [{ id: 'k1', name: 'Acme' }], suppliers: [],
  inventory: [{ id: 'r1', sku: 'S1', description: 'bolt', quantityInStock: 14, quantityReserved: 4, unit: 'pcs' }], orders });
const get = (id, f) => (read(f).orders || []).find(o => o.id === id);
const REMOVED = /^Entry (\d+) of the order lines was no line and was removed: (.*)$/;
const removedOf = o => (Array.isArray(o?.logs) ? o.logs : []).map(l => REMOVED.exec(l?.message || '')).filter(Boolean).map(m => [Number(m[1]), m[2]]);
const list = async () => { const r = await call('GET', '/orders'); return [r.status, Array.isArray(r.body) ? r.body.map(o => o.id) : r.body]; };

const sections = {
  // the newer data survives: an older copy lies beside the file, then something else is saved
  async A() {
    for (const [name, odd, text] of [['null', null, 'null'], ['number', 5, '5'], ['zero', 0, '0'], ['text', 'x', '"x"'], ['empty text', '', '""'], ['true', true, 'true'], ['false', false, 'false']]) for (const v of [undefined, 3, 7]) {
      const n = `A ${name} version ${v}`;
      write(BAK, data([order('A', [line('L1')]), order('B', [line('L2')])], v));
      write(DB, data([order('A', [odd, line('L1', { components: [part()] })]), order('B', [line('L2')]), order('NEW', [line('L9')])], v));
      check(n + ' sign-in', await signIn() === 200);
      check(n + ' list', same(await list(), [200, ['A', 'B', 'NEW']]));
      const s = await call('PUT', '/orders/B', { notes: 'two' }); check(n + ' save', s.status === 200, s);
      check(n + ' stored orders', same(read().orders.map(o => o.id), ['A', 'B', 'NEW']), read().orders.map(o => o.id));
      check(n + ' lines', same(get('A')?.items.map(i => i?.id), ['L1']), get('A')?.items);
      check(n + ' part kept', get('A')?.items[0]?.components?.[0]?.quantity === 4);
      check(n + ' history', same(removedOf(get('A')), [[1, text]]), get('A')?.logs);
      check(n + ' stock', read().inventory[0].quantityReserved === 4 && read().inventory[0].quantityInStock === 14, read().inventory[0]);
    }
  },
  // several entries on two orders: each noted at its place, once; numbers from the stored place
  async B() {
    write(DB, data([order('A', [null, line('L1'), 7, line('L2', { orderNumber: 'KEEP' }), 'x', line('L3', { orderNumber: '' })]), order('B', [line('M1'), null], { status: 'TECHNICAL_REVIEW' }), order('C', [null])])); await signIn();
    for (let i = 0; i < 3; i++) await list();
    check('B places', same(removedOf(get('A')), [[1, 'null'], [3, '7'], [5, '"x"']]), get('A').logs);
    check('B numbers', same(get('A').items.map(i => i?.orderNumber), ['N-A-2', 'KEEP', 'N-A-6']), get('A').items.map(i => i?.orderNumber));
    check('B second order', same(removedOf(get('B')), [[2, 'null']]) && get('B').items.length === 1 && get('B').items[0].orderNumber === 'N-B-1', get('B'));
    check('B status and user in history', get('B').logs.some(l => l.status === 'TECHNICAL_REVIEW' && l.user === 'System' && !isNaN(Date.parse(l.timestamp))), get('B').logs);
    check('B order with only such an entry', get('C')?.items.length === 0 && same(removedOf(get('C')), [[1, 'null']]), get('C'));
    const r = await call('PUT', '/orders/A', { items: get('A').items, notes: 'n' }); check('B order can be saved', r.status === 200 && get('A').notes === 'n', r);
    check('B still one entry each', removedOf(get('A')).length === 3);
    const bad = await call('PUT', '/orders/A', { items: [null, ...get('A').items] }); check('B save with such an entry refused', bad.status === 400, bad.status);
  },
  // the file itself is broken: the copy is handed out clean, the same each time, and nothing is written
  async C() {
    write(DB, data([])); await signIn();
    const t = new Date('2026-01-05T08:00:00.000Z'); write(BAK, data([order('A', [null, line('L1')])])); fs.utimesSync(BAK, t, t); const copy = fs.readFileSync(BAK, 'utf8');
    write(DB, '{ broken');
    const a = await call('GET', '/orders'), b = await call('GET', '/orders');
    check('C list', a.status === 200 && same(a.body[0]?.items?.map(i => i?.id), ['L1']), a);
    check('C history has the time of the copy', a.body[0]?.logs?.some(l => REMOVED.test(l.message) && l.timestamp === t.toISOString()), a.body[0]?.logs);
    check('C same answer twice', same(a.body, b.body)); check('C nothing written', fs.readFileSync(DB, 'utf8') === '{ broken' && fs.readFileSync(BAK, 'utf8') === copy);
  },
  // data without such an entry: a read writes nothing, the old rules stay
  async D() {
    write(DB, data([order('A', [line('L1', { components: [null, part()] }), {}]), order('B', [line('L2')])])); await signIn(); await list();
    const text = fs.readFileSync(DB, 'utf8'), at = fs.statSync(DB).mtimeMs; await list(); await call('GET', '/orders/A');
    check('D no write', fs.readFileSync(DB, 'utf8') === text && fs.statSync(DB).mtimeMs === at);
    check('D null part and empty object stay', get('A').items.length === 2 && get('A').items[0].components[0] === null, get('A').items);
    check('D no history entry', removedOf(get('A')).length === 0); check('D number', get('A').items[0].orderNumber === 'N-A-1');
    write(DB, data([order('A', [line('L1'), []])])); await signIn(); await list();
    check('D a list in the lines stays', get('A').items.length === 2 && Array.isArray(get('A').items[1]) && removedOf(get('A')).length === 0, get('A').items);
  },
  // histories that are stored as something else than a list keep their value
  async E() {
    for (const [name, logs, first] of [['text', 'old text', 'old text'], ['object', { a: 1 }, { a: 1 }], ['none', undefined], ['null', null]]) {
      write(DB, data([order('A', [null, line('L1')], { logs })])); await signIn(); await list();
      const l = get('A')?.logs || []; check(`E ${name} entry`, removedOf(get('A')).length === 1, l); check(`E ${name} value`, first === undefined ? l.length === 1 : same(l[0], first) && l.length === 2, l);
    }
  },
  // the start-up sweep over sandbox files, and the live file at start
  async F() {
    await stop(); const box = path.join(app, 'db.sandbox.t158.json'); const orders = () => [order('A', [null, line('L1')]), order('B', [line('L2')])];
    write(box, data(orders())); write(DB, data([...orders(), order('NEW', [line('L9')])])); write(BAK, data(orders()));
    await start(); for (let i = 0; i < 100 && !/Sandbox startup sweep/.test(log); i++) await new Promise(r => setTimeout(r, 100));
    check('F sweep without error', /0 errored \(of 1 total\)/.test(log), (/Sandbox startup sweep.*/.exec(log) || [])[0]);
    check('F sandbox file clean', same(get('A', box)?.items.map(i => i?.id), ['L1']) && same(removedOf(get('A', box)), [[1, 'null']]), get('A', box));
    await signIn(); check('F live list after start', same(await list(), [200, ['A', 'B', 'NEW']])); check('F live history once', removedOf(get('A')).length === 1);
    const once = fs.readFileSync(box, 'utf8'); await stop(); await start(); await new Promise(r => setTimeout(r, 1500));
    check('F second start leaves the sandbox file orders', same(JSON.parse(once).orders, read(box).orders)); fs.rmSync(box); await signIn();
  },
  // the save after the clean-up fails (data file read-only): the newest data is still handed out, never the older copy
  async G() {
    write(DB, data([order('A', [line('L1')])])); await signIn(); await list();
    write(BAK, data([order('OLD', [line('L0')])]));
    write(DB, data([order('A', [null, line('L1')]), order('NEW', [line('L9')])])); const text = fs.readFileSync(DB, 'utf8');
    execFileSync('mount', ['--bind', DB, DB]); execFileSync('mount', ['-o', 'remount,ro,bind', DB]); // private mount space of run.sh
    try {
      const l = await list(), again = await list(); check('G newest data', same(l, [200, ['A', 'NEW']]) && same(again, l), l);
      check('G file untouched', fs.readFileSync(DB, 'utf8') === text);
    } finally { execFileSync('umount', [DB]); }
    const l = await list(); check('G saved by the next read', l[0] === 200 && same(removedOf(get('A')), [[1, 'null']]) && same(read().orders.map(o => o.id), ['A', 'NEW']), l);
  },
};
write(DB, data([]));
try { await start(); for (const s of only) { const a = all, o = ok; await sections[s](); console.log(`section ${s}: ${ok - o} of ${all - a}`); } }
catch (e) { all += 1; console.log('FAIL stopped', e.message); }
finally { child?.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${ok} of ${all} cases passed`); process.exit(ok === all ? 0 : 1);
