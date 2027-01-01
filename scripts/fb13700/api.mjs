// FB13700 (t224 follow-ups) checks over the API of a private server, identity gate ON. Env: BASE, DBFILE. Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE;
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
const pay = (k, amount) => act('fin1', k, 'record-payment', { amount, paymentMethod: 'cash', moneyAccountId: 'ma_cash', memo: 'made up' });
const SENT = { quantity: 2, unit: 'pcs', pricePerUnit: 100, components: [], productionType: 'TRADING' };
const addLine = (u, k, body) => call(u, 'POST', U(k) + '/items', body);
const cent = (n) => Math.round(n * 100) / 100;
const owes = async (name) => (await call('fin1', 'GET', '/api/v1/ar')).j.byCustomer.find(x => x.customerName === name)?.receivable || 0;
const schedule = async (name) => (await call('fin1', 'GET', '/api/v1/finance/payment-schedule?customer=' + encodeURIComponent(name))).j;
const statement = async (id) => (await call('fin1', 'GET', `/api/v1/finance/statement?kind=customer&id=${id}&from=2025-01-01&to=2028-12-31`)).j;
const rep = async (k) => { const r = await report(), l = Array.isArray(r) ? r : Object.values(r || {}).find(Array.isArray) || []; return Object.fromEntries(Object.entries(l.find(o => o.id === 'o' + k) || {}).filter(([n, v]) => typeof v === 'number' && /total|invoice/i.test(n))); }; // the money figures of the row
const figures = async () => ({ vat: await vat(), owed: await owes('Zeta Trading'), contract: await owes('Epsilon Trading'), schedule: await schedule('Zeta Trading'), report: await rep('ntsave') });

