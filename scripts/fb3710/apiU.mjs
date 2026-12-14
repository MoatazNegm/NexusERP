// FB3710 section U (round 1343 round 2, sheet FB3701 ids FB4300-FB4315): seed variant t, ONE private server. Beta Metals (supb) POs
// 5 x 40 + 14 % = 228; ORD-E<n> takes units of stock part k<k> (ORD-K<k>) while still in transit (its own PO row, 45.60 a unit).
// Prints PASS/FAIL lines only. Fixes checked (money):
//  C1  a stock part the AP does not count (AWARDED after revert-po) is no live part: an in-transit entry that leaves its holder keeps its
//      DELIVERED units owed with their money as a kept record on the stock order; money of undelivered units goes to the supplier wallet
//      (round 1 put the money on the AWARDED part, where nothing counted it: 136.80 lost, delivered units no longer owed).
//  C2/O1  a cancelled stock order whose part is a kept delivered PO counts the units an entry no longer holds again (allocatedQty kept at
//      the cancel): holder cancel, hard delete, rollback count the delivered units once (round 1 / base: 319.20 owed on a PO of 228.00).
//  C3  a stale order save (or line edit) that sends back an in-transit entry that already left the order does not store it again as a
//      plain part (round 1: the debt doubled: kept record 136.80 + plain part 136.80 unpaid).
// Every money step checks that the views agree (agree() below, the same reading as section T).
const B = process.env.BASE, SEC = process.env.SECTION || 'U';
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
const parts = (o) => { const l = []; for (const it of (o && o.items) || []) for (const c of it.components || []) if (c) l.push(c); return l; };
const keptOf = (o, from) => ((o && o.keptSupplierPos) || []).filter(c => c && c.keptFromOrderId === from);
const recvK = (k, q) => act('ok' + k, 'receive-component', { itemId: 'ik' + k, compId: 'k' + k, qty: q });
const pre = (v, po) => ({ po: poOf(v, po), ...short(v) });

