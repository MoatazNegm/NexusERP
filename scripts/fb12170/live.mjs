// node live.mjs <tree> <port> [section]: FB12170-FB12176 (t172, money). Made-up older data: parts with no status that owe a supplier, sent back in another order.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3]), only = process.argv[4] || '', BASE = `http://127.0.0.1:${port}`, PASS = 'made-up-pass', J = JSON.stringify, r2 = (v) => Math.round(v * 100) / 100;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]);
const TYPES = ['MANUFACTURING', 'OUTSOURCING'], STATUSES = ['TECHNICAL_REVIEW', 'LOGGED'], ROUTES = ['order save', 'line edit'];
// a part owed to supplier A (or B): price x 1 + 14%; `tag` is never sent, it says which part is meant
const P = (tag, price, m) => ({ tag, description: 'bolt', quantity: 1, unit: 'pcs', unitCost: price, taxPercent: 14, source: 'PROCUREMENT', noRfpNeeded: true, sup: 'A', ...m });
const SETS = {
  'no ids': [P('x', 50), P('y', 0)], 'one shared id': [P('x', 50, { id: 's' }), P('y', 0, { id: 's' })], 'status null': [P('x', 50, { status: null }), P('y', 0, { status: null })],
  'other names': [P('x', 50, { description: 'nut' }), P('y', 0, { description: 'pin' })], 'empty id': [P('x', 50, { id: '' }), P('y', 0, { id: '' })],
};
const THREE = { 'no ids': [P('x', 50), P('z', 30, { sup: 'B' }), P('y', 0)], 'one shared id': [P('x', 50, { id: 's' }), P('z', 30, { sup: 'B', id: 's' }), P('y', 0, { id: 's' })] };
const ORDERS3 = ['xzy', 'xyz', 'zxy', 'zyx', 'yxz', 'yzx'];
const cases = [], add = (sec, name, lines, send, want, o) => { if (!only || only === sec) cases.push({ sec, name, lines, send, want, type: 'MANUFACTURING', status: 'TECHNICAL_REVIEW', route: 'order save', ...o }); };
const pick = (s, change = {}) => (ls) => [s.split('').map((t) => ({ ...ls.flat().find((p) => p.tag === t), ...change[t] })), ...ls.slice(1)];
for (const [k, set] of Object.entries(SETS)) for (const type of TYPES) for (const status of STATUSES) for (const route of ROUTES) add('A', `${k}, ${type}, ${status}, ${route}`, [set], pick('yx'), { A: 57, B: 0, none: 'x' }, { type, status, route });
for (const [k, set] of Object.entries(THREE)) for (const s of ORDERS3) for (const route of ROUTES) add('B', `${k}, sent as ${s}, ${route}`, [set], pick(s), { A: 57, B: 34.2, none: 'xz' }, { route });
for (const k of ['no ids', 'one shared id']) for (const route of ROUTES) {
  const id = k === 'no ids' ? {} : { id: 's' }, [x, y] = SETS[k], n = P('n', 40, id), one = (name, ls, send, want) => add('C', `${name}, ${k}, ${route}`, ls, send, want, { route });
  one('a new cheaper part put before the owed one', [[x]], () => [[n, x]], { A: 57, B: 0, none: 'x' });
  one('a new part of another supplier put before', [[x]], () => [[{ ...n, sup: 'B' }, x]], { A: 57, B: 0, none: 'x' });
  one('the part that owes nothing gets a price', [[x, y]], pick('yx', { y: { unitCost: 40 } }), { A: 57, B: 0, none: 'x' });
  one('a twin with status NEW stays not owed', [[x, P('t', 50, { ...id, status: 'NEW' })]], pick('tx'), { A: 57, B: 0, none: 'x' });
  one('only parts that owe nothing', [[P('t', 50, { ...id, status: 'NEW' }), y]], pick('yt'), { A: 0, B: 0, none: '' });
}
for (const k of ['no ids', 'one shared id', 'other names']) for (const route of ROUTES) {
  const [x, y] = SETS[k], one = (name, ls, send, want) => add('D', `${name}, ${k}, ${route}`, ls, send, want, { route });
  one('sent as stored', [[x, y]], pick('xy'), { A: 57, B: 0, none: 'x' });
  one('price 50 to 60 and another order', [[x, y]], pick('yx', { x: { unitCost: 60 } }), { A: 68.4, B: 0, none: 'x' });
  one('a part with status NEW left out', [[{ ...y, unitCost: 30, status: 'NEW' }, x]], pick('x'), { A: 57, B: 0, none: 'x' });
  one('a note added to the owed part and another order', [[x, y]], pick('yx', { x: { note: 'soon' } }), { A: 57, B: 0, none: 'x' });
}
{ // two lines: X on line 1, Y on line 2
  const s = SETS['one shared id'], n = SETS['no ids'];
  add('E', 'lines in another order, shared id', [[s[0]], [s[1]]], (ls) => [ls[1], ls[0]], { A: 57, B: 0, none: 'x' }, { swap: true });
  add('E', 'lines in another order, no ids', [[n[0]], [n[1]]], (ls) => [ls[1], ls[0]], { A: 57, B: 0, none: 'x' }, { swap: true });
  add('E', 'both parts turned inside both lines, no ids', [n, [P('z', 30, { sup: 'B' }), P('w', 0)]], (ls) => ls.map((l) => [...l].reverse()), { A: 57, B: 34.2, none: 'xz' });
  add('E', 'both parts turned inside both lines, one id over all', [s, [P('z', 30, { sup: 'B', id: 's' }), P('w', 0, { id: 's' })]], (ls) => ls.map((l) => [...l].reverse()), { A: 57, B: 34.2, none: 'xz' });
  for (const route of ROUTES) add('E', `edit of line 1 leaves line 2 as it is, ${route}`, [n, [P('z', 30, { sup: 'B' })]], (ls) => [[...ls[0]].reverse(), ls[1]], { A: 57, B: 34.2, none: 'xz' }, { route });
}
for (const k of ['no ids', 'one shared id']) for (const route of ROUTES) for (const type of TYPES) add('F', `line type ${type} changed to the other, ${k}, ${route}`, [SETS[k]], pick('yx'), { A: 57, B: 0, none: 'x' }, { route, type, to: TYPES.find((t) => t !== type) });
for (const n of [40]) for (const k of ['no ids', 'one shared id']) for (const route of ROUTES) {
  const many = Array.from({ length: n }, (_, i) => P(`p${i + 10}`, i % 2 ? 0 : 10, { ...(k === 'no ids' ? {} : { id: 's' }), description: `bolt ${i}` }));
  add('G', `${n} parts turned round, ${k}, ${route}`, [many], (ls) => [[...ls[0]].reverse()], { A: r2((n / 2) * 11.4), B: 0, none: many.filter((p) => p.unitCost).map((p) => p.tag).join('') }, { route });
}
const real = (i) => ({ tag, sup, ...p }) => ({ ...p, supplierId: `s${i}${sup}`, supplierName: `Sup${i}${sup}` });
const lineOf = (c, i, k, parts) => ({ id: `O${i}_${k + 1}`, orderNumber: `INT-O${i}-${k + 1}`, description: 'thing ' + k, quantity: 1, unit: 'pcs', pricePerUnit: 50000, taxPercent: 14, productionType: c.type, isAccepted: false, logs: [], components: parts.map(real(i)) });
const orders = cases.map((c, i) => ({ id: `O${i}`, internalOrderNumber: `INT-O${i}`, customerName: 'Customer One', customerReferenceNumber: `REF-${i}`, orderDate: '2026-01-01', dataEntryTimestamp: '2026-01-01T00:00:00.000Z', status: c.status, currency: 'L.E.', conversionRate: 1, payments: [],
  logs: [{ timestamp: '2026-01-02T00:00:00.000Z', message: 'Order acquisition recorded', status: 'LOGGED', user: 'u' }], items: c.lines.map((l, k) => lineOf(c, i, k, l)) }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12170-')), file = path.join(dir, 'db.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, J({ settings: [{ id: 's', dbSchemaVersion: VERSION, minimumMarginPct: 1, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }], modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], supplierPayments: [],
  suppliers: cases.flatMap((_, i) => ['A', 'B'].map((n) => ({ id: `s${i}${n}`, name: `Sup${i}${n}`, priceList: [], logs: [] }))), customers: [{ id: 'c1', name: 'Customer One', logs: [] }],
  users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders }));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP|SEED/i.test(k)));
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { ...env, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
let out = '', cookie; for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => { out = (out + d).slice(-9000); });
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { cookie, 'content-type': 'application/json', 'x-user': 'adm1' }, body: body && J(body) }); const t = await r.text(); let json; try { json = JSON.parse(t); } catch {} return { status: r.status, json, t }; };
let pass = 0;
try {
  for (let i = 0; i < 150 && !cookie && srv.exitCode === null; i++) {
    await new Promise((k) => setTimeout(k, 400));
    try { const r = await fetch(`${BASE}/api/v1/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: 'adm1', password: PASS, environment: 'live' }) }); cookie = (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; '); } catch {}
  }
  if (!cookie) throw new Error('server did not start\n' + out.slice(-800));
  for (const [i, c] of cases.entries()) {
    const O = `O${i}`, bad = [], is = (what, got, want) => { if (got !== want) bad.push(`${what} ${got}, expected ${want}`); }, order = () => read().orders.find((o) => o.id === O);
    const owed = async () => { const ap = (await call('GET', '/api/v1/ap')).json, s = {}; for (const n of ['A', 'B']) { s[n] = r2(ap.bySupplier.find((r) => r.supplierId === `s${i}${n}`)?.committed || 0); is('ledger ' + n, r2((await call('GET', `/api/v1/supplier-ledger/s${i}${n}`)).json.summary.totalCommitted), s[n]); } return s; };
    const sum = (n) => r2(c.lines.flat().filter((p) => p.sup === n && !p.status).reduce((t, p) => t + p.unitCost * p.quantity * 1.14, 0));
    const b = await owed(); for (const n of ['A', 'B']) is('owed before to ' + n, b[n], sum(n));
    const o = order(), sent = c.send(c.lines), was = (k) => o.items[c.swap ? c.lines.indexOf(sent[k]) : k];
    const items = sent.map((parts, k) => ({ ...was(k), productionType: c.to || c.type, components: parts.map(real(i)) }));
    const a = c.route === 'order save' ? await call('PUT', `/api/v1/orders/${O}`, { ...o, items }) : await call('PUT', `/api/v1/orders/${O}/items/${items[0].id}`, items[0]);
    if (a.status !== 200) bad.push(`answer ${a.status} ${String(a.json?.error || a.t).slice(0, 160)}`);
    else {
      const n = await owed(), none = order().items.flatMap((l, k) => l.components.flatMap((p, at) => (p.status ? [] : [sent[k]?.[at]?.tag])));
      is('owed to A', n.A, c.want.A); is('owed to B', n.B, c.want.B); is('parts with no status', none.sort().join(''), c.lines.flat().map((p) => p.tag).filter((t) => c.want.none.includes(t)).sort().join(''));
      const again = await call('PUT', `/api/v1/orders/${O}`, order()); is('answer to saving again', again.status, 200); is('owed after saving again', J(await owed()), J(n));
    }
    if (bad.length) console.log(`FAIL ${c.sec} ${c.name}: ${bad.join('; ')}`); else pass++;
  }
} finally { srv.kill(); if (srv.exitCode === null) await new Promise((k) => srv.once('exit', k)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass} of ${cases.length} cases passed`);
process.exitCode = pass === cases.length ? 0 : 1;
