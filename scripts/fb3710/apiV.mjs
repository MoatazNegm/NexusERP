// FB3710 section V (round 1344, sheet FB3701 ids FB4316-FB4344): seed variant t, two private servers (V1, V2). Beta Metals (supb) POs
// 5 x 40 + 14 % = 228; ORD-E<n> takes units of stock part k<k> (ORD-K<k>) while still in transit (its own PO row, 45.60 a unit).
// Prints PASS/FAIL lines only. Fixes checked:
//  F1 (stock)  delivered units of an in-transit entry that go back to the LIVE stock part come back as received units (the stock order
//      receives only the rest); follow-up (money): a stock order cancel keeps owed only the units its part received, also when the part
//      carries an allocation base.
//  F2 (money)  the admin hard delete of an order holding delivered units of a stock order that was deleted is refused (nothing changed).
//  F4 (money)  a stale save that sends back an in-transit entry that left the order is not stored again (no plain ORDERED part).
//  F3 judged (no change): reopening a cancelled stock order loses nothing owed. Plus one more scenario of round 1343's stale-save fix.
// Every money step checks that the views agree (agree() below, the same reading as sections T and U).
const B = process.env.BASE, SEC = process.env.SECTION || 'V1';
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

const PO = (k) => `PO-K${k}-1`;
const invOf = async (k) => { const r = await req('GET', '/api/v1/inventory'); const l = Array.isArray(r.j) ? r.j : []; const x = l.find(y => y.id === 'inK' + k) || {}; return [r2(x.quantityInStock), r2(x.quantityReserved)]; };
const kp = async (k) => { const o = await order('ok' + k); return { o, c: parts(o).find(c => c.id === 'k' + k) }; };
const kq = (a) => a && a.c ? [r2(a.c.quantity), r2(a.c.receivedQty), a.c.status, a.o.status] : null;
const rb = (oid) => act(oid, 'rollback-to-logged', { reason: 'made-up rollback' });
const cancel = (oid) => act(oid, 'reject-order', { reason: 'made-up cancel' });
const hd = (oid) => act(oid, 'hard-delete-order', {});
const viewsSame = (a, b, po) => poOf(a, po) === poOf(b, po) && a.apPay === b.apPay && a.apPaid === b.apPaid && a.posGen === b.posGen && a.out === b.out;
// an in-transit entry of ORD-E<k> (take / recv of k<k>) leaves the order by `fn`; then the stock order receives `big` (refused when above
// what is left) and `rest`
const leave = async (k, take, recv, fn, rest, big = 5) => {
  const t = await takeIn(k, k, take, recv); const p = await pay(228, PO(k)); const v0 = await views(); const r = await fn(); const v1 = await views();
  const a = await kp(k); const i1 = await invOf(k); const x5 = big > 0 ? await recvK(k, big) : { s: 0 }; const x = rest > 0 ? await recvK(k, rest) : { s: 200 };
  const v2 = await views(); const b = await kp(k); const i2 = await invOf(k);
  return { ok: okAll(t.s) && p.s === 200 && r.s === 200, t, r, v0, v1, v2, a, b, i1, i2, x5, x, info: { r: brief(r), x5: brief(x5), x: brief(x), a: kq(a), b: kq(b), i1, i2, v0: pre(v0, PO(k)), v1: pre(v1, PO(k)), v2: pre(v2, PO(k)) } };
};
const moneySame = (z, k) => z.v1.apPay === z.v0.apPay && z.v2.apPay === z.v0.apPay && z.v1.posGen === z.v0.posGen && z.v1.out === z.v0.out && agree(z.v0) && agree(z.v1) && agree(z.v2) &&
  poOf(z.v1, PO(k)) === `ORD-K${k}:228/228` && poOf(z.v2, PO(k)) === `ORD-K${k}:228/228`;

