// FB14940 to FB14947: node live.mjs <app tree> <port> (see run.sh): the real server on small disks in memory, made-up data. Troubles of all kinds stand in the uploads
// folder at once; then a backup, a restore on an empty server, and every file compared. The Dropbox store is the stand-in of fb14930 (a folder).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const SRC = path.resolve(process.argv[2]), PORT = Number(process.argv[3] || 19740), HERE = import.meta.dirname, D = '/tmp/small', J = JSON.stringify;
const unzipper = createRequire(path.join(SRC, 'package.json'))('unzipper');
for (const d of ['data', 'app', 'other', 'up']) { const s = fs.statfsSync(`${D}/${d}`); if (s.blocks * s.bsize > 9e6) throw new Error('not a small disk: ' + d); }
const APP = `${process.env.TMPDIR}/app`, UP = `${D}/up/files`, OUT = `${D}/other/outside`, F = `${D}/data/db.json`, BOX = '/tmp/box/NexusERP_Uploads';
fs.cpSync(SRC, APP, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(SRC, f)) && !/^db\./.test(path.relative(SRC, f)) });
fs.symlinkSync(fs.realpathSync(path.join(SRC, 'node_modules')), `${APP}/node_modules`);
const second = /const DATA_DIR = /.test(fs.readFileSync(`${APP}/server.js`, 'utf8')); // where the sandbox files stand
const SB = `${second ? D + '/data' : APP}/db.sandbox.boss.json`, BAD = `${second ? D + '/data' : APP}/db.sandbox.broken.json`;
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(`${APP}/server.js`, 'utf8'))[1]), PW = crypto.randomBytes(8).toString('hex'), zz = ms => new Promise(k => setTimeout(k, ms));
const put = (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); return f; }, read = f => { try { return fs.readFileSync(f); } catch (e) { return e.code; } }, same = (a, b) => Buffer.isBuffer(a) && a.equals(b);
const fill = (d, leave = 0) => { const s = fs.statfsSync(d), n = s.bavail * s.bsize - leave; if (n > 0) fs.appendFileSync(d + '/filler', Buffer.alloc(n, 1)); }, empty = d => fs.rmSync(d + '/filler', { force: true });
const used = ['uploads/pod/plain.pdf', 'uploads/disk/a.pdf', 'uploads/disk/sub/عربي و مسافة.pdf', 'uploads/one.pdf'];
const data = (more = {}) => ({ users: [{ id: 'boss', username: 'boss', name: 'boss', password: crypto.createHash('sha256').update(PW).digest('hex'), roles: ['admin', 'management', 'finance', 'procurement'], role: 'admin', liveAccess: true }],
  settings: [{ id: 'system_settings', dbSchemaVersion: V, storageBackend: 'local', useTurso: false, ...more }], customers: used.map((d, i) => ({ id: 'c' + i, name: 'Customer ' + i, document: d, logs: [], note: 'n'.repeat(1000) })), suppliers: [], inventory: [], procurement: [], userGroups: [], modules: [{ id: 'system_modules' }], orders: [], contracts: [] });
