// FB12980 (t224) checks over the API of a private server, identity gate ON. Env: BASE, DBFILE, SECTION (A, B, C, D, F, G). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB12980made-' + u, environment: 'live' }) });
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
const check = async (id, title, fn) => {
  const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };
  try { await fn(ok); } catch (e) { errs.push('error ' + String(e && e.message || e)); }
  console.log(errs.length ? `FAIL ${id} ${title}: ${errs.slice(0, 5).join(' | ').slice(0, 600)}` : `PASS ${id} ${title}`);
};
const eq = (ok, a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} not ${JSON.stringify(b)}`);
const day = (n = 0) => new Date(Date.parse(new Date().toISOString().slice(0, 10)) + n * 86400000).toISOString().slice(0, 10);
// n units of the first line of order k (100.00 + 14% each unless the seed says otherwise)
const units = (k, n) => ({ lines: [{ lineId: 'i' + k, qty: n }] });
const issue = (k, ask = {}, u = 'fin1') => act(u, k, 'issue-invoice', ask);
const vat = async () => (await call('fin1', 'GET', '/api/v1/finance/position')).j.accounts.find(x => x.key === 'TAX_VAT').balance;
const report = async () => (await call('fin1', 'GET', '/api/v1/reports/orders')).j;
const refused = async (ok, what, code, fn, word) => { const b = JSON.stringify(db().orders), r = await fn(); ok(r.s === code, `${what}: http ${r.s}`); ok(/^Refused/.test(r.j?.error || '') && (!word || word.test(r.j.error)), `${what}: text ${r.j?.error}`); ok(JSON.stringify(db().orders) === b, `${what}: the store changed`); return r; };
const sums = (k) => (O(k).invoices || []).map(i => i.amount);
const info = async (k) => (await call('fin1', 'GET', U(k) + '/invoices')).j;
const plan = async (k, u = 'fin1') => (await call(u, 'GET', U(k) + '/payment-schedule')).j;
const pay = (k, amount) => act('fin1', k, 'record-payment', { amount, paymentMethod: 'cash', moneyAccountId: 'ma_cash', memo: 'made up' });

if (SEC === 'A') {
  await check('FB12980', 'parts at an early status: Logged and waiting, the status stays, 30 days unless changed', async ok => {
    let r = await issue('log', units('log', 4)); ok(r.s === 200, `http ${r.s} ${r.j?.error}`); eq(ok, O('log').status, 'LOGGED', 'status'); eq(ok, O('log').invoices[0].dueDate, day(30), 'due'); eq(ok, [O('log').invoices[0].netDays, O('log').invoices[0].amount, O('log').invoices[0].vat], [30, 456, 56], 'figures'); eq(ok, O('log').invoices[0].parts.map(x => [x.lineId, x.qty]), [['ilog', 4]], 'parts');
    r = await issue('wait', { ...units('wait', 5), netDays: 45 }); eq(ok, O('wait').invoices[0].dueDate, day(45), 'due 45'); r = await issue('wait', { ...units('wait', 1), dueDate: day(10) }); eq(ok, O('wait').invoices[1].netDays, 10, 'days 10'); eq(ok, O('wait').status, 'WAITING_SUPPLIERS', 'status'); ok(!O('wait').invoiceNumber, 'header filled by parts');
    r = await issue('wait'); eq(ok, sums('wait'), [570, 114, 456], 'rest'); eq(ok, O('wait').invoiceNumber.split(', ').length, 3, 'numbers'); eq(ok, [O('wait').invoiceNetLE, O('wait').invoiceVatLE, O('wait').invoiceGrossLE], [1000, 140, 1140], 'full figures'); eq(ok, new Set(O('wait').invoices.map(i => i.number)).size, 3, 'own numbers');
  });
  await check('FB12981', 'never more of a line than ordered; a cancelled PO is not invoiced', async ok => {
    await issue('mfg', units('mfg', 9)); await refused(ok, 'above', 400, () => issue('mfg', units('mfg', 2)), /widget mfg/); eq(ok, [(await issue('mfg', units('mfg', 0.5))).s, sums('mfg')], [400, [1026]], 'half a unit'); await refused(ok, 'zero', 400, () => issue('mfg', units('mfg', 0))); await refused(ok, 'unknown line', 400, () => issue('mfg', units('hub', 1))); await refused(ok, 'past', 400, () => issue('mfg', { ...units('mfg', 1), dueDate: day(-1) }), /before the issue date/);
    await refused(ok, 'other amount on the screen', 409, () => issue('mfg', { ...units('mfg', 1), amount: 113 })); ok((await issue('mfg', { ...units('mfg', 1), amount: 114 })).s === 200, 'last part'); await refused(ok, 'full', 400, () => issue('mfg', units('mfg', 1))); await refused(ok, 'full, rest', 400, () => issue('mfg'), /already invoiced/); await refused(ok, 'cancelled', 400, () => issue('rej'));
    const c = await issue('hub', units('hub', 1), 'crm1'); ok(c.s === 403, `role: http ${c.s}`); eq(ok, sums('hub'), [], 'role');
  });
  await check('FB12982', 'two users at once: 20 requests of 3 units on 10 store three', async ok => {
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => issue('race', { ...units('race', 3), requestId: 'q' + i }, i % 2 ? 'fin1' : 'adm1'))); eq(ok, r.filter(x => x.s === 200).length, 3, 'accepted'); eq(ok, sums('race'), [342, 342, 342], 'stored'); await act('fin1', 'race', 'void-invoice', { invoiceId: O('race').invoices[0].id, reason: 'made up' });
    const seen = (await info('race')).seen, two = await Promise.all(['fin1', 'adm1'].map(u => issue('race', { ...units('race', 1), seen }, u))); eq(ok, two.map(x => x.s).sort(), [200, 409], 'both saw 4 open, both quantities fit'); eq(ok, sums('race'), [342, 342, 114], 'sum');
  });
  await check('FB12983', 'a double click makes one invoice', async ok => { const r = await Promise.all([1, 2, 3].map(() => issue('dbl', { ...units('dbl', 1), requestId: 'same' }))); eq(ok, r.map(x => x.s), [200, 200, 200], 'http'); eq(ok, sums('dbl'), [114], 'stored'); });
  await check('FB12984', 'foreign currency: the part in USD, the figures in L.E.', async ok => { await issue('usd', units('usd', 5)); const i = O('usd').invoices[0]; eq(ok, [i.amount, i.grossLE, i.netLE, i.vatLE], [570, 28500, 25000, 3500], 'figures'); });
  await check('FB12985', 'two tax rates, odd cents, 1% kept back: each invoice its own tax, all together the PO to the cent', async ok => {
    await issue('mix', units('mix', 1)); let i = O('mix').invoices[0]; eq(ok, [i.net, i.vat, i.amount, i.wht], [33.33, 4.67, 38, 0.33], 'one unit at 14%'); await issue('mix', { lines: [{ lineId: 'i2mix', qty: 10 }] }); i = O('mix').invoices[1]; eq(ok, [i.net, i.vat, i.amount, i.wht], [1000, 0, 1000, 10], 'the line without tax');
    await issue('mix'); const sum = (f) => O('mix').invoices.reduce((s, x) => s + Math.round(x[f] * 100), 0); eq(ok, ['net', 'vat', 'amount', 'wht'].map(sum), [110000, 1400, 111400, 1100], 'sums = PO'); eq(ok, [O('mix').invoiceNetLE, O('mix').invoiceVatLE], [1100, 14], 'header');
  });
}
if (SEC === 'B') {
  await check('FB12986', 'from the hub: a part keeps the status, the last part moves it to Invoiced; void goes back and keeps the whole invoice', async ok => {
    await issue('hub', { ...units('hub', 9), requestId: 'h1' }); eq(ok, O('hub').status, 'IN_PRODUCT_HUB', 'part'); await issue('hub'); eq(ok, O('hub').status, 'INVOICED', 'full'); const whole = O('hub').invoices[0], id = whole.id;
    await refused(ok, 'no reason', 400, () => act('fin1', 'hub', 'void-invoice', { invoiceId: id })); await refused(ok, 'which', 400, () => act('fin1', 'hub', 'void-invoice', { reason: 'x' })); ok((await act('fin1', 'hub', 'void-invoice', { invoiceId: id, reason: 'made up' })).s === 200, 'void');
    eq(ok, O('hub').status, 'ISSUE_INVOICE', 'after void'); eq(ok, sums('hub'), [114], 'left'); ok(!O('hub').invoiceNumber, 'header'); eq(ok, O('hub').voidedInvoices.length, 1, 'kept'); eq(ok, O('hub').voidedInvoices[0].invoice, whole, 'kept whole'); await issue('hub', units('hub', 9)); eq(ok, O('hub').status, 'INVOICED', 'again'); eq(ok, O('hub').voidedInvoices[0].invoice, whole, 'still kept');
  });
  await check('FB12987', 'after delivery an invoice is corrected, not voided', async ok => {
    await issue('sent', { ...units('sent', 6), netDays: 60 }); eq(ok, O('sent').status, 'HUB_RELEASED', 'status'); const whole = O('sent').invoices[0], id = whole.id; await refused(ok, 'void', 400, () => act('fin1', 'sent', 'void-invoice', { invoiceId: id, reason: 'x' })); await refused(ok, 'too many', 400, () => act('fin1', 'sent', 'correct-invoice', { invoiceId: id, reason: 'x', ...units('sent', 11) }));
    ok((await act('fin1', 'sent', 'correct-invoice', { invoiceId: id, reason: 'made up', ...units('sent', 5) })).s === 200, 'correct'); eq(ok, sums('sent'), [570], 'amount'); eq(ok, O('sent').invoices[0].dueDate, day(60), 'due kept'); eq(ok, O('sent').creditNotes.length, 1, 'credit note'); eq(ok, O('sent').creditNotes[0].parts, whole.parts, 'parts of the credit note'); eq(ok, O('sent').voidedInvoices[0].invoice, whole, 'kept whole');
  });
  await check('FB12988', 'an invoice from before: due 30 days after its date, still full, still voidable', async ok => {
    const i = await info('old'); eq(ok, [i.open, i.invoices.length, i.invoices[0].issueDate, i.invoices[0].dueDate], [0, 1, '2026-12-01', '2026-12-31'], 'read'); await refused(ok, 'again', 400, () => issue('old'), /already invoiced/); ok((await act('fin1', 'old', 'void-invoice', { reason: 'made up' })).s === 200, 'void'); eq(ok, [O('old').status, O('old').invoiceNumber, O('old').voidedInvoices[0].invoice?.grossLE], ['ISSUE_INVOICE', undefined, 1140], 'after'); await issue('old', units('old', 1)); eq(ok, sums('old'), [114], 'new part');
  });
  await check('FB12989', 'outsourcing and stock orders keep one full invoice', async ok => { await refused(ok, 'early', 400, () => issue('svclog')); await refused(ok, 'part', 400, () => issue('svc', units('svc', 1)), /one invoice/); ok((await issue('svc', { netDays: 15 })).s === 200, 'full'); eq(ok, [O('svc').invoices[0].amount, O('svc').invoices[0].dueDate], [228, day(15)], 'figures'); await refused(ok, 'second', 400, () => issue('svc')); await refused(ok, 'stock part', 400, () => issue('stock', units('stock', 1)), /one invoice/); });
  await check('FB12990', 'invoiced in full before the goods come: INVOICED as soon as they are in the hub', async ok => {
    await issue('early'); eq(ok, [O('early').status, O('early').invoiceGrossLE], ['WAITING_SUPPLIERS', 1140], 'before'); const o = O('early'), i = o.items[0], c = i.components[0];
    const r = await act('inv1', 'early', 'receive-component', { itemId: i.id, compId: c.id, qty: 10, receivedQty: 10 }); ok(r.s === 200, `receive http ${r.s} ${r.j?.error}`); eq(ok, O('early').status, 'INVOICED', 'after');
  });
  await check('FB12991', 'an order on hold stays on hold: neither the full invoice nor a void ends it; the release gives the new stage', async ok => {
    const hold = (h) => act('fin1', 'held', 'toggle-hold', { hold: h, reason: 'made up' }); await hold(true); ok((await issue('held')).s === 200, 'invoice'); eq(ok, [O('held').status, O('held').statusBeforeHold], ['IN_HOLD', 'INVOICED'], 'full'); await hold(false); eq(ok, O('held').status, 'INVOICED', 'released');
    await hold(true); ok((await act('fin1', 'held', 'void-invoice', { reason: 'made up' })).s === 200, 'void'); eq(ok, [O('held').status, O('held').statusBeforeHold], ['IN_HOLD', 'ISSUE_INVOICE'], 'voided'); await hold(false); eq(ok, O('held').status, 'ISSUE_INVOICE', 'released after the void');
  });
}
if (SEC === 'C') {
  await check('FB12992', 'an invoiced line keeps its units and its price', async ok => {
    await issue('low', units('low', 5)); const items = (q) => ({ items: O('low').items.map(i => ({ ...i, quantity: q })) }); await refused(ok, 'too low', 400, () => put('adm1', 'low', items(4)), /widget low/); await refused(ok, 'too low, line route', 400, () => call('adm1', 'PUT', U('low') + '/items/ilow', { quantity: 4 }), /widget low/); await refused(ok, 'line removed', 400, () => call('adm1', 'DELETE', U('low') + '/items/ilow'));
    const r = await put('adm1', 'low', items(5)); ok(r.s === 200, `down to the invoiced units: http ${r.s} ${r.j?.error}`); eq(ok, (await info('low')).open, 0, 'open'); await refused(ok, 'price', 400, () => put('adm1', 'low', { items: O('low').items.map(i => ({ ...i, pricePerUnit: 99 })) }), /widget low/); ok((await put('adm1', 'low', items(10))).s === 200, 'up again'); eq(ok, (await info('low')).open, 570, 'open again');
  });
  await check('FB12993', 'a plain save cannot write invoices', async ok => { const b = O('low').invoices; await put('om1', 'low', { invoices: [], invoiceNumber: 'INV-X', voidedInvoices: [{}], customerReferenceNumber: 'REF-low' }); eq(ok, O('low').invoices, b, 'list'); ok(O('low').invoiceNumber === b.map(i => i.number).join(', ') && O('low').voidedInvoices === undefined, 'header'); });
  await check('FB12994', 'found by the number of a part', async ok => { const n = O('low').invoices[0].number, r = await call('fin1', 'GET', '/api/v1/reports/orders?query=' + n); const l = Array.isArray(r.j) ? r.j : Object.values(r.j || {}).find(Array.isArray) || []; eq(ok, l.map(o => o.id), ['olow'], 'found'); });
  await check('FB12995', 'a PO invoiced before several invoices were possible grows: the old invoice keeps its units, the new units can be invoiced', async ok => {
    const r = await call('adm1', 'POST', U('old') + '/items', { description: 'later line', quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 5, productionType: 'TRADING' }); ok(r.s === 200 || r.s === 201, `line http ${r.s} ${r.j?.error}`); const t5 = await call('adm1', 'PUT', U('old') + '/items/' + O('old').items[1].id, { taxPercent: 5 }); ok(t5.s === 200, `tax http ${t5.s} ${t5.j?.error}`); const i = await info('old'); eq(ok, [i.invoices.length, i.invoices[0].number, i.invoices[0].amount, i.lines.map(l => [l.invoiced, l.open])], [1, 'INV-261201-111', 1140, [[10, 0], [0, 2]]], 'read');
    ok((await issue('old')).s === 200, 'issue'); eq(ok, sums('old'), [1140, 210], 'both'); eq(ok, [O('old').invoiceGrossLE, O('old').invoiceVatLE], [1350, 150], 'header');
  });
}
if (SEC === 'D') {
  await check('FB13020', 'schedule of one order: money covers the earliest due first; the rest has no date', async ok => {
    await issue('pay', { ...units('pay', 5), netDays: 60 }); await issue('pay', { ...units('pay', 3), netDays: 10 }); const p = await pay('pay', 400); ok(p.s === 200, `pay http ${p.s} ${p.j?.error}`); const s = await plan('pay');
    eq(ok, s.rows.map(r => [r.amount, r.received, r.outstanding, r.state, r.partly]), [[342, 342, 0, 'paid', false], [570, 58, 512, 'due', true]], 'rows'); eq(ok, s.notInvoiced.map(r => [r.amount, r.outstanding]), [[228, 228]], 'open part'); eq(ok, [s.totals.overdue, s.totals.notYetDue, s.totals.notInvoiced, s.totals.outstanding], [0, 512, 228, 740], 'totals');
  });
  await check('FB13021', 'schedule of the customer: all orders together, 1% kept back per invoice, ties to the receivable', async ok => {
    await issue('pay2', { ...units('pay2', 5), netDays: 5 }); const c = await call('fin1', 'GET', '/api/v1/finance/payment-schedule?customer=' + encodeURIComponent('Beta Trading')); eq(ok, c.j.rows.filter(r => r.state !== 'paid').map(r => [r.orderId, r.amount]), [['opay2', 565], ['opay', 570]], 'order'); eq(ok, c.j.notInvoiced.map(r => r.orderId).sort(), ['opay', 'opay2', 'opay3'], 'not invoiced');
    const ar = await call('fin1', 'GET', '/api/v1/ar?customerName=' + encodeURIComponent('Beta Trading')); eq(ok, c.j.totals.outstanding, ar.j.byCustomer[0].receivable, 'receivable');
  });
  await check('FB13022', 'who may read', async ok => { const q = '/api/v1/finance/payment-schedule?customer=Beta%20Trading'; eq(ok, (await call('mgr1', 'GET', q)).s, 200, 'management'); eq(ok, (await call('fac1', 'GET', q)).s, 403, 'factory'); eq(ok, (await call('fin1', 'GET', '/api/v1/finance/payment-schedule')).s, 400, 'no name'); eq(ok, (await call('fin1', 'GET', '/api/v1/orders/nope/payment-schedule')).s, 404, 'no order'); });
  await check('FB13023', 'cancelled and stock orders have no schedule, an old invoice has', async ok => { for (const k of ['rej', 'stock']) eq(ok, (await plan(k)).totals.outstanding, 0, k); const s = await plan('old'); eq(ok, [s.rows[0].dueDate, s.rows[0].outstanding], ['2026-12-31', 1140], 'old'); });
  await check('FB13024', 'two tax rates: an invoice of one line is due with its own amount, not with a share of the PO', async ok => { await issue('mix', { lines: [{ lineId: 'i2mix', qty: 10 }] }); const s = await plan('mix'); eq(ok, [s.rows[0].amount, s.notInvoiced[0].amount], [990, 113], 'to pay'); });
}
if (SEC === 'F') {
  // cost of the ten parts of 'wait' / 'hub': 10 x 10.00 (bought in the hub order only)
  await check('FB13028', 'the VAT owed grows with each invoice by its own VAT; nothing twice when the PO is full', async ok => {
    const v0 = await vat(), at = async (want, what) => eq(ok, Math.round((await vat() - v0) * 100) / 100, want, what); await issue('mix', { lines: [{ lineId: 'i2mix', qty: 10 }] }); await at(0, 'the line without tax'); await issue('mix', units('mix', 1)); await at(4.67, 'one unit at 14%'); await issue('mix'); await at(14, 'full');
  });
  await check('FB13029', 'sale, cost and profit of the reports follow the invoiced units; a void takes them back', async ok => {
    const r0 = await report(), at = async (rev, cost, what) => { const r = await report(); eq(ok, [r.totalRevenue - r0.totalRevenue, r.totalRealCost - r0.totalRealCost, r.grossProfit - r0.grossProfit].map(x => Math.round(x * 100) / 100), [rev, cost, rev - cost], what); };
    await issue('hub', units('hub', 4)); await at(400, 40, '4 of 10'); await issue('hub'); await at(1000, 100, 'full, INVOICED'); await act('fin1', 'hub', 'void-invoice', { invoiceId: O('hub').invoices[0].id, reason: 'made up' }); await at(600, 60, '4 voided');
  });
  await check('FB13030', 'goods already out: the whole PO counts once, invoiced in parts or not', async ok => { const v = await vat(), r = await report(); await issue('sent', units('sent', 5)); eq(ok, [await vat(), (await report()).totalRevenue], [v, r.totalRevenue], 'after a part'); await issue('sent'); eq(ok, [await vat(), (await report()).totalRevenue], [v, r.totalRevenue], 'after the rest'); });
  await check('FB13031', 'a PO on hold keeps what is invoiced; a cancelled PO counts nothing', async ok => { const v = await vat(); await issue('pay', units('pay', 5)); eq(ok, Math.round((await vat() - v) * 100) / 100, 70, 'part'); await act('fin1', 'pay', 'toggle-hold', { hold: true, reason: 'made up' }); eq(ok, Math.round((await vat() - v) * 100) / 100, 70, 'on hold'); });
}
if (SEC === 'G') {
  // older orders whose lines were stored without an id, and a type changed after a part invoice
  const parts = (k) => (O(k).invoices || []).map(i => i.parts.map(p => [p.lineId, p.qty])), ids = (k) => O(k).items.map(i => i.id), L = (k, n = 1) => `item_o${k}_line${n}`;
  const good = (ok, r, what) => ok(r.s === 200 || r.s === 201, `${what}: http ${r.s} ${r.j?.error}`);
  const any = (n) => ({ lines: [{ lineId: '#1', qty: n }] });
  await check('FB13032', 'an older invoiced order whose line has no id: every usual step works as before, also the void', async ok => {
    const add = { description: 'later line', quantity: 1, unit: 'pcs', pricePerUnit: 100, productionType: 'TRADING' };
    const steps = { bopay: k => pay(k, 100), bohold: k => act('fin1', k, 'toggle-hold', { hold: true, reason: 'made up' }), bofull: k => put('adm1', k, { ...O(k) }), bofield: k => put('adm1', k, { customerReferenceNumber: 'REF-new' }),
      boadd: k => call('adm1', 'POST', U(k) + '/items', add), boback: k => act('adm1', k, 'rollback-to-logged', {}), borej: k => act('adm1', k, 'reject-order', { reason: 'made up' }) };
    for (const [k, f] of Object.entries(steps)) { const n = O(k).invoiceNumber; good(ok, await f(k), k); good(ok, await put('adm1', k, { notes: 'again' }), k + ' second save'); eq(ok, ids(k)[0], L(k), k + ' id'); eq(ok, String(O(k).invoiceNumber).split(', ')[0], n, k + ' number'); }
    eq(ok, [parts('boadd'), (await info('boadd')).lines.map(l => l.open)], [[[[L('boadd'), 10]]], [0, 1]], 'old invoice keeps its line'); const r = await issue('boadd'); good(ok, r, 'the added line'); eq(ok, sums('boadd'), [1140, 114], 'both invoices');
    good(ok, await act('fin1', 'bovoid', 'void-invoice', { invoiceId: (await info('bovoid')).invoices[0].id, reason: 'made up' }), 'void'); eq(ok, [O('bovoid').voidedInvoices.length, (await info('bovoid')).lines[0].open], [1, 10], 'voided, all open');
  });
  await check('FB13033', 'a line without an id is invoiced once: full, then again', async ok => {
    good(ok, await issue('bfull', any(10)), 'first'); eq(ok, [parts('bfull'), ids('bfull')], [[[[L('bfull'), 10]]], [L('bfull')]], 'the invoice names the stored line'); await refused(ok, 'second', 400, () => issue('bfull')); await refused(ok, 'one unit', 400, () => issue('bfull', { lines: [{ lineId: L('bfull'), qty: 1 }] }));
    const r = await Promise.all(['fin1', 'adm1', 'fin1', 'adm1'].map((u, i) => issue('btwo', { ...any(6), requestId: 'g' + i }, u))); eq(ok, r.filter(x => x.s === 200).length, 1, 'two users at once'); eq(ok, sums('btwo'), [684], 'one of 6 units');
  });
  await check('FB13034', 'parts on a line without an id: money, void, correct and the rest', async ok => {
    good(ok, await issue('bpart', any(4)), '4 units'); good(ok, await pay('bpart', 100), 'money'); good(ok, await issue('bpart', { lines: [{ lineId: L('bpart'), qty: 1 }] }), '1 unit'); await refused(ok, '6 of 5', 400, () => issue('bpart', { lines: [{ lineId: L('bpart'), qty: 6 }] }));
    good(ok, await act('fin1', 'bpart', 'void-invoice', { invoiceId: O('bpart').invoices[0].id, reason: 'made up' }), 'void'); good(ok, await issue('bpart'), 'rest'); eq(ok, sums('bpart'), [114, 1026], 'the PO');
    good(ok, await issue('bfix', any(6)), 'delivered, 6 units'); good(ok, await act('fin1', 'bfix', 'correct-invoice', { invoiceId: O('bfix').invoices[0].id, reason: 'made up', lines: [{ lineId: L('bfix'), qty: 5 }] }), 'correct'); eq(ok, [sums('bfix').slice(-1), (await info('bfix')).lines[0].open], [[570], 5], 'corrected');
    good(ok, await issue('bship', any(4)), 'sent out, 4 units'); const d = O('bship'); delete d.items[0].id; d.invoices[0].parts[0].lineId = '#1'; const all = db(); all.orders[all.orders.findIndex(x => x.id === 'obship')] = d; fs.writeFileSync(DBF, JSON.stringify(all)); // as it would be stored without an id
    good(ok, await act('shp1', 'bship', 'confirm-delivery', { items: [{ qty: 10 }], podFilePath: 'uploads/pod/pod-1700000000000-5500.pdf' }), 'delivery'); eq(ok, [ids('bship'), parts('bship'), O('bship').deliveries?.[0]?.items?.[0]?.itemId, (await info('bship')).lines[0].open], [[L('bship')], [[[L('bship'), 4]]], L('bship'), 6], 'delivered');
  });
  await check('FB13035', 'a screen opened before the line had its id saves later: the id and the invoiced units stay', async ok => {
    const { recordRev, invoices, ...old } = (await call('adm1', 'GET', U('bold'))).j; ok(!old.items[0].id, 'the line had an id already'); good(ok, await issue('bold', any(4)), '4 units'); const id = ids('bold'), inv = O('bold').invoices;
    for (let i = 0; i < 2; i++) good(ok, await put('adm1', 'bold', { ...old, customerReferenceNumber: 'REF-late' + i }), 'older copy saved'); eq(ok, [ids('bold'), id, O('bold').invoices], [[L('bold')], [L('bold')], inv], 'line and invoice');
    const less = { items: old.items.map(i => ({ ...i, quantity: 3 })) }; await refused(ok, 'older copy, below the invoiced units', 400, () => put('adm1', 'bold', less), /widget bold/); eq(ok, (await info('bold')).lines[0].open, 6, 'open');
    good(ok, await put('adm1', 'bold', { items: [...O('bold').items, { description: 'new line', quantity: 1, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING' }] }), 'a new line without an id'); ok(ids('bold').length === 2 && ids('bold')[0] === L('bold') && ids('bold')[1] && !ids('bold')[1].startsWith('item_obold_line'), `ids ${ids('bold')}`);
  });
  await check('FB13036', 'two equal lines without an id behind a first line: the invoice stays with its line when the first one is taken off', async ok => {
    good(ok, await issue('bpair', { lines: [{ lineId: '#3', qty: 7 }] }), 'third line'); eq(ok, [ids('bpair'), parts('bpair')], [['i0bpair', L('bpair', 2), L('bpair', 3)], [[[L('bpair', 3), 7]]]], 'names'); good(ok, await call('adm1', 'DELETE', U('bpair') + '/items/i0bpair'), 'first line off');
    eq(ok, (await info('bpair')).lines.map(l => [l.lineId, l.open]), [[L('bpair', 2), 10], [L('bpair', 3), 3]], 'open'); await refused(ok, 'the invoiced line off', 400, () => call('adm1', 'DELETE', U('bpair') + '/items/' + L('bpair', 3))); good(ok, await call('adm1', 'DELETE', U('bpair') + '/items/' + L('bpair', 2)), 'the other line off');
  });
  await check('FB13037', 'reading stores nothing; the same stored order gets the same id from every save', async ok => {
    const raw = fs.readFileSync(DBF, 'utf8'), rows = []; const had = JSON.parse(raw); const o = had.orders.find(x => x.id === 'obfull'); delete o.items[0].id; delete o.invoices; delete o.invoiceNumber; const text = JSON.stringify(had, null, 2);
    fs.writeFileSync(DBF, text); await info('bfull'); await call('adm1', 'GET', U('bfull')); ok(fs.readFileSync(DBF, 'utf8') === text, 'a read changed the stored data');
    for (const f of [() => put('adm1', 'bfull', { notes: 'a' }), () => issue('bfull', any(2)), () => put('mgr1', 'bfull', { ...O('bfull') })]) { fs.writeFileSync(DBF, text); good(ok, await f(), 'save'); rows.push(ids('bfull')[0]); } eq(ok, rows, [L('bfull'), L('bfull'), L('bfull')], 'ids'); fs.writeFileSync(DBF, raw);
  });
  await check('FB13038', 'a part invoice, then the type OUTSOURCING: refused until the invoice is voided; the figures stay', async ok => {
    good(ok, await issue('typart', units('typart', 3)), '3 units'); const type = (k, u = 'pln1', i = 'i' + k) => act(u, k, 'set-production-type', { itemId: i, type: 'OUTSOURCING' }), v = await vat(), rev = (await report()).totalRevenue;
    await refused(ok, 'type', 400, () => type('typart'), /one invoice/); await refused(ok, 'type by a save', 400, () => put('adm1', 'typart', { items: O('typart').items.map(i => ({ ...i, productionType: 'OUTSOURCING' })) }), /one invoice/); eq(ok, [await vat(), (await report()).totalRevenue], [v, rev], 'VAT owed, sale');
    good(ok, await issue('typart', units('typart', 2)), '2 more'); for (const i of [...O('typart').invoices]) good(ok, await act('fin1', 'typart', 'void-invoice', { invoiceId: i.id, reason: 'made up' }), 'void'); good(ok, await type('typart'), 'type after the void'); eq(ok, O('typart').items[0].productionType, 'OUTSOURCING', 'type');
  });
  await check('FB13039', 'type OUTSOURCING where nothing can go wrong: one invoice for everything, or one line of two', async ok => {
    const type = (k, i = 'i' + k) => act('pln1', k, 'set-production-type', { itemId: i, type: 'OUTSOURCING' }); good(ok, await issue('tyall'), 'all in one'); const v = await vat(); good(ok, await type('tyall'), 'type'); eq(ok, await vat(), v, 'VAT owed');
    good(ok, await issue('tymix', units('tymix', 3)), '3 of the first line'); good(ok, await type('tymix', 'i2tymix'), 'second line'); await refused(ok, 'both lines', 400, () => type('tymix'), /one invoice/); good(ok, await issue('tymix'), 'the rest'); eq(ok, sums('tymix'), [342, 1938], 'the PO');
  });
}
