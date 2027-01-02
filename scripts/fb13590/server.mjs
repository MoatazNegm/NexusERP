// The app's own server.js on made-up data; no cloud store, no mail. The login is made anew for each run.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const T = '2026-01-02T00:00:00.000Z';
export const part = (id, over = {}) => ({ id, description: 'part ' + id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', ...over });
export const line = (id, over = {}, ...components) => ({ id, description: 'thing ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components, ...over });
export const order = (id, items, over = {}) => ({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [], items, ...over });
export const rec = (n, over = {}) => ({ id: 'cs_' + n, fileName: n + '.csv', uploadedAt: T, fileData: `uploads/cost_sheets/${n}.csv`, workingResourceCount: 3, realCost: 77, invoiceTotal: 88, monthLabel: 'Jan 2026', ...over });
export async function start(app, port, orders, more = {}) {
  app = path.resolve(app); const BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex');
  const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb13590-')), file = path.join(dir, 'db.json');
  fs.mkdirSync(path.join(dir, 'up', 'cost_sheets'), { recursive: true });
  for (const n of ['a', 'b', 'old', 'p', 'ord', 'ordold']) fs.writeFileSync(path.join(dir, 'up', 'cost_sheets', n + '.csv'), 'Name,Cost\nAlpha Beta,77\nTotal,77\n');
  fs.writeFileSync(file, JSON.stringify({ settings: [{ id: 's', dbSchemaVersion: V, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 'Beta' }], customers: [{ id: 'c1', name: 'Customer One' }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management', 'procurement'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders, ...more }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
  const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
  let out = '', cookie; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
  for (let i = 0; i < 600 && !cookie; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'adm1', password: PW, environment: 'live' }) }); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} if (srv.exitCode !== null) break; }
  if (!cookie) { srv.kill(); throw new Error(out.slice(-1500)); }
  const http = async (m, u, b) => { const r = await fetch(BASE + u, { method: m, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
  const db = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  return { http, db, file, dir, out: () => out, o: id => db().orders.find(z => z.id === id), act: (id, action, payload) => http('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }), stop: () => srv.kill() };
}
