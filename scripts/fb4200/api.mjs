// FB4200 server checks (section A, ERP-UI-SUPPLIER-REFUND-ORDERS) against ONE private test server (made-up data, seed.mjs). Started by
// launch.sh (BASE). The checks run in order on the same data. One PASS / FAIL line per check (step id first); detail only on a FAIL.
// Meaning checked: a refund the supplier pays us may name ONE of our orders to that supplier; the money still comes out of the supplier
// wallet (unallocated advance) exactly as a refund with the supplier only; the order is a CnP analysis line (ORDER:<id>) on that refund.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 900))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const get = async (p, u = 'fin1') => { const r = await fetch(B + p, { headers: H(u) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const post = async (p, b, u = 'fin1') => { const r = await fetch(B + p, { method: 'POST', headers: H(u), body: JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = async (id, action, payload, u = 'adm1') => post(`/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const near = (a, b) => a !== null && a !== undefined && Math.abs(Number(a) - Number(b)) < 0.005;
const SUPA = { kind: 'supplier', id: 'supa' }, SUPB = { kind: 'supplier', id: 'supb' }, BANK = { kind: 'money', id: 'ma_bank' };
const entry = (payer, amount, cnp, extra = {}) => ({ payer, receiver: BANK, amount, nature: 'EXPENSE', description: 'supplier refund (made-up)', cnp, ...extra });
const preview = (b, u = 'fin1') => post('/api/v1/finance/cnp/preview', b, u);
const book = (b, u = 'fin1') => post('/api/v1/finance/cnp/party-entry', b, u);
const fig = async () => {
  const pos = await get('/api/v1/finance/position');
  const a = {}; ((pos.j && pos.j.accounts) || []).forEach((x) => { a[x.key] = Number(x.balance); });
  const ap = await get('/api/v1/ap'); const by = {}; ((ap.j && ap.j.bySupplier) || []).forEach((x) => { by[x.supplierId] = x.payable; });
  const sps = await get('/api/v1/supplierPayments'); const led = await get('/api/v1/ledger');
  return { a, ap: by, apTotal: ap.j && ap.j.total, payables: pos.j && pos.j.summary && pos.j.summary.payables, sps: Array.isArray(sps.j) ? sps.j : [], led: Array.isArray(led.j) ? led.j : [] };
};
const unalloc = (f, sid) => Math.round(f.sps.filter((p) => p && p.supplierId === sid).reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0) * 100) / 100;
const accounts = async () => { const r = await get('/api/v1/finance/cnp-accounts'); const m = {}; ((r.j && r.j.accounts) || []).forEach((x) => { m[x.id] = x; }); return m; };
const newOf = (before, after) => after.filter((x) => !before.some((y) => y.id === x.id));
const sameMoney = (f1, f2, keys) => keys.every((k) => near(f1.a[k], f2.a[k]));
const MONEY_KEYS = ['BANK', 'SUP_GEN:supa', 'SUP_GEN:supb', 'AP:supa', 'AP:supb', 'PO:oa', 'PO:ob', 'PO:oc', 'PO:oe', 'AR:cu1', 'AR:cu2', 'CUST_SELF:cu1', 'CUST_SELF:cu2'];

const f0 = await fig();
const ac0 = await accounts();
const start = near(f0.a['SUP_GEN:supa'], 300) && near(f0.a['AP:supa'], 640) && near(f0.a.BANK, -2596) && near(f0.a['SUP_GEN:supb'], 200);

