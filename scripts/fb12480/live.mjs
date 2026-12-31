// t197: node live.mjs <app tree with its npm packages> [port] [out.json] [name filter]: a taken part without an id that leaves its order ends like
// the same part with an id. On the app's own server.js with small made-up data. Every case runs twice, on orders of its own: once with ids, once
// without. A: ways of leaving; B: two equal parts in two steps; C: the client sends the server's list of given ids; D: the part stays; E: an alike part from
// stock stays; F: the delete is refused; G: payment rows; J: production uses the part; H: an old copy of the order is sent again; K: cancel, rollback and delete one after the other; I: the part is edited
// (some edits are refused only with an id; either way nothing owed may change). Exit code 1 when an expectation fails.
import { spawn, spawnSync } from 'node:child_process'; import { pathToFileURL } from 'node:url'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5480), only = process.argv[5] || '', from = process.argv[6], SIZE = 24;
const BASE = `http://127.0.0.1:${port}`, PASS = crypto.randomBytes(12).toString('hex'), J = JSON.stringify, T = '2026-01-02T00:00:00.000Z', copy = (v) => JSON.parse(J(v));
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const { computePayables } = await import(pathToFileURL(path.join(app, 'shared/arap.js')));
const part = (m) => ({ description: 'bolt', componentNumber: 'N-bolt', quantity: 4, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's1', supplierName: 'Alpha', ...m });
const taken = (so, rec, m) => part({ poNumber: 'PO-E', receivedQty: rec, status: rec === 4 ? 'RECEIVED' : 'ORDERED', allocatedFromStockOrderId: so, allocatedFromStockOrderRef: `REF-${so}`, allocatedFromStockCompId: `a-${so}`, allocatedFromStockItemId: `${so}_1`, stockAllocMark: { fromStock: false }, ...m });
const seed = (id, components, more) => ({ id, internalOrderNumber: `INT-${id}`, customerName: 'Customer One', customerReferenceNumber: `REF-${id}`, orderDate: '2026-01-01', dataEntryTimestamp: T, status: 'WAITING_SUPPLIERS', currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: T, message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }, { timestamp: T, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'u' }],
  items: [{ id: `${id}_1`, orderNumber: `INT-${id}-1`, description: 'thing', quantity: 2, unit: 'pcs', pricePerUnit: 5000, taxPercent: 14, productionType: 'MANUFACTURING', isAccepted: true, logs: [], components }], ...more });
