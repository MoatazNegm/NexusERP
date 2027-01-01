// FB12310-FB12320 (t158): a data file that cannot be read is never overwritten by a save made from the older copy; a sandbox without a file never works on the live data. node live.mjs <tree> [sections]
// Runs a copy of the tree (the start-up sweep reads files beside server.js). Made-up data, sign-in made at run time.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const src = path.resolve(process.argv[2]); const only = process.argv[3] || 'ABCDEFGHIJK';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12310-')); const app = path.join(dir, 'app');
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
async function call(method, url, body, box) {
  const form = body instanceof FormData;
  const r = await fetch(url.startsWith('/api/') ? base.replace('/api/v1', url) : `${base}${url}`, { method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), 'x-user': user, cookie, ...(box ? { 'x-sandbox-owner': 'boss' } : {}) }, body: form ? body : body && JSON.stringify(body) });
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
const boxes = /DATA_DIR = path\.dirname\(DB_PATH\)/.test(fs.readFileSync(path.join(app, 'server.js'), 'utf8')) ? dir : app; // QRP keeps the sandbox files beside the live file
const BOX = path.join(boxes, 'db.sandbox.boss.json');
const SNAP = path.join(boxes, 'db.sandbox.boss.login_snapshot.json'), JOURNAL = path.join(boxes, 'db.sandbox.boss.journal.json');
const UP = path.join(dir, 'up', 'sandbox', 'boss'), SNAPUP = path.join(dir, 'up', 'sandbox', 'boss_login_snapshot');
const line = (id) => ({ id, description: 'frame ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 10, productionType: 'MANUFACTURING', components: [] });
const order = (id, o = {}) => ({ id, internalOrderNumber: 'N-' + id, customerName: 'Acme', customerReferenceNumber: 'R-' + id, status: 'LOGGED', orderDate: '2026-01-05', items: [line('L' + id)], logs: [], ...o });
const data = (...orders) => ({ users: [boss], settings: [], customers: [{ id: 'k1', name: 'Acme' }], suppliers: [], inventory: [], procurement: [], userGroups: [], modules: [], orders });
const text = (f) => fs.readFileSync(f, 'utf8');
const ids = (f = DB) => { try { return read(f).orders.map(o => o?.id); } catch { return 'unreadable'; } };
// Four newer files that hold order NEW and that the server cannot read
const BAD = {
  'an empty order': JSON.stringify(data(null, order('A'), order('NEW'))),
  'the lines are an object': JSON.stringify(data(order('A', { items: { 0: line('LA') } }), order('NEW'))),
  'the lines are a text': JSON.stringify(data(order('A', { items: 'MADEUPVALUE' }), order('NEW'))),
  'a file cut off in the middle': JSON.stringify(data(order('A'), order('NEW'))).slice(0, -40),
};
const odd = BAD['an empty order'];
let n = 0;
const save = async (box) => call('POST', '/customers', { id: 'k-' + (++n), name: 'Cust ' + n }, box);
const good = (r) => r.status >= 200 && r.status < 300;
const health = async () => (await call('GET', '/api/health')).body;
const older = () => { write(DB, data(order('A'))); write(BAK, data(order('A'))); };
const openBox = async (d = data(order('A'))) => { await call('GET', '/orders', undefined, true); write(BOX, d); write(BOX + '.local.bak', data(order('A'))); };
async function archive() { // a full backup made by the server itself, with a made-up password
  const r = await fetch(`${base}/full-backup?password=${secret}`, { headers: { 'x-user': 'boss', cookie } });
  return new Blob([await r.arrayBuffer()]);
}
const fullRestore = (blob, box) => { const f = new FormData(); f.append('password', secret); f.append('archive', blob, 'a.nxarchive'); return call('POST', '/full-restore', f, box); };

let user = 'boss', liveBefore = '';
const cust = (f) => { try { return read(f).customers.map(c => c.id); } catch { return 'unreadable'; } };
const livePhoto = () => { const d = read(); return JSON.stringify([d.orders, d.customers, d.suppliers]); };
const liveSame = () => livePhoto() === liveBefore;
const wipeBox = async () => { for (const f of fs.readdirSync(path.dirname(BOX))) if (f.startsWith('db.sandbox.boss')) fs.rmSync(path.join(path.dirname(BOX), f), { recursive: true, force: true }); };
const boxDay = async (...more) => { await wipeBox(); const d = data(order('LIVE1'), order('LIVE2')); d.users.push(...more); write(DB, d); write(BAK, d); await signIn(); await save(true); write(BOX, data(order('S1'))); await call('GET', '/orders'); await call('GET', '/orders', undefined, true); liveBefore = livePhoto(); };
const CHANGES = [['GET', '/orders'], ['GET', '/customers'], ['POST', '/customers', { id: 'kz', name: 'Z' }], ['PUT', '/orders/LIVE1', { notes: 'n' }], ['POST', '/restore', data(order('BOXBACKUP'))], ['POST', '/sandbox/reset', {}], ['POST', '/sandbox/revert-login', {}]];
const sections = {
  // the newer file is kept: an older copy lies beside it, then changes are sent
  async A() {
    for (const [name, bad] of Object.entries(BAD)) {
      older(); const copy = text(BAK); write(DB, bad);
      const l = await call('GET', '/orders'); check(`A ${name}: the list still opens from the older copy`, l.status === 200 && same(l.body.map(o => o.id), ['A']), l);
      const r = await save(); check(`A ${name}: a new customer is refused`, r.status === 503 && r.body.error === 'READ_ONLY' && r.body.readOnly === true, r);
      check(`A ${name}: text in both languages, no path and no stored value`, /could not be read/.test(r.body.message) && /[\u0600-\u06ff]/.test(r.body.messageAr) && !/db\.json|MADEUPVALUE/.test(JSON.stringify(r.body)), r);
      const others = [await call('PUT', '/orders/A', { notes: 'n' }), await call('DELETE', '/customers/k1'), await call('POST', '/orders/A/dispatch-action', { action: 'finalize-study', payload: {} })].map(x => x.status);
      check(`A ${name}: order save, delete and order action are refused`, same(others, [503, 503, 503]), others);
      check(`A ${name}: file and copy are unchanged`, text(DB) === bad && text(BAK) === copy, ids());
      const h = await health(); check(`A ${name}: health`, h.status === 'read-only' && h.readOnly === true && h.readOnlyReason === 'the stored data could not be read' && !!h.readOnlySince, [h.status, h.readOnlyReason]);
    }
  },
  // repaired by hand, no restart
  async B() {
    older(); write(DB, odd); await save(); const since = (await health()).readOnlySince; await new Promise(r => setTimeout(r, 20));
    check('B the time of the first failed read is kept', !!since && (await health()).readOnlySince === since);
    write(DB, data(order('A'), order('NEW'))); const r = await save(); check('B the next save after the repair is stored', good(r), r);
    check('B the newer order is there', same(ids(), ['A', 'NEW']) && read().customers.length === 2, ids());
    const h = await health(); check('B health is ok again', h.status === 'ok' && h.readOnly === false && h.readOnlyReason === null && h.readOnlySince === null, h.status);
  },
  // restart with an unreadable file
  async C() {
    older(); write(DB, odd); await stop(); await start();
    check('C the start leaves the file as it is', text(DB) === odd, ids()); const s = await signIn(); check('C an admin can sign in', s === 200, s);
    const r = await save(); check('C a save is refused', r.status === 503 && text(DB) === odd, r.status);
    const h = await health(); check('C health', h.status === 'read-only', h.status);
  },
  // restore of the live data, also with a sandbox in it
  async D() {
    older(); await openBox(); write(DB, odd); await save(); let r = await call('POST', '/restore', data(order('A'), order('R')));
    check('D the restore is stored', r.status === 200 && same(ids(), ['A', 'R']), [r.status, ids()]); r = await save(); check('D the next save is stored', good(r), r);
    write(BOX, odd); r = await save(true); check('D the sandbox save is refused', r.status === 503 && text(BOX) === odd, r.status);
    r = await call('POST', '/restore', { ...data(order('A')), _sandboxes: { boss: data(order('A'), order('S')) } });
    check('D the sandbox in the live restore is stored', r.status === 200 && same(ids(BOX), ['A', 'S']), [r.status, ids(BOX)]); r = await save(true); check('D the next sandbox save is stored', good(r), r);
  },
  // sandbox and live are judged on their own
  async E() {
    older(); await openBox(); let r = await save(true); check('E a good sandbox saves', good(r), r);
    write(BOX, odd); r = await save(true); check('E an unreadable sandbox refuses', r.status === 503 && text(BOX) === odd, r.status);
    r = await save(); check('E the live data still saves', good(r), r); check('E health speaks of the live data', (await health()).readOnly === false);
    r = await call('POST', '/restore', data(order('A'), order('T')), true); check('E a restore of the sandbox is stored', r.status === 200 && same(ids(BOX), ['A', 'T']), [r.status, ids(BOX)]);
    r = await save(true); check('E the next sandbox save is stored', good(r), r);
    write(DB, odd); r = await save(true); check('E unreadable live data refuses the sandbox too', r.status === 503 && text(DB) === odd, r.status);
  },
  // full archive restore
  async F() {
    write(DB, data(order('A'), order('Z'))); await openBox(data(order('A'), order('Y'))); const blob = await archive();
    write(DB, odd); write(BOX, odd); await save(); await save(true); let r = await fullRestore(blob);
    check('F live archive restore: live and sandbox are stored', r.status === 200 && same(ids(), ['A', 'Z']) && same(ids(BOX), ['A', 'Y']), [r.status, ids(), ids(BOX)]);
    check('F then both save', good(await save()) && good(await save(true)));
    write(BOX, odd); await save(true); r = await fullRestore(blob, true);
    check('F archive restore inside the sandbox is stored', r.status === 200 && same(ids(BOX), ['A', 'Z']), [r.status, ids(BOX)]); check('F then the sandbox saves', good(await save(true)));
  },
  // neighbours: a missing file, a plain value among the lines, many saves
  async G() {
    older(); fs.rmSync(DB); let r = await save(); check('G a missing live file comes back from the copy and saves', good(r) && same(ids(), ['A']), [r.status, ids()]);
    write(DB, data(order('A', { items: [null, line('LA')] }), order('NEW'))); r = await save(); check('G an entry that is no line is cleaned, not refused', good(r) && same(ids(), ['A', 'NEW']) && read().orders[0].items.length === 1, r.status);
    let all = true; for (let i = 0; i < 20; i++) all = good(await save()) && all; check('G twenty saves in a row', all);
    fs.rmSync(DB); fs.rmSync(BAK); write(DB, 'x'); r = await save(); check('G unreadable and no copy: nothing is written', !good(r) && text(DB) === 'x', r.status);
  },
  // the login snapshot of a sandbox and "back to login"
  async H() {
    const got = (f) => (fs.existsSync(f) ? text(f) : null), names = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : null);
    const kept = () => JSON.stringify([got(SNAP), got(JOURNAL), names(SNAPUP)]), state = () => JSON.stringify([kept(), got(BOX), got(BOX + '.local.bak'), names(UP)]);
    const enter = async () => { const r = await call('POST', '/login', { username: 'boss', password: secret, environment: 'self' }); if (r.cookie) cookie = r.cookie; return r.status; };
    const back = () => call('POST', '/sandbox/revert-login', {}, true);
    const clean = () => { for (const f of fs.readdirSync(boxes)) if (f.startsWith('db.sandbox.boss')) fs.rmSync(path.join(boxes, f), { recursive: true }); for (const d of [UP, SNAPUP]) fs.rmSync(d, { recursive: true, force: true }); };
    const day = async () => { // signed in with orders A, B and one file; then a customer and a second file
      clean(); older(); write(BOX, data(order('A'), order('B'))); fs.mkdirSync(UP, { recursive: true }); write(path.join(UP, 'one.txt'), '1');
      const s = await enter(); write(path.join(UP, 'two.txt'), '2'); return s === 200 && good(await save(true));
    };
    for (const [name, bad] of Object.entries(BAD)) {
      check(`H ${name}: signed in and changed`, await day()); const k = kept(); write(BOX, bad); const s = await enter();
      check(`H ${name}: a sign-in keeps the last snapshot, its files and the journal`, s === 200 && kept() === k && text(BOX) === bad, s);
      write(BOX, data(order('A'), order('B'), order('NEW'))); let r = await back();
      check(`H ${name}: back to login after the repair gives the last good login state`, r.status === 200 && same(ids(BOX), ['A', 'B']) && read(BOX).users.length === 1 && same(names(UP), ['one.txt']), [r.status, ids(BOX), names(UP)]);
      await day(); write(SNAP, bad); write(SNAP + '.local.bak', data(order('OLD'))); const before = state(); r = await back();
      check(`H ${name}: an unreadable snapshot answers 409 in both languages, nothing changed`, r.status === 409 && /cannot be read/.test(r.body.error) && /[\u0600-\u06ff]/.test(r.body.errorAr) && !/MADEUPVALUE/.test(JSON.stringify(r.body)) && state() === before, r);
    }
    clean(); older(); write(BOX, odd); let s = await enter(); await call('GET', '/orders', undefined, true);
    check('H no snapshot is made of an unreadable file', s === 200 && got(SNAP) === null, s);
    write(BOX, data(order('A'), order('NEW'))); await call('GET', '/orders', undefined, true); check('H the next request after the repair makes one', got(SNAP) !== null && same(ids(SNAP), ['A', 'NEW']));
    await day(); const mnt = (...a) => execFileSync(a[0], a.slice(1)); mnt('mount', '--bind', BOX, BOX); mnt('mount', '-o', 'remount,ro,bind', BOX); // read-only in this private mount space only
    const before = state(); const r = await back(); const kind = r.status; const same1 = state() === before; mnt('umount', BOX);
    check('H the sandbox file cannot be written: 503, nothing changed', kind === 503 && /[\u0600-\u06ff]/.test(r.body.errorAr) && same1, r);
    check('H a good sandbox goes back as before', (await back()).status === 200 && same(ids(BOX), ['A', 'B']) && read(BOX).customers.length === 1 && same(names(UP), ['one.txt'])); clean(); await signIn();
  },
  // t158: an unreadable sandbox file that was moved or deleted; the live file holds two orders of its own
  async I() {
    for (const [name, bad] of Object.entries(BAD)) for (const how of ['moved', 'deleted']) {
      const t = `I ${name}, ${how}`;
      const gone = async () => { await boxDay(); write(BOX, bad); await call('GET', '/orders', undefined, true); if (how === 'moved') fs.renameSync(BOX, BOX + '.broken'); else fs.rmSync(BOX); };
      await gone(); const a = await save(true), b = await save(true);
      check(`${t}: two saves go into a new sandbox file, live unchanged`, a.status === 201 && b.status === 201 && cust(BOX).length === 2 && liveSame(), [a.status, b.status, cust(BOX)]);
      if (how === 'moved') check(`${t}: the moved file keeps every byte`, text(BOX + '.broken') === bad);
      await gone(); const r = await call('POST', '/restore', data(order('BOXBACKUP')), true); check(`${t}: a restore goes into the sandbox, live unchanged`, r.status === 200 && same(ids(BOX), ['BOXBACKUP']) && liveSame(), r);
      await gone(); const l = await call('GET', '/orders', undefined, true); check(`${t}: the list is empty, not the live orders`, l.status === 200 && same(l.body, []), l);
    }
    await wipeBox(); await signIn();
  },
  // no sandbox file and none can be made
  async J() {
    await boxDay(); await wipeBox(); fs.symlinkSync(path.join(dir, 'nowhere', 'x.json'), BOX); fs.mkdirSync(BOX + '.tmp');
    for (const [m, u, b] of CHANGES) { const r = await call(m, u, b, true); check(`J none can be made, ${m} ${u}: 503 in both languages, no live data`, r.status === 503 && /could not be opened/.test(r.body?.error) && /[\u0600-\u06ff]/.test(r.body?.errorAr) && !JSON.stringify(r.body).includes('LIVE'), r); }
    check('J live unchanged', liveSame(), ids());
    for (const u of ['/auth/environments?username=boss', '/admin/sandboxes']) check(`J stays open: ${u}`, (await call('GET', u, undefined, true)).status === 200);
    check('J live requests work as before', (await call('GET', '/orders')).body?.length === 2); await wipeBox();
    const r = await save(true); check('J as soon as it can be made the save is stored in the sandbox', r.status === 201 && cust(BOX).length === 1 && liveSame(), r); await wipeBox();
  },
  // a user who may not have that sandbox made
  async K() {
    await boxDay({ ...boss, id: 'u2', username: 'kim', roles: ['order_management'], role: 'order_management' }); await wipeBox(); user = 'kim'; const old = cookie; const s = await call('POST', '/login', { username: 'kim', password: secret }); if (s.cookie) cookie = s.cookie;
    for (const [m, u, b] of CHANGES.slice(0, 5)) { const r = await call(m, u, b, true); check(`K ${m} ${u}: 403`, r.status === 403 && r.body?.error === 'ACCESS_REVOKED', r); }
    check('K live unchanged, no sandbox file made', liveSame() && !fs.existsSync(BOX)); check('K the user still works in live', (await call('GET', '/orders')).status === 200); user = 'boss'; cookie = old; await signIn();
  },
};
write(DB, data());
try { await start(); for (const s of only) { const a = all, o = ok; await signIn(); await sections[s](); console.log(`section ${s}: ${ok - o} of ${all - a}`); older(); fs.rmSync(BOX, { force: true }); } }
catch (e) { all += 1; console.log('FAIL stopped', e.message); }
finally { child?.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${ok} of ${all} cases passed`); process.exit(ok === all ? 0 : 1);
