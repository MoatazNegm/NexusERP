// node restore.mjs <tree> [words of the cases to run]: what stops a full restore, live and in a sandbox, on a private server with made-up data.
// Each case: the answer, the data, every file (content), the links; then the cause is taken away and the same restore must end right.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
import { inst, data, J, cloud, begin, zz } from '../fb12820/lib.mjs';
const T = process.argv[2], ONLY = process.argv.slice(3), KIND = process.env.KIND || 'erp', servers = []; let port = 7411, n = 0, bad = 0;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + J(got)?.slice(0, 330) + ', expected ' + J(want)?.slice(0, 160)}`); };
const put = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const read = p => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return e.code; } };
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const mount = (...a) => execFileSync('mount', a), umount = p => execFileSync('umount', [p]);
const seal = zip => { const s = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', s, 100000, 32, 'sha256'), iv); return Buffer.concat([s, iv, c.update(zip), c.final(), c.getAuthTag()]); };
const zipOf = async files => { const { createRequire } = await import('node:module'); const Z = createRequire(T + '/server.js')('adm-zip'); const z = new Z(); for (const [k, v] of Object.entries(files)) z.addFile(k, Buffer.from(v)); return seal(z.toBuffer()); };
// A server whose uploads hold three files at the backup; afterwards one is changed, one is gone, one came new, and the data is other data.
const scene = async (live, { env = {}, before = () => {}, db = 'then', pad, file, sizes = {} } = {}) => {
  const s = await inst('S' + port, KIND, T, port++, { live: data('L', 1), env: { TURSO_ENABLED: '0', ...env } }); servers.push(s); await s.login(live ? 'live' : 'self');
  const h = { cookie: s.cookie, 'x-user': 'adm1', ...(live ? {} : { 'x-sandbox-owner': 'adm1' }) }, x = live ? { 'x-sandbox-owner': '' } : {}, at = `http://127.0.0.1:${s.port}/api/v1/`;
  s.up = path.join(s.dir, 'up'); s.sub = live ? '' : 'sandbox/adm1/'; s.f = name => path.join(s.up, s.sub, name);
  s.set = (tag, pad) => s.call('POST', '/api/v1/restore', { ...data(tag, 2), ...(pad ? { suppliers: [{ id: 'sup', name: 'x'.repeat(pad) }] } : {}) }, x);
  s.send = async ar => { const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([ar]), 'a.nxarchive'); try { const r = await fetch(at + 'full-restore', { method: 'POST', body: f, headers: h }); const b = await r.json().catch(() => ({})); return { ...b, code: r.status }; } catch (e) { return { code: 0, error: 'no answer: ' + (e.cause?.code || e.message) }; } };
  s.backup = async () => Buffer.from(await (await fetch(at + 'full-backup?password=p1', { headers: h })).arrayBuffer());
  s.file = file ? file : live ? path.join(s.dir, 'db.json') : path.join(s.sbDir, 'db.sandbox.adm1.json');
  s.stored = () => { try { return JSON.parse(fs.readFileSync(s.file, 'utf8')).orders.map(o => o.id).join() || '-'; } catch (e) { return 'unreadable: ' + e.message; } };
  await before(s); await s.set(db, pad); put(s.f('inv/changed.txt'), sizes.changed ? 'then ' + 'x'.repeat(sizes.changed) : 'then'); put(s.f('inv/gone.txt'), 'then, gone'); put(s.f('a/same.txt'), 'same');
  s.ar = await s.backup(); await s.set('now'); put(s.f('inv/changed.txt'), 'now'); fs.renameSync(s.f('inv/gone.txt'), s.f('inv/gone.txt') + '.away'); put(s.f('inv/new.txt'), 'only on the disk');
  s.files = () => ['inv/changed.txt', 'inv/gone.txt', 'a/same.txt', 'inv/new.txt'].map(f => read(s.f(f)).slice(0, 20));
  s.state = () => [s.stored(), ...s.files()];
  s.left = () => fs.readdirSync(s.up, { recursive: true }).filter(f => /\.restore-|\.room$/.test(f)).concat(fs.readdirSync(s.dir).filter(f => /\.room$/.test(f)));
  return s;
};
const THEN = ['then0,then1', 'then', 'then, gone', 'same', 'only on the disk'], NOW = ['now0,now1', 'now', 'ENOENT', 'same', 'only on the disk'];
const refused = r => [r.code >= 400 && r.code < 600, /(Nothing was restored|Not saved)/.test(r.error || '') || r.error, /[\u0600-\u06ff]{3}/.test(r.errorAr || '')];
const NO = [true, true, true];
const run = async (title, f) => { if (ONLY.length && !ONLY.some(w => title.includes(w))) return; const from = servers.length; try { await f(title); } catch (e) { n++; bad++; console.log('FAIL', title, 'ERR', e.stack.slice(0, 400)); } for (const s of servers.slice(from)) await s.stop(); };
const where = live => live ? 'live' : 'sandbox';
// refused with the same state as before, then mended, then restored
const stops = async (title, s, mend, { state = s.state(), want = THEN } = {}) => {
  const r = await s.send(s.ar); check(`${title}: refused in both languages`, refused(r), NO); check(`${title}: data and files as before`, s.state(), state);
  await mend(); check(`${title}: then the same restore`, [(await s.send(s.ar)).code, s.state(), s.left()], [200, want, []]);
};