// FB4200 (A1): refund after a PO revert, booked against that order
const rv = await act('oa', 'revert-po', { itemId: 'ia1', componentId: 'pa1', reason: 'supplier cancelled the PO (made-up)' }, 'proc1');
const f1 = await fig(); const ac1 = await accounts();
const pv1 = await preview(entry(SUPA, 1140, [{ cnpId: 'ORDER:oa' }]));
const d1 = pv1.j && pv1.j.destination;
const bk1 = await book(entry(SUPA, 1140, [{ cnpId: 'ORDER:oa' }]));
const f2 = await fig();
const rec1 = newOf(f1.sps, f2.sps); const row1 = newOf(f1.led, f2.led);
const r1 = rec1[0] || {}, l1 = row1[0] || {};
const ln1 = Array.isArray(l1.cnp) ? l1.cnp : [];
check('FB4200', 'refund after a PO revert, booked against that order (ORD-A1): the order is offered for Alpha Parts (refundSupplierIds) although its part is no longer on a PO; preview = one wallet booking of 1,140 with the line ORDER:oa 1,140 (100 %); booked 201; the money comes out of the Alpha Parts wallet (1,440 -> 300), Bank +1,140 (-1,456), AP 640 unchanged; one refund record (-1,140, taken from sp_a1, no order fields) and one ledger row (Supplier Refund 1,140, CnP line ORDER:oa, no orderId)',
  start && rv.s === 200 && near(f1.a['SUP_GEN:supa'], 1440) && near(f1.a['AP:supa'], 640)
  && ac1['ORDER:oa'] && !(ac1['ORDER:oa'].supplierIds || []).includes('supa') && (ac1['ORDER:oa'].refundSupplierIds || []).includes('supa')
  && pv1.s === 200 && d1 && d1.ok === true && d1.bookings.length === 1 && d1.bookings[0].target === 'WALLET' && near(d1.bookings[0].amount, 1140) && d1.bookings[0].refundOrderId === 'oa'
  && d1.lines.length === 1 && d1.lines[0].cnpId === 'ORDER:oa' && near(d1.lines[0].amount, 1140) && near(d1.lines[0].pct, 100) && /out of Alpha Parts's supplier wallet/.test(d1.effect.en) && /PO ORD-A1/.test(d1.effect.en)
  && bk1.s === 201 && bk1.j.bookings && bk1.j.bookings[0].refundOrderId === 'oa'
  && near(f2.a['SUP_GEN:supa'], 300) && near(f2.a.BANK, -1456) && near(f2.a['AP:supa'], 640) && near(f2.ap.supa, 640)
  && rec1.length === 1 && near(r1.amount, -1140) && r1.isRefund === true && !r1.orderId && !r1.poNumber && (r1.refundOf || []).length === 1 && r1.refundOf[0].supplierPaymentId === 'sp_a1' && near(r1.refundOf[0].amount, 1140)
  && row1.length === 1 && l1.category === 'Supplier Refund' && near(l1.amount, 1140) && !l1.orderId && ln1.length === 1 && ln1[0].cnpId === 'ORDER:oa' && near(ln1[0].amount, 1140) && l1.cnpVersion === 1 && r1.cnpLedgerId === l1.id,
  { start, rv: [rv.s, rv.j && rv.j.error], f1: [f1.a['SUP_GEN:supa'], f1.a['AP:supa']], acc: ac1['ORDER:oa'], pv: [pv1.s, d1 || pv1.j], bk: [bk1.s, bk1.j], f2: [f2.a['SUP_GEN:supa'], f2.a.BANK, f2.a['AP:supa']], rec1, l1 });

// FB4201 (A2): the same money as a refund with the supplier only (A/B on the same data, 100 each)
const pA = await book(entry(SUPA, 100, [{ cnpId: 'PARTY:supplier:supa' }]));
const f3 = await fig();
const pB = await book(entry(SUPA, 100, [{ cnpId: 'ORDER:ob' }]));
const f4 = await fig();
const dA = {}, dB = {}; MONEY_KEYS.forEach((k) => { dA[k] = Math.round(((f3.a[k] || 0) - (f2.a[k] || 0)) * 100) / 100; dB[k] = Math.round(((f4.a[k] || 0) - (f3.a[k] || 0)) * 100) / 100; });
const ops = await get('/api/v1/finance/operations-log');
const opsRows = (ops.j && (ops.j.rows || ops.j.operations)) || [];
const refundOps = opsRows.filter((r) => r && r.type === 'SUPPLIER_REFUND');
const custPay = opsRows.filter((r) => r && r.type === 'CUSTOMER_PAYMENT');
check('FB4201', 'same money as a refund with the supplier only: a 100 refund with the supplier wallet picked and a 100 refund booked against ORD-B1 change every money account the same way (Bank +100, Alpha Parts wallet -100, AP / PO wallets / AR / customer wallets 0); the operations log lists 3 supplier refunds (1,140, 100, 100) and no customer payment',
  pA.s === 201 && pB.s === 201 && MONEY_KEYS.every((k) => near(dA[k], dB[k])) && near(dB.BANK, 100) && near(dB['SUP_GEN:supa'], -100) && near(dB['AP:supa'], 0) && near(dB['PO:ob'], 0)
  && near(f4.a['SUP_GEN:supa'], 100) && ops.s === 200 && refundOps.length === 3 && custPay.length === 0 && refundOps.map((r) => Number(r.amount)).sort((x, y) => x - y).join() === '100,100,1140',
  { pA: [pA.s, pA.j && pA.j.error], pB: [pB.s, pB.j && pB.j.error], dA, dB, ops: [ops.s, refundOps.length, custPay.length, ops.j && Object.keys(ops.j)] });

