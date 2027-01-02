// FB15150 to FB15159 (t301): node live.mjs <app tree> <port> (see run.sh): the real server on made-up data, with stand-ins on loopback for Google and Dropbox
// (net.mjs), for the cloud store of live (scripts/fb12820/cloud.mjs) and for a store at another address, which notes every call.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { cloud, start as startCloud } from '../fb12820/cloud.mjs';
const SRC = path.resolve(process.argv[2]), PORT = Number(process.argv[3] || 19850), J = JSON.stringify, HERE = import.meta.dirname, STORE = PORT + 1, OTHER = PORT + 2;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't301-')), app = path.join(dir, 'app'), data = path.join(dir, 'data'), F = path.join(data, 'db.json'), SLOW = path.join(dir, 'slow'), CALLS = path.join(dir, 'calls'), AI = 'made-up-ai-key-of-live';
fs.cpSync(SRC, app, { recursive: true, filter: f => !/^(node_modules|\.git|dist|test-sheets|scripts|test)$/.test(path.relative(SRC, f)) && !/^db\.(?!stub)/.test(path.relative(SRC, f)) });
fs.symlinkSync(fs.realpathSync(path.join(SRC, 'node_modules')), path.join(app, 'node_modules')); fs.mkdirSync(data); fs.mkdirSync(path.join(dir, 'up'));
const server = fs.readFileSync(path.join(app, 'server.js'), 'utf8'), QRP = /const DATA_DIR = /.test(server), BOXES = QRP ? data : app, V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(server)[1]);
const SETTINGS_KEY = 'made-up settings key of this test', TOKEN = 'made-up-token-of-the-server', { createVault } = await import(pathToFileURL(path.join(app, 'shared/settingsVault.js'))), vault = createVault({ env: { SETTINGS_KEY } });
const zz = ms => new Promise(k => setTimeout(k, ms)), sha = b => crypto.createHash('sha256').update(b).digest('hex'), box = o => path.join(BOXES, `db.sandbox.${o}.json`);
let n = 0, bad = 0, log = '', child = null, base = '';
const check = (name, got, want = true) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': got ' + String(J(got)).slice(0, 420) + ', expected ' + String(J(want)).slice(0, 300)}`); };

const PW = 'made-up-pass', user = (id, roles, liveAccess, more = {}) => ({ id, username: id, name: id, email: `${id}@test.local`, password: sha(PW), roles, liveAccess, ...more });
const users = [user('boss', ['admin'], true), user('dana', ['admin'], true), user('lima', ['admin'], false), user('gina', ['sales'], false, { groupIds: ['g1'] }), user('otto', ['admin'], false), user('mara', ['management'], false)];
const own = (x) => ({ googleDriveConfig: { enabled: true, clientId: `client-${x}`, clientSecret: `secret-${x}`, refreshToken: `old-google-${x}` }, dropboxConfig: { enabled: true, appKey: `app-${x}`, appSecret: `appsecret-${x}`, refreshToken: `old-dropbox-${x}`, folderPath: '/Made_up' } });
const db = (x, list, st = {}) => ({ users: list, settings: [{ id: 'system_settings', dbSchemaVersion: V, storageBackend: 'local', enableNewOrderAlerts: false, useTurso: false, ...own(x), ...st }], customers: [{ id: 'c1', name: 'One of ' + x }], suppliers: [], inventory: [], procurement: [],
  userGroups: [{ id: 'g1', name: 'Group admins', roles: ['admin'] }], modules: [{ id: 'system_modules' }], orders: [], contracts: [] });
const put = (f, d) => fs.writeFileSync(f, J(d)), get = f => JSON.parse(fs.readFileSync(f, 'utf8'));
put(F, db('live', users, { openaiConfig: { apiKey: AI, baseUrl: 'https://ai.test.local/v1', models: ['m1'], modelName: 'm1' } })); for (const o of ['lima', 'gina', 'otto', 'boss']) put(box(o), db(o, [...users, ...(o === 'lima' ? [user('solo', ['admin'], false, { sandboxAccess: true })] : [])]));
// what is connected: in live and in every sandbox
const conn = (f) => { const s = vault.decryptSettings(get(f).settings[0]); return [s.googleDriveConfig?.refreshToken, s.dropboxConfig?.refreshToken]; };
const all = () => ({ live: conn(F), ...Object.fromEntries(['lima', 'gina', 'otto', 'boss'].map(o => [o, conn(box(o))])) });
const changed = (a, b) => Object.fromEntries(Object.keys(b).filter(k => J(a[k]) !== J(b[k])).map(k => [k, b[k]]));

const calls = [], other = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { calls.push(`${q.method} ${q.url} ${q.headers.authorization || ''} ${b.length}`); setTimeout(() => { r.statusCode = /bucket/.test(q.url) ? 200 : 500; r.end('no'); }, /bucket/.test(q.url) ? 700 : 0); }); });
await new Promise(k => other.listen(OTHER, '127.0.0.1', k)); const store = await startCloud(STORE);
const TYPED = { useTurso: true, tursoUrl: `http://127.0.0.1:${OTHER}` };
const up = async (env) => { base = `http://127.0.0.1:${PORT}`; child = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DB_PATH: F, PORT: String(PORT), UPLOADS_PATH: path.join(dir, 'up'), STRICT_REMOTE: '0', SETTINGS_KEY, TURSO_AUTH_TOKEN: TOKEN, FB15150_SLOW: SLOW, FB15150_CALLS: CALLS, NODE_OPTIONS: `--import ${HERE}/net.mjs`, ...env } });
  for (const o of [child.stdout, child.stderr]) o.on('data', d => { log += d; });
  for (let i = 0; ; i++) { await zz(200); try { await ask('GET', '/api/health'); break; } catch { if (i > 500 || child.exitCode !== null) throw new Error('no start ' + log.slice(-1500)); } } await zz(500); };
