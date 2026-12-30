// node live.mjs <tree> [section]: FB12460-FB12465 (t205, security). Made-up data and passwords; the mail server is a made-up one on loopback (run.sh
// points the default mail host to it). No value of a password is ever printed: a failure names the check only.
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
const app = path.resolve(process.argv[2]), only = process.argv[3] || '', J = JSON.stringify, PASS = 'made-up-pass';
const VAR = 'Made-Up-Variable-11', SAVED = 'Made-Up-Saved-22', TYPED = 'Made-Up-Typed-33';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12460-'));
let pass = 0, total = 0;
const check = (name, ok) => { total++; if (ok) pass++; else console.log('FAIL ' + name); };

// the made-up mail server: notes each login, takes the passwords in `good`
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', path.join(top, 'k'), '-out', path.join(top, 'c')], { stdio: 'ignore' });
const logins = [], good = [VAR, SAVED, TYPED];
const mail = tls.createServer({ key: fs.readFileSync(path.join(top, 'k')), cert: fs.readFileSync(path.join(top, 'c')) }, (s) => {
  let buf = '', data = false; s.on('error', () => {}); s.write('220 made-up ESMTP\r\n');
  s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) {
    const l = buf.slice(0, i); buf = buf.slice(i + 2);
    if (data) { if (l === '.') { data = false; s.write('250 ok\r\n'); } continue; }
    if (/^EHLO/i.test(l)) s.write('250-made-up\r\n250 AUTH PLAIN\r\n');
    else if (/^AUTH PLAIN/i.test(l)) { const p = Buffer.from(l.slice(11), 'base64').toString().split('\0')[2]; logins.push(p); s.write(good.includes(p) ? '235 ok\r\n' : '535 no\r\n'); }
    else if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else s.write('250 ok\r\n');
  } });
});
await new Promise((k) => mail.listen(465, '127.0.0.1', k));

let port = 5520;
const DEST = { smtpServer: 'mail.quickstor.net', smtpPort: 465, username: 'erpalerts@quickstor.net', senderName: 'Made-up', senderEmail: 'a@example.invalid', useSsl: true };
const rec = (more) => ({ id: 's', dbSchemaVersion: VERSION, enableNewOrderAlerts: false, storageBackend: 'local-storage', useTurso: false, companyName: 'Made-up', ...more });
async function run(sec, title, { settings, variable }, body) {
  if (only && only !== sec) return;
  const name = (n) => `[${sec}] ${title}: ${n}`, dir = fs.mkdtempSync(path.join(top, 'd-')), file = path.join(dir, 'db.json'), BASE = `http://127.0.0.1:${++port}`;
  fs.writeFileSync(file, J({ settings, modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], inventory: [], procurement: [], suppliers: [], customers: [], orders: [],
    users: ['adm1:admin', 'fin1:finance'].map((x, i) => ({ id: 'u' + i, username: x.split(':')[0], name: 'U', roles: [x.split(':')[1]], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true })) }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP|SEED/i.test(k)));
  env.SETTINGS_KEY = 'made-up-settings-key-0001'; // t206: a typed password is stored only with a key
  if (variable !== undefined) env.SMTP_PASSWORD = variable;
  const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
  let out = '', seen = ''; for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => { out += d; });
  const cookies = {};
  const call = async (method, url, b, who = 'adm1') => {
    const r = await fetch(BASE + url, { method, headers: { cookie: cookies[who] || '', 'content-type': 'application/json', 'x-user': who }, body: b && J(b) }), t = await r.text(); seen += t;
    let json; try { json = JSON.parse(t); } catch { json = {}; } return { status: r.status, json, t };
  };
  try {
    for (let i = 0; i < 200 && !/Running exclusively/.test(out) && srv.exitCode === null; i++) await new Promise((k) => setTimeout(k, 200));
    check(name('the server starts'), /Running exclusively/.test(out) && srv.exitCode === null);
    for (const u of ['adm1', 'fin1']) { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: u, password: PASS, environment: 'live' }) }); cookies[u] = (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; '); }
    const t = { ok: (n, v) => check(name(n), v), call, log: () => out, file: () => fs.readFileSync(file, 'utf8'), db: () => JSON.parse(fs.readFileSync(file, 'utf8')),
      get: async (who) => { const r = await call('GET', '/api/v1/settings', undefined, who); return Array.isArray(r.json) ? r.json[0] : r.json; },
      send: async (b = {}) => { const n = logins.length, r = await call('POST', '/api/v1/relay/dispatch', { To: 'x@example.invalid', ...b }); return { ...r, used: logins.slice(n) }; } };
    await body(t);
    check(name('no reply and no log line holds a password'), ![VAR, SAVED, TYPED].some((p) => (out + seen).includes(p)));
    check(name('the variable is not in the stored data'), !fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).some((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes(VAR)));
  } catch (e) { check(name('ran to its end (' + String(e.message).slice(0, 80) + ')'), false); }
  finally { srv.kill('SIGKILL'); await new Promise((k) => (srv.exitCode !== null || srv.signalCode ? k() : srv.once('exit', k))); }
}
const WARN = /no mail password is set/g, warns = (t) => (t.log().match(WARN) || []).length;

