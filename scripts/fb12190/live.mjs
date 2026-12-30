// FB12190-FB12194 (t190): node live.mjs <app tree with its npm packages> [port] [section letter]: a part stored with the status "new" (or another
// of the not-bought words in another letter case) is owed to its supplier (2 x 50 + 14% = 114) and no save or cancel may drop that.
// The app's own server.js, small made-up data, cloud stores and mail off. Every case has its own supplier and order. Exit code 1 when a check fails.
import { spawn } from 'node:child_process'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5492), only = process.argv[4] || '';
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', NONE = '(none)';
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const cases = [], add = (n, c) => cases.push({ n, type: 'MANUFACTURING', was: 114, now: 114, extra: {}, ...c });
const show = (s) => (s === NONE ? 'no status' : `"${s}"`);

for (const type of ['MANUFACTURING', 'TRADING']) for (const way of ['save', 'line edit']) for (const st of ['new', 'New', 'pending_offer', NONE]) {
  for (const to of ['NEW', 'PENDING_OFFER']) add(`A: ${type}, stored ${show(st)}, ${way} sends "${to}"`, { type, way, st, to, refused: true });
}
for (const way of ['save', 'line edit']) for (const [st, to] of [['new', 'New'], ['new', ''], ['rfp_sent', 'RFP_SENT'], ['awarded', 'AWARDED'], ['Cancelled', 'CANCELLED']]) add(`A: stored "${st}", ${way} sends "${to}"`, { way, st, to, ...((way === 'save' && st !== 'Cancelled') || st === 'awarded' ? { same: true } : { refused: true }) });
for (const way of ['save without the part', 'line edit without the part', 'save without the line', 'line delete', 'remove part', 'update part']) for (const st of ['new', NONE]) add(`B: stored ${show(st)}, ${way}`, { way, st, to: 'NEW', refused: true });
for (const type of ['MANUFACTURING', 'TRADING']) for (const way of ['save', 'line edit']) {
  for (const st of ['new', 'pending_offer', NONE]) add(`C: ${type}, stored ${show(st)}, ${way} unchanged`, { type, way, st, to: st });
  for (const to of ['NEW', 'PENDING_OFFER', 'CANCELLED']) add(`C: ${type}, stored "NEW", ${way} sends "${to}": free as before`, { type, way, st: 'NEW', to, was: 0, now: 0 });
}
for (const way of ['save without the part', 'line delete', 'remove part']) add(`C: stored "NEW", ${way}: free as before`, { way, st: 'NEW', was: 0, now: 0 });
for (const way of ['save', 'line edit']) add(`C: stored "ORDERED", ${way} sends "new"`, { way, st: 'ORDERED', to: 'new', refused: true });
for (const [po, extra] of [['with a PO number', { poNumber: 'PO' }], ['without a PO number', {}]]) for (const st of ['new', 'New', 'pending_offer', NONE]) {
  add(`D: stored ${show(st)}, ${po}, both units arrived, order cancelled`, { way: 'cancel order', st, extra: { ...extra, receivedQty: 2 } });
  add(`D: stored ${show(st)}, ${po}, nothing arrived, order cancelled`, { way: 'cancel order', st, extra, now: 0 });
}
add('D: stored "NEW", arrived 2, order cancelled: owes nothing as before', { way: 'cancel order', st: 'NEW', extra: { poNumber: 'PO', receivedQty: 2 }, was: 0, now: 0 });
const kept = { poNumber: 'PO', receivedQty: 2, keptOnOrderCancel: true };
for (const st of ['new', NONE, 'ORDERED']) {
  add(`E: cancelled order, kept part stored ${show(st)}, saved unchanged`, { way: 'save', st, to: st, extra: kept, rejected: true });
  add(`E: cancelled order, kept part stored ${show(st)}, save sends a lower price`, { way: 'save', st, to: st, extra: kept, rejected: true, cost: 10, refused: true });
  add(`E: cancelled order, kept part stored ${show(st)}, save sends "NEW"`, { way: 'save', st, to: 'NEW', extra: kept, rejected: true, refused: true });
}
for (const st of ['new', NONE, 'ORDERED']) {
  add(`E: cancelled order, kept part stored ${show(st)}, order reopened`, { way: 'reopen', st, extra: kept, rejected: true });
  add(`E: stored ${show(st)}, PO of 114 paid, both units arrived, order cancelled: the payment stays on the PO`, { way: 'cancel order', st, extra: { poNumber: 'PO', receivedQty: 2 }, paid: true, wallet: 0 });
}
add('E: cancelled order, kept part stored "NEW", saved unchanged: owes nothing as before', { way: 'save', st: 'NEW', to: 'NEW', extra: kept, rejected: true, was: 0, now: 0 });