await begin();
for (const live of [true, false]) {
  await run('link-folder', async t => {
    const s = await scene(live, { before: s => { fs.mkdirSync(path.join(s.dir, 'real')); fs.renameSync(s.up, path.join(s.dir, 'first')); fs.symlinkSync(path.join(s.dir, 'real'), s.up); } });
    check(`${t}, ${where(live)}: the restore ends right`, [(await s.send(s.ar)).code, s.state(), s.left()], [200, THEN, []]);
    check(`${t}, ${where(live)}: the link is still a link, its folder has the file`, [isLink(s.up), read(path.join(s.dir, 'real', s.sub, 'inv/gone.txt'))], [true, 'then, gone']);
  });
  await run('link-below', async t => { const s = await scene(live); const at = live ? s.f('inv') : path.join(s.up, 'sandbox/adm1'), real = path.join(s.dir, 'moved'); fs.renameSync(at, real); fs.symlinkSync(real, at);
    check(`${t}, ${where(live)}: a folder that became a link since the backup gets its files`, [(await s.send(s.ar)).code, s.state(), isLink(at), s.left()], [200, THEN, true, []]); });
  await run('link-dead', async t => { const s = await scene(live); const at = s.f('inv'); fs.renameSync(at, at + '-real'); fs.symlinkSync(at + '-nowhere', at); const before = s.state();
    await stops(`${t}, ${where(live)}: a folder is a link to nothing`, s, () => { fs.renameSync(at + '-real', at + '-nowhere'); }, { state: before }); check(`${t}, ${where(live)}: the link is still a link`, isLink(at), true); });
  await run('missing', async t => { const s = await scene(live); const at = path.join(s.up, s.sub).replace(/\/$/, ''); fs.renameSync(at, at + '-away'); const r = await s.send(s.ar);
    check(`${t}, ${where(live)}: the uploads folder is made again`, [r.code, s.state()], [200, ['then0,then1', 'then', 'then, gone', 'same', 'ENOENT']]); });
  await run('file-for-folder', async t => { const s = await scene(live); fs.renameSync(s.f('inv'), s.f('inv-away')); put(s.f('inv'), 'a file'); const before = s.state();
    await stops(`${t}, ${where(live)}`, s, () => { fs.renameSync(s.f('inv'), s.f('a-file')); fs.renameSync(s.f('inv-away'), s.f('inv')); }, { state: before }); check(`${t}, ${where(live)}: that file stays`, read(s.f('a-file')), 'a file'); });
  await run('folder-for-file', async t => { const s = await scene(live); put(s.f('inv/gone.txt/x'), 'deep'); await stops(`${t}, ${where(live)}`, s, () => fs.renameSync(s.f('inv/gone.txt'), s.f('inv/other')), { state: ['now0,now1', 'now', 'EISDIR', 'same', 'only on the disk'] }); check(`${t}, ${where(live)}: that folder stays`, read(s.f('inv/other/x')), 'deep'); });
  await run('read-only', async t => { const s = await scene(live); mount('--bind', s.f('inv'), s.f('inv')); mount('-o', 'remount,bind,ro', s.f('inv')); await stops(`${t} folder, ${where(live)}`, s, () => umount(s.f('inv'))); });
  await run('one-file', async t => { const s = await scene(live); const p = s.f('inv/changed.txt'); mount('--bind', p, p); mount('-o', 'remount,bind,ro', p); await stops(`${t} that cannot be written over, ${where(live)}`, s, () => umount(p)); });
  await run('full', async t => { const s = await scene(live, { sizes: { changed: 3e6 } }); const small = s.f('inv'); fs.renameSync(small, small + '-away'); fs.mkdirSync(small); mount('-t', 'tmpfs', '-o', 'size=2m', 'none', small); for (const f of ['changed.txt', 'new.txt']) fs.copyFileSync(path.join(small + '-away', f), path.join(small, f));
    await stops(`${t} disk of the files, ${where(live)}`, s, () => mount('-o', 'remount,size=20m', small), { want: ['then0,then1', 'then xxxxxxxxxxxxxxx', ...THEN.slice(2)] }); await s.stop(); umount(small); });
  await run('data-disk', async t => { const s = await scene(live); mount('--bind', s.file, s.file); mount('-o', 'remount,bind,ro', s.file); await stops(`${t}: the data file cannot be written, ${where(live)}`, s, () => umount(s.file), { state: [NOW[0], 'now', 'then, gone', 'same', 'only on the disk'] }); });
  await run('archive', async t => { const s = await scene(live); const old = JSON.stringify(data('odd', 2)), newer = J(data('odd', 2, { dbSchemaVersion: 999 }));
    for (const [name, files] of [['no data file', { 'uploads/a/b.txt': 'x' }], ['data cut short', { 'db.json': old.slice(0, 200) }], ['data is a list', { 'db.json': '[]' }], ['made by a newer version', { 'db.json': newer }], ...(live ? [['a sandbox of a newer version', { 'db.json': old, 'db.sandbox.user1.json': newer }]] : [])]) {
      const ar = await zipOf(files); check(`${t}, ${where(live)}, ${name}: refused, nothing changed`, [refused(await s.send(ar)), s.state()], [NO, NOW]); }
    check(`${t}, ${where(live)}: the server goes on, the good one is restored`, [(await s.send(s.ar)).code, s.state()], [200, THEN]); });
}
await run('room-for-data', async t => { // the disk of the data file is too small for the data of the backup
  const disk = path.join(process.env.TMPDIR, 'store'), file = path.join(disk, 'db.json'); fs.mkdirSync(disk); mount('-t', 'tmpfs', '-o', 'size=30m', 'none', disk); fs.writeFileSync(file, J(data('L', 1)));
  const s = await scene(true, { env: { DB_PATH: file }, file, pad: 4e6 }); mount('-o', 'remount,size=3m', disk); await stops(t, s, () => mount('-o', 'remount,size=30m', disk)); await s.stop(); umount(disk); });