if (SEC === 'V1') {
  // ---------- F1: delivered in-transit units that go back to the LIVE stock part come back as received units ----------
  { const z = await leave(1, 3, 3, () => rb('oe1'), 2);
    check('FB4316', 'V-1 (F1, the reported case) ORD-E1 takes 3 of k1, all 3 delivered on its entry, PO-K1-1 paid 228.00; rollback-to-logged ORD-E1: k1 keeps quantity 5 with 3 received (not 0), inventory inK1 3 in stock 0 reserved; ORD-K1 receiving 5 is refused (only 2 left); receiving 2 gives 5 in stock (not 8) and ORD-K1 FULFILLED; PO-K1-1 ORD-K1 228.00 / 228.00, payable and wallet unchanged; the views agree at every step',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1.join() === '3,0' && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 1), z.info); }
  { const z = await leave(2, 3, 3, async () => { const e = await entryOf('oe2', 'ok2'); return act('oe2', 'remove-component', { itemId: 'ie2', compId: e && e.id }); }, 2);
    check('FB4317', 'V-2 (F1) the same through remove-component of ORD-E2\'s delivered entry (3 of k2): k2 5 / 3 received, inK2 3 / 0; receiving 5 refused, receiving 2 gives 5 in stock, ORD-K2 FULFILLED; money unchanged (PO-K2-1 ORD-K2 228.00 / 228.00); the views agree',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1.join() === '3,0' && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 2), z.info); }
  { const z = await leave(3, 3, 3, async () => { const o = await order('oe3'); o.items[0].components = []; return req('PUT', '/api/v1/orders/oe3', o); }, 2);
    check('FB4318', 'V-3 (F1) the same through an order save of ORD-E3 without the delivered entry (PUT with the line\'s parts removed): k3 5 / 3 received, inK3 3; receiving 5 refused, receiving 2 gives 5, ORD-K3 FULFILLED; money unchanged; the views agree',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1[0] === 3 && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 3), z.info); }
  { const z = await leave(4, 3, 3, () => req('DELETE', '/api/v1/orders/oe4/items/ie4'), 2);
    check('FB4319', 'V-4 (F1) the same through a line delete of ORD-E4 (DELETE /api/v1/orders/oe4/items/ie4): k4 5 / 3 received, inK4 3; receiving 5 refused, receiving 2 gives 5, ORD-K4 FULFILLED; money unchanged; the views agree',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1[0] === 3 && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 4), z.info); }
  { const z = await leave(5, 3, 3, () => hd('oe5'), 2);
    check('FB4320', 'V-5 (F1) admin hard delete of the live ORD-E5 holding 3 delivered units of k5: k5 5 / 3 received, inK5 3 in stock; receiving 5 refused, receiving 2 gives 5 in stock, ORD-K5 FULFILLED; money unchanged (the entry\'s 136.80 back on k5); the views agree (the reserved figure of inK5 is not checked here, see the hand-back)',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1[0] === 3 && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 5), z.info); }
  { const z = await leave(6, 3, 3, async () => { const c = await cancel('oe6'); const h = await hd('oe6'); return { s: c.s === 200 ? h.s : c.s, j: c.s === 200 ? h.j : c.j }; }, 2);
    check('FB4321', 'V-6 (F1, the held route) ORD-E6 (3 of k6 delivered) cancelled, its entry held on it, then hard deleted: k6 5 / 3 received, inK6 3; receiving 5 refused, receiving 2 gives 5, ORD-K6 FULFILLED; PO-K6-1 ORD-K6 228.00 / 228.00 after the delete; the views agree',
      z.ok && kq(z.a).slice(0, 2).join() === '5,3' && z.i1[0] === 3 && z.x5.s === 400 && z.x.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && poOf(z.v2, PO(6)) === 'ORD-K6:228/228' && agree(z.v1) && agree(z.v2), z.info); }
  { const t = await takeIn(7, 7, 3, 3); const p = await pay(228, PO(7)); const e = await entryOf('oe7', 'ok7'); const c = await act('oe7', 'consume-factory-component', { itemId: 'ie7', compId: e && e.id, qty: 2 });
    const v0 = await views(); const r = await rb('oe7'); const v1 = await views(); const a = await kp(7); const i1 = await invOf(7); const x = await recvK(7, 2); const v2 = await views(); const b = await kp(7); const i2 = await invOf(7);
    check('FB4322', 'V-7 (F1, edge) ORD-E7 takes 3 of k7, all delivered, production uses 2 (consume-factory-component); rollback-to-logged ORD-E7: the 2 used units stay used (not given back), k7 3 / 1 received, inK7 1 in stock; receiving 2 gives 3 in stock and ORD-K7 FULFILLED; money unchanged (PO-K7-1 ORD-K7 228.00 / 228.00); the views agree',
      okAll(t.s) && p.s === 200 && c.s === 200 && r.s === 200 && kq(a).slice(0, 2).join() === '3,1' && i1[0] === 1 && x.s === 200 && i2[0] === 3 && b.o.status === 'FULFILLED' && v1.apPay === v0.apPay && poOf(v2, PO(7)) === 'ORD-K7:228/228' && agree(v1) && agree(v2),
      { c: brief(c), r: brief(r), x: brief(x), a: kq(a), b: kq(b), i1, i2, v1: pre(v1, PO(7)), v2: pre(v2, PO(7)) }); }
  { const z = await leave(8, 3, 0, () => rb('oe8'), 0);
    check('FB4323', 'V-8 (F1, negative) ORD-E8 takes 3 of k8 that were NOT delivered; rollback-to-logged ORD-E8: nothing comes back as received (k8 5 / 0), inK8 0; ORD-K8 receives all 5 (200), 5 in stock, FULFILLED; money unchanged; the views agree',
      z.ok && kq(z.a).slice(0, 2).join() === '5,0' && z.i1[0] === 0 && z.x5.s === 200 && z.i2[0] === 5 && z.b.o.status === 'FULFILLED' && moneySame(z, 8), z.info); }
  { const z = await leave(9, 5, 5, () => rb('oe9'), 0, 1);
    check('FB4324', 'V-9 (F1, edge) ORD-E9 takes all 5 of k9, all delivered; rollback-to-logged ORD-E9: k9 5 / 5 received, inK9 5 in stock; k9 STOCKED and ORD-K9 FULFILLED at once (nothing left to receive); receiving 1 more is refused; money unchanged (PO-K9-1 ORD-K9 228.00 / 228.00); the views agree',
      z.ok && kq(z.a).join() === '5,5,STOCKED,FULFILLED' && z.i1[0] === 5 && z.x5.s === 400 && z.i2[0] === 5 && moneySame(z, 9), z.info); }
  { const r0 = await recvK(10, 2); const z = await leave(10, 3, 3, () => rb('oe10'), 0, 0);
    check('FB4325', 'V-10 (F1 neighbour) ORD-K10 first receives 2 of its own, then ORD-E10 takes the other 3, all delivered; rollback-to-logged ORD-E10: k10 5 / 5 received, STOCKED, ORD-K10 FULFILLED, inK10 5 in stock (not 8); money unchanged; the views agree',
      r0.s === 200 && z.ok && kq(z.a).join() === '5,5,STOCKED,FULFILLED' && z.i1[0] === 5 && z.v1.apPay === z.v0.apPay && poOf(z.v1, PO(10)) === 'ORD-K10:228/228' && agree(z.v1), z.info); }
  // ---------- F1 follow-up: a stock order cancel keeps owed only the units its part received ----------
  { const z = await leave(11, 4, 2, () => rb('oe11'), 0, 0); const v0 = await views(); const c = await cancel('ok11'); const v1 = await views(); const a = await kp(11); const i = await invOf(11);
    check('FB4326', 'V-11 (F1 follow-up, money) ORD-E11 takes 4 of k11, 2 delivered, PO-K11-1 paid 228.00; rollback-to-logged ORD-E11 (k11 5 / 2 received); reject-order ORD-K11: the PO is amended to the 2 delivered units: PO-K11-1 rej_ORD-K11 91.20 / 91.20, the other 136.80 to the supplier general wallet, committed down by 136.80, payable unchanged (all paid); inK11 2 in stock; the views agree (before the fix: rej_ORD-K11 228.00 / 91.20, 136.80 owed for goods never delivered, payable +136.80)',
      z.ok && c.s === 200 && poOf(v1, PO(11)) === 'rej_ORD-K11:91.2/91.2' && r2(v1.posGen - v0.posGen) === 136.8 && r2(v0.apComm - v1.apComm) === 136.8 && v1.apPay === v0.apPay && v1.out === v0.out && i[0] === 2 && a.c && r2(a.c.quantity) === 2 && agree(v1),
      { c: brief(c), a: kq(a), i, v0: pre(v0, PO(11)), v1: pre(v1, PO(11)) }); }
  { const t = await takeIn(12, 12, 2, 0); const p = await pay(228, PO(12)); const r0 = await recvK(12, 2); const v0 = await views(); const c = await cancel('ok12'); const v1 = await views(); const a = await kp(12); const i = await invOf(12);
    check('FB4327', 'V-12 (F1 follow-up, money) ORD-E12 takes 2 of k12 (not delivered, stays live), ORD-K12 receives 2 of its own 3, PO-K12-1 paid 228.00 (ORD-E12 91.20, ORD-K12 136.80); reject-order ORD-K12: ORD-K12 keeps only its 2 delivered units owed: PO-K12-1 ORD-E12 91.20 / 91.20 + rej_ORD-K12 91.20 / 91.20, 45.60 to the supplier general wallet, committed down by 45.60, payable unchanged; inK12 2; the views agree (before the fix: rej_ORD-K12 136.80 / 91.20, payable +45.60)',
      okAll(t.s) && p.s === 200 && r0.s === 200 && c.s === 200 && poOf(v1, PO(12)) === 'ORD-E12:91.2/91.2 rej_ORD-K12:91.2/91.2' && r2(v1.posGen - v0.posGen) === 45.6 && r2(v0.apComm - v1.apComm) === 45.6 && v1.apPay === v0.apPay && i[0] === 2 && agree(v1),
      { c: brief(c), a: kq(a), i, v0: pre(v0, PO(12)), v1: pre(v1, PO(12)) }); }
  { const p = await pay(228, PO(13)); const r0 = await recvK(13, 2); const v0 = await views(); const c = await cancel('ok13'); const v1 = await views(); const a = await kp(13); const i = await invOf(13);
    check('FB4328', 'V-13 (F1 follow-up neighbour, no allocation) ORD-K13 receives 2 of its 5, PO-K13-1 paid 228.00; reject-order ORD-K13: as before, PO-K13-1 rej_ORD-K13 91.20 / 91.20, 136.80 to the supplier general wallet, k13 quantity 2; inK13 2; the views agree',
      p.s === 200 && r0.s === 200 && c.s === 200 && poOf(v1, PO(13)) === 'rej_ORD-K13:91.2/91.2' && r2(v1.posGen - v0.posGen) === 136.8 && a.c && r2(a.c.quantity) === 2 && i[0] === 2 && agree(v1),
      { c: brief(c), a: kq(a), i, v1: pre(v1, PO(13)) }); }
  { const t = await takeIn(14, 14, 2, 0); const p = await pay(228, PO(14)); const r0 = await recvK(14, 3); const v0 = await views(); const c = await cancel('ok14'); const v1 = await views(); const a = await kp(14);
    check('FB4329', 'V-14 (F1 follow-up neighbour, all own units delivered) ORD-E14 takes 2 of k14 (live), ORD-K14 receives all 3 of its own, PO-K14-1 paid 228.00; reject-order ORD-K14: nothing is cut: PO-K14-1 ORD-E14 91.20 / 91.20 + rej_ORD-K14 136.80 / 136.80, wallet and payable unchanged; the views agree',
      okAll(t.s) && p.s === 200 && r0.s === 200 && c.s === 200 && poOf(v1, PO(14)) === 'ORD-E14:91.2/91.2 rej_ORD-K14:136.8/136.8' && v1.posGen === v0.posGen && v1.apPay === v0.apPay && agree(v1),
      { c: brief(c), a: kq(a), v0: pre(v0, PO(14)), v1: pre(v1, PO(14)) }); }
  { const z = await leave(15, 3, 3, () => rb('oe15'), 0, 0); const v0 = await views(); const c = await cancel('ok15'); const v1 = await views(); const a = await kp(15); const i = await invOf(15);
    check('FB4330', 'V-15 (F1 + follow-up; end of V1) ORD-E15 takes 3 of k15, all delivered, rolled back (k15 5 / 3 received); reject-order ORD-K15: PO-K15-1 rej_ORD-K15 136.80 / 136.80 (the 3 delivered units), 91.20 to the supplier general wallet; inK15 3 in stock; the views agree',
      z.ok && c.s === 200 && poOf(v1, PO(15)) === 'rej_ORD-K15:136.8/136.8' && r2(v1.posGen - v0.posGen) === 91.2 && i[0] === 3 && agree(v1),
      { c: brief(c), a: kq(a), i, v0: pre(v0, PO(15)), v1: pre(v1, PO(15)) }); }
}