// FB4202 (A3): an open order whose PO still holds money (ORD-B1, 500 paid on PO-B1-1) and the refund limit
const sb = f4.sps.find((p) => p.id === 'sp_b1') || {};
const over = await book(entry(SUPA, 1000, [{ cnpId: 'ORDER:ob' }]));
const f5 = await fig();
check('FB4202', 'open order whose PO still holds money (ORD-B1): after the 100 refund booked against it the 500 paid on PO-B1-1 stays on the PO (sp_b1 allocation 500, PO wallet -500, AP 640); a refund of 1,000 against ORD-B1 with only 100 in the Alpha Parts wallet is refused (400) and nothing is recorded',
  (sb.allocations || []).length === 1 && near(sb.allocations[0].amount, 500) && near(f4.a['PO:ob'], -500) && near(f4.a['AP:supa'], 640)
  && over.s === 400 && f5.sps.length === f4.sps.length && f5.led.length === f4.led.length && near(f5.a['SUP_GEN:supa'], 100) && near(f5.a.BANK, f4.a.BANK),
  { alloc: sb.allocations, poob: f4.a['PO:ob'], over: [over.s, over.j], n: [f4.sps.length, f5.sps.length, f4.led.length, f5.led.length] });

// FB4203 (A4): refused picks and the offered orders
const nOther = await preview(entry(SUPA, 50, [{ cnpId: 'ORDER:oc' }]));
const nNew = await preview(entry(SUPA, 50, [{ cnpId: 'ORDER:od' }]));
const nTwo = await preview(entry(SUPA, 50, [{ cnpId: 'ORDER:oa' }, { cnpId: 'ORDER:ob' }]));
const nBoth = await preview(entry(SUPA, 50, [{ cnpId: 'ORDER:ob' }, { cnpId: 'PARTY:supplier:supa' }]));
const bOther = await book(entry(SUPA, 50, [{ cnpId: 'ORDER:oc' }]));
const custOut = await preview({ payer: BANK, receiver: { kind: 'customer', id: 'cu1' }, amount: 50, nature: 'INCOME', description: 'x', cnp: [{ cnpId: 'ORDER:oa' }] });
const bm = await book(entry(SUPB, 100, [{ cnpId: 'ORDER:oc' }]));
const f6 = await fig();
const ref = (r) => r.s === 200 && r.j && r.j.destination && r.j.destination.ok === false ? r.j.destination.refusal.en : (r.j && r.j.error) || '';
const off = ['oa', 'ob', 'oc', 'od', 'oe'].map((o) => (ac1['ORDER:' + o] && ac1['ORDER:' + o].refundSupplierIds) || []);
check('FB4203', "refused picks: Beta Metals' order ORD-C1 and the never-bought ORD-D1 are 'not an order of Alpha Parts'; two orders on one refund, and an order plus the supplier wallet, are refused with their own reason; booking the wrong order is refused (400, nothing recorded); paying a customer back still refuses an order; Beta Metals' own refund against ORD-C1 is booked (Beta Metals wallet 200 -> 100, AP 912 unchanged); offered: ORD-A1, ORD-B1, ORD-E1 for Alpha Parts, ORD-C1 for Beta Metals, ORD-D1 for nobody",
  /not an order of Alpha Parts/.test(ref(nOther)) && /not an order of Alpha Parts/.test(ref(nNew)) && /at most one order/.test(ref(nTwo)) && /not both/.test(ref(nBoth))
  && bOther.s === 400 && /not an order of Alpha Parts/.test(ref(bOther)) && /not paid back from a cash box or bank/.test(ref(custOut))
  && bm.s === 201 && near(f6.a['SUP_GEN:supb'], 100) && near(f6.a['AP:supb'], 912) && f6.led.length === f5.led.length + 1
  && JSON.stringify(off) === JSON.stringify([['supa'], ['supa'], ['supb'], [], ['supa']]),
  { nOther: ref(nOther), nNew: ref(nNew), nTwo: ref(nTwo), nBoth: ref(nBoth), bOther: [bOther.s, ref(bOther)], custOut: ref(custOut), bm: [bm.s, bm.j && bm.j.error], supb: [f6.a['SUP_GEN:supb'], f6.a['AP:supb']], off });

