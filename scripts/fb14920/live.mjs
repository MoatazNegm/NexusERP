// FB14920 to FB14929 (t268)
// Live check: the real server.js on made-up data, on small disks in memory that are filled up. Started by small.sh only.
// node live.mjs <app tree with npm packages> [port] [filter]. The login is made per run. Ends with ALL OK, or exit 1.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { storeServer } from './store.mjs';

const [, , APP0, PORT0 = '5700', ONLY = ''] = process.argv;
const APP = path.resolve(APP0), D = '/tmp/small', T = '2026-01-02T00:00:00.000Z';
for (const d of ['data', 'app', 'other', 'up']) { const s = fs.statfsSync(`${D}/${d}`); assert(s.blocks * s.bsize <= 9e6, 'not a small disk: ' + d); }
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(APP, 'server.js'), 'utf8'))[1]);
const PW = crypto.randomBytes(12).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
const free = d => { const s = fs.statfsSync(d); return s.bavail * s.bsize; };
const fill = (d, leave) => { const n = free(d) - leave; if (n > 0) fs.appendFileSync(d + '/filler', Buffer.alloc(n, 1)); };
const empty = d => fs.rmSync(d + '/filler', { force: true });
const part = (id, o = {}) => ({ id, description: 'part ' + id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...o });
const order = (id, o = {}) => ({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', logs: [], payments: [],
  items: [{ id: id + '_l1', description: 'thing', quantity: 1, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components: [part(id + '_p1')] }], ...o });
const user = (n, roles = ['admin', 'management', 'procurement', 'finance']) => ({ id: 'u_' + n, username: n, name: n, roles, password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true });
const data = (more = {}) => ({ settings: [{ id: 's', dbSchemaVersion: V, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, aiProvider: 'gemini' }], modules: [], userGroups: [{ id: 'g1', name: 'Review', roles: [], permissions: { canApproveTechReview: true } }], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], supplierInvoices: [], procurement: [],
  customers: [{ id: 'c1', name: 'Customer One', logs: [], walletBalances: {}, walletBalance: 0 }], suppliers: [{ id: 's1', name: 'Alpha', priceList: [] }], users: [user('adm1'), { ...user('rev1', ['technical']), groupIds: ['g1'] }],
  orders: Array.from({ length: 300 }, (_, i) => order('o' + i, { note: 'n'.repeat(1500), ...(i === 2 ? { status: 'LOGGED', technicalReviewFinishedAt: null } : {}) })), ...more });

let nextPort = Number(PORT0);
const SECOND = /const DATA_DIR = /.test(fs.readFileSync(path.join(APP, 'server.js'), 'utf8'));
async function start({ app = APP, file = D + '/data/db.json', env: more = {}, wait = true } = {}) {
  const port = nextPort++, BASE = `http://127.0.0.1:${port}`;
  if (SECOND && app !== APP) { const l = app + '/db.json'; if (!fs.existsSync(l)) fs.symlinkSync(file, l); file = l; } // there the sandbox files stand beside the live file: it is a link to its own disk then
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
  const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: '/tmp/up', TURSO_ENABLED: '0', STRICT_REMOTE: '0', ...more } });
  let out = '', cookie; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
  const gone = new Promise(r => srv.on('exit', r));
  const http = async (m, u, b, h = {}) => { const r = await fetch(BASE + u, { method: m, headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json', 'x-user': 'adm1', ...h }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} const c = r.headers.get('set-cookie')?.split(';')[0]; if (c && cookie && !('cookie' in h)) cookie = c; return { s: r.status, j, t, c }; };
  const s = { http, file, BASE, cookie: () => cookie, out: () => out, stop: async (sig = 'SIGKILL') => { srv.kill(sig); await gone; } };
  for (let i = 0; i < 300; i++) { await sleep(100); try { await http('GET', '/api/health'); break; } catch { if (srv.exitCode !== null) throw new Error(out.slice(-1500)); } }
  if (wait) { const r = await http('POST', '/api/v1/login', { username: 'adm1', password: PW }); cookie = r.c; if (!cookie) { await s.stop(); throw new Error(r.t + out.slice(-1500)); } await sleep(300); }
  return s;
}
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return 'CUT OFF (' + e.message.slice(0, 50) + ', ' + (fs.existsSync(f) ? fs.statSync(f).size : 'no') + ' bytes)'; } };
const text = f => fs.readFileSync(f, 'utf8');
const whole = (f, n = 300) => { const d = read(f); assert.equal(typeof d === 'string' ? d : d.orders?.length, n, path.basename(f)); return d; };
const left = d => fs.readdirSync(d).filter(n => /\.tmp$/.test(n));
const refused = (r, spaceText = true) => { assert(r.s >= 500, `answers ${r.s} ${r.t.slice(0, 80)}`); if (spaceText) { assert.match(r.j?.error || '', /space/i); assert.match(r.j?.errorAr || '', /مساحة/); } };
const cases = [], add = (name, run) => cases.push({ name, run });
const group = (name, make, list) => add(name, async step => { const s = await make(); try { for (const [n, f] of list) await step(n, () => f(s)); } finally { await s.stop(); } });

