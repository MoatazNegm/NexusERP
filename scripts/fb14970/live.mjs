// FB14970 to FB14979 (t295): node live.mjs <app tree> <port> (see run.sh): the real server on made-up data. Stored passwords and API keys of users: no caller
// without live access gets one, and sign-in, restore and the live backup work as before. Each user has an own password, so each stored one is known.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
const SRC = path.resolve(process.argv[2]), port = Number(process.argv[3] || 19770), J = JSON.stringify, base = `http://127.0.0.1:${port}`;
const require = createRequire(path.join(SRC, 'package.json')), unzipper = require('unzipper'), archiver = require('archiver');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't295-')), app = path.join(dir, 'app'), data = path.join(dir, 'data'), UP = path.join(dir, 'files/uploads'), F = path.join(data, 'db.json');
fs.cpSync(SRC, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(SRC, f)) && !/^db\./.test(path.relative(SRC, f)) });
fs.symlinkSync(fs.realpathSync(path.join(SRC, 'node_modules')), path.join(app, 'node_modules'));
const server = fs.readFileSync(path.join(app, 'server.js'), 'utf8'), BOXES = /const DATA_DIR = /.test(server) ? data : app; // where the sandbox data stands
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(server)[1]), zz = ms => new Promise(k => setTimeout(k, ms)), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return e.code; } }, box = o => path.join(BOXES, `db.sandbox.${o}.json`);
let n = 0, bad = 0, log = '';
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 500) + ', expected ' + String(J(want)).slice(0, 400)}`); };

const NAMES = ['boss', 'chief', 'lima', 'otto', 'gina', 'mara', 'clerk', 'guest'], PW = Object.fromEntries([...NAMES, 'temp', 'newcomer'].map(u => [u, crypto.randomBytes(8).toString('hex')]));
const user = (id, roles, liveAccess, more = {}) => ({ id, username: id, name: id, email: `${id}@test.local`, password: sha(PW[id]), roles, liveAccess, ...more });
const users = [user('boss', ['admin'], true), user('chief', ['admin'], true), user('lima', ['admin'], false), user('otto', ['admin'], false), user('gina', ['sales'], false, { groupIds: ['g1'] }),
  user('mara', ['management', 'finance'], false), user('clerk', ['order_management'], true), user('guest', ['sales'], true)];
const db = (list, more = {}) => ({ users: list, settings: [{ id: 'system_settings', dbSchemaVersion: V, storageBackend: 'local', useTurso: false }], customers: [{ id: 'c1', name: 'One' }], suppliers: [], inventory: [], procurement: [],
  userGroups: [{ id: 'g1', name: 'Group admins', roles: ['admin'] }], modules: [{ id: 'system_modules' }], orders: [], contracts: [], ...more });
const LIVE_KEY = { id: 'apikey_live', name: 'machine', username: 'boss', allowLive: true, enabled: true, keyHash: sha('nex_made_up_live_key'), prefix: 'nex_made' };
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(UP, { recursive: true }); fs.writeFileSync(F, J(db(users, { apiKeys: [LIVE_KEY], customers: [{ id: 'c1', name: 'Only in live' }] })));
// whose stored password or key is in a text
const SECRETS = { ...Object.fromEntries(Object.entries(PW).map(([u, p]) => [u, [sha(p), p]])), 'the live key': [LIVE_KEY.keyHash, 'nex_made_up_live_key'] };
const whose = (text) => Object.keys(SECRETS).filter(u => SECRETS[u].some(s => text.includes(s)));

const child = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DB_PATH: F, PORT: String(port), UPLOADS_PATH: UP, TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
for (const o of [child.stdout, child.stderr]) o.on('data', d => { log += d; });
const ask = async (m, u, h = {}, b) => { const form = b instanceof FormData, r = await fetch(base + u, { method: m, headers: { ...(b && !form ? { 'content-type': 'application/json' } : {}), ...h }, body: b && !form ? J(b) : b, signal: AbortSignal.timeout(20000) }); const raw = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, raw, j, h: r.headers }; };
const login = async (username, environment, password = PW[username]) => { const r = await ask('POST', '/api/v1/login', {}, { username, password, environment }); return { s: r.s, j: r.j, h: { 'x-user': username, cookie: (r.h.get('set-cookie') || '').split(';')[0], ...(environment === 'live' ? {} : { 'x-sandbox-owner': environment === 'self' ? username : environment }) } }; };
const plain = (buf, tagLast) => { const body = tagLast ? buf.subarray(28, -16) : buf.subarray(44), d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', buf.subarray(0, 16), 100000, 32, 'sha256'), buf.subarray(16, 28)); d.setAuthTag(tagLast ? buf.subarray(-16) : buf.subarray(28, 44)); return Buffer.concat([d.update(body), d.final()]); };
// the three backups: { s: the answers, raw: as they came, text: all that is in them }
const KINDS = { JSON: '/api/v1/backup', full: '/api/v1/full-backup?password=p1&run=r1', users: '/api/v1/backup-users-groups?password=p1' };
const take = async (kind, h) => { const r = await ask('GET', KINDS[kind], h); if (r.s !== 200) return { s: r.s, text: '' }; let text = String(r.raw);
  if (kind === 'users') text = String(plain(r.raw, false)); if (kind === 'full') text = (await Promise.all((await unzipper.Open.buffer(plain(r.raw, true))).files.filter(f => f.type !== 'Directory').map(async f => f.path + String(await f.buffer())))).join('\n');
  return { s: r.s, raw: r.raw, j: r.j, text }; };
const seal = async (kind, d, more = {}) => { const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('p1', salt, 100000, 32, 'sha256'), iv); let body = Buffer.from(J(d));
  if (kind === 'full') body = await new Promise((done) => { const zip = new archiver.ZipArchive(), parts = []; zip.on('data', x => parts.push(x)); zip.on('end', () => done(Buffer.concat(parts))); zip.append(body, { name: 'db.json' }); zip.append('', { name: 'uploads/' }); for (const [f, v] of Object.entries(more)) zip.append(J(v), { name: f }); zip.finalize(); });
  const enc = Buffer.concat([c.update(body), c.final()]); return Buffer.concat(kind === 'full' ? [salt, iv, enc, c.getAuthTag()] : [salt, iv, c.getAuthTag(), enc]); };
const give = async (kind, h, b) => { if (kind === 'JSON') return ask('POST', '/api/v1/restore', h, b.j); const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([b.raw]), 'a'); return ask('POST', kind === 'full' ? '/api/v1/full-restore' : '/api/v1/restore-users-groups', h, f); };
const leaks = async (h) => { const out = {}; for (const kind of Object.keys(KINDS)) { const b = await take(kind, h); out[kind] = b.s === 200 ? whose(b.text) : b.s; } return out; }, NONE = { JSON: [], full: [], users: [] };
const names = o => JSON.parse(read(box(o))).users.map(u => u.username).sort();
try {
  for (let i = 0; ; i++) { await zz(150); try { await ask('GET', '/none'); break; } catch { if (i > 200 || child.exitCode !== null) throw new Error('no start ' + log.slice(-1500)); } }
  const A = {}; for (const [k, who, env] of [['boss live', 'boss', 'live'], ['boss box', 'boss', 'self'], ['lima', 'lima', 'self'], ['otto', 'otto', 'self'], ['gina', 'gina', 'self'], ['mara', 'mara', 'self'], ['clerk', 'clerk', 'live']]) { const r = await login(who, env); if (r.s !== 200) throw new Error(`${k} ${r.s}`); A[k] = r.h; }
  for (const [who, username, allowLive] of [['key of boss, sandbox only', 'boss', false], ['key of boss, live', 'boss', true], ['key of lima', 'lima', true]]) { const key = (await ask('POST', '/api/v1/api-keys', A['boss live'], { name: who, username, allowLive })).j.key; A[who] = { 'x-api-key': key }; }
  for (const k of JSON.parse(read(F)).apiKeys.filter(k => k.id !== LIVE_KEY.id)) SECRETS[k.name] = [k.keyHash, A[k.name]['x-api-key']];
  const LIMITED = ['lima', 'otto', 'gina', 'key of boss, sandbox only', 'key of lima'], own = db([user('lima', ['admin'], false)]);

  // FB14970: a restore in a sandbox. The live admins are in it, so that nobody is locked out, without their stored password
  const first = await take('JSON', A.lima);
  for (const kind of ['JSON', 'full']) {
    const b = kind === 'JSON' ? { j: own } : await take('full', A.lima); const r = await give(kind, A.lima, b), stored = JSON.parse(read(box('lima')));
    check(`FB14970 lima, ${kind} restore in the sandbox: the live admins are in it, no stored password of them`, [r.s, ['boss', 'chief', 'otto'].map(x => names('lima').includes(x)), whose(J(stored)).filter(x => x !== 'lima')], [200, [true, true, true], []]);
    check(`FB14970 lima, after the ${kind} restore: the three backups hold no stored password`, await leaks(A.lima), NONE);
  }
  { const r = await give('full', A.gina, await take('full', A.gina)); check('FB14970 gina, admin by group, a full restore as the first one in the sandbox: the live admins are in it, no stored password of them', [r.s, ['boss', 'chief', 'otto'].map(x => names('gina').includes(x)), whose(read(box('gina'))).filter(x => x !== 'gina')], [200, [true, true, true], []]); }
  // FB14971: admins work in the sandboxes, so their stored password is in the sandbox data: still none in a backup
  for (const o of ['lima', 'otto', 'gina', 'boss']) for (const who of ['boss', 'chief']) { const r = await login(who, o); const sw = await ask('POST', '/api/v1/admin/switch-sandbox', A['boss live'], { targetOwner: o }); await ask('GET', '/api/v1/users', r.h); if (r.s === 403) await ask('GET', '/api/v1/users', { ...(await login(who, 'live')).h, 'x-sandbox-owner': o }); if (sw.s !== 200) throw new Error('switch ' + sw.s); }
  { const r = await ask('POST', '/api/v1/sandbox/lima/members', A.lima, { username: 'guest' }); check('FB14971 lima invites a live user: the answer holds no stored password', [r.s, whose(String(r.raw))], [200, []]); }
  check('FB14971 (the sandbox data holds them)', ['boss', 'chief', 'guest'].filter(x => whose(read(box('lima'))).includes(x)), ['boss', 'chief', 'guest']);
  await ask('POST', '/api/v1/sandbox/otto/members', A.otto, { username: 'lima' });
  { const r = await login('lima', 'otto'); if (r.s !== 200) throw new Error('lima in otto ' + r.s); A['lima in otto'] = r.h; }
  for (const who of [...LIMITED, 'lima in otto']) check(`FB14971 ${who}: no stored password or key in the three backups`, await leaks(A[who]), NONE);
  // FB14972: an older archive that holds such passwords and keys, and one of live
  const liveFull = await take('full', A['boss live']), liveJson = await take('JSON', A['boss live']), liveUsers = await take('users', A['boss live']);
  for (const [kind, b] of [['JSON', { j: { ...JSON.parse(read(F)), _sandboxes: undefined, old: 1 } }], ['full', liveFull], ['users', liveUsers]]) {
    const r = await give(kind, A.otto, b), before = read(box('otto'));
    check(`FB14972 otto restores an older ${kind} archive that holds them: restored, none handed out, the stored data stays as it is`, [r.s, await leaks(A.otto), J(JSON.parse(before).users) === J(JSON.parse(read(box('otto'))).users), whose(before).includes('boss')], [200, NONE, true, true]);
  }
  // FB14973: every read route, as each caller, and the log of the server
  {
    const code = [server, ...fs.readdirSync(path.join(app, 'shared')).filter(f => f.endsWith('.js')).map(f => read(path.join(app, 'shared', f)))].join('\n'), routes = new Set([...code.matchAll(/app\.get\(\s*['"`](\/api\/[^'"`$]*)['"`]/g)].map(m => m[1]));
    for (const c of ['customers', 'orders', 'inventory', 'suppliers', 'procurement', 'userGroups', 'users', 'notifications', 'settings', 'modules', 'ledger', 'contracts']) { routes.add(`/api/v1/${c}`); routes.add(`/api/v1/${c}/:id`); }
    const skip = (r) => /callback|auth-url|models|backup|log-crash/.test(r), out = [], list = [...routes].filter(r => !skip(r)); let asked = 0;
    for (const who of ['lima', 'mara', 'clerk', 'boss live']) for (const r of list) for (const id of /:/.test(r) ? ['boss', 'lima'] : ['']) { const a = await ask('GET', r.replace(/:\w+/g, id), A[who]).catch(e => ({ raw: String(e) })); asked++; const w = whose(String(a.raw)); if (w.length) out.push(`${who} ${r} ${w}`); }
    for (const u of users) for (const env of ['live', 'self', 'lima']) { const r = await login(u.username, env); asked++; if (whose(J(r.j)).length) out.push(`sign-in ${u.username} ${env}`); }
    check(`FB14973 ${list.length > 60 ? 'more than 60' : list.length} read routes as lima, mara, clerk and boss, and the sign-in answers: no stored password or key`, [asked > 240, out], [true, []]);
    for (const [who, h] of [['lima', A.lima], ['boss live', A['boss live']]]) { const m = await ask('POST', '/api/v1/users', h, { id: 'temp' + who[0], username: 'temp' + who[0], name: 't', password: PW.temp, roles: ['sales'], sandboxAccess: true }), c = await ask('PUT', `/api/v1/users/temp${who[0]}`, h, { name: 't2', password: PW.temp }); check(`FB14973 ${who} makes and changes a user: the answers hold no stored password`, [m.s, c.s, whose(String(m.raw) + c.raw)], [201, 200, []]); }
    check('FB14973 the log of the server holds none', whose(log), []);
  }
  // FB14974: a password in the sandbox data opens nothing for a user of live
  {
    const forged = (o) => db([user(o, ['admin'], o === 'boss'), { ...user('chief', ['admin'], true), password: sha('made-up') }]), same = (await ask('POST', '/api/v1/restore', A.lima, own)).s;
    const put = (o, who, kind) => async () => give(kind, A[who], kind === 'JSON' ? { j: forged(o) } : { raw: await seal(kind, forged(o)) });
    const WAYS = { 'lima, JSON restore': ['lima', put('lima', 'lima', 'JSON'), 200], 'lima, full restore': ['lima', put('lima', 'lima', 'full'), 200], 'otto, users restore': ['otto', put('otto', 'otto', 'users'), 200], 'gina, admin by group, JSON restore': ['gina', put('gina', 'gina', 'JSON'), 200],
      'a sandbox-only key of boss, JSON restore': ['boss', put('boss', 'key of boss, sandbox only', 'JSON'), 200], 'lima changes the user in the sandbox': ['lima', () => ask('PUT', '/api/v1/users/chief', A.lima, { password: 'made-up' }), 200],
      'mara, no admin, restores': ['mara', put('mara', 'mara', 'JSON'), 403], 'mara gives the own record that name': ['mara', () => ask('PUT', '/api/v1/users/mara', A.mara, { username: 'chief', password: 'made-up', sandboxAccess: true }), 200] };
    for (const [what, [o, way, s]] of Object.entries(WAYS)) { const r = await way(), t = await login('chief', o, 'made-up'), { 'x-sandbox-owner': _, ...h } = t.h, live = (await ask('GET', '/api/v1/backup', h)).s; check(`FB14974 a made-up password for a live admin in the sandbox (${what}): no sign-in with it, no way into live`, [r.s, [401, 403].includes(t.s), live], [s, true, 401]); }
    check('FB14974 (the data of lima again)', [same, (await give('JSON', A.lima, { j: own })).s], [200, 200]); await ask('PUT', '/api/v1/users/mara', { ...A['boss live'], 'x-sandbox-owner': 'mara' }, { username: 'mara' });
    check('FB14974 the live admin signs in to that sandbox with the real one', (await login('chief', 'lima')).s, 200);
  }
  // FB14974: a session opened with sandbox data only never becomes the session of a live user
  {
    const made = (o, name) => db([user(o, ['admin'], false), { ...user(name, ['admin'], true), password: sha('made-up'), sandboxAccess: true }]);
    const inLive = async ({ h: { cookie } }) => { const c = { cookie }; return [String((await ask('GET', '/api/v1/customers', c)).raw).includes('Only in live'), (await ask('GET', '/api/v1/backup', c)).s === 200 && String((await ask('GET', '/api/v1/backup', c)).raw).includes('Only in live')]; };
    await give('JSON', A.otto, { j: made('otto', 'newcomer') }); const early = await login('newcomer', 'otto', 'made-up'), before = [early.s, await inLive(early), (await ask('GET', '/api/v1/users', early.h)).s];
    const m = (await ask('POST', '/api/v1/users', A['boss live'], { id: 'newcomer', username: 'Newcomer', name: 'n', password: 'their own', roles: ['admin'] })).s;
    check('FB14974 a user of the sandbox only is signed in, then live gets a user of that name: the session works in the sandbox before, and opens nothing of live after', [before, m, await inLive(early), (await ask('GET', '/api/v1/users', early.h)).s], [[200, [false, false], 200], 201, [false, false], 401]);
    check('FB14974 the new live user signs in to live and that sandbox with the own password, the made-up one opens neither', [(await login('newcomer', 'live', 'their own')).s, (await login('newcomer', 'otto', 'their own')).s, (await login('newcomer', 'live', 'made-up')).s, (await login('newcomer', 'otto', 'made-up')).s], [200, 200, 401, 401]);
    await ask('PUT', '/api/v1/users/newcomer', A['boss live'], { roles: ['sales'] });
    await give('JSON', A.otto, { j: made('otto', 'chief') }); const d = JSON.parse(read(box('otto'))); d.users.find(u => u.username === 'chief').password = sha('made-up'); fs.writeFileSync(box('otto'), J(d));
    const files = [F, `${F}.local.bak`].filter(f => fs.existsSync(f)).map(f => [f, fs.readFileSync(f)]); for (const [f] of files) fs.rmSync(f);
    const blind = await login('chief', 'otto', 'made-up'); for (const [f, b] of files) fs.writeFileSync(f, b); await zz(300);
    check('FB14974 a made-up password used while the live data is not there: nothing of live once it is back', [[200, 401].includes(blind.s), blind.h.cookie ? await inLive(blind) : [false, false]], [true, [false, false]]);
    check('FB14974 (and the live data is back: boss and chief sign in)', [(await login('boss', 'live')).s, (await login('chief', 'otto')).s], [200, 200]);
    await ask('POST', '/api/v1/users', A['boss live'], { id: 'leaver', username: 'leaver', name: 'l', password: 'x y z', roles: ['sales'] }); const key = (await ask('POST', '/api/v1/api-keys', A['boss live'], { name: 'leaver', username: 'leaver', allowLive: true })).j.key; await ask('POST', '/api/v1/sandbox/otto/members', A.otto, { username: 'leaver' });
    const byKey = async () => { const r = await ask('POST', '/api/v1/login', {}, { apiKey: key, environment: 'otto' }); return [r.s, (await inLive({ h: { cookie: (r.h.get('set-cookie') || '').split(';')[0] } }))[0]]; }, there = await byKey();
    const now = JSON.parse(read(F)); now.users = now.users.filter(u => u.username !== 'leaver'); fs.writeFileSync(F, J(now)); await zz(300);
    check('FB14974 a key with live access opens live while its user is in live, and not once the user is gone from live, though the user is still in a sandbox', [there, (await byKey())[1]], [[200, true], false]);
    A.otto = (await login('otto', 'self')).h;
  }
  // FB14975: who could sign in to a sandbox after a restore there still can
  for (const kind of ['JSON', 'full', 'users']) {
    const b = await take(kind, A.lima), r = await give(kind, A.lima, b), s = {}; for (const [who, env] of [['lima', 'self'], ['boss', 'lima'], ['chief', 'lima'], ['guest', 'lima']]) s[who] = (await login(who, env)).s;
    const t = await login('templ', 'lima', PW.temp), wrong = [(await login('boss', 'lima', 'wrong')).s, (await login('templ', 'lima', 'wrong')).s]; if (kind === 'JSON') await ask('POST', '/api/v1/sandbox/lima/members', A.lima, { username: 'guest' });
    check(`FB14975 lima, ${kind} backup and restore in the sandbox: owner, live admins, the invited user and a user of the sandbox only sign in, no wrong password does`, [r.s, { ...s, guest: kind === 'JSON' ? 200 : s.guest }, t.s, wrong], [200, { lima: 200, boss: 200, chief: 200, guest: 200 }, 200, [401, 401]]);
  }
  { const r = await ask('POST', '/api/v1/sandbox/revert-login', A.lima); check('FB14975 back to the state of the last sign-in: lima and boss sign in, none handed out', [r.s, (await login('lima', 'self')).s, (await login('boss', 'lima')).s, await leaks(A.lima)], [200, 200, 200, NONE]); }
  { await ask('GET', '/api/v1/users', { ...A['boss live'], 'x-sandbox-owner': 'gina' }); const r = await ask('POST', '/api/v1/sandbox/reset', A.gina); check('FB14975 gina resets the sandbox: she and boss sign in, none handed out', [r.s, (await login('gina', 'self')).s, (await login('boss', 'gina')).s, await leaks(A.gina)], [200, 200, 200, NONE]); }
  // FB14976: a password change
  {
    const was = PW.chief; PW.chief = crypto.randomBytes(8).toString('hex'); SECRETS.chief.push(sha(PW.chief), PW.chief); const r = await ask('PUT', '/api/v1/users/chief', A['boss live'], { password: PW.chief });
    check('FB14976 chief gets a new password: it opens live, the own sandbox and the one of lima, the former none', [r.s, whose(String(r.raw)), ...await Promise.all(['live', 'self', 'lima'].map(async e => (await login('chief', e)).s)), ...await Promise.all(['live', 'self', 'lima'].map(async e => (await login('chief', e, was)).s))], [200, [], 200, 200, 200, 401, 401, 401]);
    await ask('PUT', '/api/v1/users/chief', A['boss live'], { password: was }); PW.chief = was; check('FB14976 and back', (await login('chief', 'live')).s, 200);
  }
  // FB14977: the backups of live hold all, and a restore of them in live brings every sign-in and key back
  const ALL = [...NAMES, 'the live key'].sort(), everybody = async () => { const out = {}; for (const u of NAMES) out[u] = [(await login(u, 'live')).s, (await login(u, 'self')).s]; out.key = (await ask('GET', '/api/v1/customers', { 'x-api-key': 'nex_made_up_live_key' })).s; return out; }, asBefore = await everybody();
  check('FB14977 (before: with live access 200, without 403, the own sandbox 200)', asBefore, { boss: [200, 200], chief: [200, 200], lima: [403, 200], otto: [403, 200], gina: [403, 200], mara: [403, 200], clerk: [200, 200], guest: [200, 200], key: 200 });
  for (const [kind, b] of [['JSON', liveJson], ['full', liveFull], ['users', liveUsers]]) {
    check(`FB14977 boss in live: the ${kind} backup holds every stored password${kind === 'users' ? '' : ' and key'}, as before`, ALL.filter(x => !whose(b.text).includes(x)), kind === 'users' ? ['the live key'] : []);
    const change = []; for (const u of ['chief', 'guest', 'lima']) change.push((await ask('PUT', `/api/v1/users/${u}`, A['boss live'], { password: 'something else' })).s);
    const gone = (await login('guest', 'live')).s, r = await give(kind, A['boss live'], b);
    check(`FB14977 three passwords changed, then boss restores the ${kind} backup in live: everybody signs in as before`, [change, gone, r.s, await everybody()], [[200, 200, 200], 401, 200, asBefore]);
  }
  // FB14978: an archive without them, restored in live
  { const r0 = await login('lima', 'self'); A.lima = r0.h; }
  for (const kind of ['JSON', 'full', 'users']) {
    const whole = await take('JSON', A['boss live']), part = await take(kind, A.lima), r = await give(kind, A['boss live'], part), now = {}; for (const u of ['boss', 'chief', 'lima']) now[u] = [(await login(u, 'live')).s, (await login(u, 'self')).s];
    check(`FB14978 boss restores the ${kind} archive of lima in live: nobody in it is locked out`, [part.s, r.s, now], [200, 200, { boss: [200, 200], chief: [200, 200], lima: [403, 200] }]);
    const back = await give('JSON', A['boss live'], whole); check(`FB14978 and the live data comes back after the ${kind} archive`, [back.s, await everybody()], [200, asBefore]);
  }
  // an archive after which no admin could sign in to live
  {
    const whole = await take('JSON', A['boss live']), none = db([(({ password, ...u }) => u)({ ...user('otto', ['admin'], false), username: 'stranger' })]);
    for (const kind of ['JSON', 'full', 'users']) { const r = await give(kind, A['boss live'], kind === 'JSON' ? { j: none } : { raw: await seal(kind, none) }), h = await login('boss', 'live'); check(`FB14978 boss restores in live a ${kind} archive in which no admin could sign in: the live admins stay, the others are as in the archive`, [r.s, h.s, (await login('chief', 'live')).s, (await login('clerk', 'live')).s, h.s === 200 && (await ask('GET', '/api/v1/users', h.h)).j.map(u => u.username).sort()], [200, 200, 200, 401, ['boss', 'chief', 'stranger']]);
      A['boss live'] = h.h; if (h.s !== 200) { fs.writeFileSync(F, JSON.stringify(whole.j)); await zz(300); A['boss live'] = (await login('boss', 'live')).h; } check(`FB14978 and the live data comes back after it (${kind})`, [(await give('JSON', A['boss live'], whole)).s, await everybody()], [200, asBefore]); }
    A['boss live'] = (await login('boss', 'live')).h;
  }
  // the sandboxes in an archive of live
  {
    await ask('POST', '/api/v1/users', (await login('lima', 'self')).h, { id: 'stays', username: 'stays', name: 's', password: PW.temp, roles: ['sales'], sandboxAccess: true });
    const bare = (d) => ({ ...d, users: d.users.map(({ password, ...u }) => u) }), whole = (await take('JSON', A['boss live'])).j, { _sandboxes, ...own } = whole, boxes = { lima: bare(_sandboxes.lima) };
    for (const [kind, b] of [['JSON', { j: { ...own, _sandboxes: boxes } }], ['full', { raw: await seal('full', own, { 'db.sandbox.lima.json': boxes.lima }) }], ['users', { raw: await seal('users', { users: own.users, userGroups: own.userGroups, sandboxes: boxes }) }]])
      check(`FB14978 boss restores in live a ${kind} archive whose sandbox of lima has no passwords: the user of that sandbox only still signs in there, with the own password only`, [(await give(kind, A['boss live'], b)).s, (await login('stays', 'lima', PW.temp)).s, (await login('stays', 'lima', 'wrong')).s, (await login('chief', 'lima')).s], [200, 200, 401, 200]);
  }
  // FB14979: with live access as before, others refused
  A['boss in lima'] = { ...(await login('boss', 'live')).h, 'x-sandbox-owner': 'lima' }; await ask('GET', '/api/v1/users', A['boss in lima']);
  for (const who of ['boss box', 'boss in lima']) { const l = await leaks(A[who]); check(`FB14979 ${who}, with live access: the sandbox backups hold the stored passwords, as before`, Object.values(l).map(x => Array.isArray(x) && x.includes('boss')), [true, true, true]); }
  for (const who of ['mara', 'clerk']) check(`FB14979 ${who}: refused`, await leaks(A[who]), { JSON: 403, full: 403, users: 403 });
  check('FB14979 no sign-in: refused', await leaks({ 'x-user': 'boss', 'x-sandbox-owner': 'lima' }), { JSON: 401, full: 401, users: 401 });
  check('FB14979 the log of the server holds none at the end', whose(log), []);
} catch (e) { bad++; n++; console.log('ERR', e.stack.slice(0, 900), log.slice(-800)); } finally { child.kill(); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
