// FB13140-FB13144 (t159). node check.mjs <app tree with its npm packages> [port] [section, as "A:"]: presses Roll back to Logged on both screens (their own code)
// against the app's own server.js; private server, made-up data.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5480), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PW = crypto.randomBytes(12).toString('hex'), J = JSON.stringify, T = '2026-01-02T00:00:00.000Z';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const orders = [], cases = [];
const part = (m = {}) => ({ description: 'thing 1', quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', statusUpdatedAt: T, ...m });
const add = (name, type, parts, check, more = {}) => {
  if (only && !name.startsWith(only)) return;
  const id = 'o' + orders.length;
  orders.push({ id, internalOrderNumber: 'INT-' + id, customerName: 'Customer One', customerReferenceNumber: 'REF-' + id, orderDate: '2026-01-01', dataEntryTimestamp: T, technicalReviewStartedAt: T, technicalReviewFinishedAt: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [], logs: [],
    items: [{ id: id + '_1', orderNumber: '1', description: 'thing 1', quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, logs: [], isAccepted: true, components: parts.map((p, i) => p && ({ id: `${id}_p${i}`, componentNumber: `C-${id}-${i}`, ...p })) }], ...more });
  cases.push({ id, name, check });
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), file = path.join(dir, 'db.json');
const stored = (id) => JSON.parse(fs.readFileSync(file, 'utf8')).orders.find(o => o.id === id);
const owed = (o) => Math.round(computePayables({ orders: [o], suppliers: [{ id: 's1', name: 'Alpha' }] }).byOrder.reduce((t, x) => t + x.committed, 0) * 100) / 100;
let cookie;
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: J(body) }); return { status: r.status, text: await r.text() }; };
const action = (o, name, payload) => call('POST', `/api/v1/orders/${o.id}/dispatch-action`, { action: name, payload });
const is = (what, got, want) => { if (J(got) !== J(want)) throw new Error(`${what}: ${J(got)?.slice(0, 200)} instead of ${J(want)}`); };
// The real roll-back handlers of the two screens, taken out of the .tsx files and run with made-up screen state.
import { createRequire } from 'node:module';
const esbuild = createRequire(path.join(app, 'package.json'))('esbuild');
const screen = async (name) => {
  const src = fs.readFileSync(path.join(app, 'components', name + '.tsx'), 'utf8'), shared = {};
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/(shared\/[^']+)'/g)) {
    const mod = await import(pathToFileURL(path.join(app, m[2].replace(/\.js$/, '') + '.js')));
    for (const w of m[1].split(',').map(s => s.trim()).filter(Boolean)) { const [a, b] = w.split(/\s+as\s+/); shared[b || a] = mod[a]; }
  }
  const fn = (n) => {
    const at = src.indexOf(`\n  const ${n} = `); if (at < 0) throw new Error('no ' + n);
    return esbuild.transformSync('var ' + src.slice(at + 9, src.indexOf('\n  };', at) + 5), { loader: 'tsx', format: 'esm' }).code;
  };
  return { shared, fn };
};
const P = await screen('ProcurementModule'), R = await screen('TechnicalReviewModule');
const objList = (v) => (Array.isArray(v) ? v : []).filter(c => c && typeof c === 'object');
const service = (log) => ({
  dispatchAction: async (id, a, p) => { log.push([a, p.compId]); const r = await call('POST', `/api/v1/orders/${id}/dispatch-action`, { action: a, payload: p }); if (r.status !== 200) throw new Error(r.text); },
  cancelComponentPo(id, itemId, compId, reason, isExtension, poNumber) { return this.dispatchAction(id, 'cancel-component-po', { itemId, compId, reason, isExtension, poNumber }); },
  rollbackOrderToLogged(id, reason, isBlanket) { return this.dispatchAction(id, 'rollback-to-logged', { reason, isBlanket }); } });
