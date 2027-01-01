// FB5800 checks (critical t99b: ERP-ORDER-HOLD-CHECKS: putting an order on hold got around the order lock and the rollback check),
// identity gate ON. Env: BASE, DBFILE, SECTION (A..F). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5800made-' + u, environment: 'live' }) });
  cookies[u] = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]).join('; ');
  console.log(`  login ${u} -> ${r.status} cookie=${cookies[u] ? 'yes' : 'no'}`);
  return cookies[u];
}
async function call(u, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: await login(u) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  console.log(`  ${u} ${method} ${path} ${(body && body.action) || ''} -> ${r.status} ${t.slice(0, 240).replace(/\s+/g, ' ')}`);
  return { s: r.status, j };
}
const U = (k) => `/api/v1/orders/o${k}`;
const O = (k) => (db().orders || []).find(o => o && o.id === 'o' + k) || {};
const put = (u, k, body) => call(u, 'PUT', U(k), body);
const act = (u, k, action, payload = {}) => call(u, 'POST', U(k) + '/dispatch-action', { action, payload });
const hold = (u, k) => act(u, k, 'toggle-hold', { hold: true, reason: 'made up' }), free = (u, k) => act(u, k, 'toggle-hold', { hold: false });
const open = async (u, k) => (await call(u, 'GET', U(k))).j || {};
const priced = (k, p) => ({ items: O(k).items.map(i => ({ ...i, pricePerUnit: p })) });
const price = (k) => O(k).items[0].pricePerUnit;
const LINE = { description: 'more', quantity: 1, unit: 'pcs', pricePerUnit: 1, taxPercent: 14, productionType: 'TRADING' };
const check = async (id, title, fn) => {
  const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };
  try { await fn(ok); } catch (e) { errs.push('error ' + String(e && e.message || e)); }
  console.log(errs.length ? `FAIL ${id} ${title}: ${errs.slice(0, 5).join(' | ').slice(0, 600)}` : `PASS ${id} ${title}`);
};
const HELD = /on hold/i;
// a refusal: the code, an English text (word: what it must say), every stored order byte for byte as before
const no = async (ok, what, code, fn, word) => {
  const b = JSON.stringify(db().orders), r = await fn();
  ok(r.s === code, `${what}: http ${r.s}`); ok(r.j && typeof r.j.error === 'string', `${what}: no text`);
  if (word) ok(r.j && word.test(r.j.error || ''), `${what}: text "${r.j && r.j.error}"`);
  ok(JSON.stringify(db().orders) === b, `${what}: stored orders changed`); return r;
};
const yes = (ok, what, r, k, want) => { ok(r.s === 200 || r.s === 201, `${what}: http ${r.s} ${r.j && r.j.error}`); if (want) ok(O(k).status === want, `${what}: status ${O(k).status}, not ${want}`); };

