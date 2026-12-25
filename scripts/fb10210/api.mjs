// FB10210 checks (critical t158: ERP-OUTSOURCING-NEEDS-OFFER: an outsourcing part that needs an offer stayed NEW after the technical review,
// so Procurement never listed it and it could not be bought), identity gate ON. Env: BASE, DBFILE. Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnnn title' or 'FAIL FBnnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE;
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5500made-' + u, environment: 'live' }) });
  cookies[u] = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]).join('; ');
  console.log(`  login ${u} -> ${r.status} cookie=${cookies[u] ? 'yes' : 'no'}`);
  return cookies[u];
}
async function act(u, k, action, payload = {}) {
  const r = await fetch(`${BASE}/api/v1/orders/o${k}/dispatch-action`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: await login(u) }, body: JSON.stringify({ action, payload }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  console.log(`  ${u} o${k} ${action} -> ${r.status} ${t.slice(0, 160).replace(/\s+/g, ' ')}`);
  return { s: r.status, j };
}
const O = (k) => (db().orders || []).find(o => o && o.id === 'o' + k) || {};
const st = (k) => O(k).status;
const P = (k, id) => (O(k).items || []).flatMap(i => i.components || []).find(c => c && c.id === id) || {};
const check = async (id, title, fn) => {
  const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };
  try { await fn(ok); } catch (e) { errs.push('error ' + String(e && e.message || e)); }
  console.log(errs.length ? `FAIL ${id} ${title}: ${errs.slice(0, 5).join(' | ').slice(0, 600)}` : `PASS ${id} ${title}`);
};
const yes = (ok, what, r) => ok(r.s === 200, `${what}: http ${r.s} ${r.j && r.j.error}`);
const is = (ok, what, got, want) => ok(got === want, `${what} ${got}, not ${want}`);
const accept = async (ok, k) => { for (const it of O(k).items) if (!it.isAccepted) yes(ok, k + ' accept', await act('pln1', k, 'toggle-acceptance', { itemId: it.id })); };
const tick = async (ok, k, noRfpNeeded) => yes(ok, k + ' part change', await act('pln1', k, 'update-component', { itemId: 'i' + k + '0', compId: 'p' + k, updates: { noRfpNeeded, ...(noRfpNeeded ? {} : { status: 'PENDING_OFFER' }) } }));
const finish = async (ok, k) => { is(ok, k + ' before the finish:', st(k), 'TECHNICAL_REVIEW'); yes(ok, k + ' finish', await act('pln1', k, 'finalize-study')); };
// listed by Procurement: PENDING_OFFER with a start time; an outsourcing part gets no supplier by the finish
const waits = (ok, k, id) => { const c = P(k, id); is(ok, `${k} part ${id}`, c.status, 'PENDING_OFFER'); ok(c.procurementStartedAt, `${k}: no procurementStartedAt`); ok(!c.supplierId && !c.supplierName, `${k}: a supplier was put on the part`); };
const award = async (ok, k) => yes(ok, k + ' award', await act('proc1', k, 'award-tender-batch', { components: [{ id: 'p' + k, unitCost: 10, taxPercent: 14 }], supplierId: 's1', supplierName: 'Sup Y' }));
const po = async (ok, k) => yes(ok, k + ' PO', await act('proc1', k, 'issue-po-batch', { components: ['p' + k], poNumber: 'PO-' + k }));

await check('FB10210', 'a mixed order, no-RFP un-ticked: after the finish the outsourcing part waits for an offer and the order waits for the factory', async ok => {
  await accept(ok, 'm1'); await tick(ok, 'm1', false); await finish(ok, 'm1'); waits(ok, 'm1', 'pm1'); is(ok, 'm1 order', st('m1'), 'WAITING_FACTORY'); is(ok, 'm1 stock part', P('m1', 'sm1').status, 'RESERVED'); });
await check('FB10211', 'that part can be bought on the WAITING_FACTORY order: awarded, PO issued, received; then production starts', async ok => {
  await accept(ok, 'm2'); await tick(ok, 'm2', false); await finish(ok, 'm2'); waits(ok, 'm2', 'pm2'); await award(ok, 'm2'); await po(ok, 'm2');
  yes(ok, 'receipt', await act('inv1', 'm2', 'receive-component', { itemId: 'im20', compId: 'pm2', qty: 2 })); const c = P('m2', 'pm2'); is(ok, 'received', Number(c.receivedQty) || 0, 2); ok(!['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(c.status), 'part ' + c.status);
  is(ok, 'm2 order after the receipt', st('m2'), 'WAITING_FACTORY'); yes(ok, 'start', await act('fac1', 'm2', 'start-production')); is(ok, 'm2 order', st('m2'), 'MANUFACTURING'); });
await check('FB10212', 'an order with only an outsourcing line, un-ticked: it runs as a contract, the part waits for an offer and can be awarded and ordered', async ok => {
  await accept(ok, 'q1'); await tick(ok, 'q1', false); await finish(ok, 'q1'); waits(ok, 'q1', 'pq1'); is(ok, 'q1 order', st('q1'), 'RUNNING_OUTSOURCING_CONTRACT');
  await award(ok, 'q1'); await po(ok, 'q1'); is(ok, 'q1 order after the PO', st('q1'), 'RUNNING_OUTSOURCING_CONTRACT'); });
await check('FB10213', 'no-RFP left ticked, or un-ticked and ticked again: the contract runs as before, nothing goes to Procurement', async ok => {
  await accept(ok, 'q2'); await finish(ok, 'q2'); await accept(ok, 'q3'); await tick(ok, 'q3', false); await tick(ok, 'q3', true); await finish(ok, 'q3');
  for (const k of ['q2', 'q3']) { const c = P(k, 'p' + k); is(ok, k + ' part', c.status, 'RUNNING_OUTSOURCING_CONTRACT'); is(ok, k + ' noRfpNeeded', c.noRfpNeeded, true); ok(!c.procurementStartedAt, k + ': procurementStartedAt set'); is(ok, k + ' order', st(k), 'RUNNING_OUTSOURCING_CONTRACT'); } });
await check('FB10214', 'a stored empty no-RFP mark counts as un-ticked; an older procurement start time is kept', async ok => {
  await accept(ok, 'm3'); await finish(ok, 'm3'); waits(ok, 'm3', 'pm3'); is(ok, 'm3 order', st('m3'), 'WAITING_FACTORY');
  await accept(ok, 'q4'); await finish(ok, 'q4'); waits(ok, 'q4', 'pq4'); is(ok, 'q4 start', P('q4', 'pq4').procurementStartedAt, '2026-12-01T00:00:00.000Z'); });
await check('FB10215', 'only NEW parts to be bought move: RFP sent, cancelled and stock parts stay; a contract part on a factory line moves too', async ok => {
  await accept(ok, 'q5'); await finish(ok, 'q5'); waits(ok, 'q5', 'pq5'); waits(ok, 'q5', 'pf5');
  is(ok, 'RFP part', P('q5', 'rq5').status, 'RFP_SENT'); is(ok, 'cancelled part', P('q5', 'cq5').status, 'CANCELLED'); is(ok, 'stock part', P('q5', 'sq5').status, 'RESERVED'); ok(!P('q5', 'sq5').procurementStartedAt, 'stock part got a procurement start'); });