const run = (scr, names, call1, state) => {
  const scope = new Proxy(state, { has: (t, k) => typeof k === 'string', get: (t, k) => k in t ? t[k] : k in scr.shared ? scr.shared[k] : k in globalThis ? globalThis[k] : k === Symbol.unscopables ? undefined : () => {}, set: (t, k, v) => { t[k] = v; return true; } });
  return new Function('S', `with (S) { ${names.map(scr.fn).join('\n')}\n return ${call1}; }`)(scope);
};
// Presses Roll back on a screen and accepts every default. Result: what the dialog listed, what was sent, what was shown as an error.
const press = async (which, o) => {
  const log = [], alerts = [], list = stored_all(), base = { allOrders: list, orders: list, currentUser: { roles: ['admin', 'management', 'order_management'] }, suppliers: [{ id: 's1', name: 'Alpha' }], alert: (t) => alerts.push(t), t: (k) => k, objList,
    dataService: service(log), rollbackDefaultIsBlanket: () => false, console };
  let found = null, choice = {};
  if (which === 'procurement') {
    let go = null;
    run(P, ['handleInitiateRollback'], 'handleInitiateRollback(order)', { ...base, order: o, setPendingResolutions: (v) => { found = v; }, setResolutionChoices: (v) => { choice = v; }, setPendingRollbackOrder: () => {}, setActiveAction: (v) => { go = v; }, setRollbackIsBlanket: () => {} });
    if (!alerts.length) await run(P, ['handleExecuteAction'], 'handleExecuteAction()', { ...base, activeAction: { type: 'ORDER_ROLLBACK', order: o }, resetReason: 'test', pendingRollbackOrder: found && o, pendingResolutions: found, resolutionChoices: choice, rollbackIsBlanket: false, fetchData: async () => {} });
  } else {
    run(R, ['handleInitiateRollback'], 'handleInitiateRollback()', { ...base, selectedOrder: o, setOrderedComponents: (v) => { found = v; }, setComponentResolutions: (v) => { choice = v; }, setRollbackReason: () => {} });
    if (found) await run(R, ['handleConfirmResolutions'], 'handleConfirmResolutions()', { ...base, selectedOrder: o, orderedComponents: found, componentResolutions: choice });
    if (!alerts.length) await run(R, ['handleRollback'], 'handleRollback()', { ...base, selectedOrder: o, rollbackReason: 'test' });
  }
  return { found: found || [], log, alerts };
};
const stored_all = () => JSON.parse(fs.readFileSync(file, 'utf8')).orders;
const judge = (which, want, listed) => async (o) => {
  const before = owed(o), r = await press(which, o), n = stored(o.id), status = n.status;
  if (process.env.SHOW) console.log(o.id, which, o.status, 'owed', before, '->', owed(n), status, J(r.found.map(f => [f.compId, f.status, f.canStock])), J(r.log), r.alerts.map(a => a.slice(0, 230)));
  is('listed', r.found.map(f => f.compId.split('_').pop()), listed);
  is('end', status === 'LOGGED' ? 'logged' : 'refused', want);
  if (want === 'logged') is('owed after', owed(n), 0); else { is('owed after', owed(n), before); if (!r.alerts.length) throw new Error('refused without a word'); is('parts after a refusal', n.items[0].components.map(c => c?.status || ''), o.items[0].components.map(c => c?.status || '')); }
};
const RUN = { status: 'RUNNING_OUTSOURCING_CONTRACT', isOutsourcingRequest: true };
// section, name, line type, parts, end, listed in Procurement, listed in Technical Review
const SETS = [
  ['A', 'running, owed', 'OUTSOURCING', [part(RUN)], 'logged', ['p0'], ['p0']],
  ['A', 'no status, outsourcing', 'OUTSOURCING', [part()], 'logged', ['p0'], ['p0']],
  ['A', 'no status, trading', 'TRADING', [part()], 'logged', ['p0'], ['p0']],
  ['A', 'no status, manufacturing', 'MANUFACTURING', [part({ status: null })], 'logged', ['p0'], ['p0']],
  ['A', 'running with a number', 'OUTSOURCING', [part({ ...RUN, poNumber: 'PO-9' })], 'logged', ['p0'], ['p0']],
  ['A', 'two running', 'OUTSOURCING', [part(RUN), part({ ...RUN, description: 'b' })], 'logged', ['p0', 'p1'], ['p0', 'p1']],
  ['B', 'awarded and running', 'OUTSOURCING', [part({ status: 'AWARDED', description: 'b' }), part(RUN)], 'logged', ['p1', 'p0'], ['p1', 'p0']],
  ['B', 'new, running, null', 'OUTSOURCING', [part({ status: 'NEW', description: 'b', supplierId: undefined, supplierName: undefined }), part(RUN), null], 'logged', ['p1'], ['p1']],
  ['E', 'awarded only', 'TRADING', [part({ status: 'AWARDED' })], 'logged', ['p0'], ['p0']],
  ['D', 'running, no supplier', 'OUTSOURCING', [part({ ...RUN, supplierId: undefined, supplierName: undefined })], 'logged', [], []],
  ['D', 'running, cost 0', 'OUTSOURCING', [part({ ...RUN, unitCost: 0 })], 'logged', [], []],
  ['D', 'new with supplier', 'TRADING', [part({ status: 'NEW' })], 'logged', [], []],
  ['C', 'awarded, running, running 1 delivered', 'OUTSOURCING', [part({ status: 'AWARDED', description: 'b' }), part(RUN), part({ ...RUN, receivedQty: 1 })], 'refused', ['p2', 'p1', 'p0'], ['p2', 'p1', 'p0']],
  ['E', 'consumed with a number', 'OUTSOURCING', [part({ ...RUN, source: 'CONSUMED', poNumber: 'PO-8' })], 'logged', ['p0'], ['p0']],
  ['E', 'ordered', 'TRADING', [part({ status: 'ORDERED', poNumber: 'PO-7' })], 'logged', ['p0'], ['p0']],
  ['D', 'no parts', 'TRADING', [], 'logged', [], []],
];
for (const [s, n, type, parts, end, a, b] of SETS) for (const status of ['WAITING_SUPPLIERS', 'TECHNICAL_REVIEW']) {
  const cp = () => parts.map(c => c && { ...c });
  add(`${s}: Procurement, ${status}, ${n}`, type, cp(), judge('procurement', end, a), { status });
  add(`${s}: Technical Review, ${status}, ${n}`, type, cp(), judge('review', end, b), { status });
}
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [], suppliers: [{ id: 's1', name: 'Alpha' }], customers: [{ id: 'c1', name: 'Customer One' }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PW).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = ''; srv.stdout.on('data', d => out += d); srv.stderr.on('data', d => out += d);
try {
  for (let i = 0; i < 600 && !cookie && srv.exitCode === null; i++) { await new Promise(r => setTimeout(r, 200)); try { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PW, environment: 'live' }) }); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); } catch {} }
  if (!cookie) throw new Error(out.slice(-1500));
  let bad = 0;
  for (const c of cases) try { await c.check(stored(c.id)); } catch (e) { bad++; console.log('WRONG', c.name, '|', e.message); }
  console.log(`${cases.length - bad} of ${cases.length} cases passed`); console.log(bad || !cases.length ? 'FAILED' : 'ALL OK');
  process.exitCode = bad || !cases.length ? 1 : 0;
} finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
