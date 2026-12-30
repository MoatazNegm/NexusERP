// node live.mjs <tree> [section]: FB12700-FB12706 (t206, security). Made-up data, keys and passwords only; no value of one is printed:
// a failure names the check only. Works on a private copy of the tree (sandbox files are written next to server.js).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const src = path.resolve(process.argv[2]), only = process.argv[3] || '', J = JSON.stringify, PASS = 'made-up-pass';
const KEY = 'made-up-settings-key-0001', OLD = 'made-up-former-key', SPARE = 'made-up-emergency-55';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(src, 'server.js'), 'utf8'))[1]);
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12700-'));
let pass = 0, total = 0, port = 5620;
const check = (name, ok) => { total++; if (ok) pass++; else console.log('FAIL ' + name); };
const PATHS = [['geminiConfig', 'apiKey'], ['openaiConfig', 'apiKey'], ['claudeConfig', 'apiKey'], ['emailConfig', 'password'], ['googleDriveConfig', 'clientSecret'],
  ['googleDriveConfig', 'refreshToken'], ['localStorageConfig', 'secretKey'], ['dropboxConfig', 'appSecret'], ['dropboxConfig', 'refreshToken'], ['tursoAuthToken']];
const at = (s, p) => p.reduce((o, k) => o?.[k], s);
const plain = (p, tag) => `Plain-${tag}-${p.join('-')}`;
const oldEnc = (text) => { const iv = crypto.randomBytes(16), c = crypto.createCipheriv('aes-256-cbc', crypto.createHash('sha256').update(OLD).digest(), iv); return `ENC:${iv.toString('hex')}:${c.update(text, 'utf8', 'hex')}${c.final('hex')}`; };
const openNew = (v, key = KEY) => { try { const [, , , iv, tag, data] = v.split(':'), d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(key, 'stored-settings/v2', 32), Buffer.from(iv, 'hex')); d.setAuthTag(Buffer.from(tag, 'hex')); return d.update(data, 'hex', 'utf8') + d.final('utf8'); } catch { return null; } };
const DEST = { smtpServer: 'mail.example.invalid', smtpPort: 465, username: 'a@example.invalid', senderName: 'Made-up', senderEmail: 'a@example.invalid', useSsl: true };
const rec = (tag, enc = oldEnc, more = {}) => {
  const s = { id: 's', dbSchemaVersion: VERSION, enableNewOrderAlerts: false, storageBackend: 'local-storage', useTurso: false, tursoUrl: 'libsql://made-up.example.invalid', companyName: 'Made-up', emailConfig: { ...DEST }, openaiConfig: { models: ['made-up'], baseUrl: 'https://ai.example.invalid' }, dropboxConfig: { enabled: false, appKey: 'made-up-app' }, ...more };
  for (const p of PATHS) { if (p.length === 1) s[p[0]] = enc(plain(p, tag)); else s[p[0]] = { ...s[p[0]], [p[1]]: enc(plain(p, tag)) }; }
  return s;
};
const under = (s, tag) => PATHS.every((p) => openNew(String(at(s, p))) === plain(p, tag));
const same = (a, b) => PATHS.every((p) => at(a, p) === at(b, p));
const base = (settings) => ({ settings, modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], inventory: [], procurement: [], suppliers: [], customers: [{ id: 'c1', name: 'Made-up customer', logs: [] }], orders: [], supplierPayments: [], ledger: [],
  users: ['adm1:admin', 'fin1:finance'].map((x, i) => ({ id: 'u' + i, username: x.split(':')[0], name: 'U', email: '', groupIds: [], roles: [x.split(':')[1]], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true })) });
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

