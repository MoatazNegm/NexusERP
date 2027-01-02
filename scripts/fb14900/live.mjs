// FB14900 to FB14905 (t266): the real server on made-up data; files are moved, cut and lengthened while a backup runs.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { createRequire } from 'node:module';
const src = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5600), HANG = Number(process.env.HANG || 9000);
const require = createRequire(path.join(src, 'package.json')), unzipper = require('unzipper');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't266-')), app = path.join(dir, 'app'), UP = path.join(dir, 'up');
fs.cpSync(src, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(src, f)) && !/^db\./.test(path.relative(src, f)) });
fs.symlinkSync(fs.realpathSync(path.join(src, 'node_modules')), path.join(app, 'node_modules'));
const base = `http://127.0.0.1:${port}`, J = JSON.stringify, zz = ms => new Promise(k => setTimeout(k, ms)), PW = 'made-up-pass';
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), md5 = b => crypto.createHash('md5').update(b).digest('hex');
const user = (id, roles) => ({ id, username: id, name: id, password: sha(PW), roles, role: roles[0], liveAccess: true });
const data = (tag) => ({ users: [user('boss', ['admin']), user('clerk', ['crm'])], settings: [{ id: 'system_settings', dbSchemaVersion: 11, storageBackend: 'local' }], customers: [{ id: tag, name: 'Customer ' + tag }], suppliers: [], inventory: [], procurement: [], userGroups: [], modules: [{ id: 'system_modules' }], orders: [], contracts: [] });
fs.writeFileSync(path.join(dir, 'db.json'), J(data('c-live')));
const put = (rel, body = 'made-up ' + rel) => { const f = path.join(UP, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
const BIG = 24 << 20, big = crypto.randomBytes(BIG);
let n = 0, bad = 0;
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 300) + ', expected ' + String(J(want)).slice(0, 200)}`); };
const child = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DB_PATH: path.join(dir, 'db.json'), PORT: String(port), UPLOADS_PATH: UP, TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });

// One backup. act() runs when 7 MB have come: the big file of the shelf is being read then. end: whole | cut | never | <status>.
const backup = (headers, { act, run = 'r' + crypto.randomBytes(6).toString('hex'), leave = false, wait = HANG } = {}) => new Promise((done) => {
  const parts = []; let size = 0, started = false, over = false;
  const finish = (end, more = {}) => { if (over) return; over = true; clearTimeout(t); q.destroy(); done({ end, run, body: Buffer.concat(parts), ...more }); };
  const t = setTimeout(() => finish('never'), wait);
  const q = http.get(`${base}/api/v1/full-backup?password=p1&run=${run}`, { headers, agent: false }, (r) => {
    r.on('data', (c) => { parts.push(c); size += c.length; if (!started && size > 7 << 20) { started = true; if (leave) return finish('left'); act?.(); } });
    r.on('end', () => finish(r.complete ? (r.statusCode === 200 ? 'whole' : r.statusCode) : 'cut', { type: r.headers['content-type'] })); r.on('error', () => finish('cut')); r.on('aborted', () => finish('cut'));
  });
  q.on('error', (e) => finish('cut', { err: e.message }));
});
const open = async (buf) => { // name -> md5 of the content; null when it is not a whole archive
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', buf.subarray(0, 16), 100000, 32, 'sha256'), buf.subarray(16, 28)); d.setAuthTag(buf.subarray(-16));
    const zip = Buffer.concat([d.update(buf.subarray(28, -16)), d.final()]); const out = {};
    for (const f of (await unzipper.Open.buffer(zip)).files) out[f.path] = [(f.externalFileAttributes >>> 16).toString(8), f.type === 'Directory' ? '' : md5(await f.buffer())];
    return out;
  } catch { return null; }
};
const why = async (run, headers) => { const r = await fetch(`${base}/api/v1/full-backup/stopped?run=${run}`, { headers }); return r.status === 200 && /json/.test(r.headers.get('content-type')) ? r.json() : { status: r.status }; };
const fds = () => fs.readdirSync(`/proc/${child.pid}/fd`).map(f => { try { return fs.readlinkSync(`/proc/${child.pid}/fd/${f}`); } catch { return ''; } }).filter(f => f.startsWith(UP)).length;

try {
  for (let i = 0; ; i++) { await zz(150); try { await fetch(base + '/none'); break; } catch { if (i > 200) throw new Error('no start ' + log.slice(-1500)); } }
  const login = async (username) => { const r = await fetch(base + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username, password: PW, environment: 'live' }) }); return { 'x-user': username, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const LIVE = await login('boss'), CLERK = await login('clerk'), BOX = { ...LIVE, 'x-sandbox-owner': 'boss' };
  const KEY = { 'x-api-key': (await (await fetch(base + '/api/v1/api-keys', { method: 'POST', headers: { ...LIVE, 'content-type': 'application/json' }, body: J({ name: 'box only' }) })).json()).key };
  await fetch(base + '/api/v1/orders', { headers: BOX }); await fetch(base + '/api/v1/orders', { headers: KEY });

  // N: a new install: nobody made the uploads folder, the server does it when it starts; a backup without any file is made
  check('N the server made its uploads folder', fs.existsSync(UP));
  for (const [who, h] of [['live', LIVE], ['sandbox', BOX], ['sandbox-only key', KEY]]) { const b = await backup(h), got = await open(b.body) || {}; check(`N ${who}: a backup with the data and no file`, [b.end, !!got['db.json'], Object.entries(got).filter(([k, v]) => k.startsWith('uploads/') && v[1]).length], ['whole', true, 0]); }

  // A: nothing disturbs it
  put('scans/one.pdf'); put('scans/عربي و مسافة.pdf'); put('scans/empty.txt', ''); put('sandbox/boss/own.pdf'); put('sandbox/other/theirs.pdf'); put('.hidden/x.txt'); fs.mkdirSync(path.join(UP, 'nothing'), { recursive: true });
  fs.symlinkSync('one.pdf', path.join(UP, 'scans/link.pdf')); fs.symlinkSync('nowhere', path.join(UP, 'scans/loose')); fs.chmodSync(path.join(UP, 'scans/one.pdf'), 0o600); put('many/0big.bin', big.subarray(0, 3 << 20));
  for (let i = 0; i < 300; i++) put(`many/f${i}.txt`);
  const want = {}; (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name), r = `${rel}/${e.name}`, m = fs.lstatSync(f).mode.toString(8); if (e.isDirectory()) { want[r + '/'] = [m, '']; walk(f, r); } else want[r] = [m, md5(e.isSymbolicLink() ? fs.readlinkSync(f) : fs.readFileSync(f))]; } })(UP, 'uploads');
  for (const [who, h] of [['live', LIVE], ['sandbox', BOX], ['sandbox-only key', KEY]]) {
    const b = await backup(h), got = await open(b.body) || {}, db = Object.keys(got).filter(k => !k.startsWith('uploads/')), up = Object.fromEntries(Object.entries(got).filter(([k]) => k.startsWith('uploads/')));
    // t293: a key without live access gets the files of its own sandbox, and every one of them
    const expect = who === 'sandbox-only key' ? Object.fromEntries(Object.entries(want).filter(([k]) => /^uploads\/sandbox\/boss\/./.test(k))) : process.env.NARROW !== '1' || who === 'live' ? want : null;
    check(`A ${who}: ends, whole`, [b.end, b.type], ['whole', 'application/octet-stream']);
    if (expect) check(`A ${who}: every file, folder and link with its rights and content`, Object.keys({ ...up, ...expect }).filter(k => J(up[k]) !== J(expect[k]) && !(k === 'uploads/' && !expect[k] && who === 'sandbox-only key')), []);
    else check(`A ${who}: its own file`, up['uploads/sandbox/boss/own.pdf']?.[1], want['uploads/sandbox/boss/own.pdf'][1]);
    check(`A ${who}: data files`, db.filter(k => !/^db\.(json|sandbox\.boss(\.login_snapshot|_journal)?\.json|sandbox\..*\.json)$/.test(k)).concat(db.includes('db.json') ? [] : ['db.json missing'], (who === 'live') === db.some(k => /sandbox/.test(k)) ? [] : ['sandbox files']), []);
    if (who === 'live') { // and it can be restored
      fs.renameSync(path.join(UP, 'scans/one.pdf'), path.join(dir, 'one-before')); const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([b.body]), 'a.nxarchive');
      const r = await fetch(base + '/api/v1/full-restore', { method: 'POST', headers: LIVE, body: f }); check('A live: restored', [r.status, fs.existsSync(path.join(UP, 'scans/one.pdf'))], [200, true]); fs.chmodSync(path.join(UP, 'scans/one.pdf'), 0o600);
    }
  }
  check('A no password: 400; no admin: 403', [(await fetch(base + '/api/v1/full-backup', { headers: LIVE })).status, (await fetch(base + '/api/v1/full-backup?password=p1', { headers: CLERK })).status], [400, 403]);

  // B: files that move or change while it runs. `own`: also seen by a sandbox backup that holds its own files only (t241).
  const S = 'sandbox/boss/w'; let k = 0;
  const shelf = () => { const d = `${S}${++k}`; put(`${d}/a-big.bin`, big); put(`${d}/z-last.txt`); return d; };
  const clear = (d) => fs.existsSync(path.join(UP, d)) && fs.renameSync(path.join(UP, d), path.join(dir, `done-${k}`));
  const broken = async (title, h, act, file, text) => {
    const d = shelf(), b = await backup(h, { act: () => act(path.join(UP, d), d) }), a = b.end === 'whole' ? await open(b.body) : null, name = `uploads/${d}${file}`;
    check(`B ${title}: broken off, never a whole-looking archive`, [b.end, !!a], ['cut', false]);
    const w = b.end === 'cut' ? await why(b.run, h) : {}; check(`B ${title}: the reason names the file`, [w.file, String(w.error).includes(`"${name}"`) && text.test(w.error), /[\u0600-\u06ff]/.test(w.errorAr || '')], [name, true, true]);
    check(`B ${title}: what is opened of it is no archive`, await open(b.body), null); await zz(50); check(`B ${title}: no file left open`, fds(), 0); clear(d);
  };
  for (const [who, h] of [['live', LIVE], ['sandbox', BOX], ['sandbox-only key', KEY]]) {
    await broken(`${who}, a file moved before its turn`, h, (p) => fs.renameSync(path.join(p, 'z-last.txt'), path.join(dir, `z-${k}`)), '/z-last.txt', /moved or removed/);
    if (who === 'sandbox-only key') continue;
    await broken(`${who}, a file cut short while it is read`, h, (p) => fs.truncateSync(path.join(p, 'a-big.bin'), 100), '/a-big.bin', /changed/);
    await broken(`${who}, a file that grows while it is read`, h, (p) => fs.appendFileSync(path.join(p, 'a-big.bin'), 'more'), '/a-big.bin', /changed/);
  }
  await broken('live, a file written over in place, same length', LIVE, (p) => { const f = fs.openSync(path.join(p, 'a-big.bin'), 'r+'); fs.writeSync(f, 'other', BIG - 5); fs.closeSync(f); }, '/a-big.bin', /changed/);
  { const d = `${S}${++k}`; put(`${d}/a-big.bin`, big); put(`${d}/z/in.txt`); const b = await backup(LIVE, { act: () => fs.renameSync(path.join(UP, d, 'z'), path.join(dir, 'zf')) }), w = b.end === 'cut' ? await why(b.run, LIVE) : {}; check('B a folder moved before its turn: broken off and named', [b.end, String(w.file).startsWith(`uploads/${d}/z`)], ['cut', true]); clear(d); }
  { const d = shelf(), b = await backup(LIVE, { act: () => fs.renameSync(path.join(UP, d, 'a-big.bin'), path.join(dir, 'big-moved')) }); check('B the file being read is moved away: it is in the archive, whole', [b.end, (await open(b.body))?.[`uploads/${d}/a-big.bin`]?.[1]], ['whole', md5(big)]); clear(d); }
  { const d = shelf(), b = await backup(LIVE, { act: () => put(`${d}/z-last.txt`, 'a new text that is longer') }); check('B a file replaced before its turn: the new one is in it', [b.end, (await open(b.body))?.[`uploads/${d}/z-last.txt`]?.[1]], ['whole', md5('a new text that is longer')]); clear(d); }
  { const d = shelf(), f = path.join(UP, d, 'a-big.bin'); let on; const b = await backup(LIVE, { act: () => { on = setInterval(() => fs.appendFileSync(f, big.subarray(0, 1 << 20)), 5); } }); clearInterval(on); check('B a file that never stops growing: it ends', b.end, 'cut'); clear(d); }

  // C: what can be known before the first byte: a clear answer, no download
  const early = async (title, make, name) => {
    const d = `${S}${++k}`; put(`${d}/a.txt`); make(path.join(UP, d));
    for (const [who, h] of [['live', LIVE], ['sandbox', BOX]]) { const b = await backup(h, { wait: 4000 }); let a = {}; try { a = J(JSON.parse(b.body)) && JSON.parse(b.body); } catch {} check(`C ${who}, ${title}: 500 and its name`, [b.end, a.file, String(a.error).includes(`"uploads/${d}/${name}"`), /[\u0600-\u06ff]/.test(a.errorAr || '')], [500, `uploads/${d}/${name}`, true, true]); }
    clear(d);
  };
  await early('something that is no file', (p) => execFileSync('mkfifo', [path.join(p, 'pipe')]), 'pipe');
  { const d = `${S}${++k}`; put(`${d}/a.txt`); fs.writeFileSync(Buffer.concat([Buffer.from(path.join(UP, d) + '/b'), Buffer.from([0xff]), Buffer.from('.txt')]), 'x'); // t267: named, and the rest is there
    for (const [who, h] of [['live', LIVE], ['sandbox', BOX]]) { const r = await fetch(`${base}/api/v1/full-backup?password=p1`, { headers: h }), got = await open(Buffer.from(await r.arrayBuffer())); let t = null; try { t = JSON.parse(decodeURIComponent(r.headers.get('x-archive-missing'))); } catch {} check(`C ${who}, a name that is no valid text: the backup is made with the rest and names it`, [r.status, !!got?.[`uploads/${d}/a.txt`], !!t?.names.includes(`uploads/${d}/b\ufffd.txt`)], [200, true, true]); } clear(d); }
  { const f = path.join(app, 'db.sandbox.broken.json'), g = path.join(dir, 'db.sandbox.broken.json'); for (const x of [f, g]) fs.writeFileSync(x, '{"users": [');
    for (const u of ['full-backup?password=p1', 'backup']) { const r = await fetch(`${base}/api/v1/${u}`, { headers: LIVE }); await r.arrayBuffer(); let t = null; try { t = JSON.parse(decodeURIComponent(r.headers.get('x-archive-missing'))); } catch {} check(`C ${u.split('?')[0]}: the data file of a sandbox that cannot be read is named`, [r.status, !!t?.names.includes('db.sandbox.broken.json')], [200, true]); } for (const x of [f, g]) fs.rmSync(x); }

  { const d = `${S}${++k}`, p = path.join(UP, d); for (let i = 0; i < 40; i++) put(`${d}/f${i}.txt`); for (const x of ['one', 'two', 'three']) execFileSync('mkfifo', [path.join(p, x)]); // the files are looked at side by side
    const first = fs.readdirSync(p).find(x => !x.startsWith('f')), b = await backup(LIVE, { wait: 4000 }); let a = {}; try { a = J(JSON.parse(b.body)) && JSON.parse(b.body); } catch {} check('C live, three that cannot be read: the first in the order of the folder is named', [b.end, a.file], [500, `uploads/${d}/${first}`]); clear(d); }
  // F: the uploads folder itself
  { const away = path.join(dir, 'up-away'), both = [['live', LIVE, 'uploads/scans/one.pdf'], ['sandbox', BOX, 'uploads/sandbox/boss/own.pdf']];
    for (const [who, h] of both) { fs.renameSync(UP, away); const b = await backup(h); let a = {}; try { a = J(JSON.parse(b.body)) && JSON.parse(b.body); } catch {} const made = fs.existsSync(UP); if (made) fs.renameSync(UP, path.join(dir, 'up-made-' + who)); fs.renameSync(away, UP);
      check(`F ${who}, the uploads folder is gone: 500 and its name, no archive without the files`, [b.end, a.file, String(a.error).includes('"uploads"'), /[\u0600-\u06ff]/.test(a.errorAr || ''), made], [500, 'uploads', true, true, false]); }
    fs.renameSync(UP, away); fs.symlinkSync(away, UP);
    for (const [who, h, file] of both) { const b = await backup(h); check(`F ${who}, the uploads folder is a link to a folder: whole, with the files`, [b.end, !!(await open(b.body))?.[file]], ['whole', true]); }
    fs.unlinkSync(UP); fs.renameSync(away, UP); }

  // D: around it
  { const d = shelf(); const b = await backup(LIVE, { leave: true }); await zz(1500); check('D the caller goes away: nothing left open, nothing noted', [fds(), await why(b.run, LIVE)], [0, {}]); clear(d); }
  check('D unknown name: {}; no admin: 403', [await why('nobody', LIVE), (await why('nobody', CLERK)).status], [{}, 403]);
  { const d = shelf(), both = await Promise.all([backup(LIVE, { act: () => fs.renameSync(path.join(UP, d, 'z-last.txt'), path.join(dir, 'zz')) }), backup(BOX)]); check('D two at once: each ends with its own answer', both.map(b => b.end).every(e => e === 'cut' || e === 'whole')); clear(d); }
  { const b = await backup(LIVE); check('D after all that a backup is whole and the server still answers', [b.end, !!(await open(b.body)), (await fetch(base + '/api/v1/orders', { headers: LIVE })).status], ['whole', true, 200]); }
  const lines = log.split('\n').filter(l => /backup/i.test(l)); if (process.env.SHOWLOG) console.log(lines.slice(0, 40).join('\n'));
  // E: the function of the screen
  const svc = path.join(app, 'services/dataService.ts'), t = fs.readFileSync(svc, 'utf8'), at = t.indexOf('async exportFullSystemBackup('); let body = t.slice(at, t.indexOf('\n  }\n', at) + 4);
  fs.writeFileSync(path.join(dir, 'c.ts'), `// @ts-nocheck\n${fs.existsSync(path.join(app, 'shared/archiveNotice.js')) ? `import { fromHeader } from ${J(path.join(app, 'shared/archiveNotice.js'))};\n` : ''}const BACKEND_URL = ${J(base)};\nexport class C { h: any; constructor(h: any) { this.h = h; } getAuthHeaders(): any { return this.h; }\n  ${body}\n}\n`);
  spawnSync(process.execPath, [path.join(fs.realpathSync(path.join(src, 'node_modules')), 'typescript/bin/tsc'), '--target', 'es2022', '--module', 'es2022', '--outDir', path.join(dir, 'js'), path.join(dir, 'c.ts')], { cwd: dir, stdio: 'pipe' });
  fs.writeFileSync(path.join(dir, 'js/package.json'), '{"type":"module"}'); const { C } = await import(path.join(dir, 'js/c.js'));
  const screen = async (h, act) => { const c = new C(h); let timer; if (act) timer = setTimeout(act, 250); const r = await Promise.race([c.exportFullSystemBackup('p1').then(async (b) => ({ blob: !!(await open(Buffer.from(await b.arrayBuffer()))) }), (e) => ({ error: e.message, ar: !!e.errorAr })), zz(HANG).then(() => 'never')]); clearTimeout(timer); return r; };
  check('E screen: a good backup is handed over', await screen(LIVE), { blob: true });
  { const d = shelf(), r = await screen(LIVE, () => fs.renameSync(path.join(UP, d, 'z-last.txt'), path.join(dir, 'ze'))); check('E screen: a broken one is an error that names the file', [String(r.error).includes(`uploads/${d}/z-last.txt`), r.ar], [true, true]); clear(d); }
  { const d = `${S}${++k}`; put(`${d}/a.txt`); execFileSync('mkfifo', [path.join(UP, d, 'pipe')]); const r = await screen(BOX); check('E screen: a refusal names the file', [String(r.error).includes(`uploads/${d}/pipe`), r.ar], [true, true]); clear(d); }
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 900), log.slice(-800)); } finally { child.kill(); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