if (SEC === 'V2') {
  // ---------- F2: the admin hard delete of an order holding delivered units of a deleted stock order is refused ----------
  { const t = await takeIn(1, 1, 3, 3); const p = await pay(228, PO(1)); const c = await cancel('ok1'); const h = await hd('ok1'); const c2 = await cancel('oe1');
    const v0 = await views(); const r = await hd('oe1'); const v1 = await views(); const o = await order('oe1');
    check('FB4331', 'V2-1 (F2, the reported case) ORD-E1 takes 3 of k1, all delivered, PO-K1-1 paid 228.00; ORD-K1 cancelled and hard deleted; ORD-E1 cancelled (PO-K1-1 rej_ORD-E1 136.80 / 136.80); hard-delete-order ORD-E1 is refused (400, English and Arabic text naming the delivered units and PO-K1-1), ORD-E1 still there, nothing changed: PO-K1-1 rej_ORD-E1 136.80 / 136.80, wallet, payable and money paid out unchanged; the views agree (before the fix: the debt left every view and the 136.80 went to the wallet)',
      okAll(t.s) && p.s === 200 && c.s === 200 && h.s === 200 && c2.s === 200 && r.s === 400 && /PO-K1-1/.test(String(r.j && r.j.error)) && Boolean(r.j && r.j.errorAr) && Boolean(o) && poOf(v1, PO(1)) === 'rej_ORD-E1:136.8/136.8' && viewsSame(v0, v1, PO(1)) && agree(v1),
      { r: brief(r), v0: pre(v0, PO(1)), v1: pre(v1, PO(1)) }); }
  { const t = await takeIn(2, 2, 2, 2); const p = await pay(228, PO(2)); const h = await hd('ok2'); const v0 = await views(); const r = await hd('oe2'); const v1 = await views();
    check('FB4332', 'V2-2 (F2) the holder live: ORD-E2 takes 2 of k2, delivered, PO-K2-1 paid 228.00; ORD-K2 hard deleted while live (its own 91.20 reverted with it as before); hard-delete-order ORD-E2 is refused (400), nothing changed: PO-K2-1 ORD-E2 91.20 / 91.20; the views agree',
      okAll(t.s) && p.s === 200 && h.s === 200 && r.s === 400 && poOf(v1, PO(2)) === 'ORD-E2:91.2/91.2' && viewsSame(v0, v1, PO(2)) && agree(v0) && agree(v1), { h: brief(h), r: brief(r), v0: pre(v0, PO(2)), v1: pre(v1, PO(2)) }); }
  { const t = await takeIn(3, 3, 3, 2); const p = await pay(228, PO(3)); const h = await hd('ok3'); const v0 = await views(); const r = await hd('oe3'); const v1 = await views();
    check('FB4333', 'V2-3 (F2, edge) partly delivered: ORD-E3 takes 3 of k3, 2 delivered; ORD-K3 hard deleted; hard-delete-order ORD-E3 is refused (400, the text names 2 delivered units), nothing changed: PO-K3-1 ORD-E3 136.80 / 136.80; the views agree',
      okAll(t.s) && p.s === 200 && h.s === 200 && r.s === 400 && /\b2 /.test(String(r.j && r.j.error)) && poOf(v1, PO(3)) === 'ORD-E3:136.8/136.8' && viewsSame(v0, v1, PO(3)) && agree(v1), { r: brief(r), v1: pre(v1, PO(3)) }); }
  { const t = await takeIn(4, 4, 3, 0); const p = await pay(228, PO(4)); const h = await hd('ok4'); const v0 = await views(); const r = await hd('oe4'); const v1 = await views();
    check('FB4334', 'V2-4 (F2, negative) nothing delivered: ORD-E4 takes 3 of k4 (not delivered), PO-K4-1 paid 228.00; ORD-K4 hard deleted; hard-delete-order ORD-E4 is allowed (200) as before: no row stays on PO-K4-1, the 136.80 of the undelivered units goes to the supplier general wallet, money paid out unchanged; the views agree',
      okAll(t.s) && p.s === 200 && h.s === 200 && r.s === 200 && poOf(v1, PO(4)) === '' && r2(v1.posGen - v0.posGen) === 136.8 && v1.out === v0.out && agree(v1), { r: brief(r), v0: pre(v0, PO(4)), v1: pre(v1, PO(4)) }); }
  { const t = await takeIn(5, 5, 3, 3); const p = await pay(228, PO(5)); const c = await cancel('ok5'); const v0 = await views(); const r = await hd('oe5'); const v1 = await views(); const rec = keptOf(await order('ok5'), 'oe5')[0];
    check('FB4335', 'V2-5 (F2 neighbour) the stock order cancelled but not deleted: ORD-E5 takes 3 of k5, delivered, paid; reject-order ORD-K5; hard-delete-order ORD-E5 is allowed (200) as in v1.0001343: ORD-K5 keeps the 3 delivered units as a kept delivered PO with their 136.80 (PO-K5-1 rej_ORD-K5 136.80 / 136.80); payable and wallet unchanged; the views agree',
      okAll(t.s) && p.s === 200 && c.s === 200 && r.s === 200 && rec && r2(rec.quantity) === 3 && poOf(v1, PO(5)) === 'rej_ORD-K5:136.8/136.8' && v1.apPay === v0.apPay && v1.posGen === v0.posGen && agree(v1), { r: brief(r), v0: pre(v0, PO(5)), v1: pre(v1, PO(5)) }); }
  { const t = await takeIn(6, 6, 3, 3); const p = await pay(228, PO(6)); const h = await hd('ok6'); const v0 = await views(); const c = await cancel('oe6'); const v1 = await views(); const r = await hd('oe6'); const v2 = await views();
    check('FB4336', 'V2-6 (F2 neighbour) the order can still be cancelled: ORD-E6 takes 3 of k6, delivered, paid; ORD-K6 hard deleted; reject-order ORD-E6 (200): the 3 delivered units stay owed with their money (PO-K6-1 rej_ORD-E6 136.80 / 136.80), payable unchanged; a hard delete after it is refused (400) and changes nothing; the views agree',
      okAll(t.s) && p.s === 200 && h.s === 200 && c.s === 200 && r.s === 400 && poOf(v1, PO(6)) === 'rej_ORD-E6:136.8/136.8' && v1.apPay === v0.apPay && viewsSame(v1, v2, PO(6)) && agree(v1) && agree(v2), { c: brief(c), r: brief(r), v0: pre(v0, PO(6)), v1: pre(v1, PO(6)) }); }
  // ---------- F4: a removed in-transit entry sent back by a stale copy is not stored again ----------
  { const t = await takeIn(7, 7, 3, 0); const p = await pay(228, PO(7)); const snap = await order('oe7'); const c = await cancel('ok7'); const e = await entryOf('oe7', 'ok7');
    const rm = await act('oe7', 'remove-component', { itemId: 'ie7', compId: e && e.id }); const v0 = await views(); const cur = await order('oe7');
    const r = await req('PUT', '/api/v1/orders/oe7', { ...cur, items: snap.items }); const v1 = await views(); const back = parts(await order('oe7')).filter(x => x.id === (e && e.id) || x.description === (e && e.description));
    check('FB4337', 'V2-7 (F4, the reported case) ORD-E7 takes 3 of k7 (not delivered), PO-K7-1 paid 228.00; ORD-K7 cancelled; ORD-E7\'s entry removed (its 136.80 to the wallet); a stale save of ORD-E7 that still carries the entry: 200, the entry is not stored again (no ORDERED part with no PO), the payable unchanged (before the fix: +136.80); the views agree',
      okAll(t.s) && p.s === 200 && c.s === 200 && rm.s === 200 && r.s === 200 && back.length === 0 && v1.apPay === v0.apPay && v1.apComm === v0.apComm && agree(v1), { r: brief(r), back: back.map(x => [x.id, x.status, x.quantity]), v0: pre(v0, PO(7)), v1: pre(v1, PO(7)) }); }
  { const t = await takeIn(8, 8, 3, 0); const p = await pay(228, PO(8)); const snap = await order('oe8'); const c = await cancel('ok8'); const e = await entryOf('oe8', 'ok8');
    const rm = await act('oe8', 'remove-component', { itemId: 'ie8', compId: e && e.id }); const v0 = await views();
    const r = await req('PUT', '/api/v1/orders/oe8/items/ie8', JSON.parse(JSON.stringify(snap.items[0]))); const v1 = await views(); const back = parts(await order('oe8')).filter(x => x.description === (e && e.description));
    check('FB4338', 'V2-8 (F4) the same echo through a stale line edit (PUT /api/v1/orders/oe8/items/ie8 with the line as read before the removal): 200 (before the fix: the echo was stored, then line edits were refused by the PO lock), the entry not stored again, the payable unchanged; the views agree',
      okAll(t.s) && p.s === 200 && c.s === 200 && rm.s === 200 && r.s === 200 && back.length === 0 && v1.apPay === v0.apPay && agree(v1), { r: brief(r), back: back.map(x => [x.id, x.status]), v1: pre(v1, PO(8)) }); }
  { const t = await takeIn(9, 9, 3, 0); const snap = await order('oe9'); const e = await entryOf('oe9', 'ok9'); const rm = await act('oe9', 'remove-component', { itemId: 'ie9', compId: e && e.id });
    const v0 = await views(); const cur = await order('oe9'); const r = await req('PUT', '/api/v1/orders/oe9', { ...cur, items: snap.items }); const v1 = await views(); const back = parts(await order('oe9')).filter(x => x.description === (e && e.description));
    check('FB4339', 'V2-9 (F4) no money and the stock order live: ORD-E9 takes 3 of k9 (not delivered, nothing paid), the entry removed (units back on k9); a stale save that carries the entry: 200, not stored again, payable unchanged (PO-K9-1 ORD-K9 228.00 / 0); the views agree',
      okAll(t.s) && rm.s === 200 && r.s === 200 && back.length === 0 && v1.apPay === v0.apPay && poOf(v1, PO(9)) === 'ORD-K9:228/0' && agree(v1), { r: brief(r), back: back.map(x => [x.id, x.status]), v1: pre(v1, PO(9)) }); }
  { const t = await takeIn(10, 10, 3, 0); const snap = await order('oe10'); const c = await cancel('ok10'); const r1 = await rb('oe10'); const v0 = await views();
    const r = await req('PUT', '/api/v1/orders/oe10', { ...(await order('oe10')), items: snap.items }); const v1 = await views(); const o = await order('oe10');
    const back = parts(o).filter(x => x.allocatedFromStockOrderId === 'ok10' || (x.status === 'ORDERED' && !x.poNumber));
    check('FB4340', 'V2-10 (F4) the entry left by rollback-to-logged: ORD-E10 takes 3 of k10 (not delivered); ORD-K10 cancelled; ORD-E10 rolled back; a stale save of ORD-E10 that carries the old entry: 200, no ORDERED part with no PO stored, payable unchanged; the views agree',
      okAll(t.s) && c.s === 200 && r1.s === 200 && r.s === 200 && back.length === 0 && v1.apPay === v0.apPay && agree(v1), { r1: brief(r1), r: brief(r), back: back.map(x => [x.id, x.status, x.poNumber]), v1: pre(v1, PO(10)) }); }
  { const a = await takeIn(11, 11, 2, 0); const e1 = await entryOf('oe11', 'ok11'); const r1 = await act('oe11', 'remove-component', { itemId: 'ie11', compId: e1 && e1.id });
    const b = await takeIn(11, 11, 2, 0); const f = await order('oe11'); const v0 = await views(); const r = await req('PUT', '/api/v1/orders/oe11', f); const v1 = await views(); const e2 = await entryOf('oe11', 'ok11');
    check('FB4341', 'V2-11 (F4, positive) ORD-E11 takes 2 of k11, removes it, then takes 2 again (a new entry); a fresh save of ORD-E11 keeps the new entry (2 of k11, PO-K11-1) and its stock link; PO-K11-1 ORD-E11 91.20 + ORD-K11 136.80 unchanged; the views agree',
      okAll(a.s) && r1.s === 200 && okAll(b.s) && r.s === 200 && e2 && e2.id !== (e1 && e1.id) && r2(e2.quantity) === 2 && poOf(v1, PO(11)) === poOf(v0, PO(11)) && v1.apPay === v0.apPay && agree(v1), { r: brief(r), v0: pre(v0, PO(11)), v1: pre(v1, PO(11)) }); }
  // ---------- round 1343 stale-save fix (dropLeftEntryEchoes), one more scenario ----------
  { const t = await takeIn(12, 12, 3, 3); const p = await pay(228, PO(12)); const snap = await order('oe12'); const r1 = await rb('oe12'); const v0 = await views(); const a0 = await kp(12);
    const r = await req('PUT', '/api/v1/orders/oe12', { ...(await order('oe12')), items: snap.items }); const v1 = await views(); const a1 = await kp(12); const o = await order('oe12');
    const back = parts(o).filter(x => x.allocatedFromStockOrderId === 'ok12' || x.description === (snap.items[0].components || []).find(c => c && c.allocatedFromStockOrderId === 'ok12')?.description);
    check('FB4342', 'V2-12 (round 1343 stale-save fix, fifth scenario) ORD-E12 takes 3 of k12, all delivered, PO-K12-1 paid 228.00 (136.80 on the entry); rollback-to-logged ORD-E12 (the units and money back on the live k12, k12 5 / 3 received); a stale save of ORD-E12 that still carries the delivered entry: 200, the entry is not stored again, k12 still 5 / 3 received, PO-K12-1 ORD-K12 228.00 / 228.00, payable unchanged; the views agree',
      okAll(t.s) && p.s === 200 && r1.s === 200 && r.s === 200 && back.length === 0 && kq(a0).slice(0, 2).join() === '5,3' && kq(a1).slice(0, 2).join() === '5,3' && poOf(v1, PO(12)) === 'ORD-K12:228/228' && v1.apPay === v0.apPay && agree(v1),
      { r: brief(r), back: back.map(x => [x.id, x.status]), a0: kq(a0), a1: kq(a1), v1: pre(v1, PO(12)) }); }
  // ---------- F3 (judged, no change): reopening a cancelled stock order loses nothing owed ----------
  { const a = await takeIn(13, 13, 2, 2), b = await takeIn(13, 14, 2, 0); const p = await pay(228, PO(13)); const c = await cancel('ok13'); const v0 = await views(); const i0 = await invOf(13);
    const r = await rb('ok13'); const v1 = await views(); const i1 = await invOf(13); const k = await order('ok13');
    check('FB4343', 'V2-13 (F3) ORD-E13 takes 2 of k13 (delivered), ORD-E14 takes 2 (not delivered), PO-K13-1 paid 228.00; reject-order ORD-K13 (its undelivered part becomes PENDING_OFFER, its 45.60 to the wallet); rollback-to-logged ORD-K13 (reopen): 200; the PENDING_OFFER part is cleared with the plan (no PO, no money, no stock), PO-K13-1 rows (ORD-E13 91.20 / 91.20, ORD-E14 91.20 / 91.20), payable, committed, wallet and inventory inK13 unchanged; the views agree',
      okAll(a.s) && okAll(b.s) && p.s === 200 && c.s === 200 && r.s === 200 && k && k.status === 'LOGGED' && poOf(v1, PO(13)) === 'ORD-E13:91.2/91.2 ORD-E14:91.2/91.2' && viewsSame(v0, v1, PO(13)) && v1.apComm === v0.apComm && i1.join() === i0.join() && agree(v1),
      { r: brief(r), i0, i1, v0: pre(v0, PO(13)), v1: pre(v1, PO(13)) }); }
  { const p = await pay(228, PO(15)); const c = await cancel('ok15'); const v0 = await views(); const r = await rb('ok15'); const v1 = await views();
    check('FB4344', 'V2-14 (F3; end of section V) ORD-K15 with no holder, PO-K15-1 paid 228.00, cancelled (nothing delivered: no row on PO-K15-1, 228.00 in the wallet) and reopened (rollback-to-logged, 200): nothing owed changes, wallet unchanged; the views agree',
      p.s === 200 && c.s === 200 && r.s === 200 && poOf(v1, PO(15)) === '' && viewsSame(v0, v1, PO(15)) && agree(v1), { r: brief(r), v0: pre(v0, PO(15)), v1: pre(v1, PO(15)) }); }
}