// the stock order the part was taken from; n: units taken
const SOURCES = {
  'live': (so, n) => seed(so, [part({ id: `a-${so}`, poNumber: 'PO-E', quantity: 20 - n, originalQuantity: 20, allocatedQty: n, receivedQty: 0 })]),
  'bought again': (so, n) => seed(so, [part({ id: `a-${so}`, poNumber: 'PO-F', unitCost: 50, quantity: 20 - n, originalQuantity: 20, allocatedQty: n, receivedQty: 0 })]),
  'cancelled': (so, n) => seed(so, [part({ id: `a-${so}`, poNumber: 'PO-E', status: 'CANCELLED', keptOnOrderCancel: false, quantity: 20 - n, originalQuantity: 20, allocatedQty: n, receivedQty: 0 })], { status: 'REJECTED' }),
  'cancelled, own PO kept': (so, n) => seed(so, [part({ id: `a-${so}`, poNumber: 'PO-E', status: 'RECEIVED', keptOnOrderCancel: true, quantity: 20 - n, originalQuantity: 20, allocatedQty: n, receivedQty: 20 - n })], { status: 'REJECTED' }),
  'its part gone': (so) => seed(so, []),
  'order gone': () => null,
};
let cookie;
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }), t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = { error: t.slice(0, 200) }; } return { code: r.status, body: b }; };
const save = (o, edit, more) => { const n = copy(o); edit(n.items[0].components, n); return call('PUT', `/api/v1/orders/${o.id}`, { ...n, ...more }); };
const act = (action) => (o) => call('POST', `/api/v1/orders/${o.id}/dispatch-action`, { action, payload: {}, comment: 'made up' });
const WAYS = {
  'order save': (o) => save(o, (l) => { l.splice(0); }),
  'line edit': (o) => call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, { ...o.items[0], components: [], recordRev: o.recordRev }),
  'line delete': (o) => call('DELETE', `/api/v1/orders/${o.id}/items/${o.items[0].id}`),
  'rollback': act('rollback-to-logged'),
  'hard delete': act('hard-delete-order'),
  'cancel': act('reject-order'),
};
const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const cases = [], add = (c) => cases.push({ rec: 4, parts: 1, ...c });
for (const source of Object.keys(SOURCES)) for (const way of Object.keys(WAYS)) for (const rec of [4, 2, 0]) add({ n: `A: ${source}, ${rec} of 4 delivered, ${way}`, source, rec, steps: [WAYS[way]] });
const first = (l) => { l.splice(0, 1); };
for (const source of Object.keys(SOURCES)) for (const rec of [4, 2]) add({ n: `B: ${source}, ${rec} of 4 delivered, two equal parts, one save each`, source, rec, parts: 2, steps: [(o) => save(o, first), (o) => save(o, first)] });
for (const source of Object.keys(SOURCES)) for (const way of ['order save', 'rollback', 'hard delete']) for (const rec of [4, 2]) add({ n: `B: ${source}, ${rec} of 4 delivered, three equal parts at once, ${way}`, source, rec, parts: 3, steps: [WAYS[way]] });
for (const source of ['live', 'cancelled']) add({ n: `B: ${source}, two equal parts, one save then rollback`, source, parts: 2, steps: [(o) => save(o, first), WAYS.rollback] });
for (const [w, more] of Object.entries({ 'left out': { givenPartIds: undefined }, 'an empty list': { givenPartIds: [] }, 'null': { givenPartIds: null }, 'a text': { givenPartIds: 'x' }, 'made-up ids': { givenPartIds: ['new-part', 'x'] } })) for (const source of ['live', 'cancelled']) {
  add({ n: `C: ${source}, two equal parts, list sent as ${w}`, source, parts: 2, steps: [(o) => save(o, first, more), (o) => save(o, first, more)], given: 0 }); // a save leaves no list on the order
  add({ n: `C: ${source}, rollback, then a save with the list sent as ${w}`, source, parts: 2, steps: [WAYS.rollback, (o) => save(o, () => {}, more)], given: 2 });
}
for (const source of ['live', 'cancelled', 'its part gone']) for (const [w, edit] of Object.entries({ 'unchanged': () => {}, 'another part added': (l) => { l.unshift(part({ id: 'new-part', description: 'nut', componentNumber: 'N-nut', status: 'NEW', quantity: 1 })); }, 'the two parts in the other order': (l) => { l.reverse(); } }))
  add({ n: `D: ${source}, order save, ${w}`, source, parts: 2, steps: [(o) => save(o, edit), (o) => save(o, () => {})], stays: true });
for (const source of ['live', 'cancelled']) add({ n: `E: ${source}, an alike part from stock stays`, source, shelf: true, steps: [(o) => save(o, first)] });
add({ n: 'F: order gone, hard delete refused twice', source: 'order gone', steps: [WAYS['hard delete'], WAYS['hard delete']], want: 400 });
for (const source of ['live', 'cancelled']) for (const way of ['order save', 'rollback']) add({ n: `G: ${source}, ${way}, a payment row that names no part`, source, pay: true, steps: [WAYS[way]] });
for (const source of ['live', 'cancelled']) for (const rev of ['sent', 'left out']) add({ n: `H: ${source}, old copy sent again, revision ${rev}`, source, steps: [WAYS['order save'], async (o, was) => call('PUT', `/api/v1/orders/${o.id}`, { ...was, ...(rev === 'sent' ? {} : { recordRev: undefined }) })], sourceOnly: true }); // the part sent again is a new part, not bought: only its order shows it
// K: a cancel of the order and every way out after it, one and three parts; the 20 units of the stock order are owed once: 2280 when all were delivered
const CHAINS = [['cancel', 'rollback'], ['cancel', 'hard delete'], ['cancel', 'rollback', 'hard delete'], ['rollback', 'rollback'], ['rollback', 'hard delete'], ['rollback', 'cancel'], ['order save', 'cancel']];
for (const source of Object.keys(SOURCES)) for (const parts of [1, 3]) for (const rec of [4, 2]) for (const chain of CHAINS)
  add({ n: `K: ${source}, ${parts} part(s), ${rec} of 4 delivered, ${chain.join(' then ')}`, source, parts, rec, steps: chain.map(w => WAYS[w]), ...(source === 'cancelled, own PO kept' && rec === 4 ? { owed: 2280 } : {}) });

