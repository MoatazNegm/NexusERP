// FB14910 to FB14917 (t267): node live.mjs <app tree> <port>: the real server on made-up data, with links in its uploads folder. DISK2=<folder on another disk> (else a plain folder).
// The "key" and the "system" file are stand-ins made here; no link leads to anything that was there before.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module';
const src = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5600), HANG = 15000;
const require = createRequire(path.join(src, 'package.json')), unzipper = require('unzipper'), archiver = require('archiver');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't267-')), app = path.join(dir, 'app'), UP = path.join(dir, 'up'), OUT = path.join(dir, 'outside');
const DISK2 = process.env.DISK2 ? fs.mkdtempSync(path.join(process.env.DISK2, 'd-')) : path.join(dir, 'disk2');
fs.cpSync(src, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(src, f)) && !/^db\./.test(path.relative(src, f)) });
fs.symlinkSync(fs.realpathSync(path.join(src, 'node_modules')), path.join(app, 'node_modules'));
const base = `http://127.0.0.1:${port}`, J = JSON.stringify, zz = ms => new Promise(k => setTimeout(k, ms)), PW = crypto.randomBytes(8).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const user = (id, roles) => ({ id, username: id, name: id, password: sha(PW), roles, role: roles[0], liveAccess: true });
const docs = ['uploads/pod/plain.pdf', 'uploads/scan.pdf', 'uploads/disk/a.pdf', 'uploads/disk/sub/عربي و مسافة.pdf', 'uploads/twin/a.pdf', 'uploads/twin/b.png', path.join(UP, 'abs/x.pdf'), 'uploads/inner/plain.pdf', 'uploads/keys/server.key', 'uploads/off/lost.pdf', 'uploads/disk/../../outside/private/server.key'];
const data = { users: [user('boss', ['admin'])], settings: [{ id: 'system_settings', dbSchemaVersion: 11, storageBackend: 'local' }], customers: docs.map((d, i) => ({ id: 'c' + i, name: 'Customer ' + i, document: d })), suppliers: [], inventory: [], procurement: [], userGroups: [], modules: [{ id: 'system_modules' }], orders: [], contracts: [] };
put(path.join(dir, 'db.json'), J(data));
// what the app uses, behind links
put(path.join(UP, 'pod/plain.pdf'), 'plain'); put(path.join(UP, 'pod/unrecorded.txt'), 'in the folder itself: as ever'); put(path.join(OUT, 'scan.pdf'), 'scan'); put(path.join(OUT, 'abs/x.pdf'), 'abs');
put(path.join(DISK2, 'docs/a.pdf'), 'disk a'); put(path.join(DISK2, 'docs/b.png'), 'disk b'); put(path.join(DISK2, 'docs/sub/عربي و مسافة.pdf'), 'disk arabic');
// what it does not use
put(path.join(OUT, 'private/server.key'), 'STAND-IN-KEY'); put(path.join(OUT, 'system/hosts.conf'), 'STAND-IN-SYSTEM'); put(path.join(OUT, 'one.key'), 'STAND-IN-ONE'); fs.mkdirSync(path.join(OUT, 'empty'));
const ln = (to, at) => fs.symlinkSync(to, path.join(UP, at));
ln('../outside/scan.pdf', 'scan.pdf'); ln(path.join(DISK2, 'docs'), 'disk'); ln(path.join(DISK2, 'docs'), 'twin'); ln(path.join(OUT, 'abs'), 'abs'); ln('pod', 'inner'); ln('pod/plain.pdf', 'inner.pdf');
ln(path.join(OUT, 'private'), 'keys'); ln(path.join(OUT, 'system'), 'system'); ln(path.join(OUT, 'one.key'), 'one.key'); ln('nowhere', 'loose'); ln(UP, 'round'); ln('.', 'pod/here'); ln('loop', 'loop'); ln(path.join(OUT, 'empty'), 'off');
const MISSING = ['uploads/keys', 'uploads/keys/server.key', 'uploads/loop', 'uploads/loose', 'uploads/off/lost.pdf', 'uploads/one.key', 'uploads/system'];
let n = 0, bad = 0, log = '';
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 400) + ', expected ' + String(J(want)).slice(0, 300)}`); };
const child = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DB_PATH: path.join(dir, 'db.json'), PORT: String(port), UPLOADS_PATH: UP, TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
const open = async (buf) => {
  const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', buf.subarray(0, 16), 100000, 32, 'sha256'), buf.subarray(16, 28)); d.setAuthTag(buf.subarray(-16));
  const zip = Buffer.concat([d.update(buf.subarray(28, -16)), d.final()]), out = [];
  for (const f of (await unzipper.Open.buffer(zip)).files) out.push({ name: f.path, link: ((f.externalFileAttributes >>> 16) & 0o170000) === 0o120000, text: f.type === 'Directory' ? null : String(await f.buffer()) });
  return out;
};
const seal = (fill) => new Promise((done) => { const zip = new archiver.ZipArchive(), parts = [], salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', salt, 100000, 32, 'sha256'), iv); zip.on('data', x => parts.push(x)); zip.on('end', () => { const body = Buffer.concat([c.update(Buffer.concat(parts)), c.final()]); done(Buffer.concat([salt, iv, body, c.getAuthTag()])); }); fill(zip); zip.finalize(); });
const backup = async (headers) => { const r = await fetch(`${base}/api/v1/full-backup?password=p1`, { headers, signal: AbortSignal.timeout(HANG) }); const body = Buffer.from(await r.arrayBuffer()); return { status: r.status, raw: r.headers.get('x-archive-missing'), body, list: r.status === 200 ? await open(body) : [] }; };
const told = (b) => { try { return JSON.parse(decodeURIComponent(b.raw)); } catch { return null; } };
const restore = async (headers, body) => { const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([body]), 'a.nxarchive'); const r = await fetch(base + '/api/v1/full-restore', { method: 'POST', headers, body: f }); return { status: r.status, ...(await r.json()) }; };
const text = (b, name) => { const all = b.list.filter(e => e.name === name); return all.length === 1 ? (all[0].link ? 'link' : all[0].text) : all.length; };
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return e.code; } };
try {
  for (let i = 0; ; i++) { await zz(150); try { await fetch(base + '/none'); break; } catch { if (i > 200) throw new Error('no start ' + log.slice(-1500)); } }
  const login = async (username) => { const r = await fetch(base + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username, password: PW, environment: 'live' }) }); return { 'x-user': username, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const LIVE = await login('boss'), BOX = { ...LIVE, 'x-sandbox-owner': 'boss' };
  const KEY = { 'x-api-key': (await (await fetch(base + '/api/v1/api-keys', { method: 'POST', headers: { ...LIVE, 'content-type': 'application/json' }, body: J({ name: 'box only' }) })).json()).key };
  await fetch(base + '/api/v1/orders', { headers: BOX }); await fetch(base + '/api/v1/orders', { headers: KEY });
  { const r = await fetch(base + '/api/v1/restore', { method: 'POST', headers: { ...BOX, 'content-type': 'application/json' }, body: J(data) }); if (r.status !== 200) throw new Error('sandbox data ' + r.status + await r.text()); }
  const before = J(fs.readdirSync(UP, { recursive: true }).sort());
  let whole;
  for (const [who, h] of [['live', LIVE], ['sandbox', BOX]]) {
    const b = await backup(h); if (who === 'live') whole = b;
    check(`${who}: 200, it ends`, b.status, 200);
    check(`${who}: a file behind a link to a file, used by a record`, text(b, 'uploads/scan.pdf'), 'scan');
    check(`${who}: files behind a link to a folder on another disk, used by records`, [text(b, 'uploads/disk/a.pdf'), text(b, 'uploads/disk/sub/عربي و مسافة.pdf')], ['disk a', 'disk arabic']);
    check(`${who}: a record that holds the whole path`, text(b, 'uploads/abs/x.pdf'), 'abs');
    check(`${who}: two links to one folder: each file once, the second stays a link`, [text(b, 'uploads/twin'), text(b, 'uploads/disk/b.png'), b.list.filter(e => /disk [ab]$/.test(e.text || '')).length], ['link', 'disk b', 2]);
    check(`${who}: links to what is in the folder stay links, the content is there once`, [text(b, 'uploads/inner'), text(b, 'uploads/inner.pdf'), text(b, 'uploads/round'), text(b, 'uploads/pod/here'), b.list.filter(e => e.text === 'plain').length], ['link', 'link', 'link', 'link', 1]);
    check(`${who}: a file in the folder that no record names is there as ever`, text(b, 'uploads/pod/unrecorded.txt'), 'in the folder itself: as ever');
    check(`${who}: nothing the app does not use (stand-in key and system file), also not when a record names it`, b.list.filter(e => /STAND-IN/.test(e.text || '')).map(e => e.name), []);
    check(`${who}: the answer names what is missing`, told(b), { count: MISSING.length, names: MISSING });
    check(`${who}: no name twice`, b.list.length, new Set(b.list.map(e => e.name)).size);
  }
  // t293: a key without live access gets the files of its own sandbox only; of the rest it is told what its records name, and no other name
  { const b = await backup(KEY), names = told(b)?.names || []; check('a sandbox-only key: nothing of the live folder, not even the names of its links; the answer names the recorded files', [b.status, b.list.map(e => e.name).filter(x => /^uploads\/(?!$|sandbox\/$|sandbox\/boss\/)/.test(x)), ['uploads/scan.pdf', 'uploads/disk/a.pdf', 'uploads/abs/x.pdf', 'uploads/keys/server.key'].every(x => names.includes(x)), names.filter(x => ['uploads/disk', 'uploads/keys', 'uploads/one.key', 'uploads/system', 'uploads/loose'].includes(x))], [200, [], true, []]); }
  check('a backup changed nothing in the folder', J(fs.readdirSync(UP, { recursive: true }).sort()), before);

  // restore over the same links: they stay links, their targets get the files
  put(path.join(OUT, 'scan.pdf'), 'newer'); fs.renameSync(path.join(DISK2, 'docs/a.pdf'), path.join(DISK2, 'a-away')); put(path.join(DISK2, 'docs/b.png'), 'newer');
  { const r = await restore(LIVE, whole.body); check('restore over the same links: done', [r.status, r.linksWithoutContent], [200, undefined]);
    check('restore: the targets have the files again, also on the other disk', [read(path.join(OUT, 'scan.pdf')), read(path.join(DISK2, 'docs/a.pdf')), read(path.join(DISK2, 'docs/b.png'))], ['scan', 'disk a', 'disk b']);
    check('restore: the links are still links', ['scan.pdf', 'disk', 'twin', 'abs', 'inner', 'keys'].every(l => fs.lstatSync(path.join(UP, l)).isSymbolicLink()));
    check('restore: the stand-in key is as it was', read(path.join(OUT, 'private/server.key')), 'STAND-IN-KEY'); }
  // restore on a new server: an empty folder
  const away = path.join(dir, 'up-first'); fs.renameSync(UP, away); fs.mkdirSync(UP);
  { const r = await restore(LIVE, whole.body); check('restore into an empty folder: done, and it names the links that were not made', [r.status, ['twin', 'inner', 'keys'].every(l => r.linksWithoutContent?.includes(l))], [200, true]);
    check('restore into an empty folder: the files stand where the records look for them', ['scan.pdf', 'disk/a.pdf', 'disk/sub/عربي و مسافة.pdf', 'abs/x.pdf', 'pod/plain.pdf'].map(f => read(path.join(UP, f))), ['scan', 'disk a', 'disk arabic', 'abs', 'plain']); }
  fs.renameSync(UP, path.join(dir, 'up-second')); fs.renameSync(away, UP);
  // an archive of the released version: links only
  { put(path.join(OUT, 'scan.pdf'), 'stays'); const old = await seal((zip) => { zip.append(J(data), { name: 'db.json' }); zip.directory(UP, 'uploads'); }); const r = await restore(LIVE, old); check('an old archive is still restored, nothing is written over behind its links', [r.status, read(path.join(OUT, 'scan.pdf')), fs.lstatSync(path.join(UP, 'scan.pdf')).isSymbolicLink()], [200, 'stays', true]); }
  // no links: nothing is said
  const links = path.join(dir, 'links'); fs.mkdirSync(links); for (const e of fs.readdirSync(UP, { withFileTypes: true })) if (e.isSymbolicLink()) fs.renameSync(path.join(UP, e.name), path.join(links, e.name));
  fs.renameSync(path.join(UP, 'pod/here'), path.join(links, 'here'));
  { const b = await backup(LIVE); check('no links: no such answer', [b.status, b.raw, text(b, 'uploads/pod/plain.pdf')], [200, null, 'plain']); }
  // 400 names behind a link that leads to an empty folder (a disk that is not there)
  ln(path.join(OUT, 'empty'), 'gone-disk'); const many = { ...data, customers: Array.from({ length: 400 }, (_, i) => ({ id: 'm' + i, name: 'M', document: `uploads/gone-disk/ملف رقم ${i}.pdf` })) };
  { const r = await restore(LIVE, await seal((zip) => { zip.append(J(many), { name: 'db.json' }); })); const b = await backup(LIVE), t = told(b); check('a disk that is not there, 400 recorded files: the backup is made, says 400 and fits in a header', [r.status, b.status, t?.count, t?.names.length > 5, (b.raw || '').length <= 3000], [200, 200, 400, true, true]); }
  // the function of the screen
  const svc = fs.readFileSync(path.join(app, 'services/dataService.ts'), 'utf8'), at = svc.indexOf('async exportFullSystemBackup('), body = svc.slice(at, svc.indexOf('\n  }\n', at) + 4);
  const notice = path.join(app, 'shared/archiveNotice.js');
  fs.mkdirSync(path.join(dir, 'js')); fs.writeFileSync(path.join(dir, 'js/package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(dir, 'c.ts'), `// @ts-nocheck\n${fs.existsSync(notice) ? `import { fromHeader } from ${J(notice)};\n` : ''}const BACKEND_URL = ${J(base)};\nexport class C { h: any; constructor(h: any) { this.h = h; } getAuthHeaders(): any { return this.h; }\n  ${body}\n}\n`);
  spawnSync(process.execPath, [path.join(fs.realpathSync(path.join(src, 'node_modules')), 'typescript/bin/tsc'), '--target', 'es2022', '--module', 'es2022', '--outDir', path.join(dir, 'js'), path.join(dir, 'c.ts')], { cwd: dir, stdio: 'pipe' });
  const { C } = await import(path.join(dir, 'js/c.js')); const blob = await new C(LIVE).exportFullSystemBackup('p1');
  check('the screen gets the archive and what is missing', [blob.size > 500, blob.missing?.count], [true, 400]);
} catch (e) { bad++; n++; console.log('ERR', e.stack.slice(0, 900), log.slice(-800)); } finally { child.kill(); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
