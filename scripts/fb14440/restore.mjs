// node restore.mjs <tree>: backup and restore through the app's own routes; files and data files are compared one by one.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { createRequire } from 'node:module';
import { inst, data, J } from '../fb12820/lib.mjs';
const T = process.argv[2], archiver = createRequire(T + '/server.js')('archiver'); let port = 7411, n = 0, bad = 0;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + J(got).slice(0, 260) + ', expected ' + J(want).slice(0, 120)}`); };
const md5 = p => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
const tree = d => !fs.existsSync(d) ? {} : Object.fromEntries(fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort().map(p => [path.relative(d, p), md5(p)]));
const make = (dir, sub, cnt, size) => { for (let i = 0; i < cnt; i++) { const p = path.join(dir, sub, `f${String(i).padStart(4, '0')}.bin`); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, crypto.randomBytes(size)); } };
const seal = zip => { const s = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', s, 100000, 32, 'sha256'), iv); return Buffer.concat([s, iv, c.update(zip), c.final(), c.getAuthTag()]); };
const open = a => { const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', a.subarray(0, 16), 100000, 32, 'sha256'), a.subarray(16, 28)); d.setAuthTag(a.subarray(-16)); return Buffer.concat([d.update(a.subarray(28, -16)), d.final()]); };
const server = async (live, env = {}) => {
  const s = await inst('S' + port, 'erp', T, port++, { live: data('L', 2), env: { TURSO_ENABLED: '0', ...env } }); await s.login(live ? 'live' : 'self');
  const h = { cookie: s.cookie, 'x-user': 'adm1', ...(live ? {} : { 'x-sandbox-owner': 'adm1' }) }, at = `http://127.0.0.1:${s.port}/api/v1/`;
  s.up = path.join(s.dir, 'up'); s.backup = async () => Buffer.from(await (await fetch(at + 'full-backup?password=p1', { headers: h })).arrayBuffer());
  s.restore = async (ar, pw = 'p1') => { const f = new FormData(); f.append('password', pw); f.append('archive', new Blob([ar]), 'a.nxarchive'); try { const r = await fetch(at + 'full-restore', { method: 'POST', body: f, headers: h }); const b = await r.json().catch(() => ({})); return [r.status, b.error || b.message || '']; } catch (e) { return [0, 'no answer: ' + (e.cause?.code || e.message)]; } };
  s.boxes = () => Object.fromEntries(fs.readdirSync(s.app).filter(f => /^db\.sandbox\..*\.json$/.test(f)).map(f => [f, JSON.parse(fs.readFileSync(path.join(s.app, f))).orders.map(o => o.id).join()]));
  s.state = () => J([md5(path.join(s.dir, 'db.json')), s.boxes(), tree(s.up)]); return s;
};
const servers = [];
try {
  // 1 live: files and sandbox data files
  for (const [name, sets, boxes] of [['200 small files', [['invoices', 200, 6000]], 0], ['large files, then 40 small ones in the last folder', [['a-scans', 20, 300000], ['z-sheets', 40, 6000]], 2], ['no files, 30 sandbox data files', [], 30], ['60 empty files', [['notes', 60, 0]], 0]]) {
    const s = await server(true); servers.push(s);
    for (const x of sets) make(s.up, ...x); for (let i = 0; i < boxes; i++) fs.writeFileSync(path.join(s.app, `db.sandbox.user${i}.json`), J(data('B' + i + '-', 1)));
    const want = [tree(s.up), s.boxes()], ar = await s.backup();
    if (sets.length) fs.renameSync(s.up, s.up + '-before'); for (const f of Object.keys(s.boxes())) fs.writeFileSync(path.join(s.app, f), J(data('OTHER', 1)));
    const [code] = await s.restore(ar), got = [tree(s.up), s.boxes()]; check(`live, ${name}: answer`, code, 200);
    check(`live, ${name}: files back`, Object.keys(want[0]).filter(f => got[0][f] === want[0][f]).length, Object.keys(want[0]).length);
    check(`live, ${name}: sandbox data files back`, Object.keys(want[1]).filter(f => got[1][f] === want[1][f]).length, boxes); await s.stop();
  }
  // 2 sandbox with own small files only
  { const s = await server(false); servers.push(s); make(s.up, 'sandbox/adm1/sheets', 40, 6000); const want = tree(s.up); await s.call('POST', '/api/v1/restore', data('mine', 2)); const ar = await s.backup(), db = md5(path.join(s.dir, 'db.json'));
    fs.renameSync(s.up, s.up + '-before'); const [code] = await s.restore(ar); const got = tree(s.up); check('sandbox, 40 own small files: answer', code, 200); check('sandbox, 40 own small files: files back', Object.keys(want).filter(f => got[f] === want[f]).length, 40); check('sandbox: its orders are back, live data as it was', [await s.orders(), md5(path.join(s.dir, 'db.json'))], ['mine0,mine1', db]); await s.stop(); }
  // 3 refusals change nothing
  { const tmp = path.join(process.env.TMPDIR, 't3'); fs.mkdirSync(tmp); const s = await server(true, { TMPDIR: tmp }); servers.push(s); make(s.up, 'scans', 5, 100000); make(s.up, 'z', 30, 5000); fs.writeFileSync(path.join(s.app, 'db.sandbox.user0.json'), J(data('B', 1)));
    const ar = await s.backup(), zip = open(ar); make(s.up, 'scans', 5, 90000); await s.call('POST', '/api/v1/restore', data('now', 3), { 'x-sandbox-owner': '' }); const before = s.state();
    const size = Buffer.from(zip), at = size.lastIndexOf('uploads/z/f0029.bin') - 46 + 24; size.writeUInt32LE(5001, at);
    const esc = Buffer.from(zip.toString('latin1').replaceAll('uploads/z/f0029.bin', '../../../../evil.bin'.slice(-19)), 'latin1');
    for (const [name, a, pw, codes, text] of [['wrong password', ar, 'p2', [401], /password or corrupted/], ['archive cut short', ar.subarray(0, ar.length - 5000), 'p1', [401], /corrupted/], ['one byte changed', (() => { const b = Buffer.from(ar); b[b.length >> 1] ^= 1; return b; })(), 'p1', [401], /corrupted/],
      ['zip made without its end', seal(zip.subarray(0, zip.length - 2000)), 'p1', [400], /incomplete or damaged.*Nothing was restored/], ['a file of another size than listed', seal(size), 'p1', [400], /f0029.*Nothing was restored/], ['a name leading out of the folder', seal(esc), 'p1', [400], /Nothing was restored/]]) {
      const [code, msg] = await s.restore(a, pw); check(`refused, ${name}`, [codes.includes(code), text.test(msg) || msg], [true, true]); check(`refused, ${name}: nothing changed`, s.state() === before, true);
    }
    check('no temporary files left', fs.readdirSync(tmp), []); const [code] = await s.restore(ar); check('then the good archive', [code, s.state() === before], [200, false]); await s.stop(); }
  // 4 the disk for temporary files is full
  if (process.env.SMALL) { const s = await server(true, { TMPDIR: process.env.SMALL }); servers.push(s); make(s.up, 'scans', 30, 300000); const ar = await s.backup(); await s.call('POST', '/api/v1/restore', data('now', 3), { 'x-sandbox-owner': '' }); fs.rmSync(path.join(s.up, 'scans/f0029.bin')); const before = s.state();
    const [code, msg] = await s.restore(ar); check('disk full: refused with a message', [code, /no space left.*Nothing was restored/.test(msg) || msg], [500, true]); check('disk full: nothing changed, the server goes on', [s.state() === before, (await s.call('GET', '/api/health')).code, fs.readdirSync(process.env.SMALL)], [true, 200, []]); await s.stop(); }
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of servers) await s.stop(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