let n = 0, bad = 0, port = PORT, srv, log = '', cookie = '';
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 400) + ', expected ' + String(J(want)).slice(0, 300)}`); };
const H = (h = {}) => ({ cookie, 'x-user': 'boss', ...h }), BOSS = { 'x-sandbox-owner': 'boss' };
const ask = async (m, u, b, h) => { const form = b instanceof FormData, r = await fetch(`http://127.0.0.1:${port}${u}`, { method: m, headers: H({ ...(b && !form ? { 'content-type': 'application/json' } : {}), ...h }), body: b && !form ? J(b) : b, signal: AbortSignal.timeout(20000) }); const raw = Buffer.from(await r.arrayBuffer().catch(() => Buffer.from('CUT'))); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, raw, j, h: r.headers }; };
const stop = async () => { if (!srv) return; const gone = new Promise(k => srv.on('exit', k)); srv.kill('SIGKILL'); await gone; srv = null; };
const start = async (env = {}) => {
  await stop(); port++; cookie = '';
  // as root every file can be read; without these two rights a file with the rights 000 can not, as for a server that is not root
  srv = spawn('setpriv', ['--bounding-set=-dac_override,-dac_read_search', process.execPath, 'server.js'], { cwd: APP, env: { PATH: process.env.PATH, HOME: process.env.TMPDIR, TMPDIR: process.env.TMPDIR, DB_PATH: F, PORT: String(port), UPLOADS_PATH: UP, TURSO_ENABLED: '0', STRICT_REMOTE: '0', ...env } });
  for (const o of [srv.stdout, srv.stderr]) o.on('data', d => { log += d; });
  for (let i = 0; ; i++) { await zz(150); try { await ask('GET', '/none'); break; } catch { if (i > 200 || srv.exitCode !== null) throw new Error('no start ' + log.slice(-1500)); } }
  const r = await ask('POST', '/api/v1/login', { username: 'boss', password: PW, environment: 'live' }); cookie = (r.h.get('set-cookie') || '').split(';')[0]; if (!cookie) throw new Error('no sign-in ' + r.raw);
};
const backup = async (h, run = 'r') => { const r = await ask('GET', `/api/v1/full-backup?password=p1&run=${run}`, null, h); let told = []; try { told = JSON.parse(decodeURIComponent(r.h.get('x-archive-missing'))).names; } catch {} return { ...r, told }; };
const open = async (buf) => { const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', buf.subarray(0, 16), 100000, 32, 'sha256'), buf.subarray(16, 28)); d.setAuthTag(buf.subarray(-16)); const out = {}; for (const f of (await unzipper.Open.buffer(Buffer.concat([d.update(buf.subarray(28, -16)), d.final()]))).files) if (f.type !== 'Directory') out[f.path] = ((f.externalFileAttributes >>> 16) & 0o170000) === 0o120000 ? 'LINK' : await f.buffer(); return out; };
const restore = (raw, h) => { const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([raw]), 'a.nxarchive'); return ask('POST', '/api/v1/full-restore', f, h); };
const tree = (d) => { const out = {}; (function walk(at, as) { for (const e of fs.readdirSync(at, { withFileTypes: true, encoding: 'buffer' })) { const f = Buffer.concat([at, Buffer.from('/'), e.name]), k = as + e.name.toString('latin1'); if (e.isDirectory()) walk(f, k + '/'); else if (e.isFile()) out[Buffer.from(k, 'latin1').toString()] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); else out[k] = 'link'; } })(Buffer.from(d), ''); return out; };
const names = (d) => fs.readdirSync(d, { encoding: 'latin1', recursive: true }).sort();
try {
  const files = { 'pod/plain.pdf': Buffer.from('plain'), 'pod/unrecorded.txt': Buffer.from('as ever'), 'many/big.bin': crypto.randomBytes(1 << 20), 'empty.txt': Buffer.alloc(0), 'sandbox/boss/own.pdf': Buffer.from('of the sandbox') };
  const outside = { 'disk/a.pdf': Buffer.from('disk a'), 'disk/sub/عربي و مسافة.pdf': crypto.randomBytes(70000), 'one.pdf': Buffer.from('one') };
  for (const [k, b] of Object.entries(files)) put(`${UP}/${k}`, b);
  put(`${OUT}/docs/a.pdf`, outside['disk/a.pdf']); put(`${OUT}/docs/sub/عربي و مسافة.pdf`, outside['disk/sub/عربي و مسافة.pdf']); put(`${OUT}/one.pdf`, outside['one.pdf']); put(`${OUT}/private/server.key`, 'STAND-IN-KEY');
  fs.symlinkSync(`${OUT}/docs`, `${UP}/disk`); fs.symlinkSync(`${OUT}/one.pdf`, `${UP}/one.pdf`); fs.symlinkSync(`${OUT}/private`, `${UP}/keys`); fs.symlinkSync('pod', `${UP}/inner`);
  fs.writeFileSync(Buffer.concat([Buffer.from(`${UP}/pod/b`), Buffer.from([0xff]), Buffer.from('.pdf')]), 'odd name');
  put(F, J(data(), null, 2)); put(SB, J(data(), null, 2)); put(BAD, '{"users": [');
  const ODD = 'uploads/pod/b\ufffd.pdf', TOLD = ['db.sandbox.broken.json', 'uploads/keys', ODD];
  await start(); await ask('GET', '/api/v1/orders', null, BOSS);

  // FB14940: a file that may not be read
  put(`${UP}/pod/shut.pdf`, 'shut'); fs.chmodSync(`${UP}/pod/shut.pdf`, 0);
  for (const [who, h] of [['live', {}], ['sandbox', BOSS]]) { const r = await backup(h); check(`FB14940 ${who}: a file that may not be read: refused with its name in both languages`, [r.s, r.j?.file, String(r.j?.errorAr).includes('pod/shut.pdf')], [500, 'uploads/pod/shut.pdf', true]); }
  fs.chmodSync(`${UP}/pod/shut.pdf`, 0o600); files['pod/shut.pdf'] = Buffer.from('shut');

  // FB14941: saves and an upload that fail half way, and a backup in the middle of it
  await ask('POST', '/api/v1/customers', { name: 'Stored before' }); const was = read(F), ups = names(UP);
  fill(`${D}/data`, 20000); const r1 = await ask('POST', '/api/v1/customers', { name: 'Too long', note: 'x'.repeat(200000) });
  check('FB14941 a save that does not fit: refused clearly, the data file is as it was, nothing beside it', [r1.s, /space/.test(r1.j?.error), /مساحة/.test(r1.j?.errorAr || ''), same(read(F), was), fs.readdirSync(`${D}/data`).filter(x => /tmp$/.test(x))], [507, true, true, true, []]);
  fill(`${D}/up`, 30000); const fd = new FormData(); fd.append('podFile', new Blob([Buffer.alloc(300000, 65)], { type: 'application/pdf' }), 'half.pdf'); const r2 = await ask('POST', '/api/upload-pod', fd);
  empty(`${D}/up`); check('FB14941 an upload that does not fit: refused, no part of it stays', [r2.s >= 400, J(names(UP)) === J(ups)], [true, true]);
  const full = await backup(), got = await open(full.raw); empty(`${D}/data`);

  // FB14942: that backup
  check('FB14942 the backup made while the data disk was full: whole, and it names what is not in it', [full.s, [...full.told].sort()], [200, [...TOLD].sort()]);
  for (const [k, b] of Object.entries({ ...files, ...outside })) check(`FB14942 in the archive byte for byte: ${k}`, same(got['uploads/' + k], b));
  check('FB14942 nothing else: the links that stay, no stand-in key, no half upload, the data as stored', [Object.keys(got).filter(k => got[k] === 'LINK').sort(), Object.values(got).some(b => String(b).includes('STAND-IN')), Object.keys(got).filter(k => k.startsWith('uploads/') && !/login_snapshot/.test(k)).length, JSON.parse(got['db.json']).customers.map(c => c.name)], [['uploads/inner', 'uploads/keys'], false, Object.keys(files).length + 3 + 2, [...used.map((_, i) => 'Customer ' + i), 'Stored before']]);
  { const b = await backup(BOSS), g = await open(b.raw); check('FB14942 the sandbox: whole too, byte for byte', [b.s, Object.entries({ ...files, ...outside }).filter(([k, x]) => !same(g['uploads/' + k], x)).map(([k]) => k)], [200, []]); }

  // FB14943: a file goes away while the backup runs
  for (let i = 0; i < 2; i++) put(`${UP}/many/more${i}.bin`, crypto.randomBytes(1 << 20));
  const held = `${UP}/zz/last.txt`; put(held, 'last'); let cut = null;
  { const ctl = fetch(`http://127.0.0.1:${port}/api/v1/full-backup?password=p1&run=gone`, { headers: H() }).then(async (r) => { const rd = r.body.getReader(), parts = []; let ended = false; try { for (;;) { const x = await rd.read(); if (x.done) { ended = true; break; } parts.push(x.value); if (fs.existsSync(held)) fs.renameSync(held, `${D}/up/last.txt`); } } catch {} return { ended, raw: Buffer.concat(parts) }; }); cut = await ctl; }
  const why = await ask('GET', '/api/v1/full-backup/stopped?run=gone'); check('FB14943 a file moved away during the backup: the download is cut and the reason names the file', [cut.ended, why.j?.file], [false, 'uploads/zz/last.txt']);
  fs.rmSync(`${UP}/many`, { recursive: true }); put(`${UP}/many/big.bin`, files['many/big.bin']);
  const before = J([tree(UP), names(UP)]), dbBefore = read(F); { const r = await restore(cut.raw); check('FB14943 a restore of that cut archive is refused and changes nothing', [r.s >= 400, J([tree(UP), names(UP)]) === before, same(read(F), dbBefore)], [true, true, true]); }

  // FB14944: a restore that does not fit
  put(`${UP}/many/big.bin`, 'newer'); put(`${UP}/pod/plain.pdf`, 'newer'); const then = J([tree(UP), names(UP)]); fill(`${D}/up`, 100000); { const r = await restore(full.raw); empty(`${D}/up`); check('FB14944 a restore that does not fit: refused, every file and the data as before', [r.s >= 400, J([tree(UP), names(UP)]) === then, same(read(F), dbBefore)], [true, true, true]); }

  // FB14945: restore on an empty server, every file compared
  await stop(); fs.renameSync(UP, `${D}/up/former`); fs.mkdirSync(UP); put(F, J(data(), null, 2)); fs.rmSync(F + '.local.bak', { force: true }); fs.rmSync(BAD, { force: true }); await start();
  { const r = await restore(full.raw); check('FB14945 restore on an empty server: done', r.s, 200);
    const now = tree(UP), want = Object.fromEntries(Object.entries({ ...files, ...outside }).map(([k, b]) => [k, crypto.createHash('sha256').update(b).digest('hex')]));
    for (const k of Object.keys(now)) if (/login_snapshot/.test(k)) delete now[k]; // the kept copy of the sandbox
    check('FB14945 every file is there byte for byte, and none besides', J(Object.entries(now).sort()) === J(Object.entries(want).sort()) || [Object.keys(now), Object.keys(want)]);
    check('FB14945 the customers are the stored ones', (await ask('GET', '/api/v1/customers')).j.map(c => c.name), [...used.map((_, i) => 'Customer ' + i), 'Stored before']);
    for (const d of used) { const x = await ask('GET', '/' + encodeURI(d)); check(`FB14945 the document of a record opens: ${d}`, [x.s, same(x.raw, files[d.slice(8)] || outside[d.slice(8)])], [200, true]); } }

  // FB14946: the same with a file store that holds longer files of those names
  const cfg = { dropboxConfig: { enabled: true, autoUploadExternalSubmissions: true, appKey: 'k', appSecret: 'made-up', refreshToken: 'made-up', folderPath: '/NexusERP_Uploads' } }, long = Buffer.alloc(9000, 66);
  await stop(); put(F, J(data(cfg), null, 2)); put(SB, J(data(cfg), null, 2)); fs.writeFileSync('/tmp/box-rules.json', '[]'); fs.writeFileSync('/tmp/box-log.txt', ''); put(`${BOX}/pod/plain.pdf`, long); put(`${BOX}/one.pdf`, Buffer.from('ONE')); put(`${BOX}/disk/a.pdf`, outside['disk/a.pdf']);
  await start({ NODE_OPTIONS: `--import ${HERE}/../fb14930/box.mjs`, REMOTE_FETCH_TIMEOUT_MS: '1500' });
  { const b = await backup(), r = await restore(b.raw); let last = null; for (let i = 0; i < 100 && !last; i++) { await zz(100); last = (await ask('GET', '/api/v1/integrations/dropbox/status')).j?.lastSync; }
    check('FB14946 backup and restore with a file store: done', [b.s, r.s], [200, 200]);
    check('FB14946 a longer stored file is not replaced by the restored one; both stay and it is named', [same(read(`${BOX}/pod/plain.pdf`), long), same(read(`${UP}/pod/plain.pdf`), files['pod/plain.pdf']), (last?.kept || []).map(k => k.file)], [true, true, ['pod/plain.pdf']]);
    const aside = last?.replaced?.find(k => k.file === 'one.pdf')?.aside; check('FB14946 a stored file of the same length is replaced, the former one stands beside', [String(read(`${BOX}/one.pdf`)), !!aside && String(read(`${BOX}/${aside}`))], ['one', 'ONE']);
    check('FB14946 the other files are in the store', ['disk/sub/عربي و مسافة.pdf', 'many/big.bin'].every(k => same(read(`${BOX}/${k}`), read(`${UP}/${k}`)))); }

  // FB14947: a cut-off local copy, a full upload disk, then sync-all and a backup
  fs.writeFileSync(`${UP}/many/big.bin`, files['many/big.bin'].subarray(0, 50000)); fs.rmSync(`${UP}/disk/a.pdf`); fill(`${D}/up`, 40000);
  await ask('GET', '/uploads/disk/a.pdf'); const s1 = await ask('POST', '/api/v1/integrations/dropbox/sync-all', {});
  check('FB14947 no room for the whole file: the cut-off copy stays and is named, the stored file is whole', [s1.s, (s1.j?.kept || []).some(k => k.file === 'many/big.bin'), same(read(`${BOX}/many/big.bin`), files['many/big.bin'])], [200, true, true]);
  empty(`${D}/up`); await ask('POST', '/api/v1/integrations/dropbox/sync-all', {}); const last = await open((await backup()).raw);
  check('FB14947 with room again sync-all fetches the whole file, and the backup holds it', [same(read(`${UP}/many/big.bin`), files['many/big.bin']), same(last['uploads/many/big.bin'], files['many/big.bin'])], [true, true]);
} catch (e) { bad++; n++; console.log('ERR', e.stack.slice(0, 900), log.slice(-800)); } finally { await stop(); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