let n = 0;
const place = (live, boxes = {}) => { // a private copy of the app with its data
  const app = path.join(top, 'app' + ++n); fs.mkdirSync(app);
  for (const f of ['server.js', 'api_user_guide.js', 'constants.tsx', 'package.json', 'db.stub.json']) fs.copyFileSync(path.join(src, f), path.join(app, f));
  fs.cpSync(path.join(src, 'shared'), path.join(app, 'shared'), { recursive: true }); fs.symlinkSync(path.join(src, 'node_modules'), path.join(app, 'node_modules'));
  if (live) fs.writeFileSync(path.join(app, 'db.json'), typeof live === 'string' ? live : J(live));
  for (const [k, v] of Object.entries(boxes)) fs.writeFileSync(path.join(app, `db.sandbox.${k}.json`), J(v));
  return app;
};
async function run(sec, title, app, vars, body) {
  const name = (x) => `[${sec}] ${title}: ${x}`, BASE = `http://127.0.0.1:${++port}`, file = path.join(app, 'db.json');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP|SEED|SETTINGS_KEY|EMERGENCY/i.test(k)));
  const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(app, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0', ...vars } });
  let out = '', seen = ''; for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => { out += d; });
  const cookies = {};
  const call = async (method, url, b, who = 'adm1', more = {}) => {
    const form = b instanceof FormData, r = await fetch(BASE + url, { method, headers: { cookie: cookies[who] || '', ...(form ? {} : { 'content-type': 'application/json' }), 'x-user': who, ...more }, body: form ? b : b && J(b) }), buf = Buffer.from(await r.arrayBuffer()), t = buf.toString(); if (!/octet/.test(r.headers.get('content-type') || '')) seen += t;
    let json; try { json = JSON.parse(t); } catch { json = {}; } return { status: r.status, json, t, buf, r };
  };
  const login = async (username, password, environment = 'live') => { const r = await call('POST', '/api/v1/login', { username, password, environment }, 'nobody'); if (r.status === 200) cookies[username] = (r.r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; '); return r; };
  try {
    for (let i = 0; i < 200 && !/Running exclusively/.test(out) && srv.exitCode === null; i++) await new Promise((k) => setTimeout(k, 100));
    check(name('the server starts'), /Running exclusively/.test(out) && srv.exitCode === null);
    await login('adm1', PASS);
    const box = (k) => read(path.join(app, `db.sandbox.${k}.json`));
    await body({ ok: (x, v) => check(name(x), v), call, login, log: () => out, live: () => read(file), set: () => read(file).settings[0], raw: () => fs.readFileSync(file, 'utf8'), box, seen: () => seen });
    check(name('no log line and no reply holds a key or the emergency password'), ![KEY, OLD, SPARE].some((p) => (out + seen).includes(p)));
    check(name('no log line holds a secret or a stored value'), !/Plain-|ENC:/.test(out));
  } catch (e) { check(name('ran to its end (' + String(e.message).slice(0, 80) + ')'), false); }
  finally { srv.kill('SIGKILL'); await new Promise((k) => (srv.exitCode !== null || srv.signalCode ? k() : srv.once('exit', k))); }
}
const sec = (x) => !only || only === x;
const files = (app) => ['db.json', 'db.sandbox.adm1.json', 'db.sandbox.fin1.json', 'db.sandbox.fin1.login_snapshot.json'].map((f) => fs.readFileSync(path.join(app, f), 'utf8')).join('\n');

if (sec('A')) {
  const app = place(base([rec('live')]), { adm1: base([rec('box')]), fin1: base([rec('two')]), 'fin1.login_snapshot': base([rec('snap')]) });
  await run('A', 'first start with the new key', app, { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, async (t) => {
    t.ok('the ten live secrets are under the new key', under(t.set(), 'live')); t.ok('those of two sandboxes too', under(t.box('adm1').settings[0], 'box') && under(t.box('fin1').settings[0], 'two'));
    t.ok('and of a sign-in snapshot', under(t.box('fin1.login_snapshot').settings[0], 'snap')); t.ok('the copy .local.bak too', under(read(path.join(app, 'db.json.local.bak')).settings[0], 'live'));
    t.ok('other data stays', t.live().customers[0].name === 'Made-up customer' && t.set().companyName === 'Made-up' && t.live().users.length === 2);
    const g = (await t.call('GET', '/api/v1/settings')).json[0]; t.ok('Settings answers and shows the mail password as set', g.emailConfig.hasPassword === true && g.claudeConfig.keyHint.endsWith('iKey'.slice(-4)));
    const p = await t.call('PUT', '/api/v1/settings/s', { ...g, companyName: 'Other' }); t.ok('a save without a typed secret keeps them', p.status === 200 && under(t.set(), 'live') && t.set().companyName === 'Other');
    const q = await t.call('PUT', '/api/v1/settings/s', { ...g, emailConfig: { ...DEST, password: 'Typed-Plain-9' } }); t.ok('a typed password is stored under the new key', q.status === 200 && openNew(t.set().emailConfig.password) === 'Typed-Plain-9');
  });
  const before = files(app);
  await run('A', 'second start', app, { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, async (t) => { t.ok('no stored secret changes', PATHS.every((p) => files(app).includes(at(JSON.parse(before.split('\n{')[0]).settings[0], p)))); t.ok('nothing is said', !/\[Start\]/.test(t.log())); });
  // stopped in the middle: one store renewed, the others not
  const half = place(base([rec('live')]), { adm1: read(path.join(app, 'db.sandbox.adm1.json')) }), kept = J(read(path.join(half, 'db.sandbox.adm1.json')).settings);
  await run('A', 'after a start that stopped half-way', half, { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, async (t) => { t.ok('the rest is renewed, the renewed one stays', under(t.set(), 'live') && J(t.box('adm1').settings) === kept); });
  await run('A', 'nothing stored yet', place(null), { SETTINGS_KEY: KEY }, async (t) => { t.ok('no complaint', !/\[Start\]/.test(t.log())); });
}
if (sec('B')) {
  const first = rec('live'), app = place(base([first]));
  await run('B', 'no key at all', app, { SETTINGS_KEY_OLD: OLD }, async (t) => {
    t.ok('the start says that SETTINGS_KEY is missing, once', (t.log().match(/SETTINGS_KEY is not usable \(missing\)/g) || []).length === 1); t.ok('nothing is encrypted again', same(t.set(), first));
    const g = (await t.call('GET', '/api/v1/settings')).json[0];
    const a = await t.call('PUT', '/api/v1/settings/s', { ...g, companyName: 'Other' }); t.ok('another setting can be saved, the secrets stay byte for byte', a.status === 200 && t.set().companyName === 'Other' && same(t.set(), first));
    const before = t.raw();
    for (const [what, b] of [['mail password', { emailConfig: { ...DEST, password: 'Typed-Plain-9' } }], ['Claude key', { claudeConfig: { ...g.claudeConfig, apiKey: 'Typed-Plain-9' } }], ['Gemini key', { geminiConfig: { apiKey: 'Typed-Plain-9' } }], ['Turso token', { tursoAuthToken: 'Typed-Plain-9' }]]) {
      const r = await t.call('PUT', '/api/v1/settings/s', { ...g, companyName: 'Third', ...b });
      t.ok(`a new ${what} is refused with 503 in both languages and nothing is saved`, r.status === 503 && r.json.code === 'SETTINGS_KEY_MISSING' && /SETTINGS_KEY/.test(r.json.error) && /مرفوض/.test(r.json.errorAr) && t.raw() === before);
    }
    const d = await t.call('POST', '/api/v1/integrations/dropbox/disconnect', {}); t.ok('Dropbox can be disconnected', d.status === 200 && !t.set().dropboxConfig.refreshToken && t.set().emailConfig.password === first.emailConfig.password);
    const e = await t.call('POST', '/api/v1/integrations/google-drive/disconnect', {}); t.ok('Google Drive too', e.status === 200 && !t.set().googleDriveConfig.refreshToken && t.set().googleDriveConfig.clientSecret === first.googleDriveConfig.clientSecret);
  });
  await run('B', 'no key, first record created', place(base([])), {}, async (t) => { const r = await t.call('POST', '/api/v1/settings', { id: 's', dbSchemaVersion: VERSION, claudeConfig: { apiKey: 'Typed-Plain-9' } }); t.ok('a secret is refused with 503', r.status === 503 && r.json.code === 'SETTINGS_KEY_MISSING' && t.live().settings.length === 0);
    const token = (/tursoAuthToken:\s*(['"`])(.*?)\1/.exec(fs.readFileSync(path.join(src, 'constants.tsx'), 'utf8')) || [])[2] || 'none'; // the default that the browser sends; never printed
    const q = await t.call('POST', '/api/v1/settings', { id: 's', dbSchemaVersion: VERSION, tursoAuthToken: token }); t.ok('the first record of a new browser is taken, its default token is not stored', q.status === 201 && t.live().settings.length === 1 && !t.raw().includes(token) && !t.set().tursoAuthToken); });
  await run('B', 'no key, record of an older version with plain secrets', place(base([rec('live', (x) => x, { dbSchemaVersion: 8 })])), {}, async (t) => { t.ok('the data is read and brought to the new version', t.set().dbSchemaVersion === VERSION && t.live().customers.length === 1 && at(t.set(), ['emailConfig', 'password']) === plain(['emailConfig', 'password'], 'live')); });
  await run('B', 'no key, token of Turso from the environment', place(base([rec('live', (x) => x === plain(['tursoAuthToken'], 'live') ? '' : oldEnc(x))])), { SETTINGS_KEY_OLD: OLD, TURSO_AUTH_TOKEN: 'Env-Token-7' }, async (t) => { const d = await t.call('POST', '/api/v1/integrations/dropbox/disconnect', {}); t.ok('a save is not refused for it and does not store it', d.status === 200 && !t.raw().includes('Env-Token-7')); });
  for (const [why, vars] of [['short', { SETTINGS_KEY: 'too-short' }], ['former', { SETTINGS_KEY: OLD, SETTINGS_KEY_OLD: OLD }]]) { const f = rec('live'); await run('B', `key ${why}`, place(base([f])), vars, async (t) => { t.ok('said at the start, nothing encrypted', t.log().includes(`not usable (${why})`) && same(t.set(), f)); }); }
}
if (sec('C')) {
  const V = { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD };
  const app = place(base([rec('live')]), { adm1: base([rec('box')]) });
  let archive;
  await run('C', 'restore of old backups', app, V, async (t) => {
    const b = { ...base([rec('old')]), _sandboxes: { adm1: base([rec('oldbox')]) } };
    const r = await t.call('POST', '/api/v1/restore', b); t.ok('a JSON backup is taken and every secret is under the new key', r.status === 200 && under(t.set(), 'old') && under(t.box('adm1').settings[0], 'oldbox'));
    const p = await t.call('POST', '/api/v1/restore', base([rec('plain', (x) => x)])); t.ok('plain secrets of a backup are encrypted', p.status === 200 && under(t.set(), 'plain'));
    const few = rec('few'); delete few.dropboxConfig; delete few.tursoAuthToken; delete few.emailConfig;
    const q = await t.call('POST', '/api/v1/restore', base([few])); t.ok('secrets kept from the running record stay encrypted', q.status === 200 && !/Plain-/.test(t.raw()) && openNew(t.set().dropboxConfig.refreshToken) === plain(['dropboxConfig', 'refreshToken'], 'plain') && openNew(t.set().emailConfig.password) === plain(['emailConfig', 'password'], 'plain'));
    const f = await t.call('GET', '/api/v1/full-backup?password=made-up-zip'); archive = f.buf; t.ok('a full backup is made', f.status === 200 && archive.length > 100);
  });
  const send = (buf) => { const f = new FormData(); f.append('password', 'made-up-zip'); f.append('archive', new Blob([buf]), 'a.nxarchive'); return f; };
  // an archive of the older version: made by hand with the old format
  const { createRequire } = await import('node:module'), Zip = createRequire(path.join(src, 'server.js'))('adm-zip');
  const pack = (db, boxes) => { const z = new Zip(); z.addFile('db.json', Buffer.from(J(db))); for (const [k, v] of Object.entries(boxes)) z.addFile(`db.sandbox.${k}.json`, Buffer.from(J(v)));
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync('made-up-zip', salt, 100000, 32, 'sha256'), iv); return Buffer.concat([salt, iv, c.update(z.toBuffer()), c.final(), c.getAuthTag()]); };
  await run('C', 'full archives', app, V, async (t) => {
    const r = await t.call('POST', '/api/v1/full-restore', send(pack(base([rec('zip')]), { adm1: base([rec('zipbox')]) }))); t.ok('an old archive is taken and every secret is under the new key', r.status === 200 && under(t.set(), 'zip') && under(t.box('adm1').settings[0], 'zipbox'));
    const q = await t.call('POST', '/api/v1/full-restore', send(archive)); t.ok('an archive of this version too', q.status === 200 && openNew(t.set().geminiConfig.apiKey) === plain(['geminiConfig', 'apiKey'], 'few'));
  });
  await run('C', 'back to the sign-in state', app, V, async (t) => {
    t.ok('sign-in to the own sandbox', (await t.login('adm1', PASS, 'self')).status === 200);
    fs.writeFileSync(path.join(app, 'db.sandbox.adm1.login_snapshot.json'), J(base([rec('snap')])));
    const r = await t.call('POST', '/api/v1/sandbox/revert-login', {}, 'adm1', { 'x-sandbox-owner': 'adm1' }); t.ok('an old snapshot comes back under the new key', r.status === 200 && under(t.box('adm1').settings[0], 'snap'));
  });
  const kept = rec('old');
  await run('C', 'restores without a key', place(base([rec('live')])), { SETTINGS_KEY_OLD: OLD, TURSO_AUTH_TOKEN: 'Env-Token-7' }, async (t) => {
    const r = await t.call('POST', '/api/v1/restore', base([kept])); t.ok('the encrypted secrets of a backup are taken as they are', r.status === 200 && same(t.set(), kept));
    const few = rec('few'); delete few.dropboxConfig; delete few.tursoAuthToken; const q = await t.call('POST', '/api/v1/restore', base([few])); t.ok('kept secrets of the running record stay byte for byte', q.status === 200 && t.set().dropboxConfig.refreshToken === kept.dropboxConfig.refreshToken && t.set().tursoAuthToken === kept.tursoAuthToken);
    const before = t.raw(), p = await t.call('POST', '/api/v1/restore', base([rec('plain', (x) => x)])); t.ok('plain secrets of a backup are refused with 503, nothing changes', p.status === 503 && p.json.code === 'SETTINGS_KEY_MISSING' && t.raw() === before);
    const z = await t.call('POST', '/api/v1/full-restore', send(pack(base([rec('plain', (x) => x)]), {}))); t.ok('the same for a full archive', z.status === 503 && t.raw() === before);
    const y = rec('zip'), w = await t.call('POST', '/api/v1/full-restore', send(pack(base([y]), {}))); t.ok('an archive with encrypted secrets is taken as it is', w.status === 200 && same(t.set(), y));
  });
}
if (sec('D')) {
  const closed = async (title, vars, tries, line) => run('D', title, place(base([rec('live')])), { SETTINGS_KEY_OLD: OLD, ...vars }, async (t) => {
    for (const p of tries) t.ok('the emergency sign-in is closed', (await t.login('factory', p)).status === 401);
    t.ok(line ? 'the start says why' : 'the start says nothing about it', line ? t.log().includes(`EMERGENCY_LOGIN_PASSWORD is ${line}`) : !/EMERGENCY_LOGIN/.test(t.log())); });
  await closed('not set', { SETTINGS_KEY: KEY }, [OLD, KEY, '', 'undefined']);
  await closed('short', { SETTINGS_KEY: KEY, EMERGENCY_LOGIN_PASSWORD: 'short-pass' }, ['short-pass', OLD], 'short');
  await closed('the same as a key', { SETTINGS_KEY: KEY, EMERGENCY_LOGIN_PASSWORD: KEY }, [KEY], 'reused');
  await closed('the same as the former key', { SETTINGS_KEY: KEY, EMERGENCY_LOGIN_PASSWORD: OLD, }, [], 'reused');
  await run('D', 'set', place(base([rec('live')])), { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD, EMERGENCY_LOGIN_PASSWORD: SPARE }, async (t) => {
    const r = await t.login('factory', SPARE); t.ok('it opens the live app as admin', r.status === 200 && r.json.username === 'factory' && r.json.roles.includes('admin'));
    t.ok('not a sandbox', (await t.login('factory', SPARE, 'self')).status === 403); t.ok('another password or user: refused', (await t.login('factory', SPARE + ' ')).status === 401 && (await t.login('fin1', SPARE)).status === 401 && (await t.login('factory', OLD)).status === 401);
    t.ok('a normal sign-in works', (await t.login('fin1', PASS)).status === 200);
  });
}
if (sec('E')) {
  const first = rec('live'), app = place(base([first]));
  await run('E', 'new key set, former key forgotten', app, { SETTINGS_KEY: KEY }, async (t) => {
    t.ok('the start names the fields and SETTINGS_KEY_OLD', /live: cannot open [^\n]*emailConfig\.password[^\n]*SETTINGS_KEY_OLD/.test(t.log())); t.ok('the stored values stay byte for byte', same(t.set(), first));
    const g = (await t.call('GET', '/api/v1/settings')).json[0], p = await t.call('PUT', '/api/v1/settings/s', { ...g, companyName: 'Other' }); t.ok('also after a save', p.status === 200 && same(t.set(), first)); t.ok('the reply holds no stored value of the mail password', !p.t.includes(first.emailConfig.password));
    const c = await t.call('POST', '/api/v1/ai/claude', { payload: { messages: [{ role: 'user', content: 'x' }] } }); t.ok('a Claude call says that no key is set', c.status >= 400 && c.status < 500);
    const d = await t.call('GET', '/api/v1/integrations/dropbox/status'); t.ok('Dropbox counts as not connected', d.json.configured === false && d.json.connected === false);
  });
  await run('E', 'former key given at a later start', app, { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD_2: OLD }, async (t) => { t.ok('everything opens and is under the new key', under(t.set(), 'live')); });
  const text = '{"settings": [', bad = place(text); fs.writeFileSync(path.join(bad, 'db.json.local.bak'), J(base([rec('older')])));
  await run('E', 'live file damaged, an older copy beside it', bad, { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, async (t) => { t.ok('the failure is said with the name only', /\[Start\] live: the store could not be read or written/.test(t.log())); });
}
if (sec('F')) { // a made-up Turso server (the wire format of @libsql/client over http) on a real SQLite database
  const db = new DatabaseSync(':memory:'), val = (v) => v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) }; const stored = new Map(); let up = false;
  const arg = (a) => a.type === 'null' ? null : a.type === 'integer' ? Number(a.value) : a.type === 'float' ? a.value : a.value;
  const exec = (st) => { const p = db.prepare(st.sql ?? stored.get(st.sql_id)), a = (st.args || []).map(arg), cols = p.columns(); if (cols.length) { const rows = p.all(...a); return { cols: cols.map((c) => ({ name: c.name, decltype: null })), rows: rows.map((r) => cols.map((c) => val(r[c.name]))), affected_row_count: 0, last_insert_rowid: null }; } const r = p.run(...a); return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid) }; };
  const cond = (c, res, err) => !c ? true : c.type === 'ok' ? !!res[c.step] : c.type === 'error' ? !!err[c.step] : c.type === 'not' ? !cond(c.cond, res, err) : c.type === 'and' ? c.conds.every((x) => cond(x, res, err)) : c.type === 'or' ? c.conds.some((x) => cond(x, res, err)) : c.type === 'is_autocommit' ? !db.isTransaction : false;
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    if (!up) { res.statusCode = 500; return res.end('down'); } if (req.method === 'GET') return res.end('ok');
    const results = JSON.parse(b).requests.map((q) => { try {
      if (q.type === 'execute') return { type: 'ok', response: { type: 'execute', result: exec(q.stmt) } };
      if (q.type === 'batch') { const r = [], e = []; q.batch.steps.forEach((s, i) => { r[i] = null; e[i] = null; if (cond(s.condition, r, e)) try { r[i] = exec(s.stmt); } catch (x) { e[i] = { message: x.message }; } }); return { type: 'ok', response: { type: 'batch', result: { step_results: r, step_errors: e } } }; }
      if (q.type === 'store_sql') stored.set(q.sql_id, q.sql);
      return { type: 'ok', response: { type: q.type } }; } catch (x) { return { type: 'error', error: { message: x.message } }; } });
    res.setHeader('content-type', 'application/json'); res.end(J({ baton: null, base_url: null, results })); }); });
  await new Promise((k) => server.listen(5600, '127.0.0.1', k));
  db.exec('CREATE TABLE nexus_state (id TEXT PRIMARY KEY, json_data TEXT, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
  db.prepare('INSERT INTO nexus_state (id, json_data) VALUES (?, ?)').run('live', J(base([rec('cloud')]))); db.prepare('INSERT INTO nexus_state (id, json_data) VALUES (?, ?)').run('sandbox.adm1', J(base([rec('cloudbox')])));
  const row = (id) => JSON.parse(db.prepare('SELECT json_data FROM nexus_state WHERE id = ?').get(id).json_data).settings[0];
  await run('F', 'cloud store down at the start', place(base([rec('live')])), { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD, TURSO_ENABLED: '1', TURSO_DATABASE_URL: 'http://127.0.0.1:5600', TURSO_AUTH_TOKEN: 'Env-Token-7', TURSO_HYDRATE_RETRY_SEC: '5' }, async (t) => {
    t.ok('read-only: the live renewal is said to have failed, the stored values stay', /READ-ONLY/.test(t.log()) && /\[Start\] live: the store could not/.test(t.log()) && String(t.set().emailConfig.password).startsWith('ENC:') && !under(t.set(), 'live'));
    up = true; let ok = false; for (let i = 0; i < 100 && !ok; i++) { await new Promise((k) => setTimeout(k, 200)); ok = under(row('live'), 'cloud') && under(row('sandbox.adm1'), 'cloudbox'); }
    t.ok('when it answers, the live data and the sandboxes are renewed here and in the cloud', ok && under(t.set(), 'cloud') && under(t.box('adm1').settings[0], 'cloudbox'));
  });
  server.close(); server.closeAllConnections();
}
if (sec('G')) {
  const all = ['server.js', 'server_backup.js', 'server_test.js'].map((f) => [f, fs.readFileSync(path.join(src, f), 'utf8')]);
  for (const [f, s] of all) { check(`[G] ${f}: no fixed password or key text`, !/FACTORY_PASS|CIPHER_KEY|password === ['"`](?!string)[^'"`]/.test(s)); check(`[G] ${f}: no fixed text goes into a key`, !/createHash\('sha256'\)\.update\(['"`]/.test(s)); }
  const y = fs.readFileSync(path.join(src, 'render.yaml'), 'utf8'); for (const v of ['SETTINGS_KEY', 'SETTINGS_KEY_OLD', 'EMERGENCY_LOGIN_PASSWORD']) check(`[G] render.yaml names ${v} without a value`, new RegExp(`- key: ${v}\\n\\s+sync: false`).test(y));
}
fs.rmSync(top, { recursive: true, force: true });
console.log(`${pass} of ${total} checks passed`); process.exit(pass === total ? 0 : 1);