if (SEC === 'A') {
  await check('FB5800', 'sales and order management hold a WAITING_SUPPLIERS order and save another price: refused (403)', async ok => { for (const [u, k] of [['sales1', 'lock'], ['om1', 'lockb']]) { yes(ok, 'hold', await hold(u, k), k, 'IN_HOLD'); const r = await no(ok, u, 403, () => put(u, k, priced(k, 999)), HELD); ok(r.j && /[\u0600-\u06FF]/.test(r.j.errorAr || ''), 'no Arabic text'); } });
  await check('FB5801', 'on the held order the five part actions are refused (403)', async ok => { for (const [a, p] of [['add-component', { itemId: 'ilock', component: { description: 'x', quantity: 1, unit: 'pcs', unitCost: 1, source: 'PROCUREMENT' } }], ['update-component', { itemId: 'ilock', compId: 'plock', updates: { unitCost: 1 } }], ['remove-component', { itemId: 'ilock', compId: 'plock' }], ['alter-line-item-qty', { itemId: 'ilock', newQty: 1, reason: 'x' }], ['set-production-type', { itemId: 'ilock', type: 'MANUFACTURING' }]]) await no(ok, a, 403, () => act('sales1', 'lock', a, p), HELD); });
  await check('FB5802', 'on the held order a line is not changed, added or deleted (403)', async ok => { await no(ok, 'change', 403, () => call('sales1', 'PUT', U('lock') + '/items/ilock', { pricePerUnit: 999 }), HELD); await no(ok, 'add', 403, () => call('sales1', 'POST', U('lock') + '/items', LINE), HELD); await no(ok, 'delete', 403, () => call('sales1', 'DELETE', U('lock') + '/items/ilock'), HELD); });
  await check('FB5803', 'a second hold changes nothing; the release gives WAITING_SUPPLIERS, price as before, still locked', async ok => { yes(ok, 'hold', await hold('sales1', 'lock'), 'lock', 'IN_HOLD'); await no(ok, 'price', 403, () => put('sales1', 'lock', priced('lock', 999)), HELD); yes(ok, 'release', await free('sales1', 'lock'), 'lock', 'WAITING_SUPPLIERS'); ok(price('lock') === 100, 'price ' + price('lock')); await no(ok, 'after', 403, () => put('sales1', 'lock', priced('lock', 999))); });
  await check('FB5804', 'sales saves a note and procurement edits a line on a held order: allowed', async ok => { yes(ok, 'hold', await hold('fin1', 'lock2'), 'lock2', 'IN_HOLD'); yes(ok, 'note', await put('sales1', 'lock2', { notes: 'n' }), 'lock2', 'IN_HOLD'); ok(O('lock2').notes === 'n', 'note not stored'); yes(ok, 'line', await call('proc1', 'PUT', U('lock2') + '/items/ilock2', { description: 'by proc1' }), 'lock2', 'IN_HOLD'); });
  await check('FB5805', 'the stored status before the hold in another spelling locks too (403)', ok => no(ok, 'price', 403, () => put('sales1', 'spell', priced('spell', 9)), HELD));
}
if (SEC === 'B') {
  await check('FB5810', 'sales holds a FULFILLED order: rollback-to-logged is refused (400)', async ok => { yes(ok, 'hold', await hold('sales1', 'done'), 'done', 'IN_HOLD'); await no(ok, 'rollback', 400, () => act('sales1', 'done', 'rollback-to-logged', { reason: 'x' }), HELD); });
  await check('FB5811', 'a save of LOGGED on it is refused (400), for sales and admin', async ok => { for (const u of ['sales1', 'adm1']) await no(ok, u, 400, () => put(u, 'done', { status: 'LOGGED' }), HELD); });
  await check('FB5812', 'its release gives FULFILLED', async ok => yes(ok, 'release', await free('sales1', 'done'), 'done', 'FULFILLED'));
  await check('FB5813', 'an order held from LOGGED is not rolled back (400), as without the hold', async ok => { yes(ok, 'hold', await hold('sales1', 'log2'), 'log2', 'IN_HOLD'); await no(ok, 'rollback', 400, () => act('sales1', 'log2', 'rollback-to-logged', { reason: 'x' }), HELD); });
  await check('FB5814', 'a held WAITING_SUPPLIERS order without a PO is rolled back as before', async ok => { yes(ok, 'hold', await hold('sales1', 'roll'), 'roll', 'IN_HOLD'); yes(ok, 'rollback', await act('sales1', 'roll', 'rollback-to-logged', { reason: 'x' })); const o = O('roll'); ok(o.status !== 'IN_HOLD' && !('statusBeforeHold' in o) && o.rolledBackToLogged === true, `status ${o.status}`); });
}
if (SEC === 'C') {
  await check('FB5820', 'an order held from LOGGED is not e-invoiced or manufactured (400); its PO may be invoiced and stays on hold (t224)', async ok => { yes(ok, 'hold', await hold('fin1', 'log'), 'log', 'IN_HOLD'); await no(ok, 'e-invoice', 400, () => act('gov1', 'log', 'attach-einvoice', { einvoiceFile: 'uploads/einvoices/x.pdf' }), HELD); await no(ok, 'register', 400, () => act('fac1', 'log', 'register-manufacturing', { itemId: 'ilog', qty: 1 }), HELD); yes(ok, 'invoice', await act('fin1', 'log', 'issue-invoice'), 'log', 'IN_HOLD'); });
  await check('FB5821', 'the late invoice of an order held from HUB_RELEASED keeps the hold; the release gives HUB_RELEASED', async ok => { yes(ok, 'hold', await hold('fin1', 'sent'), 'sent', 'IN_HOLD'); yes(ok, 'invoice', await act('fin1', 'sent', 'issue-invoice'), 'sent', 'IN_HOLD'); ok(O('sent').invoiceNumber, 'no invoice'); yes(ok, 'release', await free('fin1', 'sent'), 'sent', 'HUB_RELEASED'); });
  await check('FB5822', 'the invoice of an order held from IN_PRODUCT_HUB keeps the hold; the release gives INVOICED (t224)', async ok => { yes(ok, 'hold', await hold('fin1', 'hub'), 'hub', 'IN_HOLD'); yes(ok, 'invoice', await act('fin1', 'hub', 'issue-invoice'), 'hub', 'IN_HOLD'); yes(ok, 'release', await free('fin1', 'hub'), 'hub', 'INVOICED'); });
  await check('FB5823', 'a new trading line on an order held from LOGGED gets a NEW part, not yet for Procurement', async ok => { yes(ok, 'hold', await hold('sales1', 'newl'), 'newl', 'IN_HOLD'); yes(ok, 'line', await call('sales1', 'POST', U('newl') + '/items', LINE)); const c = ((O('newl').items[1] || {}).components || [])[0] || {}; ok(c.status === 'NEW', `part status ${c.status}`); });
  await check('FB5824', 'planning adds a part on an order held from TECHNICAL_REVIEW: the approval of the line is taken back', async ok => { yes(ok, 'hold', await hold('fin1', 'rev'), 'rev', 'IN_HOLD'); yes(ok, 'part', await act('pln1', 'rev', 'add-component', { itemId: 'irev', component: { description: 'x', quantity: 1, unit: 'pcs', unitCost: 0, source: 'PROCUREMENT' } }), 'rev', 'IN_HOLD'); ok(O('rev').items[0].isAccepted === false, 'still accepted'); });
}
if (SEC === 'D') {
  await check('FB5830', 'orders held from LOGGED and NEGATIVE_MARGIN stay editable for sales; the release returns to that status', async ok => { for (const [k, s] of [['log', 'LOGGED'], ['neg', 'NEGATIVE_MARGIN']]) { yes(ok, 'hold', await hold('sales1', k), k, 'IN_HOLD'); yes(ok, 'price', await put('sales1', k, priced(k, 120)), k, 'IN_HOLD'); ok(price(k) === 120, `${k}: price ${price(k)}`); yes(ok, 'release', await free('sales1', k), k, s); } });
  await check('FB5831', 'old held orders with no or a blank status before the hold load, stay editable and are released to LOGGED', async ok => { for (const k of ['old', 'oldb']) { ok((await open('sales1', k)).status === 'IN_HOLD', k + ': read'); yes(ok, 'price', await put('sales1', k, priced(k, 130)), k, 'IN_HOLD'); ok(price(k) === 130, `${k}: price ${price(k)}`); const r = await free('sales1', k); yes(ok, k + ' release', r); ok(O(k).status !== 'IN_HOLD' && !('statusBeforeHold' in O(k)), `${k}: status ${O(k).status}`); } });
  await check('FB5832', 'an old held order whose stored status before the hold is IN_HOLD loads and stays editable', async ok => { ok((await open('sales1', 'oldi')).status === 'IN_HOLD', 'read'); yes(ok, 'price', await put('sales1', 'oldi', priced('oldi', 130)), 'oldi', 'IN_HOLD'); yes(ok, 'release', await free('sales1', 'oldi')); });
  await check('FB5833', 'an old held order without the stored status is rolled back, as before', async ok => { yes(ok, 'rollback', await act('sales1', 'old2', 'rollback-to-logged', { reason: 'x' })); ok(O('old2').status !== 'IN_HOLD', `status ${O('old2').status}`); });
}
if (SEC === 'E') {
  await check('FB5840', 'an admin sets IN_HOLD by a plain save: the lock holds, the release gives WAITING_SUPPLIERS', async ok => { yes(ok, 'save', await put('adm1', 'adm', { status: 'in hold' }), 'adm', 'IN_HOLD'); await no(ok, 'price', 403, () => put('sales1', 'adm', priced('adm', 999)), HELD); yes(ok, 'release', await free('sales1', 'adm'), 'adm', 'WAITING_SUPPLIERS'); });
  await check('FB5841', 'a save that sends IN_HOLD again keeps the status before the hold', async ok => { yes(ok, 'hold', await hold('sales1', 'adm2'), 'adm2', 'IN_HOLD'); yes(ok, 'save', await put('adm1', 'adm2', { status: 'IN_HOLD', notes: 'x' }), 'adm2', 'IN_HOLD'); yes(ok, 'release', await free('sales1', 'adm2'), 'adm2', 'WAITING_SUPPLIERS'); });
  await check('FB5842', 'an admin ends a hold by a plain save (IN_PRODUCT_HUB); a later hold returns to the newer status', async ok => { yes(ok, 'hold', await hold('sales1', 'exp'), 'exp', 'IN_HOLD'); yes(ok, 'save', await put('adm1', 'exp', { status: 'IN_PRODUCT_HUB' }), 'exp', 'IN_PRODUCT_HUB'); ok(!('statusBeforeHold' in O('exp')), 'the field stays'); yes(ok, 'hold by save', await put('adm1', 'exp', { status: 'IN_HOLD' }), 'exp', 'IN_HOLD'); yes(ok, 'release', await free('sales1', 'exp'), 'exp', 'IN_PRODUCT_HUB'); });
  await check('FB5843', 'an order cancelled before it was held (old data) takes no payment, cancel, receipt or rollback (400); its release gives REJECTED', async ok => { await no(ok, 'payment', 400, () => act('fin1', 'rejh', 'record-payment', { amount: 10, memo: 'x', moneyAccount: 'ma_cash' }), HELD); await no(ok, 'cancel', 400, () => act('sales1', 'rejh', 'reject-order', { reason: 'x' }), HELD); await no(ok, 'receipt', 400, () => act('inv1', 'rejh', 'receive-component', { itemId: 'irejh', compId: 'prejh', qty: 1 }), HELD); await no(ok, 'rollback', 400, () => act('sales1', 'rejh', 'rollback-to-logged', { reason: 'x' }), HELD); await no(ok, 'save LOGGED', 400, () => put('sales1', 'rejh', { status: 'LOGGED' }), HELD); yes(ok, 'release', await free('fin1', 'rejh'), 'rejh', 'REJECTED'); });
}
if (SEC === 'F') {
  const sheet = (k) => act('proc1', k, 'upload-cost-sheet', { itemId: 'i' + k, costSheetFile: 'uploads/cost-sheets/made-up.xlsx', costSheetFileName: 'made-up.xlsx' });
  const filed = (ok, k) => ok(JSON.stringify(O(k)).includes('made-up.xlsx'), k + ': sheet not filed'), partSt = (k) => O(k).items[0].components[0].status;
  await check('FB5850', 'an old copy with another price of a held locked order: the lock answers first (403, not 409)', async ok => { yes(ok, 'hold', await hold('sales1', 'mix'), 'mix', 'IN_HOLD'); await no(ok, 'price', 403, () => put('sales1', 'mix', { ...priced('mix', 999), recordRev: 'old' }), HELD); });
  await check('FB5851', 'a copy opened before the hold is refused (409); a fresh copy of the order held from LOGGED is saved', async ok => { const c = await open('sales1', 'log'); yes(ok, 'hold', await hold('fin1', 'log'), 'log', 'IN_HOLD'); await no(ok, 'old copy', 409, () => put('sales1', 'log', { ...priced('log', 150), recordRev: c.recordRev || 'old' })); yes(ok, 'fresh copy', await put('sales1', 'log', { ...priced('log', 150), recordRev: (await open('sales1', 'log')).recordRev }), 'log', 'IN_HOLD'); ok(price('log') === 150, 'price ' + price('log')); });
  await check('FB5852', 'a save of LOGGED on a held FULFILLED order: role 403, then old copy 409, then the rollback check 400', async ok => { yes(ok, 'hold', await hold('sales1', 'done'), 'done', 'IN_HOLD'); await no(ok, 'inv1', 403, () => put('inv1', 'done', { status: 'LOGGED', recordRev: 'old' })); await no(ok, 'old copy', 409, () => put('sales1', 'done', { status: 'LOGGED', recordRev: 'old' })); await no(ok, 'fresh copy', 400, async () => put('sales1', 'done', { status: 'LOGGED', recordRev: (await open('sales1', 'done')).recordRev }), HELD); });
  await check('FB5853', 'a cost sheet on a MANUFACTURING order: filed, the order and its started part stay (t102)', async ok => { yes(ok, 'sheet', await sheet('fmade'), 'fmade', 'MANUFACTURING'); filed(ok, 'fmade'); ok(partSt('fmade') === 'RECEIVED', 'part ' + partSt('fmade')); });
  await check('FB5854', 'on an order held from MANUFACTURING the cost sheet is refused (400), nothing changed; the release gives MANUFACTURING', async ok => { await no(ok, 'sheet', 400, () => sheet('fmadh'), /IN_HOLD/); ok(partSt('fmadh') === 'RECEIVED', 'part ' + partSt('fmadh')); yes(ok, 'release', await free('fin1', 'fmadh'), 'fmadh', 'MANUFACTURING'); });
  await check('FB5855', 'a cost sheet on a LOGGED order is filed and changes no order or part status; on a held one it is refused', async ok => { yes(ok, 'sheet', await sheet('fnew'), 'fnew', 'LOGGED'); filed(ok, 'fnew'); ok(partSt('fnew') === 'NEW', 'fnew part ' + partSt('fnew')); const p = partSt('fwaith'); await no(ok, 'held', 400, () => sheet('fwaith'), /IN_HOLD/); ok(partSt('fwaith') === p, 'fwaith part ' + partSt('fwaith')); });
}
