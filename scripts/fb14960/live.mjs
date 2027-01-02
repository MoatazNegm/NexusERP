// FB14960 to FB14969 (t293): node live.mjs <app tree> <port> (see run.sh): the real server on made-up data. A backup holds what its caller may open one by one:
// live files, three sandboxes, admins with and without live access, other roles, keys, no sign-in. Each stored file is opened by each caller and compared with the archive.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
const SRC = path.resolve(process.argv[2]), port = Number(process.argv[3] || 19760), J = JSON.stringify, base = `http://127.0.0.1:${port}`;
const require = createRequire(path.join(SRC, 'package.json')), unzipper = require('unzipper'), archiver = require('archiver');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't293-')), app = path.join(dir, 'app'), data = path.join(dir, 'data'), UP = path.join(dir, 'files/uploads'), F = path.join(data, 'db.json');
fs.cpSync(SRC, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(SRC, f)) && !/^db\./.test(path.relative(SRC, f)) });
fs.symlinkSync(fs.realpathSync(path.join(SRC, 'node_modules')), path.join(app, 'node_modules'));
const server = fs.readFileSync(path.join(app, 'server.js'), 'utf8'), BOXES = /const DATA_DIR = /.test(server) ? data : app; // where the sandbox data stands
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(server)[1]), PW = crypto.randomBytes(8).toString('hex'), zz = ms => new Promise(k => setTimeout(k, ms));
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }, read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return e.code; } };
let n = 0, bad = 0, log = '';
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 500) + ', expected ' + String(J(want)).slice(0, 400)}`); };

const user = (id, roles, liveAccess, more = {}) => ({ id, username: id, name: id, password: sha(PW), roles, role: roles[0] || '', liveAccess, ...more });
const users = [user('boss', ['admin'], true), user('lima', ['admin'], false), user('otto', ['admin'], false), user('gina', ['sales'], false, { groupIds: ['g1'] }),
  user('mara', ['management', 'finance'], false), user('clerk', ['order_management'], true), user('nora', [], false)];
const db = (customers) => ({ users, settings: [{ id: 'system_settings', dbSchemaVersion: V, storageBackend: 'local', useTurso: false }], customers, suppliers: [], inventory: [], procurement: [],
  userGroups: [{ id: 'g1', name: 'Group admins', roles: ['admin'] }], modules: [{ id: 'system_modules' }], orders: [], contracts: [] });
const docs = (who, list) => list.map((document, i) => ({ id: `${who}-c${i}`, name: `${who} customer ${i}`, document }));
const ARAB = 'uploads/sandbox/lima/pod/عربي و مسافة.pdf';
const LIVE_FILES = { 'pod/live-pod.pdf': 'LIVE pod', 'invoices/live-salaries.pdf': 'LIVE salaries', 'cost_sheets/live-cost.csv': 'LIVE cost' };
const OTTO = { 'sandbox/otto/pod/otto.pdf': 'OTTO pod' }, NEAR = { 'sandbox/lima2/pod/near.pdf': 'LIMA2 pod' }, BOSS = { 'sandbox/boss/pod/boss.pdf': 'BOSS pod' };
const LIMA = { 'sandbox/lima/pod/own.pdf': 'lima own', 'sandbox/lima/cost_sheets/own.csv': 'lima sheet', [ARAB.slice(8)]: 'lima arabic' };
const ALL = { ...LIVE_FILES, ...OTTO, ...NEAR, ...BOSS, ...LIMA };
put(F, J(db(docs('live', Object.keys(LIVE_FILES).map(f => 'uploads/' + f)))));
for (const [f, t] of Object.entries(ALL)) put(path.join(UP, f), t);
put(path.join(dir, 'outside/payroll/pay.pdf'), 'OUTSIDE'); fs.symlinkSync(path.join(dir, 'outside/payroll'), path.join(UP, 'payroll-link')); // its name is live information
fs.writeFileSync(Buffer.concat([Buffer.from(UP + '/live-odd-'), Buffer.from([0xff]), Buffer.from('.pdf')]), 'LIVE odd'); // a name that is no text: told by a whole backup

const child = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DB_PATH: F, PORT: String(port), UPLOADS_PATH: UP, TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
for (const o of [child.stdout, child.stderr]) o.on('data', d => { log += d; });
const ask = async (m, u, h = {}, b) => { const form = b instanceof FormData, r = await fetch(base + u, { method: m, headers: { ...(b && !form ? { 'content-type': 'application/json' } : {}), ...h }, body: b && !form ? J(b) : b, signal: AbortSignal.timeout(20000) }); const raw = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, raw, j, h: r.headers }; };
const login = async (username, environment) => { const r = await ask('POST', '/api/v1/login', {}, { username, password: PW, environment }); return { s: r.s, h: { 'x-user': username, cookie: (r.h.get('set-cookie') || '').split(';')[0], ...(environment === 'live' ? {} : { 'x-sandbox-owner': environment === 'self' ? username : environment }) } }; };
const open = async (buf) => { const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', buf.subarray(0, 16), 100000, 32, 'sha256'), buf.subarray(16, 28)); d.setAuthTag(buf.subarray(-16)); const out = {}; for (const f of (await unzipper.Open.buffer(Buffer.concat([d.update(buf.subarray(28, -16)), d.final()]))).files) if (f.type !== 'Directory') out[f.path] = ((f.externalFileAttributes >>> 16) & 0o170000) === 0o120000 ? 'LINK' : String(await f.buffer()); return out; };
const told = (h) => { try { return JSON.parse(decodeURIComponent(h.get('x-archive-missing'))); } catch { return null; } };
const backup = async (h) => { const r = await ask('GET', '/api/v1/full-backup?password=p1&run=r' + n, h); const list = r.s === 200 ? await open(r.raw) : {}; return { s: r.s, raw: r.raw, list, told: told(r.h), header: r.h.get('x-archive-missing'), files: Object.fromEntries(Object.entries(list).filter(([k]) => k.startsWith('uploads/')).map(([k, v]) => [k.slice(8), v])) }; };
const restore = async (h, raw) => { const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([raw]), 'a.nxarchive'); return ask('POST', '/api/v1/full-restore', h, f); };
const seal = (fill) => new Promise((done) => { const zip = new archiver.ZipArchive(), parts = [], salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', salt, 100000, 32, 'sha256'), iv); zip.on('data', x => parts.push(x)); zip.on('end', () => { const body = Buffer.concat([c.update(Buffer.concat(parts)), c.final()]); done(Buffer.concat([salt, iv, body, c.getAuthTag()])); }); fill(zip); zip.finalize(); });
const url = f => '/uploads/' + f.split('/').map(encodeURIComponent).join('/'), sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const copies = ([k]) => !/^sandbox\/[^/]+_login_snapshot/.test(k); // the kept sign-in state of a sandbox
// what the disk holds outside the sandbox `own`: every file and the data files, byte for byte
const rest = (own) => { const out = {}; for (const e of fs.readdirSync(UP, { recursive: true, withFileTypes: true })) { const f = path.join(e.parentPath ?? e.path, e.name), k = path.relative(UP, f); if (e.isFile() && !k.startsWith(`sandbox/${own}/`) && !k.startsWith(`sandbox/${own}_login_snapshot`)) out[k] = sha(read(f)); } for (const f of [F, ...fs.readdirSync(BOXES).filter(x => /^db\.sandbox\.[a-z0-9]+\.json$/.test(x) && x !== `db.sandbox.${own}.json`).map(x => path.join(BOXES, x))]) out[path.basename(f)] = sha(read(f)); return sorted(out); };
try {
  for (let i = 0; ; i++) { await zz(150); try { await ask('GET', '/none'); break; } catch { if (i > 200 || child.exitCode !== null) throw new Error('no start ' + log.slice(-1500)); } }
  const A = {}; for (const [k, who, env] of [['boss live', 'boss', 'live'], ['boss box', 'boss', 'self'], ['lima', 'lima', 'self'], ['otto', 'otto', 'self'], ['gina', 'gina', 'self'], ['mara', 'mara', 'self'], ['nora', 'nora', 'self'], ['clerk', 'clerk', 'live']]) { const r = await login(who, env); if (r.s !== 200) throw new Error(`${k} ${r.s}`); A[k] = r.h; }
  const key = async (username, allowLive) => ({ 'x-api-key': (await ask('POST', '/api/v1/api-keys', A['boss live'], { name: username + allowLive, username, allowLive })).j.key });
  A['key of boss, sandbox only'] = await key('boss', false); A['key of boss, live'] = { ...await key('boss', true), 'x-sandbox-owner': 'boss' }; A['key of lima'] = await key('lima', true);
  const WORDS = 'uploads/ are kept on the server.', own = ['uploads/sandbox/lima/pod/own.pdf', 'uploads/pod/own.pdf', ARAB], away = ['uploads/invoices/live-salaries.pdf', 'uploads/pod/not-there.pdf', 'uploads/sandbox/otto/pod/otto.pdf', 'uploads/sandbox/lima/pod/gone.pdf', 'uploads/sandbox/lima/out/pay.pdf'].sort();
  for (const [who, list] of [['lima', [...own, ...away, WORDS]], ['otto', ['uploads/sandbox/otto/pod/otto.pdf']], ['boss box', ['uploads/sandbox/boss/pod/boss.pdf']]]) { const r = await ask('POST', '/api/v1/restore', A[who], db(docs(who, list))); if (r.s !== 200) throw new Error('data of ' + who + r.raw); }
  { const r = await login('lima', 'otto'); if (r.s !== 200) throw new Error('lima in otto ' + r.s); A['lima in otto'] = r.h; }
  const liveData = () => J({ ...JSON.parse(read(F)), apiKeys: 0 }), live = liveData(), disk = rest('-'); // a key's time of last use is written by the sign-in

  // FB14960 and FB14961: each caller, each stored file: in the archive exactly when it can be opened
  const mine = { lima: LIMA, otto: OTTO, gina: {}, 'lima in otto': OTTO, 'key of lima': LIMA, 'key of boss, sandbox only': BOSS };
  const made = {};
  for (const [who, files] of Object.entries(mine)) {
    const b = made[who] = await backup(A[who]);
    check(`FB14960 ${who}: 200, and only the files of the own sandbox`, [b.s, sorted(b.files)], [200, sorted(files)]);
    const opened = {}; for (const f of Object.keys(ALL)) { const r = await ask('GET', url(f), A[who]); opened[f] = r.s === 200; if (![200, 403].includes(r.s)) opened[f] = r.s; }
    check(`FB14961 ${who}: each of the ${Object.keys(ALL).length} stored files is in the archive exactly when it can be opened`, Object.fromEntries(Object.keys(ALL).map(f => [f, f in b.files])), opened);
    check(`FB14962 ${who}: nothing of live or of another sandbox anywhere in it, no other data file`, [Object.keys(b.list).filter(k => !k.startsWith('uploads/')), /LIVE|live-|payroll|live customer/.test(J([b.files, /lima$/.test(who) ? 0 : b.told])), /live customer/.test(b.list['db.json'])], [['db.json'], false, false]);
  }
  // FB14963: what is told
  check('FB14963 lima: told are the recorded files that are not in it, there or not, and no other name', [made.lima.told?.count, made.lima.told?.names], [away.length, away]);
  check('FB14963 otto: no file is missing, and it is told that only the sandbox is in it', made.otto.told, { count: 0, names: [], onlySandbox: true });
  const { fromHeader, noticeText } = await import(path.join(app, 'shared/archiveNotice.js')), say = (b, l) => { const x = fromHeader(b.header); return x ? noticeText(x, l) : ''; };
  check('FB14963 the screen says it, English and Arabic', [/only the data and files of your sandbox/.test(say(made.otto, 'en')), /بيئة الاختبار الخاصة بك فقط/.test(say(made.otto, 'ar')), /Keep a copy/.test(say(made.otto, 'en')), /live-salaries\.pdf/.test(say(made.lima, 'en')), /live-salaries\.pdf/.test(say(made.lima, 'ar'))], [true, true, false, true, true]);
  // FB14964: no other header or name of a sandbox opens more
  for (const other of ['otto', 'live', 'self', '../otto', 'lima2', '']) { const b = await backup({ ...A.lima, 'x-sandbox-owner': other }); check(`FB14964 lima with the sandbox name "${other}"`, [b.s, sorted(b.files)], [200, sorted(LIMA)]); }
  { const { 'x-sandbox-owner': _, ...h } = A.lima, b = await backup(h); check('FB14964 lima with no sandbox name', [b.s, sorted(b.files)], [200, sorted(LIMA)]); }
  // FB14965: with live access as before
  for (const who of ['boss live', 'boss box', 'key of boss, live']) { const b = made[who] = await backup(A[who]); check(`FB14965 ${who}: every stored file, as before`, [b.s, sorted(Object.fromEntries(Object.entries(b.files).filter(copies)))], [200, sorted({ ...ALL, 'payroll-link': 'LINK' })]); check(`FB14965 ${who}: the links and odd names are told as before`, [b.told?.count, b.told?.names.includes('uploads/payroll-link'), 'onlySandbox' in (b.told || {})], [2, true, false]); }
  check('FB14965 boss live: every sandbox is in it', ['lima', 'otto', 'boss'].every(o => `db.sandbox.${o}.json` in made['boss live'].list));
  // FB14966: the other roles, no sign-in, the JSON backup
  for (const who of ['mara', 'nora', 'clerk']) check(`FB14966 ${who}: refused`, [(await ask('GET', '/api/v1/full-backup?password=p1', A[who])).s, (await ask('GET', '/api/v1/backup', A[who])).s, (await ask('GET', '/api/v1/backup-users-groups?password=p1', A[who])).s, (await restore(A[who], made.lima.raw)).s], [403, 403, 403, 403]);
  for (const [who, h] of [['no sign-in', {}], ['only the name', { 'x-user': 'boss' }], ['a wrong key', { 'x-api-key': 'nope' }]]) check(`FB14966 ${who}: refused`, [(await ask('GET', '/api/v1/full-backup?password=p1', h)).s, (await ask('GET', '/api/v1/backup', h)).s, (await restore(h, made.lima.raw)).s], [401, 401, 401]);
  { const r = await ask('GET', '/api/v1/backup', A.lima); check('FB14966 lima: the JSON backup holds the own records only', [r.s, '_sandboxes' in r.j, r.j.customers.map(c => c.name.split(' ')[0]).filter(x => x !== 'lima'), r.h.get('x-archive-missing')], [200, false, [], null]); }
  check('FB14967 the backups changed nothing stored', [liveData() === live, J(Object.entries(rest('-')).filter(copies).filter(([k]) => !/^db\./.test(k))) === J(Object.entries(disk).filter(copies).filter(([k]) => !/^db\./.test(k)))], [true, true]);

  // FB14967: restore. An archive of today, one of before (all files in it), one of live: only the own sandbox is written
  const lima = path.join(UP, 'sandbox/lima/pod/own.pdf'), old = await seal((zip) => { zip.append(made.lima.list['db.json'], { name: 'db.json' }); zip.append('{"customers":[]}', { name: 'db.sandbox.otto.json' }); for (const [k, v] of Object.entries(ALL)) zip.append(k in LIMA ? v : 'FORGED', { name: 'uploads/' + k }); });
  for (const [what, raw] of [['an archive of today', made.lima.raw], ['an archive of before, with other content for every foreign file', old], ['the archive of live', made['boss live'].raw]]) {
    put(lima, 'changed'); const before = rest('lima'), r = await restore(A.lima, raw);
    check(`FB14967 lima restores ${what}: the own file is back, every other file and data file is as it was`, [r.s, read(lima), J(rest('lima')) === J(before)], [200, 'lima own', true]);
  }
  { const r = await ask('POST', '/api/v1/sandbox/revert-login', A.lima); check('FB14967 going back after a restore gives the restored state', [r.s, read(lima)], [200, 'lima own']); }
  { const say = (x) => ask('POST', '/api/v1/restore', A.gina, db([{ id: 'g', name: x }])), name = async () => (await ask('GET', '/api/v1/backup', A.gina)).j.customers.map(c => c.name);
    await say('first'); const b = await backup(A.gina); await say('second'); const r = await restore(A.gina, b.raw), now = await name(), back = await ask('POST', '/api/v1/sandbox/revert-login', A.gina);
    check('FB14967 a sandbox without files: backup, restore, and going back gives the restored data', [b.s, Object.keys(b.files).length, r.s, now, back.s, await name()], [200, 0, 200, ['first'], 200, ['first']]); }
  { // many small files, as in t241: 40 documents of 6 KB and 100 of 1 KB; backup, sandbox reset, restore
    const many = Object.fromEntries([...Array(140)].map((_, i) => [`cost_sheets/s${i}.csv`, crypto.randomBytes(i < 40 ? 3000 : 500).toString('hex')])); for (const [k, v] of Object.entries(many)) put(path.join(UP, 'sandbox/otto', k), v);
    const b = await backup(A.otto), reset = await ask('POST', '/api/v1/sandbox/reset', A.otto), gone = Object.keys(many).filter(k => read(path.join(UP, 'sandbox/otto', k)) === 'ENOENT').length, r = await restore(A.otto, b.raw);
    check('FB14967 otto: 140 small files, sandbox reset, restore: each is back, byte for byte', [reset.s, gone, r.s, Object.entries(many).filter(([k, v]) => read(path.join(UP, 'sandbox/otto', k)) === v).length, read(path.join(UP, 'sandbox/otto/pod/otto.pdf'))], [200, 140, 200, 140, 'OTTO pod']);
  }
  // FB14968: links in the own sandbox folder lead to nothing more
  fs.symlinkSync('../../invoices/live-salaries.pdf', path.join(UP, 'sandbox/lima/peek.pdf')); fs.symlinkSync(path.join(dir, 'outside/payroll'), path.join(UP, 'sandbox/lima/out'));
  await ask('POST', '/api/v1/restore', A.lima, db(docs('lima', [...own, ...away]))); // one of these records names a file behind the link out
  { const b = await backup(A.lima); check('FB14968 links in the own folder: told, never their content', [b.s, b.files['sandbox/lima/peek.pdf'], b.files['sandbox/lima/out'], J(b.list).includes('LIVE salaries'), J(b.list).includes('OUTSIDE'), ['uploads/sandbox/lima/peek.pdf', 'uploads/sandbox/lima/out'].every(x => b.told?.names.includes(x))], [200, 'LINK', 'LINK', false, false, true]); }
  fs.renameSync(path.join(UP, 'sandbox/otto'), path.join(dir, 'outside/otto')); fs.symlinkSync(path.join(dir, 'outside/otto'), path.join(UP, 'sandbox/otto'));
  { const b = await backup(A.otto), one = await ask('GET', url('sandbox/otto/pod/otto.pdf'), A.otto); check('FB14968 the own folder is itself a link out (no file of it can be opened): told, not taken', [one.s, b.s, Object.keys(b.files).filter(k => b.files[k] !== 'LINK'), b.told?.names.includes('uploads/sandbox/otto')], [400, 200, [], true]); }
  // FB14969: the uploads folder is away (a disk that is not there)
  fs.renameSync(UP, UP + '-away');
  for (const who of ['lima', 'gina', 'key of lima', 'boss live']) { const b = await backup(A[who]); check(`FB14969 ${who}: the uploads folder is away: refused, no archive without the files`, [b.s, b.header, /"error"/.test(String(b.raw.subarray(0, 300)))], [500, null, true]); }
  fs.renameSync(UP + '-away', UP); { const b = await backup(A.lima); check('FB14969 it is back: lima gets the own files again', [b.s, Object.keys(LIMA).filter(k => b.files[k] !== LIMA[k])], [200, []]); }
  { const r = await restore(A['boss live'], made.lima.raw); check('FB14967 an admin with live access restores that archive in live: no stored file goes away', [r.s, ...Object.entries(LIVE_FILES).map(([f, t]) => read(path.join(UP, f)) === t), read(path.join(UP, 'sandbox/boss/pod/boss.pdf'))], [200, true, true, true, 'BOSS pod']); }
} catch (e) { bad++; n++; console.log('ERR', e.stack.slice(0, 900), log.slice(-800)); } finally { child.kill(); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