if (SEC === 'U') {
  // ---------- C1: the stock part was set back to AWARDED by revert-po ----------
  { const p = await pay(228, 'PO-K1-1'); const t = await takeIn(1, 1, 3, 3); const r1 = await act('ok1', 'revert-po', { itemId: 'ik1', componentId: 'k1', reason: 'made-up revert' });
    const v0 = await views(); const r = await act('oe1', 'hard-delete-order', {}); const v1 = await views(); const k = await order('ok1'); const rec = keptOf(k, 'oe1')[0];
    const k1 = parts(k).find(c => c.id === 'k1');
    check('FB4300', 'U-1 (C1) revert-po of k1 (AWARDED, not owed), then admin hard delete of ORD-E1 holding 3 delivered units with 136.80 paid on them: the 3 units stay owed as a kept delivered PO on ORD-K1 (3 units, KEPT_ON_STOCK_ORDER_CANCEL) with the 136.80: PO-K1-1 ORD-K1 136.80 / 136.80; wallet 91.20 from the revert unchanged; paid out unchanged; k1 stays AWARDED; the views agree (round 1: 136.80 on the AWARDED part, counted nowhere)',
      p.s === 200 && okAll(t.s) && r1.s === 200 && r.s === 200 && rec && r2(rec.quantity) === 3 && poOf(v1, 'PO-K1-1') === 'ORD-K1:136.8/136.8' && v1.posGen === v0.posGen && v1.out === v0.out && v1.apPay === v0.apPay && k1 && k1.status === 'AWARDED' && agree(v0) && agree(v1),
      { r: brief(r), rec: rec && [rec.quantity, rec.lastAction], v0: pre(v0, 'PO-K1-1'), v1: pre(v1, 'PO-K1-1') }); }
  { const p = await pay(228, 'PO-K2-1'); const t = await takeIn(2, 2, 3, 3); const r1 = await act('ok2', 'revert-po', { itemId: 'ik2', componentId: 'k2', reason: 'made-up revert' });
    const v0 = await views(); const r = await act('oe2', 'rollback-to-logged', { reason: 'made-up rollback' }); const v1 = await views(); const rec = keptOf(await order('ok2'), 'oe2')[0];
    check('FB4301', 'U-2 (C1) revert-po of k2, then rollback-to-logged of ORD-E2 (live, 3 delivered, 136.80 paid on the entry): the delivered units stay owed with their money as a kept record on ORD-K2 (PO-K2-1 ORD-K2 136.80 / 136.80); wallet and payable unchanged; the views agree',
      p.s === 200 && okAll(t.s) && r1.s === 200 && r.s === 200 && rec && r2(rec.quantity) === 3 && poOf(v1, 'PO-K2-1') === 'ORD-K2:136.8/136.8' && v1.posGen === v0.posGen && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K2-1'), v1: pre(v1, 'PO-K2-1') }); }
  { const p = await pay(228, 'PO-K3-1'); const t = await takeIn(3, 3, 3, 0); const r1 = await act('ok3', 'revert-po', { itemId: 'ik3', componentId: 'k3', reason: 'made-up revert' });
    const v0 = await views(); const e = await entryOf('oe3', 'ok3'); const r = await act('oe3', 'remove-component', { itemId: 'ie3', compId: e && e.id }); const v1 = await views();
    check('FB4302', 'U-3 (C1, negative) revert-po of k3, then remove-component of ORD-E3\'s entry that was never delivered (136.80 paid on it): nothing stays owed (no kept record, PO-K3-1 has no row) and the 136.80 goes to the supplier general wallet (+136.80); paid out unchanged; the views agree',
      p.s === 200 && okAll(t.s) && r1.s === 200 && r.s === 200 && keptOf(await order('ok3'), 'oe3').length === 0 && poOf(v1, 'PO-K3-1') === '' && r2(v1.posGen - v0.posGen) === 136.8 && v1.out === v0.out && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K3-1'), v1: pre(v1, 'PO-K3-1') }); }
  { const p = await pay(228, 'PO-K4-1'); const t = await takeIn(4, 4, 3, 2); const r1 = await act('ok4', 'revert-po', { itemId: 'ik4', componentId: 'k4', reason: 'made-up revert' });
    const v0 = await views(); const r = await req('DELETE', '/api/v1/orders/oe4/items/ie4'); const v1 = await views(); const rec = keptOf(await order('ok4'), 'oe4')[0];
    check('FB4303', 'U-4 (C1, edge) partly delivered: ORD-E4 holds 3 of k4, 2 delivered, 136.80 paid; revert-po of k4; line delete of ORD-E4\'s line: the 2 delivered units stay owed (kept record 2 units, PO-K4-1 ORD-K4 91.20 / 91.20) and the 45.60 of the undelivered unit goes to the wallet; the views agree',
      p.s === 200 && okAll(t.s) && r1.s === 200 && r.s === 200 && rec && r2(rec.quantity) === 2 && poOf(v1, 'PO-K4-1') === 'ORD-K4:91.2/91.2' && r2(v1.posGen - v0.posGen) === 45.6 && v1.out === v0.out && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K4-1'), v1: pre(v1, 'PO-K4-1') }); }
  { const t = await takeIn(5, 5, 3, 2); const p = await pay(228, 'PO-K5-1'); const r1 = await act('oe5', 'reject-order', { reason: 'made-up cancel' });
    const r2b = await act('ok5', 'revert-po', { itemId: 'ik5', componentId: 'k5', reason: 'made-up revert' }); const r3 = await act('oe5', 'rollback-to-logged', { reason: 'made-up reopen' });
    const v0 = await views(); const r = await act('oe5', 'hard-delete-order', {}); const v1 = await views(); const r4 = await act('ok5', 'reject-order', { reason: 'made-up cancel' }); const v2 = await views();
    check('FB4304', 'U-5 (C1, regression of the held route) ORD-E5 holds 3 of k5, 2 delivered, PO-K5-1 paid 228.00; ORD-E5 cancelled (keeps its 2 delivered units), revert-po of k5, ORD-E5 reopened, then admin hard delete of ORD-E5: the 2 units stay owed with their 91.20 on ORD-K5 (PO-K5-1 ORD-K5 91.20 / 91.20), wallet 136.80 unchanged; a later cancel of ORD-K5 keeps them (rej_ORD-K5 91.20 / 91.20); the views agree each time (round 1: 91.20 on the AWARDED part, views disagree)',
      okAll(t.s) && p.s === 200 && okAll([r1.s, r2b.s, r3.s, r.s, r4.s]) && poOf(v1, 'PO-K5-1') === 'ORD-K5:91.2/91.2' && v1.posGen === v0.posGen && v1.out === v0.out && poOf(v2, 'PO-K5-1') === 'rej_ORD-K5:91.2/91.2' && v2.posGen === v1.posGen && agree(v0) && agree(v1) && agree(v2),
      { r: brief(r), v0: pre(v0, 'PO-K5-1'), v1: pre(v1, 'PO-K5-1'), v2: pre(v2, 'PO-K5-1') }); }
  { const p = await pay(228, 'PO-K6-1'); const t = await takeIn(6, 6, 3, 3); const v0 = await views(); const r = await act('oe6', 'rollback-to-logged', { reason: 'made-up rollback' }); const v1 = await views();
    check('FB4305', 'U-6 (C1 neighbour) stock part still ORDERED (counted): rollback-to-logged of ORD-E6 (3 delivered, 136.80 paid) puts the units and their money back on k6 as before: PO-K6-1 ORD-K6 228.00 / 228.00, no kept record, wallet unchanged; the views agree',
      p.s === 200 && okAll(t.s) && r.s === 200 && poOf(v1, 'PO-K6-1') === 'ORD-K6:228/228' && keptOf(await order('ok6'), 'oe6').length === 0 && v1.posGen === v0.posGen && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K6-1'), v1: pre(v1, 'PO-K6-1') }); }
  // ---------- C2 / O1: the stock order received some of its units and was cancelled (kept delivered PO) ----------
  { const t = await takeIn(7, 7, 2, 2); const rk = await recvK(7, 3); const p = await pay(228, 'PO-K7-1'); const rc = await act('ok7', 'reject-order', { reason: 'made-up cancel' });
    const v0 = await views(); const r = await act('oe7', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views();
    check('FB4306', 'U-7 (O1) ORD-K7 received 3 of its own, ORD-E7 holds 2 delivered, PO-K7-1 paid 228.00; ORD-K7 cancelled, then ORD-E7 cancelled: the PO stays owed once: rej_ORD-K7 136.80 / 136.80 + rej_ORD-E7 91.20 / 91.20 = 228.00 (v1.0001342: rej_ORD-K7 228.00 + rej_ORD-E7 91.20 = 319.20 on a PO of 228.00); payable and wallet unchanged by the cancel; the views agree',
      okAll(t.s) && rk.s === 200 && p.s === 200 && rc.s === 200 && r.s === 200 && poOf(v1, 'PO-K7-1') === 'rej_ORD-E7:91.2/91.2 rej_ORD-K7:136.8/136.8' && v1.apPay === v0.apPay && v1.posGen === v0.posGen && agree(v0) && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K7-1'), v1: pre(v1, 'PO-K7-1') }); }
  { const v0 = await views(); const r = await act('oe7', 'hard-delete-order', {}); const v1 = await views(); const rec = keptOf(await order('ok7'), 'oe7')[0];
    check('FB4307', 'U-8 (C2) then admin hard delete of ORD-E7: the 2 delivered units stay owed once, as a kept record on ORD-K7 with their 91.20 (PO-K7-1 rej_ORD-K7 136.80 / 136.80 + rej_ORD-K7 91.20 / 91.20 = 228.00; round 1: 228.00 + 91.20 = 319.20); paid out and wallet unchanged; the views agree',
      r.s === 200 && rec && r2(rec.quantity) === 2 && poOf(v1, 'PO-K7-1') === 'rej_ORD-K7:136.8/136.8 rej_ORD-K7:91.2/91.2' && v1.out === v0.out && v1.posGen === v0.posGen && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K7-1'), v1: pre(v1, 'PO-K7-1') }); }
  { const t = await takeIn(8, 8, 2, 2); const rk = await recvK(8, 3); const p = await pay(228, 'PO-K8-1'); const rc = await act('ok8', 'reject-order', { reason: 'made-up cancel' });
    const v0 = await views(); const r = await act('oe8', 'hard-delete-order', {}); const v1 = await views();
    check('FB4308', 'U-9 (C2) ORD-K8 received 3, ORD-E8 holds 2 delivered, PO-K8-1 paid 228.00; ORD-K8 cancelled; admin hard delete of the LIVE ORD-E8: the PO stays owed 228.00 once with the 228.00 on it (rej_ORD-K8 136.80 / 136.80 + kept 91.20 / 91.20; round 1: 228.00 + 91.20); paid out unchanged (v1.0001342 cut the payment to 136.80); the views agree',
      okAll(t.s) && rk.s === 200 && p.s === 200 && rc.s === 200 && r.s === 200 && poOf(v1, 'PO-K8-1') === 'rej_ORD-K8:136.8/136.8 rej_ORD-K8:91.2/91.2' && v1.out === v0.out && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), v0: pre(v0, 'PO-K8-1'), v1: pre(v1, 'PO-K8-1') }); }
  { const t = await takeIn(9, 9, 2, 2); const rk = await recvK(9, 3); const p = await pay(228, 'PO-K9-1'); const rc = await act('ok9', 'reject-order', { reason: 'made-up cancel' });
    const re = await act('oe9', 'reject-order', { reason: 'made-up cancel' }); const ro = await act('ok9', 'rollback-to-logged', { reason: 'made-up reopen' }); const v0 = await views();
    const r = await act('oe9', 'hard-delete-order', {}); const v1 = await views(); const r3 = await act('ok9', 'reject-order', { reason: 'made-up cancel' }); const v2 = await views();
    check('FB4309', 'U-10 (C2, reopened stock order) ORD-K9 received 3, ORD-E9 holds 2 delivered, PO-K9-1 paid 228.00; ORD-K9 cancelled, ORD-E9 cancelled, ORD-K9 reopened (its delivered part moves to keptSupplierPos): 228.00 owed (ORD-K9 136.80 + rej_ORD-E9 91.20); admin hard delete of ORD-E9: still 228.00 (ORD-K9 136.80 / 136.80 + ORD-K9 91.20 / 91.20); ORD-K9 cancelled again: the same 228.00; paid out unchanged; the views agree each time (round 1: 319.20)',
      okAll(t.s) && okAll([rk.s, p.s, rc.s, re.s, ro.s, r.s, r3.s]) && poOf(v0, 'PO-K9-1') === 'ORD-K9:136.8/136.8 rej_ORD-E9:91.2/91.2' && poOf(v1, 'PO-K9-1') === 'ORD-K9:136.8/136.8 ORD-K9:91.2/91.2' && poOf(v2, 'PO-K9-1') === 'rej_ORD-K9:136.8/136.8 rej_ORD-K9:91.2/91.2' && v1.out === v0.out && v2.out === v0.out && agree(v0) && agree(v1) && agree(v2),
      { v0: pre(v0, 'PO-K9-1'), v1: pre(v1, 'PO-K9-1'), v2: pre(v2, 'PO-K9-1') }); }
  { const t = await takeIn(10, 10, 2, 2); const rk = await recvK(10, 3); const p = await pay(228, 'PO-K10-1'); const rc = await act('ok10', 'reject-order', { reason: 'made-up cancel' });
    const v0 = await views(); const r = await act('oe10', 'rollback-to-logged', { reason: 'made-up rollback' }); const v1 = await views(); const k10 = parts(await order('ok10')).find(c => c.id === 'k10');
    check('FB4310', 'U-11 (C2, rollback) ORD-K10 received 3, ORD-E10 holds 2 delivered, PO-K10-1 paid 228.00; ORD-K10 cancelled; rollback-to-logged of ORD-E10: 228.00 owed once (rej_ORD-K10 136.80 / 136.80 + kept record 91.20 / 91.20) and the cancelled stock order\'s part keeps its 3 units (no units given back to it); the views agree',
      okAll(t.s) && rk.s === 200 && p.s === 200 && rc.s === 200 && r.s === 200 && poOf(v1, 'PO-K10-1') === 'rej_ORD-K10:136.8/136.8 rej_ORD-K10:91.2/91.2' && k10 && r2(k10.quantity) === 3 && v1.out === v0.out && agree(v1),
      { r: brief(r), k10: k10 && [k10.quantity, k10.allocatedQty, k10.status], v0: pre(v0, 'PO-K10-1'), v1: pre(v1, 'PO-K10-1') }); }
  { const t = await takeIn(11, 11, 2, 2); const rk = await recvK(11, 3); const p = await pay(100, 'PO-K11-1'); const rc = await act('ok11', 'reject-order', { reason: 'made-up cancel' });
    const re = await act('oe11', 'reject-order', { reason: 'made-up cancel' }); const v1 = await views(); const r = await act('oe11', 'hard-delete-order', {}); const v2 = await views();
    const owed = (v) => (v.po['PO-K11-1'] || []).reduce((s, x) => s + x[1], 0), paidOn = (v) => r2((v.po['PO-K11-1'] || []).reduce((s, x) => s + x[2], 0));
    check('FB4311', 'U-12 (O1 / C2, partly paid) as U-7 / U-8 with PO-K11-1 paid 100.00 only: after both cancels and after the hard delete of ORD-E11 the PO is owed 228.00 once (never 319.20), the 100.00 stays on it (no row paid above its value), paid out unchanged; the views agree',
      okAll(t.s) && okAll([rk.s, p.s, rc.s, re.s, r.s]) && r2(owed(v1)) === 228 && r2(owed(v2)) === 228 && paidOn(v1) === 100 && paidOn(v2) === 100 && v2.out === v1.out && agree(v1) && agree(v2),
      { v1: pre(v1, 'PO-K11-1'), v2: pre(v2, 'PO-K11-1') }); }
  // ---------- C3: a stale copy of the order sends back an entry that left ----------
  { const t = await takeIn(12, 12, 3, 3); const p = await pay(228, 'PO-K12-1'); const rc = await act('ok12', 'reject-order', { reason: 'made-up cancel' });
    const snap = await order('oe12'); const o = JSON.parse(JSON.stringify(snap)); o.items[0].components = []; const rs = await req('PUT', '/api/v1/orders/oe12', o);
    const v0 = await views(); const cur = await order('oe12'); const r = await req('PUT', '/api/v1/orders/oe12', { ...cur, items: snap.items }); const v1 = await views(); const after = await order('oe12');
    const logged = ((after && after.logs) || []).some(l => /was not stored again/.test(String(l.action || l.message || l.text || JSON.stringify(l))));
    check('FB4312', 'U-13 (C3) PO-K12-1 paid 228.00, ORD-E12 holds 3 delivered, ORD-K12 cancelled; ORD-E12 saved without the entry (it stays owed as a kept record on ORD-K12, 136.80 / 136.80); then a STALE save of ORD-E12 sends the old entry back: 200, the entry is not stored again (ORD-E12 holds no part), AP committed and payable unchanged (round 1: payable +136.80, a plain part of 136.80 with nothing paid), the order log says so; the views agree',
      okAll(t.s) && p.s === 200 && rc.s === 200 && rs.s === 200 && r.s === 200 && parts(after).length === 0 && v1.apComm === v0.apComm && v1.apPay === v0.apPay && poOf(v1, 'PO-K12-1') === 'rej_ORD-K12:136.8/136.8' && logged && agree(v1),
      { r: brief(r), parts: parts(after).map(c => [c.id, c.status, c.poNumber]), v0: pre(v0, 'PO-K12-1'), v1: pre(v1, 'PO-K12-1'), logged }); }
  { const t = await takeIn(13, 13, 3, 3); const p = await pay(228, 'PO-K13-1'); const snap = await order('oe13'); const rb = await act('oe13', 'rollback-to-logged', { reason: 'made-up rollback' });
    const v0 = await views(); const cur = await order('oe13'); const r = await req('PUT', '/api/v1/orders/oe13', { ...cur, items: snap.items }); const v1 = await views(); const after = await order('oe13');
    check('FB4313', 'U-14 (C3, stock order live) ORD-E13 holds 3 delivered, then PO-K13-1 paid 228.00 (136.80 stored on the entry); rollback-to-logged of ORD-E13 (units and 136.80 back on k13: ORD-K13 228.00 / 228.00); a stale save of ORD-E13 with the old entry: 200, the entry is not stored again, AP committed and payable unchanged, PO-K13-1 still ORD-K13 228.00 / 228.00; the views agree',
      p.s === 200 && okAll(t.s) && rb.s === 200 && r.s === 200 && !parts(after).some(c => c.id === (snap.items[0].components[0] || {}).id) && v1.apComm === v0.apComm && v1.apPay === v0.apPay && poOf(v1, 'PO-K13-1') === 'ORD-K13:228/228' && agree(v1),
      { r: brief(r), parts: parts(after).map(c => [c.id, c.status]), v0: pre(v0, 'PO-K13-1'), v1: pre(v1, 'PO-K13-1') }); }
  { const t = await takeIn(14, 14, 3, 3); const p = await pay(228, 'PO-K14-1'); const rc = await act('ok14', 'reject-order', { reason: 'made-up cancel' });
    const snap = await order('oe14'); const line0 = JSON.parse(JSON.stringify(snap.items[0])); const rd = await act('oe14', 'remove-component', { itemId: 'ie14', compId: (line0.components[0] || {}).id });
    const v0 = await views(); const r = await req('PUT', '/api/v1/orders/oe14/items/ie14', line0); const v1 = await views(); const after = await order('oe14');
    check('FB4314', 'U-15 (C3, line edit) PO-K14-1 paid 228.00, ORD-E14 holds 3 delivered, ORD-K14 cancelled, the entry removed with remove-component (kept record on ORD-K14 136.80 / 136.80); a stale line edit of ie14 that sends the old entry back stores nothing again (answered 200 or refused 400 with nothing changed): ORD-E14 holds no part, AP committed and payable unchanged; the views agree',
      okAll(t.s) && p.s === 200 && rc.s === 200 && rd.s === 200 && (r.s === 200 || r.s === 400) && parts(after).length === 0 && v1.apComm === v0.apComm && v1.apPay === v0.apPay && poOf(v1, 'PO-K14-1') === 'rej_ORD-K14:136.8/136.8' && agree(v1),
      { r: brief(r), rd: brief(rd), parts: parts(after).map(c => [c.id, c.status]), v0: pre(v0, 'PO-K14-1'), v1: pre(v1, 'PO-K14-1') }); }
  { const t = await takeIn(15, 15, 3, 3); const p = await pay(228, 'PO-K15-1'); const v0 = await views(); const o = await order('oe15');
    const add = { id: 'u15_new', description: 'made-up bracket', quantity: 1, unitCost: 10, source: 'PROCUREMENT', status: 'NEW' };
    const body = JSON.parse(JSON.stringify(o)); body.items[0].components.push(add); body.notes = 'made-up note';
    const r = await req('PUT', '/api/v1/orders/oe15', body); const v1 = await views(); const after = await order('oe15'); const e = parts(after).find(c => c.allocatedFromStockOrderId === 'ok15');
    check('FB4315', 'U-16 (C3 neighbour; end of section) a normal save of ORD-E15 that still holds its delivered entry (3 of k15, PO-K15-1 paid 228.00) and adds a new part: 200, the entry stays with its stock link and money (ORD-E15 136.80 / 136.80), the new part is stored, the payable unchanged; the views agree',
      okAll(t.s) && p.s === 200 && r.s === 200 && e && r2(e.receivedQty) === 3 && parts(after).some(c => c.id === 'u15_new') && poOf(v1, 'PO-K15-1') === 'ORD-E15:136.8/136.8 ORD-K15:91.2/91.2' && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), parts: parts(after).map(c => [c.id, c.status]), v0: pre(v0, 'PO-K15-1'), v1: pre(v1, 'PO-K15-1') }); }
}