const DATA = D + '/data', F = DATA + '/db.json', BAK = F + '.local.bak';
const put = (f = F, d = data()) => { for (const n of fs.readdirSync(path.dirname(f))) if (n !== 'filler') fs.rmSync(path.join(path.dirname(f), n), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); };
// Full disk, then the request; afterwards the disk has room again and the file is put back, so the cases do not depend on each other.
const onFull = (ask, check, room = 100000) => async s => {
  await sleep(50); const was = text(F), bak = fs.existsSync(BAK) ? text(BAK) : null; fill(DATA, room);
  try { const r = await ask(s); assert(text(F) === was, `the data file changed (answer ${r.s}): ` + JSON.stringify(read(F)).slice(0, 90)); await check(r, { was, bak, s }); if (bak !== null) assert(text(BAK) === bak, 'the copy changed'); assert.deepEqual(left(DATA), [], 'left behind'); }
  finally { empty(DATA); for (const n of left(DATA)) fs.rmSync(DATA + '/' + n); fs.writeFileSync(F, was); await s.http('GET', '/api/v1/customers'); }
};
const customer = (s, n) => s.http('POST', '/api/v1/customers', { name: n, note: 'x'.repeat(200000) });
const big = 'y'.repeat(200000);
group('live data', async () => { put(); return start(); }, [
  ['F a new record on a full disk: refused clearly, the file is whole', onFull(s => customer(s, 'Full One'), r => refused(r))],
  ['F an order save on a full disk', onFull(async s => s.http('PUT', '/api/v1/orders/o1', { ...read(F).orders[1], note: big }), r => refused(r))],
  ['F money in, a route that does not look at the result: not shown as saved', onFull(s => s.http('POST', '/api/v1/customers/c1/advance-payment', { amount: 500, memo: big }), async (r, { s }) => { refused(r); const c = (await s.http('GET', '/api/v1/customers')).j; assert.equal(c[0].walletBalance, 0); })],
  ['F money out to a supplier on a full disk', onFull(s => s.http('POST', '/api/v1/supplierPayments', { supplierId: 's1', supplierName: 'Alpha', amount: 100, date: '2026-01-02', memo: big }), r => refused(r))],
  ['F reading goes on while the disk is full', onFull(async s => { await customer(s, 'Full Two'); return s.http('GET', '/api/v1/orders'); }, r => { assert.equal(r.s, 200); assert.equal(r.j.length, 300); })],
  ['F a read that stores something too still answers', async s => { const c = (await s.http('POST', '/api/v1/login', { username: 'rev1', password: PW }, { cookie: 'x=1', 'x-user': 'rev1' })); if (!c.c) throw new Error('sign-in ' + c.t); const get = () => s.http('GET', '/api/v1/orders/o2', undefined, { cookie: c.c, 'x-user': 'rev1' }); await onFull(get, r => { assert.equal(r.s, 200, r.t); assert.equal(r.j.id, 'o2'); }, 0)(s); await get(); assert.equal(whole(F).orders[2].status, 'TECHNICAL_REVIEW'); }],
  ['F a request with a mistake keeps its own answer', onFull(s => s.http('POST', '/api/v1/customers/c1/advance-payment', { amount: -5 }), r => assert.equal(r.s, 400))],
  ['K with room again a save works at once, without the refused one', async s => { const r = await s.http('POST', '/api/v1/customers', { name: 'After' }); assert.equal(r.s, 201, r.t); const n = whole(F).customers.map(c => c.name); assert(n.includes('After') && !n.some(x => /^Full/.test(x)), n.join()); assert.equal(text(F), text(BAK)); assert.deepEqual(left(DATA), []); }],
  ['F room for the new file but not for its copy: saved, the copy is whole', async s => { const size = fs.statSync(F).size; fill(DATA, size + 300000); const b = read(BAK); try { /* the copy must grow over its own blocks */ const r = await s.http('POST', '/api/v1/customers', { name: 'Room One', note: 'x'.repeat(250000) }); assert.equal(r.s, 201, r.t); fill(DATA, 0); const q = await s.http('POST', '/api/v1/customers', { name: 'Room Two' }); refused(q); assert(whole(F).customers.some(c => c.name === 'Room One')); whole(BAK); } finally { empty(DATA); } }],
  ['K two saves at the same moment: both are stored', async s => { const r = await Promise.all(['P1', 'P2', 'P3', 'P4'].map(n => s.http('POST', '/api/v1/customers', { name: n }))); assert.deepEqual(r.map(x => x.s), [201, 201, 201, 201]); const n = whole(F).customers.map(c => c.name); for (const x of ['P1', 'P2', 'P3', 'P4']) assert(n.includes(x)); }],
  ['F rights of the file stay', async s => { fs.chmodSync(F, 0o600); fs.chownSync(F, 1234, 1234); const r = await s.http('POST', '/api/v1/customers', { name: 'Rights' }); assert.equal(r.s, 201); const st = fs.statSync(F); assert.deepEqual([(st.mode & 0o777).toString(8), st.uid, st.gid], ['600', 1234, 1234]); assert.equal((fs.statSync(BAK).mode & 0o077), 0, 'the copy can be read by others'); }],
  ['F what a broken save left is cleared away, a young one and other files stay', async s => { const old = new Date(Date.now() - 3600e3); for (const n of ['db.json.tmp', 'db.json.0123456789ab.tmp']) { fs.writeFileSync(`${DATA}/${n}`, '{"orders":['); fs.utimesSync(`${DATA}/${n}`, old, old); } fs.writeFileSync(`${DATA}/db.json.ba9876543210.tmp`, 'young'); for (const n of ['other.tmp', 'db.json.old.tmp']) { fs.writeFileSync(`${DATA}/${n}`, 'mine'); fs.utimesSync(`${DATA}/${n}`, old, old); } const r = await s.http('POST', '/api/v1/customers', { name: 'Clear' }); assert.equal(r.s, 201); assert.deepEqual(left(DATA).sort(), ['db.json.ba9876543210.tmp', 'db.json.old.tmp', 'other.tmp']); left(DATA).forEach(n => fs.rmSync(`${DATA}/${n}`)); }],
]);
group('the data file is a link to another disk', async () => { put(); fs.rmSync(D + '/other/real.json', { force: true }); fs.copyFileSync(F, D + '/other/real.json'); fs.rmSync(F); fs.symlinkSync(D + '/other/real.json', F); return start(); }, [
  ['F a save goes to the file behind the link, the link stays', async s => { assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Linked' })).s, 201); assert(fs.lstatSync(F).isSymbolicLink(), 'the link is gone'); assert(whole(D + '/other/real.json').customers.some(c => c.name === 'Linked'), 'the file behind the link is old'); }],
  ['F full disk behind the link', async s => { const was = text(F); fill(D + '/other', 100000); try { refused(await customer(s, 'x')); assert(text(F) === was); assert.deepEqual(left(D + '/other'), []); } finally { empty(D + '/other'); } }],
]);
group('the data file has a mount of its own', async () => { put(); fs.copyFileSync(F, D + '/other/mounted.json'); execFileSync('mount', ['--bind', D + '/other/mounted.json', F]); return start(); }, [
  ['K a save works', async s => { assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Mounted' })).s, 201); assert(whole(D + '/other/mounted.json').customers.some(c => c.name === 'Mounted')); assert.deepEqual([...left(DATA), ...left(D + '/other')], []); }],
  ['F full disk: refused, whole', async s => { const was = text(F); fill(D + '/other', 20000); try { refused(await customer(s, 'x')); assert(text(F) === was, 'changed: ' + JSON.stringify(read(F)).slice(0, 80)); } finally { empty(D + '/other'); } }],
  ['F both disks full: refused, whole', async s => { const was = text(F); fill(D + '/other', 0); fill(DATA, 100000); try { refused(await customer(s, 'x')); assert(text(F) === was); assert.deepEqual(left(DATA), []); } finally { empty(D + '/other'); empty(DATA); } }],
]);
add('mount off', async () => { try { execFileSync('umount', [F], { stdio: 'ignore' }); } catch {} });
// The folder of the data file is a link, and the data file in it a relative link: it counts from the folder it really lies in.
group('a linked folder with a relative link in it', async () => { put(); fs.rmSync(D + '/other/vol', { recursive: true, force: true }); for (const d of ['/other/vol/now', '/other/vol/real', '/data/real']) fs.mkdirSync(D + d, { recursive: true }); fs.copyFileSync(F, D + '/other/vol/real/db.json'); fs.symlinkSync(D + '/other/vol/now', DATA + '/d'); fs.symlinkSync('../real/db.json', D + '/other/vol/now/db.json'); return start({ file: DATA + '/d/db.json' }); }, [
  ['F a save goes to the file the system means, and is there when it is read again', async s => { assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Far Link' })).s, 201); assert((await s.http('GET', '/api/v1/customers')).j.some(c => c.name === 'Far Link'), 'saved, but gone when read again'); assert.deepEqual(fs.readdirSync(DATA + '/real'), [], 'stored in another folder'); assert(fs.lstatSync(D + '/other/vol/now/db.json').isSymbolicLink(), 'the link is gone'); assert(whole(D + '/other/vol/real/db.json').customers.some(c => c.name === 'Far Link'), 'the file behind the links is old'); }],
]);
add('F a start on a full disk with older data: the file stays whole', async step => step('start', async () => { const d = data(); d.settings[0].dbSchemaVersion = V - 1; d.orders[3].logs = null; put(F, d); const was = text(F); fill(DATA, 100000); const s = await start({ wait: false }); try { await sleep(1500); assert(text(F) === was, 'changed: ' + JSON.stringify(read(F)).slice(0, 90)); assert.deepEqual(left(DATA), []); } finally { await s.stop(); empty(DATA); } }));
add('F the data file is missing, its copy is there, the disk is full: no cut off file in its place', async step => step('start', async () => { put(); fs.renameSync(F, BAK); const was = text(BAK); fill(DATA, 100000); const s = await start({ wait: false }); try { const n = async () => (await s.http('POST', '/api/v1/login', { username: 'adm1', password: PW })).s; assert.equal(await n(), 200); assert(text(BAK) === was); if (fs.existsSync(F)) whole(F); empty(DATA); assert.equal(await n(), 200); whole(F); } finally { await s.stop(); empty(DATA); } }));
add('K killed in the middle of saves: the file is always whole', async step => step('kill', async () => { put(); for (let i = 0; i < 4; i++) { const s = await start(); let on = true; const run = (async () => { while (on) await s.http('POST', '/api/v1/customers', { name: 'k' + Math.random(), note: 'x'.repeat(3000) }).catch(() => { on = false; }); })(); await sleep(250 + 130 * i); await s.stop(); on = false; await run; whole(F); } }));

// Sandbox: its files lie beside server.js, so a copy of the app stands on a small disk.
const A = D + '/app', SB = A + '/db.sandbox.adm1.json', H = { 'x-sandbox-owner': 'adm1' };
const appCopy = () => { for (const n of fs.readdirSync(A)) fs.rmSync(path.join(A, n), { recursive: true }); for (const n of fs.readdirSync(APP)) { const p = path.join(APP, n); if (/\.js$|^constants\.tsx$|^db\.stub\.json$|^package\.json$/.test(n) && !/^server_/.test(n)) fs.copyFileSync(p, path.join(A, n)); else if (fs.statSync(p).isDirectory()) fs.symlinkSync(p, path.join(A, n)); } };
const sbWas = {}, sbFiles = () => fs.readdirSync(A).filter(n => n.startsWith('db.sandbox.adm1') && !n.endsWith('.tmp'));
const sbFull = (ask, check) => async s => { const was = new Map(sbFiles().map(n => [n, text(A + '/' + n)])); fill(A, 60000); try { await check(await ask(s), was, s); for (const [n, t] of was) { const now = read(`${A}/${n}`); assert.equal(typeof now, 'object', `${n}: ${now}`); if (/json$|bak$/.test(n) && !/journal/.test(n)) assert(text(`${A}/${n}`) === t, n + ' changed'); } assert.deepEqual(left(A), []); } finally { empty(A); for (const n of left(A)) fs.rmSync(`${A}/${n}`); for (const [n, t] of was) fs.writeFileSync(`${A}/${n}`, t); await s.http('GET', '/api/v1/customers', undefined, H); } };
group('sandbox', async () => { put(F, data({ orders: [order('o0')] })); appCopy(); fs.writeFileSync(SB, JSON.stringify(data({ orders: Array.from({ length: 300 }, (_, i) => order('o' + i)) }), null, 2)); const s = await start({ app: A }); assert.equal((await s.http('GET', '/api/v1/orders', undefined, H)).j.length, 300); await sleep(200); return s; }, [
  ['F a save on a full disk', sbFull(s => s.http('POST', '/api/v1/customers', { name: 'x', note: big }, H), r => refused(r))],
  ['F a new sign-in on a full disk: the kept sign-in copy stays whole', sbFull(async s => { await s.http('POST', '/api/v1/customers', { name: 'y', note: big }, H); return s.http('POST', '/api/v1/login', { username: 'adm1', password: PW, environment: 'self' }); }, r => assert(r.s === 200 || r.s >= 500))],
  ['F an emptying that cannot be stored: refused, the files stay', async s => { const up = '/tmp/up/sandbox/adm1'; fs.mkdirSync(up, { recursive: true }); fs.writeFileSync(up + '/a.txt', 'kept'); const was = text(SB); fill(A, 0); try { const r = await s.http('POST', '/api/v1/sandbox/reset', {}, H); refused(r); assert(text(SB) === was, 'data changed'); assert(fs.existsSync(up + '/a.txt'), 'the files are gone'); } finally { empty(A); fs.writeFileSync(SB, was); await s.http('GET', '/api/v1/customers', undefined, H); } }],
  ['K with room: a save and an emptying work', async s => { assert.equal((await s.http('POST', '/api/v1/customers', { name: 'In box' }, H)).s, 201); assert(whole(SB).customers.some(c => c.name === 'In box')); const r = await s.http('POST', '/api/v1/sandbox/reset', {}, H); assert.equal(r.s, 200, r.t); whole(SB, 0); whole(F, 1); }],
]);

// Uploaded files: on a small disk of their own.
const UP = D + '/up', clear = d => { for (const n of fs.readdirSync(d)) fs.rmSync(path.join(d, n), { recursive: true, force: true }); };
const files = d => !fs.existsSync(d) ? {} : Object.fromEntries(fs.readdirSync(d, { recursive: true }).filter(n => n !== 'filler' && fs.statSync(path.join(d, n)).isFile()).sort().map(n => [n, fs.statSync(path.join(d, n)).size]));
const BOX = '/tmp/box/NexusERP_Uploads', HERE = path.dirname(new URL(import.meta.url).pathname), boxPut = (n, size) => { fs.mkdirSync(path.dirname(`${BOX}/${n}`), { recursive: true }); fs.writeFileSync(`${BOX}/${n}`, Buffer.alloc(size, 67)); };
const open = (s, u) => fetch(s.BASE + u, { headers: { cookie: s.cookie(), 'x-user': 'adm1' }, signal: AbortSignal.timeout(1500) }).then(async r => [r.status, (await r.arrayBuffer()).byteLength]).catch(() => ['broken off']);
const sendFile = (s, size) => { const fd = new FormData(); fd.append('podFile', new Blob([Buffer.alloc(size, 65)]), 'a.pdf'); return fetch(s.BASE + '/api/upload-pod', { method: 'POST', body: fd, headers: { cookie: s.cookie(), 'x-user': 'adm1' } }).then(async r => [r.status, await r.json()]); };
group('uploaded files', async () => { clear(UP); fs.rmSync('/tmp/box', { recursive: true, force: true }); const d = data(); d.settings[0].dropboxConfig = { enabled: true, appKey: 'k', appSecret: 'made-up', refreshToken: 'made-up', folderPath: '/NexusERP_Uploads' }; put(F, d); return start({ env: { UPLOADS_PATH: UP, NODE_OPTIONS: `--import ${HERE}/box.mjs` } }); }, [
  ['F a file of the remote file store opened on a full disk: no cut off copy is served later or sent over the whole one', async s => { boxPut('pod/p1.pdf', 300000); fill(UP, 50000); try { assert.deepEqual(await open(s, '/uploads/pod/p1.pdf'), [200, 300000]); await sleep(300); } finally { empty(UP); } assert.deepEqual(files(UP), {}, 'kept: ' + JSON.stringify(files(UP))); assert.deepEqual(await open(s, '/uploads/pod/p1.pdf'), [200, 300000]); const r = await s.http('POST', '/api/v1/integrations/dropbox/sync-all', {}); assert.equal(r.s, 200, r.t); assert.equal(fs.statSync(BOX + '/pod/p1.pdf').size, 300000, 'the remote file is cut off'); }],
  ['F the same when sync-all comes before it is opened again', async s => { boxPut('pod/p3.pdf', 300000); fill(UP, 50000); try { await open(s, '/uploads/pod/p3.pdf'); await sleep(300); } finally { empty(UP); } assert.equal((await s.http('POST', '/api/v1/integrations/dropbox/sync-all', {})).s, 200); assert.equal(fs.statSync(BOX + '/pod/p3.pdf').size, 300000, 'the remote file is cut off'); }],
  ['F the connection to the file store breaks in the middle: the next time the file is whole', async s => { boxPut('pod/break-once.pdf', 200000); await open(s, '/uploads/pod/break-once.pdf'); await sleep(100); assert.deepEqual(await open(s, '/uploads/pod/break-once.pdf'), [200, 200000]); }],
  ['K with room the local copy is made and serves from then on', async s => { boxPut('pod/p2.pdf', 120000); assert.deepEqual(await open(s, '/uploads/pod/p2.pdf'), [200, 120000]); await sleep(200); assert.equal(files(UP)['pod/p2.pdf'], 120000); fs.rmSync(BOX + '/pod/p2.pdf'); assert.deepEqual(await open(s, '/uploads/pod/p2.pdf'), [200, 120000]); }],
  ['K an upload with room', async s => { const [st, j] = await sendFile(s, 5000); assert.equal(st, 200); await sleep(200); assert.equal(files(UP)[j.filePath.replace('uploads/', '')], 5000); assert.equal(fs.statSync(`${BOX}/${j.filePath.replace('uploads/', '')}`).size, 5000); }],
  ['F a refused upload leaves no part of itself', async s => { const was = files(UP); fill(UP, 20000); try { const [st] = await sendFile(s, 300000); assert.equal(st, 400); assert.deepEqual(files(UP), was); } finally { empty(UP); } }],
  ['F a sheet for a line, full upload disk: kept in the data as before, no part of a file stays', async s => { const was = files(UP), sheet = 'data:application/pdf;base64,' + Buffer.alloc(100000, 66).toString('base64'), send = n => s.http('POST', `/api/v1/orders/o${n}/dispatch-action`, { action: 'upload-cost-sheet', payload: { itemId: `o${n}_l1`, costSheetFile: sheet, costSheetFileName: 'a.pdf' } }), kept = n => read(F).orders[n].items[0].costSheets[0].fileData;
    fill(UP, 20000); try { const r = await send(4); assert.equal(r.s, 200, r.t.slice(0, 200)); assert(kept(4) === sheet, 'the sheet is not in the data'); assert.deepEqual(files(UP), was); } finally { empty(UP); } const r = await send(5); assert.equal(r.s, 200, r.t.slice(0, 200)); assert.match(kept(5), /^uploads\/cost_sheets\//); assert.equal(files(UP)[kept(5).replace('uploads/', '')], 100000); }],
]);
const MINE = UP + '/sandbox/adm1', KEPT = MINE + '_login_snapshot', signIn = s => s.http('POST', '/api/v1/login', { username: 'adm1', password: PW, environment: 'self' }), back = s => s.http('POST', '/api/v1/sandbox/revert-login', {}, H), boxNames = () => read(SB).customers.map(c => c.name).join();
group('files of a sandbox', async () => { put(F, data({ orders: [order('o0')] })); clear(UP); appCopy(); fs.writeFileSync(SB, JSON.stringify(data({ orders: [order('o0')] }), null, 2)); fs.mkdirSync(MINE + '/pod', { recursive: true }); for (const i of [1, 2, 3, 4]) fs.writeFileSync(`${MINE}/pod/f${i}.pdf`, Buffer.alloc(100000, 64 + i)); return start({ app: A, env: { UPLOADS_PATH: UP } }); }, [
  ['K with room: a sign-in keeps the state, going back brings files and data', async s => { const was = files(MINE); assert.equal((await signIn(s)).s, 200); assert.deepEqual(files(KEPT), was); fs.rmSync(MINE + '/pod/f1.pdf'); fs.writeFileSync(MINE + '/pod/later.pdf', 'x'); assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Later' }, H)).s, 201); const r = await back(s); assert.equal(r.s, 200, r.t); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One'); assert.deepEqual(files(KEPT), was); assert.deepEqual(fs.readdirSync(UP + '/sandbox').sort(), ['adm1', 'adm1_login_snapshot']); }],
  ['F going back while the files do not fit: refused clearly, nothing is changed', async s => { const kept = files(KEPT); fs.rmSync(MINE + '/pod/f3.pdf'); assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Mine' }, H)).s, 201); const was = files(MINE); fill(UP, 50000); try { const r = await back(s); refused(r); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One,Mine'); assert.deepEqual(files(KEPT), kept); } finally { empty(UP); } const r = await back(s); assert.equal(r.s, 200, r.t); assert.deepEqual(files(MINE), kept); assert.equal(boxNames(), 'Customer One'); }],
  ['F a sign-in whose files do not fit: the older kept state stays whole, going back is refused and loses nothing; the next sign-in with room is kept', async s => { const kept = files(KEPT); fs.writeFileSync(MINE + '/pod/f5.pdf', Buffer.alloc(900000, 70)); assert.equal((await s.http('POST', '/api/v1/customers', { name: 'New' }, H)).s, 201); const was = files(MINE), data0 = read(A + '/db.sandbox.adm1.login_snapshot.json').customers.length; fill(UP, 100000); try { assert.equal((await signIn(s)).s, 200); assert.deepEqual(files(KEPT), kept); assert.equal(read(A + '/db.sandbox.adm1.login_snapshot.json').customers.length, data0, 'files and data of two sign-ins are mixed'); } finally { empty(UP); } const r = await back(s); assert.equal(r.s, 409, r.t); assert(r.j.errorAr); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One,New');
    assert.equal((await signIn(s)).s, 200); fs.rmSync(MINE + '/pod/f5.pdf'); const q = await back(s); assert.equal(q.s, 200, q.t); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One,New'); }],
]);
// Round 2 of the challenge: what the app around the slice did wrong with a refused save.
add('older data with sheets inside', async step => step('F a start and reads while the data cannot be stored: the files of the sheets are made once; with room all is stored', async () => {
  const sheet = (type, c, size = 20000) => `data:${type};base64,` + Buffer.alloc(size, c).toString('base64'), d = data(), o = d.orders; d.settings[0].dbSchemaVersion = 7;
  o[1].items[0].costSheetFile = sheet('application/pdf', 65); o[2].items[0].costSheetFile = sheet('application/pdf', 65); o[3].items[0].costSheets = [{ id: 'a', fileName: 'a', fileData: sheet('text/csv', 66) }]; o[4].costSheetFile = sheet('application/pdf', 65); o[5].costSheets = [{ id: 'b', fileName: 'b', fileData: sheet('application/msword', 67) }];
  clear(UP); put(F, d); const was = text(F); fill(DATA, 0); let s = await start({ wait: false, env: { UPLOADS_PATH: UP } });
  try {
    for (let i = 0; i < 3; i++) await s.http('GET', '/api/v1/customers'); assert(text(F) === was, 'the data file changed'); const one = Object.keys(files(UP)).length; assert.equal(one, 5, `${one} files for 5 sheets`);
    await s.stop(); s = await start({ wait: false, env: { UPLOADS_PATH: UP } }); await s.http('GET', '/api/v1/customers'); assert.equal(Object.keys(files(UP)).length, 5, 'made again after a restart');
    empty(DATA); assert.equal((await s.http('POST', '/api/v1/login', { username: 'adm1', password: PW })).s, 200); await sleep(300); const n = whole(F).orders; assert.equal(read(F).settings[0].dbSchemaVersion, V);
    const at = [n[1].items[0].costSheetFile, n[2].items[0].costSheetFile, n[3].items[0].costSheets[0].fileData, n[4].costSheetFile, n[5].costSheets[0].fileData]; assert.equal(new Set(at).size, 5, 'two sheets share a file');
    at.forEach((f, i) => { const b = fs.readFileSync(UP + f.replace(/^uploads/, '')); assert(b.length === 20000 && b.every(c => c === [65, 65, 66, 65, 67][i]), 'sheet ' + i); }); assert.deepEqual(at.map(f => path.extname(f)), ['.pdf', '.pdf', '.csv', '.pdf', '.docx']); assert.equal(Object.keys(files(UP)).length, 5);
  } finally { await s.stop(); empty(DATA); clear(UP); }
}));
// Round 3: a file of the computed name holds something else (a copy that was cut off or changed from outside): it stays, and the sheet is not lost with it.
add('older data with sheets inside', async step => step('F a file of the same name with other content: no sheet is lost, the file stays as it is', async () => {
  const d = data(), o = d.orders; d.settings[0].dbSchemaVersion = 7; for (const i of [1, 2]) o[i].items[0].costSheetFile = 'data:application/pdf;base64,' + Buffer.alloc(20000, 64 + i).toString('base64');
  clear(UP); put(F, d); fill(DATA, 0); let s = await start({ wait: false, env: { UPLOADS_PATH: UP } });
  try {
    await s.http('GET', '/api/v1/customers'); await s.stop(); const names = Object.keys(files(UP)); assert(names.length >= 2); fs.readdirSync(UP, { recursive: true }).map(f => path.join(UP, f)).filter(f => fs.statSync(f).isFile()).forEach(f => fs.writeFileSync(f, 'other')); const other = names.length;
    empty(DATA); s = await start({ env: { UPLOADS_PATH: UP } }); await s.http('GET', '/api/v1/customers'); await sleep(300); const n = whole(F).orders;
    [1, 2].forEach(i => { const b = fs.readFileSync(UP + n[i].items[0].costSheetFile.replace(/^uploads/, '')); assert(b.length === 20000 && b.every(c => c === 64 + i), `sheet ${i} is lost: ${b.length} bytes`); });
    assert.equal(fs.readdirSync(UP, { recursive: true }).map(f => path.join(UP, f)).filter(f => fs.statSync(f).isFile() && fs.readFileSync(f, 'utf8') === 'other').length, other, 'a file was written over');
  } finally { await s.stop(); empty(DATA); clear(UP); }
}));
const boxReady = (n, size) => { clear(UP); appCopy(); fs.rmSync('/tmp/box', { recursive: true, force: true }); const d = data({ orders: [order('o0')] }); d.settings[0].dropboxConfig = { enabled: true, appKey: 'k', appSecret: 'made-up', refreshToken: 'made-up', folderPath: '/NexusERP_Uploads' }; put(F, d); fs.writeFileSync(SB, JSON.stringify(d, null, 2)); fs.mkdirSync(MINE + '/pod', { recursive: true }); for (let i = 1; i <= n; i++) fs.writeFileSync(`${MINE}/pod/f${i}.pdf`, Buffer.alloc(size, 64 + i)); };
const boxStart = () => start({ app: A, env: { UPLOADS_PATH: UP, NODE_OPTIONS: `--import ${HERE}/box.mjs` } }), inBox = (s, n) => s.http('POST', '/api/v1/customers', { name: n }, H).then(r => assert.equal(r.s, 201, r.t));
add('kept state of a sandbox', async step => {
  await step('F a sign-in that could not be kept, then a restart: going back does not bring the older state', async () => {
    boxReady(4, 100000); let s = await boxStart(); try {
      await signIn(s); await inBox(s, 'First'); fs.writeFileSync(MINE + '/pod/new.pdf', Buffer.alloc(900000, 70)); fill(UP, 100000); assert.equal((await signIn(s)).s, 200); empty(UP); await inBox(s, 'Second'); const was = files(MINE);
      await s.stop(); s = await boxStart(); const r = await back(s); assert.deepEqual(files(MINE), was, `answers ${r.s}, files are gone`); assert.equal(boxNames(), 'Customer One,First,Second'); assert.equal(r.s, 409, r.t); assert(r.j.errorAr);
      assert.equal((await signIn(s)).s, 200); await s.stop(); s = await boxStart(); await inBox(s, 'Third'); const q = await back(s); assert.equal(q.s, 200, q.t); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One,First,Second');
    } finally { empty(UP); await s.stop(); }
  });
  await step('K a sign-in with room for the kept data but not for its journal, then going back: a file of the sandbox stays in the remote store', async () => {
    boxReady(1, 10000); const s = await boxStart(); try {
      for (const more of [-4096, 0, 4096, 8192, 12288]) {
        assert.equal((await signIn(s)).s, 200); const fd = new FormData(); fd.append('podFile', new Blob([Buffer.alloc(5000, 65)]), 'a.pdf'); const r = await fetch(s.BASE + '/api/upload-pod', { method: 'POST', body: fd, headers: { cookie: s.cookie(), 'x-user': 'adm1', ...H } }), name = (await r.json()).filePath.replace('uploads/', ''); assert.equal(r.status, 200); await sleep(200); assert(fs.existsSync(`${BOX}/${name}`), 'not sent');
        fs.rmSync(A + '/db.sandbox.adm1.login_snapshot.json', { force: true }); /* as after a first sign-in that did not fit */ fill(A, Math.ceil(fs.statSync(SB).size / 4096) * 4096 + more); assert.equal((await signIn(s)).s, 200); empty(A); const b = await back(s); await sleep(200); assert([200, 409].includes(b.s), b.t); assert(fs.existsSync(`${UP}/${name}`), 'gone here, room ' + more); assert(fs.existsSync(`${BOX}/${name}`), `room ${more}, going back answers ${b.s}: gone from the remote store`);
      }
    } finally { empty(A); await s.stop(); }
  });
  await step('F no kept state yet and files that do not fit: they are not copied at each request, going back loses nothing', async () => {
    boxReady(4, 600000); fill(UP, 1000000); const s = await boxStart(), read1 = () => s.http('GET', '/api/v1/customers', undefined, H).then(r => assert.equal(r.s, 200)); try {
      await read1(); const was = files(MINE), t = fs.statSync(UP + '/sandbox').mtimeMs; for (let i = 0; i < 4; i++) { await sleep(20); await read1(); } assert.equal(fs.statSync(UP + '/sandbox').mtimeMs, t, 'copied again'); const r = await back(s); assert.deepEqual(files(MINE), was, `answers ${r.s}, files are gone`); assert.equal(r.s, 409, r.t);
      empty(UP); assert.equal((await signIn(s)).s, 200); assert.deepEqual(files(KEPT), was); await inBox(s, 'Later'); const q = await back(s); assert.equal(q.s, 200, q.t); assert.deepEqual(files(MINE), was); assert.equal(boxNames(), 'Customer One');
    } finally { empty(UP); await s.stop(); }
  });
});
// The live data and the sandboxes lie on two disks; only the one of the sandboxes is full.
const PASS = 'made-up pass', boxOf = n => data({ orders: Array.from({ length: n }, (_, i) => order('r' + i, { note: 'r'.repeat(1500) })) });
group('a restore that brings sandboxes too', async () => { put(F, data({ orders: [order('o0')] })); appCopy(); fs.writeFileSync(SB, JSON.stringify(data(), null, 2)); const s = await start({ app: A }); await s.http('GET', '/api/v1/orders', undefined, H); return s; }, [
  ['F from a JSON file, the sandbox cannot be stored: the answer names it, its data stays, the live part is stored', async s => { const was = text(SB); fill(A, 30000); try { const r = await s.http('POST', '/api/v1/restore', { ...data({ orders: [order('o0'), order('o1')] }), _sandboxes: { adm1: boxOf(200) } }); assert.equal(text(SB), was); assert.equal(read(F).orders.length, 2); assert(r.s >= 500, `answers ${r.s} ${r.t.slice(0, 80)}`); assert.deepEqual(r.j.notRestored, ['adm1']); assert.match(r.j.error, /live data is restored.*adm1/); assert.match(r.j.errorAr, /adm1/); } finally { empty(A); } }],
  ['K the same with room', async s => { const r = await s.http('POST', '/api/v1/restore', { ...data({ orders: [order('o0'), order('o1')] }), _sandboxes: { adm1: boxOf(200) } }); assert.equal(r.s, 200, r.t); assert.equal(r.j.message, 'Restored'); whole(SB, 200); }],
  ['F users and groups from an archive, the sandbox cannot be stored', async s => { const c = await s.http('POST', '/api/v1/login', { username: 'adm1', password: PW }); const head = { cookie: c.c, 'x-user': 'adm1' }; const a = await fetch(`${s.BASE}/api/v1/backup-users-groups?password=${encodeURIComponent(PASS)}`, { headers: head }); assert.equal(a.status, 200); const zip = await a.arrayBuffer(); const send = () => { const fd = new FormData(); fd.append('archive', new Blob([zip]), 'a.bin'); fd.append('password', PASS); return fetch(s.BASE + '/api/v1/restore-users-groups', { method: 'POST', body: fd, headers: head }).then(async r => [r.status, await r.json()]); };
    const was = text(SB); fill(A, 30000); try { const [st, j] = await send(); assert.equal(text(SB), was); assert(st >= 500, `answers ${st} ${JSON.stringify(j).slice(0, 80)}`); assert.deepEqual(j.notRestored, ['adm1']); } finally { empty(A); } const [st, j] = await send(); assert.equal(st, 200, JSON.stringify(j)); whole(SB, 200); }],
]);

// The remote store (a small stand-in that speaks its protocol).
const KEY = crypto.randomBytes(9).toString('hex');
const remote = (st, strict) => ({ TURSO_ENABLED: '1', TURSO_DATABASE_URL: st.url, TURSO_AUTH_TOKEN: KEY, STRICT_REMOTE: strict ? '1' : '0' });
const live = st => st.rows().find(r => r.id === 'live');
add('remote store', async step => {
  const st = await storeServer(Number(PORT0) + 40);
  try {
    put(); let s = await start({ env: remote(st) });
    try {
      await step('K a save goes to the remote store too', async () => { assert.equal((await s.http('POST', '/api/v1/customers', { name: 'Sent' })).s, 201); await sleep(700); assert(live(st)?.json_data.includes('"Sent"')); });
      await step('F a refused save is not sent, the two stay the same', async () => { const was = text(F), rev = live(st).revision; fill(DATA, 100000); try { refused(await customer(s, 'NotSent')); await sleep(500); assert(text(F) === was, 'changed: ' + JSON.stringify(read(F)).slice(0, 80)); assert.equal(live(st).revision, rev); } finally { empty(DATA); fs.writeFileSync(F, was); } });
    } finally { await s.stop(); }
    await step('F a start that loads the remote data on a full disk: the local file stays whole, no change is taken', async () => {
      const row = live(st), big2 = JSON.parse(row.json_data); big2.customers.push({ id: 'cz', name: 'Far', note: 'z'.repeat(1200000) }); st.set('live', JSON.stringify(big2), row.revision + 1);
      const was = text(F); fill(DATA, 100000); s = await start({ env: remote(st), wait: false });
      try { await sleep(600); assert(text(F) === was, 'changed: ' + JSON.stringify(read(F)).slice(0, 80)); const h = (await s.http('GET', '/api/health')).j; assert.equal(h.readOnly, true); assert.deepEqual(left(DATA), []); empty(DATA); } finally { empty(DATA); await s.stop(); }
      s = await start({ env: remote(st) }); try { assert(whole(F).customers.some(c => c.name === 'Far')); } finally { await s.stop(); }
    });
  } finally { st.close(); }
});

add('sandbox with the remote store', async step => {
  const st = await storeServer(Number(PORT0) + 41), row = () => st.rows().find(r => r.id === 'sandbox.adm1');
  put(F, data({ orders: [order('o0')] })); appCopy(); fs.writeFileSync(SB, JSON.stringify(data({ orders: Array.from({ length: 300 }, (_, i) => order('o' + i)) }), null, 2));
  const s = await start({ app: A, env: remote(st) });
  try {
    await step('K a save is stored here and there', async () => { const r = await s.http('POST', '/api/v1/customers', { name: 'Box1' }, H); assert.equal(r.s, 201, r.t); assert(whole(SB).customers.some(c => c.name === 'Box1')); await sleep(300); assert(row().json_data.includes('"Box1"')); });
    await step('F a refused save is stored in neither; then a good one in both', async () => { const was = text(SB), then = row(); fill(A, 60000); try { const r = await s.http('POST', '/api/v1/customers', { name: 'Box2', note: big }, H); assert(text(SB) === was, `changed (answer ${r.s}): ` + JSON.stringify(read(SB)).slice(0, 80)); refused(r); await sleep(300); assert.equal(row().json_data, then.json_data); assert.deepEqual(left(A), []); } finally { empty(A); }
      const r = await s.http('POST', '/api/v1/customers', { name: 'Box3' }, H); assert.equal(r.s, 201, r.t); await sleep(300); for (const t of [text(SB), row().json_data]) assert(t.includes('"Box3"') && !t.includes('"Box2"')); });
  } finally { await s.stop(); st.close(); }
});

let wrong = 0, n = 0; fs.mkdirSync('/tmp/up', { recursive: true });
for (const c of cases) {
  if (ONLY && !c.name.includes(ONLY) && c.name !== 'mount off') continue;
  const step = async (name, f) => { n++; try { await f(); console.log('ok    ', c.name, '|', name); } catch (e) { wrong++; console.log('WRONG ', c.name, '|', name, '->', String(e.message).split('\n').slice(0, 4).join(' ').slice(0, 260)); } };
  try { await c.run(step); } catch (e) { wrong++; n++; console.log('WRONG ', c.name, '->', String(e.stack).slice(0, 700)); }
  for (const d of ['data', 'app', 'other', 'up']) empty(`${D}/${d}`);
}
console.log(wrong ? `${n - wrong} of ${n} right` : `ALL OK ${n} of ${n}`); process.exit(wrong ? 1 : 0);
