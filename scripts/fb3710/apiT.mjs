// FB3710 section T (round 1343 critical batch, sheet FB3701 ids FB4083-FB4099): T1 = seed variant t (FB4083-FB4096), T2 = seed variant
// told (FB4097-FB4099, the stored data the BASE code v1.0001342 wrote with oldt-make.mjs). ONE private server per section, Beta Metals
// (supb) POs 5 x 40 + 14 % = 228; ORD-E<n> takes 3 of the 5 units of stock part k<k> (ORD-K<k>) while still in transit (its own PO row,
// 3 x 45.60 = 136.80; the stock part keeps 2 = 91.20). Prints PASS/FAIL lines only.
//  ERP-STOCKCANCEL-DELIVERED-ENTRY (money): the delivered units of such an entry stay owed and the money paid on that PO stays on them on
//  every route that releases allocations (cancel, revert-po, rollback, hard delete, line delete, save, remove-component), with the holding
//  order live or cancelled; units never delivered give their money to the stock part they go back to, up to what that PO is worth, or
//  to the supplier general wallet. Up to v1.0001342 a stock order cancel left the entry 136.80 due with 0 paid and all 228.00 in the
//  wallet (payable twice), and a later hard delete of the holder took the 136.80 debt out of every view.
// Every money step checks that the views agree (agree() below).
const B = process.env.BASE, SEC = process.env.SECTION || 'T1';
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { ...(u ? { 'x-user': u } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 120)];
const strip = (s) => String(s).replace(/^rej_\d{4}-\d{2}-\d{2}_/, 'rej_');
const pays = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const pay = async (amount, po) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date: '2026-12-13', ...(po ? { poNumber: po } : {}) }, 'fin1'); return { s: r.s, id: r.j && (r.j.id || (r.j.payment && r.j.payment.id)) }; };
const payOf = async (id) => (await pays()).find(p => p.id === id) || {};
const entryOf = async (oid, from) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === from) return c; return null; };
// ORD-E<n> takes `qty` of k<k> in transit; the supplier delivers `recv` of them on that entry
const takeIn = async (k, n, qty, recv) => {
  const a = await act('oe' + n, 'allocate-stock-component', { itemId: 'ie' + n, stockOrderId: 'ok' + k, stockCompId: 'k' + k, allocateQty: qty });
  const e = await entryOf('oe' + n, 'ok' + k);
  const r = recv > 0 ? await act('oe' + n, 'receive-component', { itemId: 'ie' + n, compId: e && e.id, qty: recv }) : { s: 200 };
  return { s: [a.s, r.s], e };
};
// every view of Beta Metals (supb) and the supplier payment PO list (supplier ledger rows with what is still open)
const views = async () => {
  const ap = (await req('GET', '/api/v1/ap', undefined, 'fin1')).j || {}; const b = (ap.bySupplier || []).find(y => y.supplierId === 'supb') || {};
  const led = (await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1')).j || {};
  const st = (await req('GET', '/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {};
  const pos = (await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {}; const pk = (k) => r2(((pos.accounts || []).find(a => a.key === k) || {}).balance);
  const as = (await req('GET', '/api/v1/finance/account-status?from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {}; const g = (as.accounts || []).find(a => a.key === 'SUP_GEN:supb') || {};
  const out = r2((await pays()).filter(p => p.supplierId === 'supb').reduce((t, p) => t + (Number(p.amount) || 0), 0));
  const po = {}; (led.components || []).forEach(c => { const k = c.poNumber; if (!po[k]) po[k] = []; po[k].push([strip(c.orderNumber), r2(c.totalCost), r2(c.allocatedPayments), r2(c.unallocatedBalance)]); });
  return { apComm: r2(b.committed), apPaid: r2(b.paid), apPay: r2(b.payable), ledComm: r2(led.summary && led.summary.totalCommitted), ledNet: r2(led.summary && led.summary.overallBalance),
    stCur: r2(st.currentBalance), stOpen: r2(st.openingBalance), posAP: pk('AP:supb'), posGen: pk('SUP_GEN:supb'),
    asGen: r2(g.currentBalance), asGenRows: r2((g.rows || g.movements || []).reduce((t, x) => t + (Number(x.amount) || 0), 0)), out, po,
    over: (led.components || []).filter(c => r2(c.allocatedPayments) > r2(c.totalCost) + 0.004).map(c => [c.poNumber, strip(c.orderNumber)]) };
};
// the views agree: statement = AP, position AP = AP, ledger committed = AP committed, Account Status general wallet = its rows = position;
// money paid out = money counted on POs + supplier general wallet; ledger net = AP payable - general wallet; no PO row paid above its value
const agree = (v) => v.stCur === v.apPay && v.stOpen === 0 && v.posAP === v.apPay && v.ledComm === v.apComm && v.asGen === v.posGen && v.asGenRows === v.asGen &&
  r2(v.apPaid + v.posGen) === v.out && r2(v.apPay - v.posGen) === v.ledNet && v.over.length === 0;
const poOf = (v, po) => (v.po[po] || []).map(x => `${x[0]}:${x[1]}/${x[2]}`).sort().join(' ');
const short = (v) => ({ apPay: v.apPay, apPaid: v.apPaid, posGen: v.posGen, asGen: v.asGen, out: v.out, stCur: v.stCur, ledNet: v.ledNet, over: v.over });
const okAll = (rs) => rs.every(x => x === 200);

if (SEC === 'T1') {
  // ---------- the reported case and its follow-on ----------
  { const p = await pay(228, 'PO-K1-1'); const t = await takeIn(1, 1, 3, 3); const v0 = await views();
    const r = await act('ok1', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views(); const e = await entryOf('oe1', 'ok1');
    check('FB4083', 'T1-1 the reported case: PO-K1-1 paid 228.00, 3 of k1 delivered on ORD-E1\'s in-transit entry; cancelling stock order ORD-K1 keeps the 136.80 paid on the delivered entry (ORD-E1 136.80 / 136.80, nothing due) and only the 91.20 of the 2 undelivered units goes to the supplier general wallet (v1.0001342: entry 136.80 due with 0 paid, 228.00 in the wallet); the payable does not change; the views agree',
      p.s === 200 && okAll(t.s) && r.s === 200 && poOf(v1, 'PO-K1-1') === 'ORD-E1:136.8/136.8' && r2(v1.posGen - v0.posGen) === 91.2 && v1.apPay === v0.apPay && v1.out === v0.out && e && r2(e.receivedQty) === 3 && agree(v0) && agree(v1),
      { p, t: t.s, r: brief(r), v0: short(v0), v1: short(v1), po: poOf(v1, 'PO-K1-1') }); }
  { const v0 = await views(); const r = await act('oe1', 'hard-delete-order', {}); const v1 = await views();
    const k1 = await order('ok1'); const rec = ((k1 && k1.keptSupplierPos) || []).find(c => c && c.keptFromOrderId === 'oe1');
    check('FB4084', 'T1-2 admin hard delete of ORD-E1 (it holds the delivered entry; its stock order ORD-K1 was cancelled): the 3 delivered units stay owed as a kept delivered PO on ORD-K1 (keptFromOrderId oe1, 3 units, KEPT_ON_STOCK_ORDER_CANCEL) with the 136.80 paid on it: PO-K1-1 rej_ORD-K1 136.80 / 136.80; payment, wallet and payable unchanged (v1.0001342: the 136.80 debt left every view); the views agree',
      r.s === 200 && rec && r2(rec.quantity) === 3 && rec.lastAction === 'KEPT_ON_STOCK_ORDER_CANCEL' && poOf(v1, 'PO-K1-1') === 'rej_ORD-K1:136.8/136.8' && v1.out === v0.out && v1.posGen === v0.posGen && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), rec: rec && [rec.quantity, rec.lastAction], v0: short(v0), v1: short(v1), po: poOf(v1, 'PO-K1-1') }); }
  // ---------- the holder cancelled first ----------
  { const p = await pay(228, 'PO-K2-1'); const t = await takeIn(2, 2, 3, 3); const r1 = await act('oe2', 'reject-order', { reason: 'made-up cancel' });
    const v0 = await views(); const r2a = await act('ok2', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    const r3 = await act('oe2', 'hard-delete-order', {}); const v2 = await views();
    check('FB4085', 'T1-3 the holder cancelled first: ORD-E2 (3 of k2 delivered, PO-K2-1 paid 228.00) cancelled, then stock order ORD-K2 cancelled: the kept delivered entry keeps 136.80 / 136.80 (rej_ORD-E2) and 91.20 goes to the wallet; then admin hard delete of ORD-E2: the units stay owed on ORD-K2 (rej_ORD-K2 136.80 / 136.80), wallet and payment unchanged (v1.0001342: 136.80 due with 0 paid, then the debt gone); the views agree each time',
      p.s === 200 && okAll(t.s) && okAll([r1.s, r2a.s, r3.s]) && poOf(v1, 'PO-K2-1') === 'rej_ORD-E2:136.8/136.8' && r2(v1.posGen - v0.posGen) === 91.2 && poOf(v2, 'PO-K2-1') === 'rej_ORD-K2:136.8/136.8' && v2.posGen === v1.posGen && v2.out === v1.out && agree(v0) && agree(v1) && agree(v2),
      { s: [p.s, t.s, r1.s, r2a.s, r3.s], v1: short(v1), v2: short(v2), po: [poOf(v1, 'PO-K2-1'), poOf(v2, 'PO-K2-1')] }); }
  // ---------- partly delivered, partly paid ----------
  { const p = await pay(100, 'PO-K3-1'); const t = await takeIn(3, 3, 3, 2); const r1 = await act('ok3', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    const r2a = await act('oe3', 'reject-order', { reason: 'made-up cancel' }); const v2 = await views(); const r3 = await act('oe3', 'hard-delete-order', {}); const v3 = await views();
    check('FB4086', 'T1-4 partly delivered (2 of 3) and partly paid (100.00 on PO-K3-1): cancelling ORD-K3 keeps the 100.00 on ORD-E3\'s entry (136.80 / 100.00); cancelling ORD-E3 keeps the 2 delivered units (91.20 / 91.20, 8.80 to the wallet); hard delete of ORD-E3 keeps them owed on ORD-K3 (rej_ORD-K3 91.20 / 91.20); the views agree each time',
      p.s === 200 && okAll(t.s) && okAll([r1.s, r2a.s, r3.s]) && poOf(v1, 'PO-K3-1') === 'ORD-E3:136.8/100' && poOf(v2, 'PO-K3-1') === 'rej_ORD-E3:91.2/91.2' && r2(v2.posGen - v1.posGen) === 8.8 && poOf(v3, 'PO-K3-1') === 'rej_ORD-K3:91.2/91.2' && v3.posGen === v2.posGen && agree(v1) && agree(v2) && agree(v3),
      { s: [p.s, t.s, r1.s, r2a.s, r3.s], po: [poOf(v1, 'PO-K3-1'), poOf(v2, 'PO-K3-1'), poOf(v3, 'PO-K3-1')], v3: short(v3) }); }
  // ---------- overpaid, then the holder rolled back ----------
  { const p = await pay(300, 'PO-K4-1'); const t = await takeIn(4, 4, 3, 3); const r1 = await act('ok4', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    const r2a = await act('oe4', 'rollback-to-logged', { reason: 'made-up reopen' }); const v2 = await views();
    check('FB4087', 'T1-5 overpaid (300.00 naming PO-K4-1: 228.00 on the PO, the rest by the existing auto-cover / wallet rule): cancelling ORD-K4 keeps 136.80 / 136.80 on the delivered entry; rolling ORD-E4 back to LOGGED keeps the delivered units owed on ORD-K4 (rej_ORD-K4 136.80 / 136.80); no PO row paid above its value; the views agree',
      p.s === 200 && okAll(t.s) && okAll([r1.s, r2a.s]) && poOf(v1, 'PO-K4-1') === 'ORD-E4:136.8/136.8' && poOf(v2, 'PO-K4-1') === 'rej_ORD-K4:136.8/136.8' && v2.out === v1.out && v2.posGen === v1.posGen && agree(v1) && agree(v2),
      { s: [p.s, t.s, r1.s, r2a.s], po: [poOf(v1, 'PO-K4-1'), poOf(v2, 'PO-K4-1')], v1: short(v1), v2: short(v2) }); }
  // ---------- unpaid ----------
  { const t = await takeIn(5, 5, 3, 3); const v0 = await views(); const r1 = await act('ok5', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    const r2a = await act('oe5', 'hard-delete-order', {}); const v2 = await views();
    check('FB4088', 'T1-6 unpaid: cancelling ORD-K5 leaves ORD-E5\'s delivered entry 136.80 due (ORD-E5 136.80 / 0); hard delete of ORD-E5 keeps the debt (rej_ORD-K5 136.80 / 0, payable unchanged); no money moves; the views agree',
      okAll(t.s) && okAll([r1.s, r2a.s]) && poOf(v1, 'PO-K5-1') === 'ORD-E5:136.8/0' && poOf(v2, 'PO-K5-1') === 'rej_ORD-K5:136.8/0' && v2.apPay === v1.apPay && v2.out === v0.out && v2.posGen === v0.posGen && agree(v1) && agree(v2),
      { s: [t.s, r1.s, r2a.s], po: [poOf(v1, 'PO-K5-1'), poOf(v2, 'PO-K5-1')], v2: short(v2) }); }
  // ---------- revert-po of the stock part ----------
  { const p = await pay(228, 'PO-K6-1'); const t = await takeIn(6, 6, 3, 3); const v0 = await views();
    const r = await act('ok6', 'revert-po', { itemId: 'ik6', componentId: 'k6', reason: 'made-up revert' }); const v1 = await views();
    check('FB4089', 'T1-7 revert-po of the in-transit stock part k6 (ORD-E6 holds 3 delivered, PO-K6-1 paid 228.00): the delivered entry keeps 136.80 / 136.80; only 91.20 goes to the wallet (v1.0001342: 228.00 to the wallet, the entry 136.80 due); the views agree',
      p.s === 200 && okAll(t.s) && r.s === 200 && poOf(v1, 'PO-K6-1') === 'ORD-E6:136.8/136.8' && r2(v1.posGen - v0.posGen) === 91.2 && agree(v1), { s: [p.s, t.s], r: brief(r), po: poOf(v1, 'PO-K6-1'), v1: short(v1) }); }
  // ---------- money stored on an entry never delivered ----------
  { const t = await takeIn(7, 7, 3, 0); const p = await pay(228, 'PO-K7-1'); const v0 = await views(); const r = await act('oe7', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    check('FB4090', 'T1-8 money stored on an undelivered entry (ORD-E7 takes 3 of k7 first; PO-K7-1 paid 228.00 after: 136.80 on the entry, 91.20 on k7): cancelling ORD-E7 gives the 3 units back to k7 and its 136.80 with them: PO-K7-1 ORD-K7 228.00 / 228.00, wallet unchanged (v1.0001342: 91.20 / 228 owed again on k7 and 136.80 in the wallet); the views agree',
      okAll(t.s) && p.s === 200 && r.s === 200 && poOf(v1, 'PO-K7-1') === 'ORD-K7:228/228' && v1.posGen === v0.posGen && v1.out === v0.out && agree(v1), { s: [t.s, p.s], r: brief(r), po: poOf(v1, 'PO-K7-1'), v1: short(v1) }); }
  // ---------- hard delete of the holder, stock order live ----------
  { const t = await takeIn(8, 8, 3, 3); const p = await pay(228, 'PO-K8-1'); const v0 = await views(); const r = await act('oe8', 'hard-delete-order', {}); const v1 = await views();
    check('FB4091', 'T1-9 admin hard delete of ORD-E8 (3 of k8 delivered on it, PO-K8-1 paid 228.00 after: 136.80 stored on the entry), stock order ORD-K8 live: the units and their 136.80 go back to k8 (ORD-K8 228.00 / 228.00); the payment stays 228.00 (v1.0001342: cut to 91.20 and the PO owed again); the views agree',
      okAll(t.s) && p.s === 200 && r.s === 200 && poOf(v1, 'PO-K8-1') === 'ORD-K8:228/228' && v1.out === v0.out && v1.posGen === v0.posGen && agree(v1), { s: [t.s, p.s], r: brief(r), po: poOf(v1, 'PO-K8-1'), v1: short(v1) }); }
  // ---------- hard delete of the stock order ----------
  { const p = await pay(228, 'PO-K9-1'); const t = await takeIn(9, 9, 3, 3); const v0 = await views(); const r = await act('ok9', 'hard-delete-order', {}); const v1 = await views();
    check('FB4092', 'T1-10 admin hard delete of stock order ORD-K9 (PO-K9-1 paid 228.00, 3 delivered on ORD-E9): the stock order\'s own undelivered 91.20 goes to the supplier general wallet (payment stays 228.00; changed in v1.0001349, ERP-HARDDEL-UNDELIVERED-PAY: before it was cut to 136.80), the 136.80 the AP counts on ORD-E9\'s delivered entry stays on it (ORD-E9 136.80 / 136.80; v1.0001342: payment deleted, entry 136.80 due); the views agree',
      p.s === 200 && okAll(t.s) && r.s === 200 && poOf(v1, 'PO-K9-1') === 'ORD-E9:136.8/136.8' && v1.out === v0.out && r2(v1.posGen - v0.posGen) === 91.2 && agree(v1), { s: [p.s, t.s], r: brief(r), po: poOf(v1, 'PO-K9-1'), v1: short(v1) }); }
  // ---------- line delete ----------
  { const t = await takeIn(10, 10, 3, 3); const p = await pay(228, 'PO-K10-1'); const v0 = await views(); const r = await req('DELETE', '/api/v1/orders/oe10/items/ie10'); const v1 = await views();
    check('FB4093', 'T1-11 line delete of ORD-E10\'s line holding the delivered entry (136.80 of the PO-K10-1 228.00 stored on it), stock order live: the units and the money go back to k10 (ORD-K10 228.00 / 228.00), no allocation left on a part that no longer exists; the views agree',
      okAll(t.s) && p.s === 200 && r.s === 200 && poOf(v1, 'PO-K10-1') === 'ORD-K10:228/228' && v1.out === v0.out && agree(v1), { s: [t.s, p.s], r: brief(r), po: poOf(v1, 'PO-K10-1'), v1: short(v1) }); }
  // ---------- order save without the entry, stock order cancelled ----------
  { const p = await pay(228, 'PO-K11-1'); const t = await takeIn(11, 11, 3, 3); const r1 = await act('ok11', 'reject-order', { reason: 'made-up cancel' }); const v0 = await views();
    const o = await order('oe11'); o.items[0].components = []; const r = await req('PUT', '/api/v1/orders/oe11', o); const v1 = await views();
    check('FB4094', 'T1-12 order save of ORD-E11 without its delivered entry after the stock order ORD-K11 was cancelled: the delivered units stay owed on ORD-K11 with their 136.80 (rej_ORD-K11 136.80 / 136.80); wallet and payment unchanged; the views agree',
      p.s === 200 && okAll(t.s) && r1.s === 200 && r.s === 200 && poOf(v0, 'PO-K11-1') === 'ORD-E11:136.8/136.8' && poOf(v1, 'PO-K11-1') === 'rej_ORD-K11:136.8/136.8' && v1.posGen === v0.posGen && v1.out === v0.out && agree(v1),
      { s: [p.s, t.s, r1.s], r: brief(r), po: [poOf(v0, 'PO-K11-1'), poOf(v1, 'PO-K11-1')], v1: short(v1) }); }
  // ---------- remove-component of an undelivered entry, stock order cancelled ----------
  { const t = await takeIn(12, 12, 3, 0); const p = await pay(228, 'PO-K12-1'); const r1 = await act('ok12', 'reject-order', { reason: 'made-up cancel' }); const v0 = await views();
    const e = await entryOf('oe12', 'ok12'); const r = await act('oe12', 'remove-component', { itemId: 'ie12', compId: e && e.id }); const v1 = await views();
    check('FB4095', 'T1-13 remove-component of ORD-E12\'s undelivered entry (136.80 of PO-K12-1 stored on it) after ORD-K12 was cancelled: nothing was delivered, so nothing stays owed; the 136.80 goes to the supplier general wallet (wallet up 136.80, PO-K12-1 no longer owed or paid); the views agree',
      okAll(t.s) && p.s === 200 && r1.s === 200 && r.s === 200 && poOf(v1, 'PO-K12-1') === '' && r2(v1.posGen - v0.posGen) === 136.8 && v1.out === v0.out && agree(v1), { s: [t.s, p.s, r1.s], r: brief(r), po: [poOf(v0, 'PO-K12-1'), poOf(v1, 'PO-K12-1')], v1: short(v1) }); }
  // ---------- delivered and used by production, then the end of the section ----------
  { const p = await pay(228, 'PO-K13-1'); const t = await takeIn(13, 13, 3, 3); const e = await entryOf('oe13', 'ok13');
    const c = await act('oe13', 'consume-factory-component', { itemId: 'ie13', compId: e && e.id, qty: 3 }); const r1 = await act('ok13', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    const r2a = await act('oe13', 'hard-delete-order', {}); const v2 = await views();
    const all = ['PO-K1-1', 'PO-K2-1', 'PO-K3-1', 'PO-K4-1', 'PO-K5-1', 'PO-K6-1', 'PO-K7-1', 'PO-K8-1', 'PO-K9-1', 'PO-K10-1', 'PO-K11-1', 'PO-K13-1'].map(po => po + '=' + poOf(v2, po));
    check('FB4096', 'T1-14 the delivered units used by production (ORD-E13 consumes the 3 of k13): cancelling ORD-K13 keeps 136.80 / 136.80 on the used entry; hard delete of ORD-E13 keeps them owed on ORD-K13 (rej_ORD-K13 136.80 / 136.80). End of section: every K PO reads as in the steps above, money paid out = money on POs + general wallet, no PO row paid above its value, all views agree',
      p.s === 200 && okAll(t.s) && okAll([c.s, r1.s, r2a.s]) && poOf(v1, 'PO-K13-1') === 'ORD-E13:136.8/136.8' && poOf(v2, 'PO-K13-1') === 'rej_ORD-K13:136.8/136.8' && agree(v1) && agree(v2) &&
      poOf(v2, 'PO-K1-1') === 'rej_ORD-K1:136.8/136.8' && poOf(v2, 'PO-K5-1') === 'rej_ORD-K5:136.8/0' && poOf(v2, 'PO-K7-1') === 'ORD-K7:228/228',
      { s: [p.s, t.s, c.s, r1.s, r2a.s], all, v2: short(v2) }); }
}

if (SEC === 'T2') {
  // older data: the base code (v1.0001342) cancelled ORD-K14 (ORD-E14 live) and ORD-E15 then ORD-K15 (oldt-make.mjs)
  const fs = await import('node:fs'); const fx = JSON.parse(fs.readFileSync(new URL('./oldt-db.json', import.meta.url), 'utf8'));
  const os = await orders(); const sps = await pays();
  const pick = (list, id) => { const o = { ...(list.find(x => x.id === id) || {}) }; delete o.isOverdue; delete o.recordRev; return JSON.stringify(o); }; // isOverdue, recordRev: computed by GET /orders, not stored
  const asStored = ['ok14', 'ok15', 'oe14', 'oe15'].every(id => pick(os, id) === pick(fx.orders, id)) && ['PO-K14-1', 'PO-K15-1'].every(po => JSON.stringify(sps.find(p => p.poNumber === po)) === JSON.stringify(fx.supplierPayments.find(p => p.poNumber === po)));
  const v0 = await views(); const p14 = sps.find(p => p.poNumber === 'PO-K14-1') || {}, p15 = sps.find(p => p.poNumber === 'PO-K15-1') || {};
  check('FB4097', 'T2-1 older data (cancelled by v1.0001342): read as stored, nothing rewritten (orders ORD-K14 / ORD-K15 / ORD-E14 / ORD-E15 and their payments byte-equal to the fixture); the delivered entries read 136.80 due (ORD-E14 136.80 / 0, rej_ORD-E15 136.80 / 0) with each 228.00 payment in the Beta Metals general wallet; the views agree',
    asStored && poOf(v0, 'PO-K14-1') === 'ORD-E14:136.8/0' && poOf(v0, 'PO-K15-1') === 'rej_ORD-E15:136.8/0' && r2(p14.unallocatedAdvance) === 228 && r2(p15.unallocatedAdvance) === 228 && agree(v0),
    { asStored, po: [poOf(v0, 'PO-K14-1'), poOf(v0, 'PO-K15-1')], un: [p14.unallocatedAdvance, p15.unallocatedAdvance], v: short(v0) });
  const a = await req('POST', `/api/v1/supplierPayments/${p14.id}/allocate`, { poNumber: 'PO-K14-1' }, 'fin1'); const v1 = await views(); const p14b = await payOf(p14.id);
  const h = await act('oe14', 'hard-delete-order', {}); const v2 = await views(); const p14c = await payOf(p14.id);
  check('FB4098', 'T2-2 the user\'s repair: Allocate of the PO-K14-1 payment onto PO-K14-1 puts 136.80 on the delivered entry (ORD-E14 136.80 / 136.80, 91.20 left in the wallet); a later admin hard delete of ORD-E14 keeps the delivered units owed on ORD-K14 with that money (rej_ORD-K14 136.80 / 136.80, payment 228.00 kept, wallet unchanged); the views agree',
    a.s === 200 && poOf(v1, 'PO-K14-1') === 'ORD-E14:136.8/136.8' && r2(p14b.unallocatedAdvance) === 91.2 && h.s === 200 && poOf(v2, 'PO-K14-1') === 'rej_ORD-K14:136.8/136.8' && r2(p14c.amount) === 228 && v2.posGen === v1.posGen && agree(v1) && agree(v2),
    { a: brief(a), h: brief(h), po: [poOf(v1, 'PO-K14-1'), poOf(v2, 'PO-K14-1')], un: [p14b.unallocatedAdvance, p14c.amount], v2: short(v2) });
  const h2 = await act('oe15', 'hard-delete-order', {}); const v3 = await views();
  const a2 = await req('POST', `/api/v1/supplierPayments/${p15.id}/allocate`, { poNumber: 'PO-K15-1' }, 'fin1'); const v4 = await views(); const p15b = await payOf(p15.id);
  check('FB4099', 'T2-3 older data not repaired: admin hard delete of the cancelled ORD-E15 keeps its 136.80 delivered debt (rej_ORD-K15 136.80 / 0; v1.0001342 removed it from every view), the 228.00 stays in the wallet; Allocate of that payment onto PO-K15-1 then pays it (136.80 / 136.80, 91.20 left); the views agree',
    h2.s === 200 && poOf(v3, 'PO-K15-1') === 'rej_ORD-K15:136.8/0' && v3.posGen === v2.posGen && a2.s === 200 && poOf(v4, 'PO-K15-1') === 'rej_ORD-K15:136.8/136.8' && r2(p15b.unallocatedAdvance) === 91.2 && agree(v3) && agree(v4),
    { h2: brief(h2), a2: brief(a2), po: [poOf(v3, 'PO-K15-1'), poOf(v4, 'PO-K15-1')], un: p15b.unallocatedAdvance, v4: short(v4) });
}