await run('links-inside', async t => {
  const s = await scene(true, { before: s => { put(path.join(s.dir, 'else/deep/real.txt'), 'behind the link'); put(path.join(s.dir, 'else/doc.txt'), 'a document behind a link'); fs.mkdirSync(s.up, { recursive: true }); fs.symlinkSync(path.join(s.dir, 'else/deep'), path.join(s.up, 'deep')); fs.symlinkSync(path.join(s.dir, 'else/doc.txt'), path.join(s.up, 'doc.txt')); } });
  const r = await s.send(s.ar); check(`${t}: restored`, [r.code, s.state()], [200, THEN]);
  check(`${t}: both links stand, what is behind them is unchanged`, [isLink(path.join(s.up, 'deep')), isLink(path.join(s.up, 'doc.txt')), read(path.join(s.up, 'deep/real.txt')), read(path.join(s.up, 'doc.txt'))], [true, true, 'behind the link', 'a document behind a link']);
  fs.renameSync(path.join(s.up, 'deep'), path.join(s.dir, 'deep-link')); put(path.join(s.up, 'deep/real.txt'), 'a folder now'); fs.renameSync(path.join(s.up, 'doc.txt'), path.join(s.dir, 'doc-link')); put(path.join(s.up, 'doc.txt'), 'a real file now');
  const r2 = await s.send(s.ar); check(`${t}: a folder and a file stand there now, they keep their content`, [r2.code, read(path.join(s.up, 'deep/real.txt')), read(path.join(s.up, 'doc.txt'))], [200, 'a folder now', 'a real file now']);
});
await run('sandbox-data', async t => { // one sandbox of a live backup cannot be written
  const s = await scene(true, { before: s => { for (const u of ['user1', 'user2']) fs.writeFileSync(path.join(s.sbDir, `db.sandbox.${u}.json`), J(data('box', 1))); } }); const p = path.join(s.sbDir, 'db.sandbox.user1.json'), p2 = p.replace('user1', 'user2'); for (const q of [p, p2]) fs.writeFileSync(q, J(data('other', 1)));
  const ids = () => [p, p2].map(q => JSON.parse(read(q)).orders[0].id); mount('--bind', p, p); mount('-o', 'remount,bind,ro', p); const r = await s.send(s.ar); umount(p);
  check(`${t}: the answer names the sandbox that was not restored`, [r.code, /user1/.test(r.error) && !/user2/.test(r.error), /user1/.test(r.errorAr || ''), s.state(), ids()], [500, true, true, THEN, ['other0', 'box0']]);
  check(`${t}: started again`, [(await s.send(s.ar)).code, ids()], [200, ['box0', 'box0']]); });