const down = async () => { if (child && child.exitCode === null && child.signalCode === null) { const gone = new Promise(k => child.once('exit', k)); child.kill(); await gone; } };
const ask = async (m, u, h = {}, b) => { const r = await fetch(base + u, { method: m, redirect: 'manual', headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...h }, body: b && J(b), signal: AbortSignal.timeout(20000) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} return { s: r.status, h: r.headers, t, j }; };
const login = async (username, environment) => { const r = await ask('POST', '/api/v1/login', {}, { username, password: PW, environment }); if (r.s !== 200) throw new Error(`sign-in ${username} ${environment} ${r.s} ${r.t.slice(0, 200)}`);
  return { 'x-user': username, cookie: (r.h.get('set-cookie') || '').split(';')[0], ...(environment === 'live' ? {} : { 'x-sandbox-owner': environment === 'self' ? username : environment }) }; };
const KINDS = ['google-drive', 'dropbox'];
const begin = async (kind, h) => { const r = kind === 'dropbox' ? await ask('POST', '/api/v1/integrations/dropbox/auth-url', h, {}) : await ask('GET', '/api/v1/integrations/google-drive/auth-url', h); if (!r.j?.url) throw new Error(`start ${kind} ${r.s} ${r.t.slice(0, 200)}`); return new URL(r.j.url).searchParams.get('state'); };
const back = (kind, state, code, h = {}, more = '') => ask('GET', `/api/v1/integrations/${kind}/callback?state=${encodeURIComponent(state)}${code ? `&code=${code}` : ''}${more}`, h);
const both = (t) => /[a-z]{4}/i.test(t) && /[\u0600-\u06ff]{3}/.test(t);