// FB4204 (A5): cancel / reopen / hard delete next to refunds booked against orders
const cx = await act('oe', 'reject-order', { reason: 'made-up cancel' });
const f7 = await fig(); const ac7 = await accounts();
const pvCx = await preview(entry(SUPA, 456, [{ cnpId: 'ORDER:oe' }]));
const ro = await act('oe', 'rollback-to-logged', { reason: 'made-up reopen' });
const ac8 = await accounts();
const bkE = await book(entry(SUPA, 456, [{ cnpId: 'ORDER:oe' }]));
const f8 = await fig();
const hd = await act('oa', 'hard-delete-order', {});
const f9 = await fig();
const tags = await get('/api/v1/finance/cnp/ledger-tags');
const tRow = (tags.j && tags.j.rows && tags.j.rows[l1.id]) || null;
check('FB4204', 'cancel / reopen / hard delete: cancelling ORD-E1 releases its 456 to the Alpha Parts wallet (100 -> 556) and the cancelled order is not offered (refused); after the reopen it is offered again and a 456 refund against it is booked (556 -> 100, AP 640 unchanged); hard delete of ORD-A1 afterwards changes no money (Bank, wallets, AP the same), the refund of FB4200 and its ledger row stay with their line ORDER:oa',
  cx.s === 200 && near(f7.a['SUP_GEN:supa'], 556) && !ac7['ORDER:oe'] && /does not exist|cancelled/.test(ref(pvCx))
  && ro.s === 200 && ac8['ORDER:oe'] && (ac8['ORDER:oe'].refundSupplierIds || []).includes('supa') && bkE.s === 201 && near(f8.a['SUP_GEN:supa'], 100) && near(f8.a['AP:supa'], 640)
  && hd.s === 200 && near(f9.a.BANK, f8.a.BANK) && near(f9.a['SUP_GEN:supa'], f8.a['SUP_GEN:supa']) && near(f9.a['AP:supa'], f8.a['AP:supa']) && near(f9.a['SUP_GEN:supb'], f8.a['SUP_GEN:supb'])
  && f9.sps.some((p) => p.id === r1.id) && f9.led.some((e) => e.id === l1.id && (e.cnp || []).some((x) => x.cnpId === 'ORDER:oa'))
  && tags.s === 200 && tRow && JSON.stringify(tRow).includes('ORDER:oa'),
  { cx: [cx.s, cx.j && cx.j.error], f7: f7.a['SUP_GEN:supa'], oeOffered: !!ac7['ORDER:oe'], pvCx: ref(pvCx), ro: [ro.s, ro.j && ro.j.error], ac8: ac8['ORDER:oe'], bkE: [bkE.s, bkE.j && bkE.j.error], f8: [f8.a['SUP_GEN:supa'], f8.a['AP:supa']], hd: [hd.s, hd.j && hd.j.error], f9: [f9.a.BANK, f8.a.BANK], tags: [tags.s, tags.j && Object.keys(tags.j), tRow] });

