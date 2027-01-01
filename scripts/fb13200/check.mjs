// FB13200-FB13204 (t159). node check.mjs <app tree with its npm packages> [port] [section, as "A:"]: the line type buttons of Technical Review (their own code) against
// the app's own server.js: the question before the switch, and the message after a refusal; private server, made-up data.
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
const setType = (o, type) => action(o, 'set-production-type', { itemId: o.items[0].id, type });
const is = (what, got, want) => { if (J(got) !== J(want)) throw new Error(`${what}: ${J(got)?.slice(0, 200)} instead of ${J(want)}`); };
// The question of the real button (handler taken out of components/TechnicalReviewModule.tsx) against what the server then does.
import { createRequire } from 'node:module';
const esbuild = createRequire(path.join(app, 'package.json'))('esbuild');
const tsx = fs.readFileSync(path.join(app, 'components/TechnicalReviewModule.tsx'), 'utf8');
const until = (at, open, close) => { let d = 0, i = at; for (; i < tsx.length; i++) { if (tsx[i] === open) d++; else if (tsx[i] === close && --d === 0) return tsx.slice(at, i + 1); } throw new Error('no end'); };
const js = (code) => esbuild.transformSync('export default (' + code + ')', { loader: 'tsx', format: 'esm' }).code.replace(/^[\s\S]*?var stdin_default = /, '').replace(/;?\s*export \{[\s\S]*$/, '');
const handlerOf = (type) => {
  for (let at = -1; (at = tsx.indexOf('onClick={', at + 1)) >= 0;) { const code = until(at + 8, '{', '}').slice(1, -1); if (/setProductionType\(|switchLine\(/.test(code) && code.includes(`'${type}'`)) return js(code); }
  throw new Error('no button for ' + type);
};
const sAt = tsx.indexOf('const typeSwitchScreen = {'), screen = sAt < 0 ? '{}' : js(until(tsx.indexOf('{', sAt), '{', '}'));
const load = async (f) => (fs.existsSync(path.join(app, 'shared', f)) ? import(pathToFileURL(path.join(app, 'shared', f))) : {});
const { switchQuestion } = await load('switchQuestion.js'), { switchLine } = await load('switchLine.js');
// presses the button against the running server: what was asked, sent, answered, shown and told
const press = async (o, type, yes) => {
  const got = { asked: null, sent: 0, answer: null, shown: 0, told: [], lost: null }, orders = JSON.parse(fs.readFileSync(file, 'utf8')).orders;
  // as services/dataService.ts dispatchAction does it
  const setProductionType = async (id, itemId, t) => { got.sent++; const r = got.answer = await call('POST', `/api/v1/orders/${id}/dispatch-action`, { action: 'set-production-type', payload: { itemId, type: t } }); if (r.status !== 200) throw new Error(JSON.parse(r.text).error); return JSON.parse(r.text); };
  const confirm = (t) => { got.asked = t; return yes; }, alert = (t) => { got.told.push(t); }, lost = (e) => { got.lost = e.message; };
  process.on('unhandledRejection', lost);
  const names = { selectedOrder: orders.find(x => x.id === o.id), selectedItem: orders.find(x => x.id === o.id).items[0], orders, confirm, alert, window: { confirm, alert }, dataService: { setProductionType }, updateOrderInState: () => { got.shown++; }, switchQuestion, switchLine };
  new Function(...Object.keys(names), 'const typeSwitchScreen = ' + screen + '; return ' + handlerOf(type))(...Object.values(names))();
  for (let i = 0; i < 400 && got.sent && !(got.shown || got.told.length || got.lost); i++) await new Promise(r => setTimeout(r, 25));
  await new Promise(r => setTimeout(r, 25)); process.off('unhandledRejection', lost);
  return got;
};
const judge = (type, want, quiet) => async (o) => {
  const before = J(stored(o.id));
  const no = quiet ? null : await press(o, type, false); if (no) { is('after no', [no.sent, no.shown, no.told], [0, 0, []]); is('stored after no', J(stored(o.id)) === before, true); }
  const g = await press(o, type, true), n = stored(o.id), ids = o.items[0].components.map(c => c?.id), left = n.items[0].components.map(c => c?.id);
  const did = g.answer.status !== 200 ? 'refused' : J(left) === J(ids) ? 'kept' : 'removed';
  if (process.env.SHOW) console.log(o.id, type, did, '|', g.asked, '|', g.told[0]?.slice(0, 90), '| lost', g.lost?.slice(0, 40));
  is('server', did, want); is('sent', g.sent, 1);
  if (did === 'refused') { is('type stays', n.items[0].productionType, o.items[0].productionType); is('parts stay', left, ids); is('told', g.told, [JSON.parse(g.answer.text).error]); is('shown', g.shown, 0); }
  else { is('told', g.told, []); is('shown', g.shown, 1); }
  is('error lost', g.lost, null);
  if (quiet) return is('question', g.asked, null);
  const q = g.asked || '';
  if (/will remove/.test(q) !== (did === 'removed') || /\bkeeps\b/.test(q) !== (did === 'kept') || /refused/.test(q) !== (did === 'refused')) throw new Error(`${did}, but asked: ${g.asked}`);
};
const free = { status: 'NEW', supplierId: undefined, supplierName: undefined };
const SETS = [
  ['no status', [part()], 'kept'], ['null', [part({ status: null })], 'kept'], ['blank', [part({ status: '' })], 'kept'], ['1 delivered', [part({ receivedQty: 1 })], 'kept'],
  ['two owed', [part(), part({ description: 'b' })], 'kept'], ['owed and free', [part(), part(free)], 'kept'], ['free and owed', [part(free), part()], 'kept'],
  ['owed and new with supplier', [part(), part({ status: 'NEW' })], 'kept'], ['null entry beside', [part(), null], 'kept'],
  ['free', [part(free)], 'removed'], ['new with supplier', [part({ status: 'NEW' })], 'removed'], ['cost 0', [part({ unitCost: 0 })], 'removed'], ['no supplier', [part({ supplierId: undefined, supplierName: undefined })], 'kept'],
  ['ordered', [part({ status: 'ORDERED', poNumber: 'PO-1' })], 'refused'], ['ordered beside', [part(), part({ status: 'ORDERED', poNumber: 'PO-2' })], 'refused'], ['ordered beside a free one', [part(free), part({ status: 'ORDERED', poNumber: 'PO-3' })], 'refused'], ['odd status', [part({ status: 'new' })], 'refused'],
  ['ordered, cost 0', [part({ status: 'ORDERED', poNumber: 'PO-4', unitCost: 0 })], 'refused'], ['ordered, no number', [part({ status: 'ORDERED' })], 'refused'], ['received', [part({ status: 'RECEIVED', poNumber: 'PO-5', receivedQty: 2 })], 'refused'], ['used up', [part({ source: 'CONSUMED', status: 'CONSUMED', poNumber: 'PO-6', receivedQty: 2 })], 'refused'],
  ['offer asked', [part({ status: 'RFP_SENT' })], 'removed'], ['offer chosen', [part({ status: 'AWARDED' })], 'removed'], ['cancelled', [part({ status: 'CANCELLED', poNumber: 'PO-7' })], 'removed'],
];
const SECTION = { refused: 'A', kept: 'C', removed: 'D' };
for (const [n, p, w] of SETS) {
  const m = w === 'kept' ? 'refused' : w;
  add(`${SECTION[w]}: outsourcing, ${n}`, 'TRADING', p.map(c => c && { ...c }), judge('OUTSOURCING', w));
  add(`${m === 'refused' ? 'B' : SECTION[m]}: manufacturing, ${n}`, 'TRADING', p.map(c => c && { ...c }), judge('MANUFACTURING', m));
}
const PO = () => part({ status: 'ORDERED', poNumber: 'PO-8' });
add('E: blanket order', 'TRADING', [PO()], judge('OUTSOURCING', 'kept', true), { blanketOrder: true });
add('E: manufacturing to outsourcing', 'MANUFACTURING', [PO()], judge('OUTSOURCING', 'kept', true));
add('E: manufacturing back to trading, ordered', 'MANUFACTURING', [PO()], judge('TRADING', 'refused', true));
add('E: manufacturing back to trading, owed', 'MANUFACTURING', [part()], judge('TRADING', 'refused', true));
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