const parts = {
  async first() {
    await up({});
    const A = { 'boss live': await login('boss', 'live'), 'boss': await login('boss', 'self'), 'dana live': await login('dana', 'live'), lima: await login('lima', 'self'), gina: await login('gina', 'self'), otto: await login('otto', 'self'), 'solo in lima': await login('solo', 'lima') };
    const key = (await ask('POST', '/api/v1/api-keys', A['boss live'], { name: 'box key', username: 'boss', allowLive: false })).j; A['key of boss, sandbox only'] = { 'x-api-key': key?.key || key?.secret || key?.apiKey };
    // FB15150 and FB15151: where a connection ends up
    const PLACE = { lima: 'lima', gina: 'gina', 'solo in lima': 'lima', 'key of boss, sandbox only': 'boss', boss: 'boss', 'boss live': 'live' }; let i = 0;
    for (const [who, place] of Object.entries(PLACE)) for (const kind of who.startsWith('solo') ? ['google-drive'] : KINDS) { // a user of the sandbox only may send no POST
      const code = `${kind}-${++i}`, was = all(), r = await back(kind, await begin(kind, A[who]), code), want = [...was[place]]; want[KINDS.indexOf(kind)] = `token-of-${code}`;
      check(`${place === 'live' ? 'FB15151' : 'FB15150'} ${who}, ${kind}: connected in ${place} and nowhere else`, [r.s, changed(was, all())], [200, { [place]: want }]);
      check(`${place === 'live' ? 'FB15151' : 'FB15150'} ${who}, ${kind}: the page ${place === 'live' ? 'is as before' : 'names the sandbox, in both languages'}`, place === 'live' ? /connected/i.test(r.t) && !/Sandbox/.test(r.t) : r.t.includes(`Sandbox: ${place}`) && both(r.t));
    }
    // FB15152: the state
    const refused = async (name, code, f) => { const was = all(), r = await f(); check(`FB15152 ${name}: refused in both languages, nothing changed`, [r.s, both(r.t), changed(was, all())], [code, true, {}]); };
    for (const kind of KINDS) {
      const s1 = await begin(kind, A.lima); await back(kind, s1, 'once'); await refused(`${kind}, used a second time`, 403, () => back(kind, s1, 'twice'));
      const s2 = await begin(kind, A.lima); await refused(`${kind}, used for the other service`, 403, () => back(KINDS.find(k => k !== kind), s2, 'cross'));
      const s3 = await begin(kind, A.lima); for (const at of [0, 20, 45, s3.length - 2]) await refused(`${kind}, changed at ${at}`, 403, () => back(kind, s3.slice(0, at) + (s3[at] === 'A' ? 'B' : 'A') + s3.slice(at + 1), 'changed'));
      for (const [what, s] of [['none', ''], ['of the version before', crypto.randomBytes(24).toString('hex')], ['made up', Buffer.from(J({ sandbox: '', user: 'boss', end: Date.now() + 9e5 })).toString('base64url')]]) await refused(`${kind}, state ${what}`, 403, () => back(kind, s, 'none'));
      const s4 = await begin(kind, A.lima), was = all(), r = await back(kind, s4, 'headers', { ...A.otto, 'x-sandbox-owner': 'otto' }); check(`FB15152 ${kind}: who or what else comes with the return does not move it`, [r.s, Object.keys(changed(was, all()))], [200, ['lima']]);
      const s7 = await begin(kind, A['boss live']), was7 = all(), r7 = await back(kind, s7, 'headers7', { ...A.otto, 'x-sandbox-owner': 'otto' }); check(`FB15152 ${kind}: the same for a connection begun in live`, [r7.s, Object.keys(changed(was7, all()))], [200, ['live']]);
      const s5 = await begin(kind, A.lima); await refused(`${kind}, declined at the service`, 400, () => back(kind, s5, '', {}, '&error=' + encodeURIComponent('<b>no</b>')));
      const s6 = await begin(kind, A.lima), r6 = await back(kind, s6, '', {}, '&error=' + encodeURIComponent('<b>no</b>')); check(`FB15152 ${kind}: the reason is shown as text`, r6.t.includes('<b>no</b>'), false);
    }
    // FB15153: rights that ended in between
    const edit = async (f, g) => { const d = get(f); g(d); put(f, d); await zz(50); };
    const lost = async (name, who, kind, f, undo) => { const s = await begin(kind, A[who]); await f(); const was = all(), r = await back(kind, s, 'late'); check(`FB15153 ${name}: refused in both languages, nothing changed`, [r.s, both(r.t), changed(was, all())], [403, true, {}]); await undo(); };
    const role = (f, id, v) => () => edit(f, d => Object.assign(d.users.find(u => u.username === id), v));
    for (const kind of KINDS) {
      await lost(`${kind}, live, no admin any more`, 'dana live', kind, role(F, 'dana', { roles: ['sales'] }), role(F, 'dana', { roles: ['admin'] }));
      await lost(`${kind}, live, no live access any more`, 'dana live', kind, role(F, 'dana', { liveAccess: false }), role(F, 'dana', { liveAccess: true }));
      await lost(`${kind}, sandbox, no admin any more`, 'lima', kind, role(F, 'lima', { roles: ['sales'] }), role(F, 'lima', { roles: ['admin'] }));
      for (const [name, who] of [['live', 'dana live'], ['own sandbox', 'lima']]) { const list = get(F).users, id = who.split(' ')[0]; await lost(`${kind}, ${name}, the user is gone from live`, who, kind, () => edit(F, d => { d.users = d.users.filter(u => u.username !== id); }), () => edit(F, d => { d.users = list; })); }
      { const good = fs.readFileSync(F), s = await begin(kind, A.lima), was = all(); const bak = F + '.local.bak', had = fs.existsSync(bak); if (had) fs.renameSync(bak, bak + '.away'); fs.writeFileSync(F, '{"users":['); await zz(50); const r = await back(kind, s, 'unread'), held = fs.readFileSync(F, 'utf8'); fs.writeFileSync(F, good); if (had) fs.renameSync(bak + '.away', bak); await zz(50); check(`FB15153 ${kind}, sandbox, live and its kept copy cannot be read at that moment: refused, nothing changed`, [r.s, held, changed(was, all())], [403, '{"users":[', {}]); }
      const during = async (name, who, f, undo, more = () => true) => { const s = await begin(kind, A[who]), was = all(); fs.writeFileSync(SLOW, '700'); const p = back(kind, s, 'during'); await zz(350); await f(); const r = await p; fs.writeFileSync(SLOW, '0'); const same = more(); await undo(); check(`FB15153 ${kind}, ${name}, while the service is asked: refused in both languages, nothing changed`, [r.s, both(r.t), same, changed(was, all())], [403, true, true, {}]); };
      await during('live, no admin any more', 'dana live', role(F, 'dana', { roles: ['sales'] }), role(F, 'dana', { roles: ['admin'] })); await during('live, no live access any more', 'dana live', role(F, 'dana', { liveAccess: false }), role(F, 'dana', { liveAccess: true }));
      await during('sandbox, no admin any more', 'lima', role(F, 'lima', { roles: ['sales'] }), role(F, 'lima', { roles: ['admin'] })); await during('the sandbox is moved away', 'otto', () => fs.renameSync(box('otto'), box('otto') + '.away'), () => fs.renameSync(box('otto') + '.away', box('otto')), () => !fs.existsSync(box('otto')));
      if (kind === 'google-drive') await lost(`${kind}, sandbox of another, no member any more`, 'solo in lima', kind, role(box('lima'), 'solo', { sandboxAccess: false }), role(box('lima'), 'solo', { sandboxAccess: true }));
    }
    // FB15154: what others save while the service is asked
    for (const [who, place, h] of [['lima', box('lima'), A.lima], ['boss live', F, A['boss live']]]) for (const kind of KINDS) {
      const s = await begin(kind, A[who]), id = `${kind}-${who[0]}`; fs.writeFileSync(SLOW, '700'); const p = back(kind, s, 'slow'); await zz(300); const c = await ask('POST', '/api/v1/customers', h, { id, name: 'Saved meanwhile ' + id }); const r = await p; fs.writeFileSync(SLOW, '0');
      check(`FB15154 ${who}, ${kind}: a customer saved meanwhile stays`, [c.s, r.s, get(place).customers.some(x => x.id === id)], [201, 200, true]);
    }
    // FB15154 the other buttons that ask a service and store its answer: the Dropbox test, a Dropbox code typed by hand, a new bucket on the own storage server
    await edit(F, d => { d.settings[0].localStorageConfig = { storageIp: '127.0.0.1', apiPort: OTHER, accessKey: 'made-up', secretKey: 'made-up' }; }); await edit(box('lima'), d => { d.settings[0].localStorageConfig = { storageIp: '127.0.0.1', apiPort: OTHER, accessKey: 'made-up', secretKey: 'made-up' }; });
    for (const [who, place, h] of [['lima', box('lima'), A.lima], ['boss live', F, A['boss live']]]) for (const [what, u, b, ok] of [['the Dropbox test', 'dropbox/test', { appKey: 'k', appSecret: 's', refreshToken: 'typed-dropbox' }, s => s.dropboxConfig.refreshToken === 'typed-dropbox'], ['a Dropbox code typed', 'dropbox/exchange-token', { code: 'typed' }, s => s.dropboxConfig.refreshToken === 'token-of-typed'], ['a new bucket', 'local-storage/buckets', { bucketName: 'bucket1' }, s => s.localStorageConfig.bucketName === 'bucket1']]) {
      fs.writeFileSync(SLOW, '700'); const p = ask('POST', '/api/v1/integrations/' + u, h, b); await zz(300); const id = `${u}-${who[0]}`.replace(/\W/g, ''), c = await ask('POST', '/api/v1/customers', h, { id, name: 'Saved meanwhile ' + id }); const r = await p; fs.writeFileSync(SLOW, '0');
      check(`FB15154 ${who}, ${what}: stored, and a customer saved meanwhile stays`, [c.s, r.s, ok(vault.decryptSettings(get(place).settings[0])), get(place).customers.some(x => x.id === id)], [201, 200, true, true]);
    }
    // FB15155: an address typed in a sandbox, the store of live is off
    await typed(A, 'the store of live is off'); const st = await ask('GET', '/api/v1/integrations/turso/status', A.lima);
    check('FB15156 the status in a sandbox tells of the store of live, in both languages, and names no address', [st.s, st.j.connected, both(`${st.j.note}${st.j.noteAr}`), /sandbox/.test(st.j.note || ''), /on this server only/.test(st.j.note) && /هذا الخادم فقط/.test(st.j.noteAr), /127\.0\.0\.1/.test(st.t)], [200, false, true, true, true, false]);
    const held = () => J(get(box('gina')).settings.map(vault.decryptSettings)).includes(TOKEN), was = held(); await ask('POST', '/api/v1/integrations/google-drive/disconnect', A.gina, {}); const h1 = held();
    const d = get(box('gina')); delete d.settings[0].tursoAuthToken; put(box('gina'), d); await ask('POST', '/api/v1/restore', A.gina, { ...d, settings: [{ id: 'system_settings', dbSchemaVersion: V }] }); const h2 = held(); await ask('GET', '/api/v1/settings', A.gina);
    check('FB15156 the record of a sandbox does not get the store token of the server: before, after a change of the storage settings, after a restore', [was, h1, h2], [false, false, false]);
    // FB15156: the AI key of live
    const ai = async (h, more) => { fs.writeFileSync(CALLS, ''); const r = await ask('POST', '/api/v1/ai/test-config', h, { provider: 'openai', modelName: 'm1', ...more }); await zz(3100); return [r.s, r.j, fs.readFileSync(CALLS, 'utf8').trim()]; }, FAR = { baseUrl: 'https://93.184.216.34/v1' };
    const a1 = await ai(A.lima, FAR); check('FB15156 the AI test in a sandbox with a typed address: the saved key of live is not sent there, said in both languages', [a1[0], a1[1].ok, a1[2], both(`${a1[1].reason}${a1[1].reasonAr}`)], [200, false, '', true]);
    const a3 = await ai(A.lima, { ...FAR, apiKey: '••••live' }); check('FB15156 the same when the key comes back as the screen shows it (hidden)', [a3[1].ok, a3[2]], [false, '']);
    check('FB15156 the AI test in a sandbox with the address of live, and with an own key and address; in live with a typed address: as before', [(await ai(A.lima, {}))[2], (await ai(A.lima, { ...FAR, apiKey: 'own-key' }))[2], (await ai(A['boss live'], FAR))[2]], [`ai.test.local Bearer ${AI}`, '93.184.216.34 Bearer own-key', `93.184.216.34 Bearer ${AI}`]);
    await edit(F, d => { d.settings[0].openaiConfig.baseUrl = ''; }); const a2 = await ai(A.lima, {}); check('FB15156 the AI test in a sandbox while live has no address of its own: not taken for a typed one (without a network the address itself cannot be looked up)', [a2[0], a2[1].keySource, /sandbox/i.test(a2[1].reason || '')], [200, 'saved', false]);
    parts.old = await begin('google-drive', A.lima); parts.oldLive = await begin('dropbox', A['boss live']);
  },
  // FB15157: the switch is on and only the token is in the variables; the address of the store stands in the settings of live. And a connection begun before this start.
  async second() {
    await down(); const d = get(F); Object.assign(d.settings[0], { useTurso: true, tursoUrl: `http://127.0.0.1:${STORE}` }); put(F, d); await up({ TURSO_ENABLED: '1' }); await zz(1500);
    const was = all(), r = [await back('google-drive', parts.old, 'old'), await back('dropbox', parts.oldLive, 'old')]; check('FB15157 connections begun before the restart: refused in both languages, nothing changed', [r.map(x => x.s), r.every(x => both(x.t)), changed(was, all())], [[403, 403], true, {}]);
    const A = { lima: await login('lima', 'self'), 'boss live': await login('boss', 'live'), otto: await login('otto', 'self') };
    await typed(A, 'the store of live is on'); const row = cloud.db.prepare("select json_data j from nexus_state where id='sandbox.lima'").get();
    check('FB15157 the data of the sandbox is in the store of live', JSON.parse(row?.j || '{"customers":[]}').customers.some(c => c.name === 'Typed the store of live is on'));
    const st = await ask('GET', '/api/v1/integrations/turso/status', A.lima); check('FB15157 the status in a sandbox: connected with the store of live, with the note', [st.j.connected, both(`${st.j.note}${st.j.noteAr}`) && !/this server only/.test(st.j.note), /127\.0\.0\.1/.test(st.t)], [true, true, false]);
    const t = await ask('POST', '/api/v1/integrations/turso/test', A.lima, {}); check('FB15157 the test in a sandbox without an address is made with the store of live', [t.s, t.j?.success], [200, true]);
    // FB15158 live as before
    const ls = await ask('GET', '/api/v1/integrations/turso/status', A['boss live']), lt = await ask('POST', '/api/v1/integrations/turso/test', A['boss live'], { tursoUrl: `http://127.0.0.1:${STORE}` }), c = await ask('POST', '/api/v1/customers', A['boss live'], { id: 'lv', name: 'Saved in live' }); await zz(800);
    check('FB15158 live: status with the address, test and save as before', [ls.j.connected, ls.j.databaseUrl, ls.j.note === undefined, lt.s, c.s, cloud.db.prepare("select json_data j from nexus_state where id='live'").get().j.includes('Saved in live')], [true, `http://127.0.0.1:${STORE}`, true, 200, 201, true]);
    await down();
  },
  // FB15159: two servers on one store (QRP), one after the other; the first key is the same
  async third() {
    if (!QRP) return; const lib = await import('../fb12820/lib.mjs'), T = { ...own('live') }, C2 = STORE; let port = PORT + 10, last = null;
    const env = { TURSO_DATABASE_URL: `http://127.0.0.1:${C2}`, SETTINGS_KEY, NODE_OPTIONS: `--import ${HERE}/net.mjs` }; cloud.db.exec('delete from nexus_state'); // the made-up store of this test
    const on = async (name) => { if (last) await last.stop(); last = await lib.inst(name, 'qrp', SRC, port++, { live: { ...lib.data('L', 1, T), users }, env }); await zz(1500); base = `http://127.0.0.1:${port - 1}`; return last; };
    const row = (id) => { const s = vault.decryptSettings(JSON.parse(cloud.db.prepare('select json_data j from nexus_state where id=?').get(id)?.j || '{"settings":[{}]}').settings[0]); return [s.googleDriveConfig?.refreshToken, s.dropboxConfig?.refreshToken]; };
    try {
      await on('A'); const L = await login('lima', 'self'), B = await login('boss', 'live'); await ask('POST', '/api/v1/restore', L, { ...lib.data('S', 1, own('lima')), users }); await zz(500);
      const s = {}; for (const [who, h] of [['lima', L], ['boss', B]]) for (const kind of KINDS) s[who + kind] = await begin(kind, h);
      const live0 = row('live'); await on('B'); const r = []; for (const kind of KINDS) r.push((await back(kind, s['lima' + kind], 'two')).s);
      check('FB15159 started on one server, finished on another: in the sandbox only', [r, row('sandbox.lima'), row('live')], [[200, 200], ['token-of-two', 'token-of-two'], live0]);
      const r2 = []; for (const kind of KINDS) r2.push((await back(kind, s['boss' + kind], 'live2')).s); check('FB15159 the same for live', [r2, row('live')], [[200, 200], ['token-of-live2', 'token-of-live2']]);
      await on('C'); const r3 = []; for (const k of Object.keys(s)) r3.push((await back(k.slice(4), s[k], 'again')).s); check('FB15159 used again on a third server: refused, nothing changed', [r3, row('sandbox.lima'), row('live')], [[403, 403, 403, 403], ['token-of-two', 'token-of-two'], ['token-of-live2', 'token-of-live2']]);
      const s9 = await begin('dropbox', L); cloud.failAll = true; const r9 = await back('dropbox', s9, 'away').finally(() => { cloud.failAll = false; }); check('FB15159 the store does not answer: refused in a text, nothing changed', [r9.s, r9.t.length > 20, row('sandbox.lima')[1]], [503, true, 'token-of-two']);
    } finally { if (last) await last.stop(); }
  },
};
// An address is typed in the sandbox of lima, and comes with a restore in the one of otto; then every way to the store is used.
const typed = async (A, when) => {
  calls.length = 0; const put1 = await ask('PUT', '/api/v1/settings/system_settings', A.lima, { id: 'system_settings', ...TYPED }), c = await ask('POST', '/api/v1/customers', A.lima, { id: 't' + when.length, name: 'Typed ' + when });
  const rs = await ask('POST', '/api/v1/restore', A.otto, { ...get(box('otto')), settings: [{ ...get(box('otto')).settings[0], ...TYPED, tursoAuthToken: 'typed-token' }] }); await ask('POST', '/api/v1/customers', A.otto, { id: 'o' + when.length, name: 'Typed' });
  await ask('GET', '/api/v1/integrations/turso/status', A.lima); await ask('GET', '/api/v1/integrations/turso/status', A.otto); await ask('POST', '/api/v1/integrations/turso/test', A.otto, {});
  const t = []; for (const b of [{ tursoUrl: TYPED.tursoUrl }, { tursoUrl: TYPED.tursoUrl, tursoAuthToken: 'typed-token' }, { tursoUrl: TYPED.tursoUrl + '/', tursoAuthToken: TOKEN }]) t.push(await ask('POST', '/api/v1/integrations/turso/test', A.lima, b)); await zz(1000);
  check(`FB15155 a store address typed in a sandbox, ${when}: saved, and nothing is sent there`, [put1.s, c.s, rs.s, calls], [200, 201, 200, []]);
  check(`FB15155 ${when}: the test of that address says in both languages that it is not used`, t.map(x => [x.s, both(`${x.j?.error}${x.j?.errorAr}`), /sandbox/.test(x.j?.error || '')]), Array(3).fill([400, true, true]));
  check(`FB15155 ${when}: the typed address stays stored as it was typed`, vault.decryptSettings(get(box('lima')).settings[0]).tursoUrl, TYPED.tursoUrl);
};
for (const p of ['first', 'second', 'third']) try { await parts[p](); } catch (e) { bad++; n++; console.log('ERR', p, e.stack.slice(0, 700), log.slice(-500)); } finally { await down(); }
other.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); console.log(`${n - bad} of ${n} checks passed`); process.exit(bad ? 1 : 0);