await run('A', 'no saved record, no variable', { settings: [] }, async (t) => {
  t.ok('the start says once that no mail password is set', warns(t) === 1);
  const g = await t.get(); t.ok('Settings shows no password as set', g.emailConfig.hasPassword === false && !g.emailConfig.password);
  t.ok('a finance user gets no mail details', (await t.get('fin1')).emailConfig.smtpServer === '');
  const s = await t.send(); t.ok('the test mail is refused and says that no password is set', s.status === 500 && /no mail password is set/.test(s.json.error || '')); t.ok('nothing logged in', !s.used.some(Boolean));
  const w = await t.send({ Password: 'Made-Up-Wrong-44' }); t.ok('a wrong typed password: refused with the old text only', w.status === 500 && /wrong login/.test(w.json.error || '') && !/no mail password/.test(w.json.error));
});
for (const [title, settings] of [['damaged settings (a text)', 'abc'], ['settings null', null], ['record without mail part', [rec()]], ['mail part null', [rec({ emailConfig: null })]]]) await run('B', title, { settings }, async (t) => { t.ok('the app answers', (await t.call('GET', '/api/v1/orders')).status === 200); });
await run('C', 'variable set, no saved password', { settings: [rec()], variable: `  ${VAR} ` }, async (t) => {
  t.ok('the start says nothing', warns(t) === 0);
  const s = await t.send(); t.ok('the mail goes out with the variable', s.status === 200 && s.used[0] === VAR);
  const cur = await t.get();
  const p = await t.call('PUT', `/api/v1/settings/${cur.id}`, { ...cur, companyName: 'Other', emailConfig: { ...DEST, senderName: 'New name', password: '' } });
  t.ok('a save with a blank password is taken', p.status === 200 && t.db().settings[0].emailConfig.senderName === 'New name'); t.ok('the record holds no password', !t.db().settings[0].emailConfig.password);
  t.ok('the mail still goes out', (await t.send()).used[0] === VAR);
  const m = await t.call('PUT', `/api/v1/settings/${cur.id}`, { ...cur, emailConfig: { ...DEST, smtpServer: 'other.example.invalid', password: '' } });
  t.ok('another mail server needs the password typed', m.status === 400 && m.json.code === 'RELAY_PASSWORD_RETYPE');
  const o = await t.send({ Host: 'other.example.invalid' }); t.ok('a test mail to another server never gets the variable', o.status === 400 && !o.used.length);
  const f = await t.call('PUT', `/api/v1/settings/${cur.id}`, { ...cur, emailConfig: { ...DEST, smtpPort: 466, password: '' } }, 'fin1'); t.ok('a finance user cannot change it', f.status === 403);
  const y = await t.call('PUT', `/api/v1/settings/${cur.id}`, { ...cur, emailConfig: { ...DEST, password: TYPED } }); t.ok('a typed password is stored, not in plain', y.status === 200 && !!t.db().settings[0].emailConfig.password && !t.file().includes(TYPED));
  t.ok('and is used instead of the variable', (await t.send()).used[0] === TYPED);
});
await run('C', 'variable set, first record created', { settings: [], variable: VAR }, async (t) => {
  const p = await t.call('POST', '/api/v1/settings', rec({ emailConfig: { ...DEST, password: '' } })); t.ok('the create is taken', p.status < 300); t.ok('no password stored', !t.db().settings[0]?.emailConfig?.password);
});
await run('D', 'saved password and variable', { settings: [rec({ emailConfig: { ...DEST, password: SAVED } })], variable: VAR }, async (t) => {
  t.ok('the start says nothing', warns(t) === 0); t.ok('the saved one is used', (await t.send()).used[0] === SAVED);
  const cur = await t.get(), p = await t.call('PUT', `/api/v1/settings/${cur.id}`, { ...cur, emailConfig: { ...DEST, senderName: 'New', password: '' } }); t.ok('a blank save keeps it', p.status === 200 && (await t.send()).used[0] === SAVED);
});
await run('D', 'other mail server without a password, variable set', { settings: [rec({ emailConfig: { ...DEST, smtpServer: 'other.example.invalid', password: '' } })], variable: VAR }, async (t) => {
  t.ok('the start says that no mail password is set', warns(t) === 1); const s = await t.send(); t.ok('the variable is not sent there', s.status === 500 && !s.used.some(Boolean));
});
for (const settings of [[], [rec()]]) await run('E', `restore of a backup without settings, ${settings.length} record(s) here`, { settings, variable: VAR }, async (t) => {
  const d = t.db(), r = await t.call('POST', '/api/v1/restore', { ...d, settings: [] }); t.ok('restored', r.status === 200 && t.db().settings.length === 1);
  t.ok('no password in the record', !t.db().settings[0]?.emailConfig?.password); t.ok('the mail goes out with the variable', (await t.send()).used[0] === VAR);
});
if (!only || only === 'F') {
  const blank = (s) => { const i = s.indexOf("smtpServer: 'mail.quickstor.net'"); return i > 0 && /password: ''/.test(s.slice(i, i + 400)) && !/password: ['"`][^'"`]/.test(s.slice(i, i + 400)); };
  for (const f of ['server.js', 'server_backup.js', 'server_test.js']) check(`[F] ${f}: the default mail settings hold no password`, blank(fs.readFileSync(path.join(app, f), 'utf8')));
  check('[F] the old archive in the repo: the same', !/smtp[^]{0,400}?password: ?['"`][^'"`]/i.test(fs.readFileSync(path.join(app, 'nexus-erp-- (8).zip'), 'latin1')));
}
mail.close(); fs.rmSync(top, { recursive: true, force: true });
console.log(`${pass} of ${total} checks passed`); process.exit(pass === total ? 0 : 1);