const EDITS = { 'renamed': (p) => { p.description = 'bolt M8'; }, 'renamed, link left out': (p) => { p.description = 'bolt M8'; LINK.forEach(f => delete p[f]); }, 'link left out': (p) => { LINK.forEach(f => delete p[f]); },
  'PO number left out': (p) => { delete p.poNumber; }, 'other PO number': (p) => { p.poNumber = 'PO-X'; }, 'other stock part named': (p) => { p.allocatedFromStockCompId = 'nothing'; }, 'note changed': (p) => { p.notes = 'made up'; }, 'quantity 3': (p) => { p.quantity = 3; }, 'source STOCK': (p) => { p.source = 'STOCK'; } };
for (const source of ['live', 'bought again', 'cancelled', 'cancelled, own PO kept']) for (const w of Object.keys(EDITS)) for (const route of ['order save', 'line edit'])
  add({ n: `I: ${source}, ${route}, ${w}`, source, steps: [(o) => (route === 'order save' ? save(o, (l) => { EDITS[w](l[0]); }) : call('PUT', `/api/v1/orders/${o.id}/items/${o.items[0].id}`, (() => { const l = copy(o.items[0]); EDITS[w](l.components[0]); return { ...l, recordRev: o.recordRev }; })()))], same: w !== 'quantity 3' });

const make = (o) => call('POST', `/api/v1/orders/${o.id}/dispatch-action`, { action: 'register-manufacturing', payload: { itemId: o.items[0].id, qty: 1 }, comment: 'made up' });
for (const source of ['live', 'cancelled']) add({ n: `J: ${source}, production started, one of two made`, source, status: 'WAITING_FACTORY', steps: [act('start-production'), make] });

const fit = cases.filter(c => c.n.includes(only));
if (from === undefined) {
  let bad = 0, all = {}; for (let k = 0; k < fit.length; k += SIZE) { const tmp = path.join(os.tmpdir(), `live-${process.pid}.json`), r = spawnSync(process.execPath, [process.argv[1], app, String(port), tmp, only, String(k)], { encoding: 'utf8' });
    const text = r.stdout.trim().split('\n'), end = /(\d+) wrong$/.exec(text.at(-1)); if (!end) throw new Error(r.stdout + r.stderr); bad += Number(end[1]); text.slice(0, -1).forEach(t => console.log(t)); Object.assign(all, JSON.parse(fs.readFileSync(tmp, 'utf8'))); fs.rmSync(tmp); }
  if (process.argv[4]) fs.writeFileSync(process.argv[4], J(all, null, 1)); console.log(`${fit.length} cases, ${bad} wrong`); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0); }
const run = fit.slice(Number(from), Number(from) + SIZE), orders = [], supplierPayments = [], KINDS = ['with', 'without'];
run.forEach((c, i) => KINDS.forEach(kind => { const so = `S${i}${kind}`, id = `W${i}${kind}`, own = (k) => (kind === 'with' ? { id: `e${k}-${id}` } : {});
  const list = Array.from({ length: c.parts }, (_, k) => taken(so, c.rec, own(k)));
  if (c.shelf) list.push(taken(so, 0, { id: `shelf-${id}`, source: 'STOCK', status: 'RESERVED', stockAllocMark: { fromStock: true } }));
  const s = SOURCES[c.source](so, 4 * list.length); if (s) orders.push({ ...s, isStockOrder: true, customerName: 'Internal Stock' });
  orders.push(seed(id, list, c.status ? { status: c.status } : {}));
  if (c.pay) supplierPayments.push({ id: `P-${id}`, supplierId: 's1', amount: 50, date: '2026-01-03', allocations: [{ orderId: id, amount: 50 }] }); }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments,
  suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }], customers: [{ id: 'c1', name: 'Customer One', logs: [] }], users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', wrong = 0; const result = {}; srv.stdout.on('data', d => { out = (out + d).slice(-60000); }); srv.stderr.on('data', d => { out = (out + d).slice(-60000); });