await check('FB13700', 'the tax percent of a line added to an order is stored; missing is 14; a wrong one is refused', async ok => {
  let r = await addLine('adm1', 'tax', { ...SENT, description: 'five', taxPercent: 5 }); eq(ok, [r.s, O('tax').items.at(-1).taxPercent], [201, 5], 'sent 5');
  r = await addLine('adm1', 'tax', { ...SENT, description: 'zero', taxPercent: 0 }); eq(ok, [r.s, O('tax').items.at(-1).taxPercent], [201, 0], 'sent 0');
  r = await addLine('adm1', 'tax', { ...SENT, description: 'none' }); eq(ok, [r.s, O('tax').items.at(-1).taxPercent], [201, 14], 'missing');
  for (const bad of ['abc', -1, 101]) { r = await refused(ok, 'percent ' + bad, 400, () => addLine('adm1', 'tax', { ...SENT, description: 'bad', taxPercent: bad })); ok(r.j?.errorAr, 'no Arabic text'); }
  const v = await vat(); r = await issue('tax'); eq(ok, [r.s, O('tax').invoices?.[0].vat], [200, 66], 'tax 28 + 10 + 0 + 28'); eq(ok, cent(await vat() - v), 66, 'owed');
});
await check('FB13701', 'VAT owed of an order in another currency is the sum of its invoices', async ok => {
  let v = await vat(); await issue('fx'); let i = O('fx').invoices; eq(ok, [cent(await vat() - v), i[0].vatLE], [40.05, 40.05], 'one invoice');
  v = await vat(); for (const n of [1, 2]) await issue('fx2', units('fx2', n)); i = O('fx2').invoices; eq(ok, cent(await vat() - v), cent(i[0].vatLE + i[1].vatLE), 'two invoices');
  v = await vat(); await issue('fxgone', units('fxgone', 1)); eq(ok, O('fxgone').invoices.length, 1, 'gone: invoiced'); ok(Math.abs(await vat() - v) < 0.3, 'gone: the whole order stays owed');
});
await check('FB13702', 'invoice data sent with a new order is dropped; an empty list of lines is refused, no list invoices everything', async ok => {
  const body = { customerName: 'Alpha Trading', customerReferenceNumber: 'REF-NEW-1', orderDate: '2026-12-18T10:00:00.000Z', items: [{ ...SENT, description: 'new widget', taxPercent: 14 }],
    invoiceNumber: 'INV-1', invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: 5, invoiceVatLE: 1, invoiceGrossLE: 6, invoices: [{ id: 'x', number: 'x' }], voidedInvoices: [{ invoiceNumber: 'INV-0' }], creditNotes: [{ creditNoteNumber: 'CN-1' }] };
  let r = await call('adm1', 'POST', '/api/v1/orders', body); ok(r.s === 200 || r.s === 201, `http ${r.s}`); const o = db().orders.find(x => x.customerReferenceNumber === 'REF-NEW-1'); ok(o, 'not stored');
  eq(ok, Object.keys(o || {}).filter(k => /^invoice|^voidedInv|^creditNotes/.test(k)), [], 'stored fields');
  await refused(ok, 'empty', 400, () => issue('empty', { lines: [] })); r = await issue('empty'); eq(ok, [r.s, sums('empty')], [200, [342]], 'no list');
});
await check('FB13703', 'an order that is fully invoiced by a change has the numbers and figures of its invoices', async ok => {
  await issue('hubx', units('hubx', 3)); let r = await call('adm1', 'DELETE', U('hubx') + '/items/ihubx2'); let o = O('hubx'); eq(ok, [r.s, o.status, o.invoiceNumber, o.invoiceGrossLE], [200, 'INVOICED', o.invoices?.[0].number, 342], 'line removed');
  await issue('lowx', units('lowx', 1)); await issue('lowx', units('lowx', 2)); const was = O('lowx'); r = await put('adm1', 'lowx', { ...was, items: [{ ...was.items[0], quantity: 3 }] }); o = O('lowx'); eq(ok, [r.s, o.status, o.invoiceNumber, o.invoiceNetLE], [200, 'INVOICED', o.invoices?.map(i => i.number).join(', '), 300], 'quantity lowered');
});
await check('FB13704', 'an outsourcing order with its invoice: not worth more until the invoice is voided', async ok => {
  let r = await issue('svcx'); eq(ok, [r.s, sums('svcx')], [200, [1140]], 'invoice'); const was = O('svcx'); const with12 = (o) => ({ ...o, items: [{ ...o.items[0], quantity: 12 }] });
  await refused(ok, 'raise', 400, () => put('adm1', 'svcx', with12(was))); await refused(ok, 'new line', 400, () => addLine('adm1', 'svcx', { ...SENT, description: 'more', productionType: 'OUTSOURCING' }));
  r = await put('adm1', 'svcx', { ...O('svcx'), notes: 'made up' }); eq(ok, r.s, 200, 'another change');
  r = await act('fin1', 'svcx', 'void-invoice', { reason: 'made up' }); r = await put('adm1', 'svcx', with12(O('svcx'))); eq(ok, [r.s, O('svcx').items[0].quantity], [200, 12], 'raise after void');
});
await check('FB13705', 'an invoice on an open contract: receivables, schedule and statement agree, the call-off counts once; closed, only the call-off is left', async ok => {
  const D = 'Delta Trading'; eq(ok, await owes(D), 342, 'the call-off'); const r = await issue('root', units('root', 2)); eq(ok, [r.s, sums('root')], [200, [228]], 'invoice');
  const all = async (want, what) => { const s = await schedule(D), t = await statement('c_d'); eq(ok, [await owes(D), s.totals.outstanding, t.currentBalance, t.undated], [want, want, want, 0], what); };
  await all(570, 'invoiced'); await pay('root', 100); await all(470, '100 paid');
  const v = await vat(), c = await act('fin1', 'root', 'close-blanket-order', {}); eq(ok, c.s, 200, 'close'); await all(242, 'closed'); eq(ok, [cent(v - await vat()), O('root').invoices.length], [28, 1], 'its VAT is owed no more, its record stays');
});
await check('FB13706', 'older orders: a save without a change moves no figure (lines without a percent, a contract with an invoice number)', async ok => {
  const b = await figures(); eq(ok, [b.contract, b.owed], [342, 5000], 'contract: the call-off only; the four older orders'); const inv = (o) => [o.invoiceNumber, o.invoiceNetLE, o.invoiceVatLE, o.invoiceGrossLE, o.items.map(i => i.taxPercent)], was = ['ntsave', 'rold', 'nt', 'ntopen'].map(k => inv(O(k)));
  for (const k of ['ntsave', 'rold', 'nt', 'ntopen']) { const r = await put('adm1', k, { ...O(k) }); eq(ok, r.s, 200, k + ' save'); }
  const a = await figures(); ok(Object.keys(b.report).length > 2, 'no report figures'); for (const k of Object.keys(b)) eq(ok, a[k], b[k], k); eq(ok, ['ntsave', 'rold', 'nt', 'ntopen'].map(k => inv(O(k))), was, 'stored');
});
await check('FB13707', 'an older line without a percent is invoiced with 14%, a line with 0 without tax; the screen shows it before', async ok => {
  const i0 = await info('nt'); eq(ok, [i0.value, i0.open], [1640, 1640], 'shown'); await refused(ok, 'too many', 400, () => issue('nt', units('nt', 11)));
  let r = await issue('nt', { ...units('nt', 4), seen: i0.seen, amount: 456 }); eq(ok, [r.s, sums('nt'), O('nt').items.map(i => i.taxPercent)], [200, [456], [14, 0]], 'part'); ok(O('nt').logs.some(l => /Tax percent 14% set on widget nt:/.test(l.message)), 'not in the log');
  r = await issue('nt'); eq(ok, [sums('nt'), O('nt').invoiceVatLE, O('nt').invoiceGrossLE], [[456, 1184], 140, 1640], 'rest');
  const v = await vat(); r = await issue('ntopen'); eq(ok, [sums('ntopen'), cent(await vat() - v)], [[1140], 0], 'delivered: VAT was owed already');
});
await check('FB13708', 'an older invoice of a line without a percent keeps its figures; corrected, it has 14% and VAT owed stays', async ok => {
  const i0 = await info('ntfix'); eq(ok, [i0.invoiced, i0.open, i0.invoices[0].vat], [1000, 0, 0], 'read'); const v = await vat();
  const r = await act('fin1', 'ntfix', 'correct-invoice', { reason: 'made up', amount: 1140 }); eq(ok, [r.s, sums('ntfix'), O('ntfix').voidedInvoices?.[0].invoiceGrossLE, O('ntfix').creditNotes?.[0].grossLE], [200, [1140], 1000, 1000], 'corrected'); eq(ok, cent(await vat() - v), 0, 'owed');
});
