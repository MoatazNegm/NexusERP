import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path';
import { cloud, start } from './cloud.mjs'; export { cloud };
export const J = JSON.stringify, PASS = 'made-up-pass', zz = ms => new Promise(k => setTimeout(k, ms));
const root = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'fb12820-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
export const CP = 7100; export const begin = () => start(CP);
const env0 = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|KEY|TOKEN|SMTP|SECRET|VERCEL/i.test(k)));
const T = '2026-01-02T00:00:00.000Z';
export const order = (id) => ({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, status: 'LOGGED', items: [], logs: [], payments: [] });
export const users = [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }];
export const data = (tag, n, st = {}) => ({ settings: [{ id: 'system_settings', dbSchemaVersion: 11, storageBackend: 'local', enableNewOrderAlerts: false, companyName: 'Made-up ' + tag, ...st }], modules: [{ id: 'system_modules' }], userGroups: [{ id: 'g', name: 'G', roles: ['admin'] }], users: J(users) && JSON.parse(J(users)), orders: Array.from({ length: n }, (_, i) => order(tag + i)), customers: [], inventory: [], notifications: [], contracts: [], supplierPayments: [], suppliers: [], procurement: [] });
export const inst = async (name, kind, src, port, { env = {}, live, keep } = {}) => {
  const dir = path.join(root, name); let app = src;
  if (!keep) { fs.mkdirSync(dir, { recursive: true }); if (kind === 'erp') fs.cpSync(src, path.join(dir, 'app'), { recursive: true, verbatimSymlinks: true, filter: f => !/\/(\.git|test-sheets|scripts|test|postman)$/.test(f) }); if (live) fs.writeFileSync(path.join(dir, 'db.json'), J(live)); }
  if (kind === 'erp') app = path.join(dir, 'app');
  const e = { ...env0, PORT: String(port), DB_PATH: path.join(dir, 'db.json'), UPLOADS_PATH: path.join(dir, 'up'), STRICT_REMOTE: '0', TURSO_ENABLED: '1', TURSO_DATABASE_URL: `http://127.0.0.1:${CP}`, TURSO_AUTH_TOKEN: 'x', APP_DIR: src, ...(kind === 'qrp' ? { VERCEL: '1', QRP_SECRET: 'made-up-secret-text' } : {}), ...env };
  const p = spawn(process.execPath, [kind === 'qrp' ? path.join(import.meta.dirname, 'serve.mjs') : 'server.js'], { cwd: app, env: e, stdio: ['ignore', fs.openSync(path.join(dir, 'log'), 'a'), fs.openSync(path.join(dir, 'log'), 'a')] });
  const s = { name, dir, app, port, p, sbDir: kind === 'erp' ? app : dir, cookie: '' };
  s.call = async (method, url, body, h = {}) => { const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { cookie: s.cookie, 'content-type': 'application/json', 'x-user': 'adm1', 'x-sandbox-owner': 'adm1', ...h }, body: body && J(body) }); const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } return { code: r.status, body: b, set: r.headers.get('set-cookie') }; };
  s.login = async (environment = 'self') => { const r = await s.call('POST', '/api/v1/login', { username: 'adm1', password: PASS, environment }); if (r.set) s.cookie = r.set.split(';')[0]; return r.code; };
  s.orders = async (h) => { const r = await s.call('GET', '/api/v1/orders', null, h); return Array.isArray(r.body) ? r.body.map(o => o.id).join(',') || '-' : r.code + ':' + J(r.body).slice(0, 80); };
  s.stop = async () => { if (p.exitCode === null && p.signalCode === null) { p.kill(); await new Promise(k => p.once('exit', k)); } };
  for (let i = 0; i < 150; i++) { if (p.exitCode !== null) break; try { await fetch(`http://127.0.0.1:${port}/api/health`); return s; } catch { await zz(200); } }
  throw new Error(name + ' did not start: ' + fs.readFileSync(path.join(dir, 'log'), 'utf8').slice(-600));
};
