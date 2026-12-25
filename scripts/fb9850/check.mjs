// FB9850-FB9857. node check.mjs <app tree> <data dir>: real server, sign-in on, made-up data.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path';
const [app, data] = process.argv.slice(2).map(p => path.resolve(p));
const PW = crypto.randomBytes(9).toString('hex'), DB = path.join(data, 'db.json');
const part = (id, m) => ({ id, componentNumber: 'CMP-' + id, description: 'Made up pump ' + id, quantity: 2, unit: 'pcs', source: 'PROCUREMENT', status: 'AWARDED', unitCost: 50, taxPercent: 14, supplierId: 's1', supplierName: 'Sup One', awardId: 'w1', rfpId: 'r1', ...m });
const stub = JSON.parse(fs.readFileSync(path.join(app, 'db.stub.json'), 'utf8'));
stub.users = [{ id: 'u1', username: 'tadmin', name: 'T Admin', roles: ['admin'], password: crypto.createHash('sha256').update(PW).digest('hex') }];
stub.suppliers = [{ id: 's1', name: 'Sup One' }, { id: 's2', name: 'Sup Two' }];
stub.customers = [{ id: 'c1', name: 'Cust One' }];
stub.orders = [{ id: 'o1', internalOrderNumber: 'O-1', customerName: 'Cust One', customerReferenceNumber: 'R-1', orderDate: '2030-01-01', status: 'WAITING_SUPPLIERS', technicalReviewFinishedAt: '2030-01-02T10:00:00.000Z', logs: [], payments: [],
  items: [{ id: 'l1', description: 'Made up line', quantity: 1, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'MANUFACTURING', logs: [], components: [part('p1'), part('p2')] }] }];
fs.writeFileSync(DB, JSON.stringify(stub));
const srv = spawn('node', ['server.js'], { cwd: app, env: { ...process.env, DB_PATH: DB, UPLOADS_PATH: path.join(data, 'up'), PORT: '4555' }, stdio: ['ignore', fs.openSync(path.join(data, 'server.log'), 'w'), 'inherit'] });
const U = 'http://127.0.0.1:4555/api/v1'; let cookie = '', ok = 0, all = 0;
const call = async (m, u, body) => { const r = await fetch(U + u, { method: m, headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: body && JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, r }; };
const stored = (i) => JSON.parse(fs.readFileSync(DB, 'utf8')).orders[0].items[0].components[i];
const fig = (i = 0) => { const c = stored(i); return `${c.status}/${c.unitCost}/${c.taxPercent}/${c.supplierId}`; };
const check = (name, got, want) => { all++; if (got === want) ok++; console.log(got === want ? 'ok  ' : 'BAD ', name, got, got === want ? '' : '(want ' + want + ')'); };
const read = async () => (await call('GET', '/orders/o1')).j;
const put = async (mut) => { const o = await read(); mut(o.items[0].components, o); const r = await call('PUT', '/orders/o1', o); return r.s + (r.s === 200 ? '' : ' ' + String(r.j.error).slice(0, 90)); };
const act = async (action, payload) => { const r = await call('POST', '/orders/o1/dispatch-action', { action, payload }); return r.s + (r.s === 200 ? '' : ' ' + String(r.j.error).slice(0, 110)); };
try {
  for (let i = 0; i < 100; i++) { try { await fetch(U + '/auth/environments?username=x'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  check('FB9850 write without a session refused', String((await call('PUT', '/orders/o1', {})).s), '401');
  check('FB9850 wrong password refused', String((await call('POST', '/login', { username: 'tadmin', password: 'no' })).s), '401');
  const l = await call('POST', '/login', { username: 'tadmin', password: PW }); cookie = l.r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  check('FB9850 sign in', String(l.s), '200');
  check('FB9850 start', fig(), 'AWARDED/50/14/s1');
  check('FB9851 plain save with another cost and tax', await put(c => { c[0].unitCost = 80; c[0].taxPercent = 5; }), '200');
  check(' stored', fig(), 'AWARDED/50/14/s1');
  check('FB9852 plain save of an old RFP_SENT copy', await put(c => { Object.assign(c[0], { status: 'RFP_SENT', unitCost: 0, taxPercent: 0 }); delete c[0].supplierId; }), '200');
  check(' stored', fig(), 'AWARDED/50/14/s1');
  check('FB9853 update-component changes cost and tax', await act('update-component', { itemId: 'l1', compId: 'p1', updates: { unitCost: 60, taxPercent: 10 } }), '200');
  check(' stored', fig(), 'AWARDED/60/10/s1');
  check('FB9854 other part untouched', fig(1), 'AWARDED/50/14/s1');
  check('FB9855 new award', await act('award-tender-batch', { components: [{ id: 'p1', unitCost: 70, taxPercent: 14 }], supplierId: 's2' }), '200');
  check(' stored', fig(), 'AWARDED/70/14/s2');
  check('FB9856 plain save of a quantity change', await put(c => { c[1].quantity = 3; }), '200');
  check(' stored', fig(1) + '/q' + stored(1).quantity, 'AWARDED/50/14/s1/q3');
  check('FB9857 plain save back to PENDING_OFFER takes the sent cost', await put(c => { Object.assign(c[1], { status: 'PENDING_OFFER', unitCost: 0 }); }), '200');
  check(' stored', fig(1), 'PENDING_OFFER/0/14/s1');
} finally { srv.kill('SIGTERM'); }
console.log(`${ok} of ${all} steps passed`);
process.exit(ok === all ? 0 : 1);