await run('killed', async t => { // the server is stopped hard at many moments; 300 files of 200 KB, all of them changed since
  const N = 300, s = await scene(true); const P = i => path.join(s.up, `big/f${i}.bin`), body = (i, v) => Buffer.alloc(2e5, `${v}${i};`); for (let i = 0; i < N; i++) put(P(i), body(i, 'then')); await s.set('then'); const ar = await s.backup(); await s.set('now');
  const back = () => { let k = 0; for (let i = 0; i < N; i++) if (fs.existsSync(P(i)) && fs.readFileSync(P(i)).equals(body(i, 'then'))) k++; return k; }; const seen = []; let wrong = 0, cur = s, steps = 0, took = 0;
  const age = () => { for (let i = 0; i < N; i++) put(P(i), body(i, 'now')); };
  age(); { const t0 = Date.now(); const r = await s.send(ar); took = Date.now() - t0; check(`${t}: the restore without a stop`, [r.code, back()], [200, N]); }
  for (let k = 0; k < 15; k++) { await cur.set('now'); age(); const go = cur.send(ar); const end = Date.now() + 20000, was = fs.statSync(cur.file).mtimeMs, moved = k % 3 === 1 ? () => { for (let i = 0; i < N; i += 29) if (fs.readFileSync(P(i)).subarray(0, 4).equals(Buffer.from('then'))) return true; return false; } : () => fs.statSync(cur.file).mtimeMs !== was;
    if (k % 3) { while (Date.now() < end && !moved()) await new Promise(setImmediate); } else await zz(took * (0.3 + k * 0.05)); // at the first file in its place, at the new data, or some time
    cur.p.kill('SIGKILL'); await go; const d = cur.stored(), b = back(); seen.push(`${d.split(',')[0]}/${b}`); if (d.startsWith('then') ? b !== N : !d.startsWith('now')) wrong++; steps++;
    const next = await inst(path.basename(s.dir), KIND, T, port++, { keep: true, env: { TURSO_ENABLED: '0' } }); servers.push(next); cur = Object.assign(next, { up: s.up, sub: '', f: s.f, file: s.file, stored: s.stored }); await cur.login('live');
    const at = `http://127.0.0.1:${cur.port}/api/v1/`, h = { cookie: cur.cookie, 'x-user': 'adm1' }; cur.set = tag => next.call('POST', '/api/v1/restore', data(tag, 2), { 'x-sandbox-owner': '' }); cur.send = async a => { const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([a]), 'a'); try { const r = await fetch(at + 'full-restore', { method: 'POST', body: f, headers: h }); return { code: r.status }; } catch { return { code: 0 }; } }; }
  console.log('     data/files at the stops: ' + seen.join(' ')); check(`${t}: ${steps} stops, never new data without its files`, wrong, 0); check(`${t}: started again it ends right`, [(await cur.send(ar)).code, cur.stored(), back()], [200, 'then0,then1', N]); });
for (const live of [true, false]) await run('store', async t => { // the cloud store takes no data while the restore runs
  cloud.failPush = false; const s = await scene(live, { env: { TURSO_ENABLED: '1' } }); await zz(1500); await s.set('now'); cloud.failPush = true; const r = await s.send(s.ar); cloud.failPush = false; const d = s.stored().split(',')[0], f = s.files()[0];
  console.log(`     ${where(live)}: ${r.code} ${(r.error || r.message || '').slice(0, 120)} push ${J(r.push)?.slice(0, 120)}; data ${d}, file ${f}`); check(`${t}, ${where(live)}: data and files belong together`, [d.slice(0, -1)], [f]);
  if (KIND !== 'erp') check(`${t}, ${where(live)}: no "successful" without the store`, r.code >= 400, true); await zz(500); await s.call('GET', '/api/v1/orders', null, live ? { 'x-sandbox-owner': '' } : {});
  check(`${t}, ${where(live)}: started again it ends right`, [(await s.send(s.ar)).code, s.state()], [200, THEN]); });
for (const s of servers) await s.stop();
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