const figures = (l) => (l || []).map(c => `${c.quantity}x${c.unitCost} received ${c.receivedQty ?? '-'} ${c.status} ${c.source}${c.poNumber ? ' ' + c.poNumber : ''}${c.allocatedFromStockOrderId ? ' taken' : ''}${c.allocatedQty !== undefined ? ' gave ' + c.allocatedQty : ''}`).sort().join(' + ') || 'none';
const seen0 = (texts) => texts.map(t => Number(/^owed ([\d.]+)/.exec(t)[1]));
const look = (so, id) => { const d = read(), s = d.orders.find(o => o.id === so), w = d.orders.find(o => o.id === id), pay = d.supplierPayments.filter(p => p.id === `P-${id}`);
  return { w, s, text: `owed ${computePayables({ ...d, orders: [s, w].filter(Boolean) }).total} | stock order: ${s ? `${s.status} ${figures(s.items[0]?.components)}, kept ${figures(s.keptSupplierPos)}` : 'gone'} | order: ${w ? `${w.status} ${figures(w.items[0]?.components)}` : 'gone'}${pay.length ? ` | payment: ${pay.map(p => `${(p.allocations || []).map(a => a.amount).join('+') || 'no row'}, free ${p.unallocatedAdvance ?? 0}`)}` : ''}` }; };
try { for (let i = 0; i < 300 && !cookie; i++) { await new Promise(k => setTimeout(k, 200)); try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map(c => c.split(';')[0]).join('; '); } catch {} if (srv.exitCode !== null) break; }
  if (!cookie) throw new Error('no start\n' + out.slice(-1500));
  for (const c of run) { const i = run.indexOf(c), seen = [], bad = [];
    for (const kind of KINDS) { const so = `S${i}${kind}`, id = `W${i}${kind}`, start = look(so, id), codes = [], after = [];
      for (const step of c.steps) { const o = read().orders.find(x => x.id === id); const a = o ? await step(o, start.w) : { code: 'no order' }; codes.push(a.code); after.push(c.sourceOnly ? look(so, id).text.replace(/ \| order: .*/, '') : look(so, id).text); if (a.code !== 200 && kind === 'without') result[c.n + ' error'] = String(a.body?.error).slice(0, 160); }
      const end = look(so, id), ids = (end.s?.keptSupplierPos || []).map(k => k.id);
      if (new Set(ids).size !== ids.length) bad.push(`kept records share an id (${kind} ids)`);
      if (c.given !== undefined && (end.w.givenPartIds || []).length !== (kind === 'without' ? c.given : 0)) bad.push(`list stored ${J(end.w.givenPartIds)}, wanted ${c.given} ids (${kind} ids)`);
      if (c.owed !== undefined && seen0(after).some(x => x !== c.owed)) bad.push(`owed ${seen0(after)} after the steps, wanted ${c.owed} (${kind} ids)`);
      if (c.stays && ((end.s?.keptSupplierPos || []).length || end.w.givenPartIds !== undefined || end.w.items[0].components.filter(p => p.description === 'bolt').length !== c.parts)) bad.push(`something moved (${kind} ids)`);
      if (c.same && end.text.replace(/ \| order: .*/, '') !== start.text.replace(/ \| order: .*/, '')) bad.push(`owed or stock order changed (${kind} ids): ${start.text} -> ${end.text}`);
      if (c.want && codes.some(x => x !== c.want)) bad.push(`answers ${codes}, wanted ${c.want}`);
      seen.push(`${codes} | ${after.join(' || ')}`); }
    result[c.n] = seen; if (!c.same && seen[0] !== seen[1]) bad.push(`with ids: ${seen[0]}\n      without: ${seen[1]}`);
    if (bad.length) { wrong++; console.log(`WRONG ${c.n}: ${bad.join('; ')}`); } }
  const add1 = await call('POST', '/api/v1/orders', { ...seed('NEW1', [], { internalOrderNumber: undefined, customerReferenceNumber: 'REF-NEW-1' }), id: undefined, givenPartIds: ['new-part'] }), made = read().orders.find(o => o.customerReferenceNumber === 'REF-NEW-1');
  result.create = `${add1.code} ${J(made?.givenPartIds)}`; if (!made || made.givenPartIds !== undefined) { wrong++; console.log(`WRONG a new order: answer ${add1.code} ${String(add1.body?.error).slice(0, 160)}, list stored ${J(made?.givenPartIds)}`); }
  const e = out.split('\n').filter(l => /TypeError|ReferenceError|Uncaught/.test(l)); if (e.length) { wrong++; console.log('server errors: ' + e[0].slice(0, 200)); }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise(k => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
if (process.argv[4]) fs.writeFileSync(process.argv[4], J(result, null, 1)); console.log(`${run.length} cases, ${wrong} wrong`); process.exitCode = wrong ? 1 : 0;