const run = cases.filter(c => c.n.startsWith(only)), suppliers = [], orders = [], supplierPayments = [];
run.forEach((c, i) => {
  c.id = `X${i}`;
  const p = { id: `p${c.id}`, componentNumber: `PN-${c.id}`, description: `piece ${c.id}`, quantity: 2, unit: 'pcs', unitCost: 50, taxPercent: 14, supplierId: `s${c.id}`, supplierName: `Sup ${c.id}`, source: 'PROCUREMENT', receivedQty: 0, ...c.extra, statusUpdatedAt: T, ...(c.st === NONE ? {} : { status: c.st }) };
  if (p.poNumber) p.poNumber = `PO-${c.id}`;
  const line = (id, components) => ({ id, orderNumber: `L-${id}`, description: `goods ${id}`, quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: c.type, isAccepted: true, hubReceivedQty: 0, manufacturedQty: 0, logs: [], components });
  if (c.paid) supplierPayments.push({ id: `sp${c.id}`, supplierId: `s${c.id}`, supplierName: `Sup ${c.id}`, amount: 114, date: '2026-02-01', moneyAccount: 'ma_bank', unallocatedAdvance: 0, allocations: [{ componentId: p.id, orderId: `T${c.id}`, orderNumber: `INT-${c.id}`, itemDescription: p.description, amount: 114, poNumber: p.poNumber }] });
  suppliers.push({ id: `s${c.id}`, name: `Sup ${c.id}`, priceList: [], logs: [] });
  orders.push({ id: `T${c.id}`, internalOrderNumber: `INT-${c.id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${c.id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, statusUpdatedAt: T, paymentSlaDays: 30, payments: [],
    status: c.rejected ? 'REJECTED' : 'WAITING_SUPPLIERS', logs: [{ timestamp: T, message: 'one', status: 'LOGGED', user: 'u' }], items: [line(`l${c.id}`, [p]), line(`m${c.id}`, [])] });
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12190-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], ledger: [], supplierPayments,
  moneyAccounts: [{ id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }], suppliers, customers: [{ id: 'c1', name: 'Customer One', logs: [] }], inventory: [], orders,
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], liveAccess: true, password: crypto.createHash('sha256').update(PASS).digest('hex') }] }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie, wrong = 0; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { out = (out + d).slice(-60000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && J(body) }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text only */ } return { code: r.status, text, json }; };
const act = (id, action, payload) => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: { reason: 'made-up', ...payload } });
const round = (x) => Math.round((Number(x) || 0) * 100) / 100;
// the debt twice: in the supplier ledger and in the payables of the stored data
const owed = async (c) => { const l = (await call('GET', `/api/v1/supplier-ledger/s${c.id}`)).json, d = read(), ap = computePayables({ ...d, orders: d.orders.filter(o => o.id === `T${c.id}`) });
  const rows = Array.isArray(ap) ? ap : ap.rows || ap.payables || ap.pos || Object.values(ap).find(Array.isArray) || []; return [round(l?.summary?.totalCommitted), round(rows.reduce((t, r) => t + (Number(r.committed ?? r.totalCommitted ?? r.total ?? r.gross ?? r.amount) || 0), 0))]; };
try {
  for (let i = 0; i < 150 && !cookie; i++) {
    await new Promise(k => setTimeout(k, 200));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); if (r.ok) cookie = (r.headers.get('set-cookie') || '').split(';')[0]; } catch { /* not up yet */ }
  }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  const all = (await call('GET', '/api/v1/orders')).json;
  for (const c of run) {
    const O = `T${c.id}`, itemId = `l${c.id}`, compId = `p${c.id}`, url = `/api/v1/orders/${O}`, o = all.find(x => x.id === O), [l, other] = o.items, problems = [], before = J(read().orders.find(x => x.id === O).items);
    const sent = { ...l.components[0], ...(c.cost ? { unitCost: c.cost } : {}) }; if (c.to === NONE) delete sent.status; else if (c.to !== undefined) sent.status = c.to;
    const was = await owed(c), save = (items) => call('PUT', url, { ...o, items }), edit = (components) => call('PUT', `${url}/items/${itemId}`, { ...l, components });
    const r = await {
      save: () => save([{ ...l, components: [sent] }, other]), 'line edit': () => edit([sent]), 'save without the part': () => save([{ ...l, components: [] }, other]), 'line edit without the part': () => edit([]),
      'save without the line': () => save([other]), 'line delete': () => call('DELETE', `${url}/items/${itemId}`), 'remove part': () => act(O, 'remove-component', { itemId, compId }),
      'update part': () => act(O, 'update-component', { itemId, compId, updates: { status: c.to } }), 'cancel order': () => act(O, 'reject-order'), reopen: () => act(O, 'rollback-to-logged') }[c.way]();
    const now = await owed(c);
    if (c.refused) {
      if (r.code !== 400 || !/[\u0600-\u06FF]/.test(r.json?.errorAr || '')) problems.push(`wanted a refusal in both languages: ${r.code} ${r.text.slice(0, 120)}`);
      if (J(read().orders.find(x => x.id === O).items) !== before) problems.push('the order changed');
    } else if (r.code !== 200) problems.push(`${r.code} ${r.text.slice(0, 200)}`);
    if (c.same && J(read().orders.find(x => x.id === O).items[0].components.map(p => p.status)) !== J([c.st])) problems.push('the stored status changed');
    if (c.paid) { const w = round(read().supplierPayments.filter(p => p.supplierId === `s${c.id}`).reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0)); if (w !== c.wallet) problems.push(`supplier wallet ${w}, wanted ${c.wallet}`); }
    if (was.some(x => x !== c.was) || now.some(x => x !== c.now)) problems.push(`owed (ledger, payables) ${was} -> ${now}, wanted ${c.was} -> ${c.now}`);
    if (problems.length) wrong++;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${c.n}${problems.length ? ': ' + problems.join('; ') : ''}`);
  }
  const bad = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (bad.length) { wrong++; console.log('server errors: ' + bad[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`FB12190-FB12194: ${run.length - wrong} of ${run.length} cases passed`); process.exitCode = wrong ? 1 : 0;