// FB4205 (A6): roles and the direct refund route
const s403p = await preview(entry(SUPA, 50, [{ cnpId: 'ORDER:ob' }]), 'sales1');
const s403b = await book(entry(SUPA, 50, [{ cnpId: 'ORDER:ob' }]), 'sales1');
const dirBody = { supplierId: 'supa', amount: 50, memo: 'direct refund (made-up)', moneyAccount: 'ma_bank', payer: SUPA, receiver: BANK, nature: 'EXPENSE', cnp: [{ cnpId: 'ORDER:ob' }] };
const dirBad = await post('/api/v1/supplierRefunds', { ...dirBody, orderId: 'ob' });
const fA = await fig();
const dir = await post('/api/v1/supplierRefunds', dirBody);
const fB = await fig();
const mg = await book(entry(SUPA, 50, [{ cnpId: 'ORDER:ob' }]), 'mgr1');
const fC = await fig();
const lDir = newOf(fA.led, fB.led)[0] || {};
check('FB4205', 'roles and the direct route: sales1 is refused (403) on preview and booking, nothing recorded; the direct supplier refund route with the CnP line ORDER:ob (as the Suppliers screen sends it) is booked (201) with that line on its ledger row and the money from the wallet (100 -> 50), but refused when the body also names orderId; mgr1 (management) books one against ORD-B1 (50 -> 0)',
  s403p.s === 403 && s403b.s === 403 && fA.led.length === f9.led.length && dirBad.s === 400
  && dir.s === 201 && (lDir.cnp || []).some((x) => x.cnpId === 'ORDER:ob' && near(x.amount, 50)) && !lDir.orderId && near(fB.a['SUP_GEN:supa'], 50)
  && mg.s === 201 && near(fC.a['SUP_GEN:supa'], 0) && near(fC.a['AP:supa'], 640),
  { s403: [s403p.s, s403b.s], n: [fA.led.length, f9.led.length], dirBad: [dirBad.s, dirBad.j], dir: [dir.s, dir.j && dir.j.error], lDir, mg: [mg.s, mg.j && mg.j.error], sg: [fB.a['SUP_GEN:supa'], fC.a['SUP_GEN:supa']] });

// FB4206 (A7): the books agree (Account Status, position, records, operations log, Treasury, CnP order view)
const asr = await get('/api/v1/finance/account-status?from=2026-12-01&to=' + new Date(Date.now() + 86400000).toISOString().slice(0, 10));
const asA = ((asr.j && asr.j.accounts) || []).reduce((m, x) => { m[x.key] = x; return m; }, {});
const dim = await get('/api/v1/finance/cnp/positions?kind=ORDER');
const dRows = (dim.j && dim.j.rows) || [];
const ob = dRows.find((r) => r && (r.id === 'ORDER:ob' || r.cnpId === 'ORDER:ob')) || null;
const fD = await fig();
const ops2 = await get('/api/v1/finance/operations-log');
const ops2Rows = (ops2.j && (ops2.j.rows || ops2.j.operations)) || [];
const refundSum = ops2Rows.filter((r) => r && r.type === 'SUPPLIER_REFUND').reduce((t, r) => t + Number(r.amount || 0), 0);
check('FB4206', 'the books agree: Account Status (closing) = position = sum of unallocated advances for both supplier wallets (Alpha Parts 0, Beta Metals 100) and for Cash / Bank; AP Alpha Parts 640 and Beta Metals 912 (total 1,552) as at the start; the operations log supplier refunds add up to 1,996 (1,140 + 100 + 100 + 100 + 456 + 50 + 50); the CnP order view (kind ORDER) shows ORD-B1 with expense 300 = the 500 paid on PO-B1-1 less its three refunds (100 + 50 + 50), 4 entries, income 0',
  asr.s === 200 && asA['SUP_GEN:supa'] && near(asA['SUP_GEN:supa'].closingBalance, fD.a['SUP_GEN:supa']) && near(fD.a['SUP_GEN:supa'], unalloc(fD, 'supa')) && near(fD.a['SUP_GEN:supa'], 0)
  && asA['SUP_GEN:supb'] && near(asA['SUP_GEN:supb'].closingBalance, 100) && near(unalloc(fD, 'supb'), 100) && asA.BANK && near(asA.BANK.closingBalance, fD.a.BANK)
  && near(fD.ap.supa, 640) && near(fD.ap.supb, 912) && near(fD.apTotal, 1552) && near(fD.payables, 1552)
  && near(refundSum, 1996) && dim.s === 200 && ob && near(ob.expense, 300) && near(ob.income, 0) && near(ob.net, -300) && ob.count === 4,
  { as: [asr.s, asA['SUP_GEN:supa'] && asA['SUP_GEN:supa'].closingBalance, fD.a['SUP_GEN:supa'], unalloc(fD, 'supa'), asA['SUP_GEN:supb'] && asA['SUP_GEN:supb'].closingBalance, asA.BANK && asA.BANK.closingBalance, fD.a.BANK], ap: [fD.ap, fD.apTotal, fD.payables], refundSum, dim: [dim.s, dim.j && Object.keys(dim.j), ob] });

const n = results.filter((r) => r[1]).length;
console.log(`API ${n} of ${results.length} checks passed`);
process.exit(n === results.length ? 0 : 1);
