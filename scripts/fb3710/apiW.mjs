// FB3710 section W (round 1345, sheet FB3701 ids FB4345-FB4366): seed variant t, two private servers (W1, W2). Beta Metals (supb) stock
// POs PO-K<k>-1 5 x 40 + 14 % = 228; ORD-E<n> takes units of stock part k<k> (ORD-K<k>) while still in transit. Prints PASS/FAIL lines only.
// Fixes checked (stock: units delivered on a stock PO never more or less than the PO; reservations = what live orders hold):
//  O1  the admin hard delete gives back every stock-row reservation the order holds (an in-transit entry delivered on it too).
//  O2  (round 2) on the admin hard delete the units production used stay used: never stock part quantity again (not free stock, not to
//      be received again); they stay on the stock part's PO. Delivered units production did not use come back received (round 1 brought
//      the used ones back received too: free stock that did not exist).
//  O3  an in-transit allocation takes only the units still to be delivered on the stock part (received units are free stock).
// Every money step checks that the views agree (agree(), the same reading as sections T, U and V).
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
// ---- section W helpers
const consume = (n, e, q) => act('oe' + n, 'consume-factory-component', { itemId: 'ie' + n, compId: e && e.id, qty: q });
const recvE = (n, e, q) => act('oe' + n, 'receive-component', { itemId: 'ie' + n, compId: e && e.id, qty: q });
const ks = async (k) => { const a = await kp(k); return { q: r2(a.c && a.c.quantity), r: r2(a.c && a.c.receivedQty), st: a.c && a.c.status, so: a.o && a.o.status, inv: await invOf(k) }; };
const entOf = async (n, k) => parts(await order('oe' + n)).filter(c => c.allocatedFromStockOrderId === 'ok' + k).map(c => [r2(c.quantity), r2(c.receivedQty), c.status, c.source]);
// the stock-row reservation each live order holds (the reconcile rule) summed per row inK<k>, against the stored figure
const resOf = (o) => { const m = {}; if (!o || o.status === 'REJECTED') return m; const so = /^STOCK-/.test(o.customerReferenceNumber || '');
  for (const it of o.items || []) for (const c of it.components || []) { if (!c || !c.inventoryItemId) continue; let q = 0;
    if (((c.status === 'RECEIVED' && !so) || c.status === 'RESERVED' || c.source === 'STOCK') && c.source !== 'CONSUMED') q = Math.max(0, (c.quantity || 0) - (c.consumedQty || 0));
    else if (c.source === 'PROCUREMENT' && !so && (c.receivedQty || 0) > 0 && !c.forStock && !['CANCELLED', 'ORDERED_FOR_STOCK', 'Manufactured', 'STOCKED'].includes(c.status)) q = Math.min(c.receivedQty || 0, c.quantity || 0);
    m[c.inventoryItemId] = (m[c.inventoryItemId] || 0) + q; } return m; };
const resBad = async () => { const sum = {}; (await orders()).forEach(o => { const m = resOf(o); Object.keys(m).forEach(x => { sum[x] = (sum[x] || 0) + m[x]; }); });
  const inv = (await req('GET', '/api/v1/inventory')).j || []; return inv.filter(x => /^inK/.test(x.id) && r2(x.quantityReserved) !== r2(sum[x.id] || 0)).map(x => [x.id, r2(x.quantityReserved), r2(sum[x.id] || 0)]); };
// the stock order receives `a` then `b` more units of its own part
const recvAB = async (k, a, b) => { const x = await recvK(k, a); const y = b > 0 ? await recvK(k, b) : { s: 0 }; return [x.s, y.s]; };

if (SEC === 'W1') {
  // ---------- O1: the hard delete gives back the reservation of a delivered in-transit entry ----------
  { await takeIn(1, 1, 3, 3); const i0 = await invOf(1); const h = await hd('oe1'); const s1 = await ks(1); const rb_ = await resBad();
    check('FB4345', 'W1-1 (O1, the reported case) ORD-E1 takes 3 of k1, all 3 delivered on its entry (inventory inK1 3 on hand / 3 reserved); hard-delete-order ORD-E1: inK1 3 on hand / 0 reserved, k1 quantity 5 with 3 received, every inK row reserves what live orders hold',
      i0.join() === '3,3' && h.s === 200 && s1.inv.join() === '3,0' && s1.q === 5 && s1.r === 3 && rb_.length === 0, { i0, h: brief(h), s1, rb_ }); }
  { const t = await takeIn(2, 2, 3, 2); const c = await consume(2, t.e, 1); const i0 = await invOf(2); const h = await hd('oe2'); const s1 = await ks(2);
    check('FB4346', 'W1-2 (O1, edge) ORD-E2 takes 3 of k2, 2 delivered, production uses 1 (inK2 1 on hand / 2 reserved); hard-delete-order ORD-E2: inK2 1 on hand / 0 reserved',
      c.s === 200 && i0.join() === '1,2' && h.s === 200 && s1.inv.join() === '1,0', { c: brief(c), i0, h: brief(h), s1 }); }
  { const sp = await act('oe3', 'set-production-type', { itemId: 'ie3', type: 'TRADING' }); await takeIn(3, 3, 3, 3); const i0 = await invOf(3); const h = await hd('oe3'); const s1 = await ks(3);
    check('FB4347', 'W1-3 (O1, variant) TRADING line: ORD-E3 takes 3 of k3, all delivered; hard-delete-order ORD-E3: inK3 3 on hand / 0 reserved, k3 3 received',
      sp.s === 200 && i0.join() === '3,3' && h.s === 200 && s1.inv.join() === '3,0' && s1.r === 3, { sp: brief(sp), i0, h: brief(h), s1 }); }
  { await takeIn(4, 4, 2, 2); await takeIn(4, 5, 2, 2); const i0 = await invOf(4); const h = await hd('oe5'); const s1 = await ks(4); const e4 = await entOf(4, 4); const rb_ = await resBad();
    check('FB4348', 'W1-4 (O1, neighbour) ORD-E4 and ORD-E5 each take 2 of k4, both delivered (inK4 4 / 4 reserved); hard-delete-order ORD-E5 gives back only its 2: inK4 4 on hand / 2 reserved (ORD-E4 keeps its 2), k4 2 received',
      i0.join() === '4,4' && h.s === 200 && s1.inv.join() === '4,2' && s1.r === 2 && JSON.stringify(e4) === JSON.stringify([[2, 2, 'RESERVED', 'PROCUREMENT']]) && rb_.length === 0, { i0, h: brief(h), s1, e4, rb_ }); }
  { await takeIn(5, 6, 3, 0); const h = await hd('oe6'); const s1 = await ks(5); const x = await recvK(5, 5); const s2 = await ks(5);
    check('FB4349', 'W1-5 (O1/O2, negative) ORD-E6 takes 3 of k5, nothing delivered; hard-delete-order ORD-E6: inK5 0 / 0, k5 quantity 5 with 0 received; ORD-K5 receives its 5 (200): inK5 5 / 0, k5 STOCKED, ORD-K5 FULFILLED',
      h.s === 200 && s1.inv.join() === '0,0' && s1.q === 5 && s1.r === 0 && x.s === 200 && s2.inv.join() === '5,0' && s2.st === 'STOCKED' && s2.so === 'FULFILLED', { h: brief(h), s1, x: brief(x), s2 }); }
  { await takeIn(6, 7, 3, 3); const c = await cancel('oe7'); const i0 = await invOf(6); const h = await hd('oe7'); const s1 = await ks(6); const rc = await recvAB(6, 2, 1); const s2 = await ks(6); const rb_ = await resBad();
    check('FB4350', 'W1-6 (O1/O2, neighbour) ORD-E7 takes 3 of k6, delivered; reject-order ORD-E7 (the goods go to free stock: inK6 3 / 0); hard-delete-order ORD-E7: inK6 stays 3 / 0, k6 3 received; ORD-K6 receives 2 (200), 1 more refused (400): inK6 5 / 0',
      c.s === 200 && i0.join() === '3,0' && h.s === 200 && s1.inv.join() === '3,0' && s1.r === 3 && rc.join() === '200,400' && s2.inv.join() === '5,0' && rb_.length === 0, { c: brief(c), i0, h: brief(h), s1, rc, s2, rb_ }); }
  // ---------- O2 (round 2): units production used stay used (never stock, never delivered again) ----------
  { const t = await takeIn(7, 8, 3, 3); const c = await consume(8, t.e, 3); const h = await hd('oe8'); const s1 = await ks(7); const rc = await recvAB(7, 2, 1); const s2 = await ks(7);
    check('FB4351', 'W1-7 (O2, the reported case) ORD-E8 takes 3 of k7, all 3 delivered and used by production; hard-delete-order ORD-E8: k7 quantity 2 with 0 received (the 3 used units stay used; a1bdaa9: 5 / 0, 8 deliverable on a PO of 5; round 1: 5 / 3, free stock that did not exist); ORD-K7 receives 2 (200), 1 more refused (400); inK7 2 on hand / 0 reserved (5 delivered, 3 used), k7 STOCKED',
      c.s === 200 && h.s === 200 && s1.q === 2 && s1.r === 0 && s1.inv.join() === '0,0' && rc.join() === '200,400' && s2.r === 2 && s2.inv.join() === '2,0' && s2.st === 'STOCKED', { c: brief(c), h: brief(h), s1, rc, s2 }); }
  { const t = await takeIn(8, 9, 3, 2); await consume(9, t.e, 1); const h = await hd('oe9'); const s1 = await ks(8); const rc = await recvAB(8, 3, 1); const s2 = await ks(8);
    check('FB4352', 'W1-8 (O2, edge) ORD-E9 takes 3 of k8, 2 delivered, 1 used; hard-delete-order ORD-E9: k8 quantity 4 with 1 received (the unused delivered unit; the used one stays used); ORD-K8 receives 3 (200), 1 more refused (400); inK8 4 on hand / 0 reserved (5 delivered, 1 used)',
      h.s === 200 && s1.q === 4 && s1.r === 1 && s1.inv.join() === '1,0' && rc.join() === '200,400' && s2.r === 4 && s2.inv.join() === '4,0', { h: brief(h), s1, rc, s2 }); }
  { const t = await takeIn(9, 10, 3, 3); await consume(10, t.e, 3); const r = await rb('oe10'); const s0 = await ks(9); const x = await recvK(9, 2); const h = await hd('oe10'); const s1 = await ks(9); const y = await recvK(9, 1); const s2 = await ks(9);
    check('FB4353', 'W1-9 (O2, sibling route) ORD-E10 takes 3 of k9, all delivered and used; rollback-to-logged ORD-E10 (k9 quantity 2, as before); ORD-K9 receives 2 (200); hard-delete-order ORD-E10: k9 stays quantity 2 with 2 received, STOCKED (a1bdaa9: 5 / 2, 3 more receivable; round 1: 5 / 5, 3 free units that did not exist); 1 more refused (400); inK9 2 on hand',
      r.s === 200 && s0.q === 2 && s0.r === 0 && x.s === 200 && h.s === 200 && s1.q === 2 && s1.r === 2 && s1.st === 'STOCKED' && y.s === 400 && s2.inv.join() === '2,0', { r: brief(r), s0, x: brief(x), h: brief(h), s1, y: brief(y), s2 }); }
  { const t = await takeIn(10, 11, 3, 3); await consume(11, t.e, 1); const rc0 = await act('oe11', 'remove-component', { itemId: 'ie11', compId: t.e && t.e.id }); const s0 = await ks(10); const h = await hd('oe11'); const s1 = await ks(10); const rc = await recvAB(10, 2, 1); const s2 = await ks(10);
    check('FB4354', 'W1-10 (O2, sibling route) ORD-E11 takes 3 of k10, all delivered, 1 used; remove-component of the entry (k10 quantity 4 with 2 received, as before); hard-delete-order ORD-E11: k10 stays quantity 4 with 2 received (the used unit stays used); ORD-K10 receives 2 (200), 1 more refused (400); inK10 4 on hand',
      rc0.s === 200 && s0.q === 4 && s0.r === 2 && h.s === 200 && s1.q === 4 && s1.r === 2 && rc.join() === '200,400' && s2.inv.join() === '4,0', { rc0: brief(rc0), s0, h: brief(h), s1, rc, s2 }); }
  { const t = await takeIn(11, 12, 3, 3); await consume(12, t.e, 3); const c = await cancel('oe12'); const h = await hd('oe12'); const s1 = await ks(11); const rc = await recvAB(11, 2, 1); const s2 = await ks(11);
    check('FB4355', 'W1-11 (O2, cancelled holder) ORD-E12 takes 3 of k11, all delivered and used; reject-order ORD-E12; hard-delete-order ORD-E12: k11 quantity 2 with 0 received (the 3 used units stay used; a1bdaa9: 5 / 0); ORD-K11 receives 2 (200), 1 more refused (400); inK11 2 on hand',
      c.s === 200 && h.s === 200 && s1.q === 2 && s1.r === 0 && rc.join() === '200,400' && s2.inv.join() === '2,0', { c: brief(c), h: brief(h), s1, rc, s2 }); }
  { const t = await takeIn(12, 13, 3, 3); await consume(13, t.e, 3); const r = await rb('oe13'); const s0 = await ks(12); const rc = await recvAB(12, 2, 1); const s2 = await ks(12);
    check('FB4356', 'W1-12 (O2, neighbour unchanged) ORD-E13 takes 3 of k12, all delivered and used; rollback-to-logged ORD-E13 without a hard delete: k12 quantity 2 with 0 received (the used units stay with ORD-E13, as before); ORD-K12 receives 2 (200), 1 more refused (400); k12 STOCKED, ORD-K12 FULFILLED, inK12 2 on hand',
      r.s === 200 && s0.q === 2 && s0.r === 0 && rc.join() === '200,400' && s2.st === 'STOCKED' && s2.so === 'FULFILLED' && s2.inv.join() === '2,0', { r: brief(r), s0, rc, s2 }); }
  { const t = await takeIn(13, 14, 3, 2); await consume(14, t.e, 2); const p = await pay(228, PO(13)); const v0 = await views(); const h = await hd('oe14'); const v1 = await views(); const s1 = await ks(13); const x = await recvK(13, 3); const v2 = await views();
    check('FB4357', 'W1-13 (O2, money) ORD-E14 takes 3 of k13, 2 delivered and used, PO-K13-1 paid 228.00; hard-delete-order ORD-E14: PO-K13-1 ORD-K13 228.00 / 228.00, payable and supplier general wallet unchanged, k13 quantity 3 with 0 received (the 2 used units stay used, still on the PO); ORD-K13 receives 3 (200); the views agree at every step',
      p.s === 200 && h.s === 200 && poOf(v1, PO(13)) === 'ORD-K13:228/228' && v1.apPay === v0.apPay && v1.posGen === v0.posGen && v2.apPay === v0.apPay && s1.q === 3 && s1.r === 0 && x.s === 200 && agree(v0) && agree(v1) && agree(v2), { h: brief(h), s1, x: brief(x), v0: pre(v0, PO(13)), v1: pre(v1, PO(13)), v2: pre(v2, PO(13)) }); }
  { const rb_ = await resBad(); const v = await views();
    check('FB4358', 'W1-14 (O1, end of W1) every stock row inK1-inK15 reserves exactly what the live orders hold; the supplier views agree', rb_.length === 0 && agree(v), { rb_, v: short(v) }); }
}

if (SEC === 'W2') {
  // ---------- O3: an in-transit take never takes units the stock order already received ----------
  { const r0 = await recvK(1, 3); const t = await takeIn(1, 1, 3, 0); const o = await order('oe1'); const pl = parts(o).map(c => [r2(c.quantity), c.status]); const s1 = await ks(1);
    const x = await recvE(1, t.e, 3); const y = await recvE(1, await entryOf('oe1', 'ok1'), 2); const z = await recvK(1, 1); const s2 = await ks(1);
    check('FB4359', 'W2-1 (O3, the reported case) ORD-K1 receives 3 of its 5; ORD-E1 asks 3 of k1 in transit: 2 allocated in transit (ORDERED) and 1 left to procure (PENDING_OFFER); k1 quantity 3 with 3 received, STOCKED (round 2: nothing is due on k1 itself, its 2 other units are on the entry); the entry receiving 3 is refused (400), 2 accepted (200); ORD-K1 receiving 1 more refused (400); inK1 5 on hand / 2 reserved (5 delivered on a PO of 5; before: 6)',
      r0.s === 200 && t.s[0] === 200 && JSON.stringify(pl) === JSON.stringify([[2, 'ORDERED'], [1, 'PENDING_OFFER']]) && s1.q === 3 && s1.r === 3 && s1.st === 'STOCKED' && x.s === 400 && y.s === 200 && z.s === 400 && s2.inv.join() === '5,2', { r0: brief(r0), t: t.s, pl, s1, x: brief(x), y: brief(y), z: brief(z), s2 }); }
  { const r0 = await recvK(2, 4); const t = await takeIn(2, 2, 1, 0); const before = JSON.stringify(await order('ok2')); const n = await act('oe3', 'allocate-stock-component', { itemId: 'ie3', stockOrderId: 'ok2', stockCompId: 'k2', allocateQty: 1 }); const after = JSON.stringify(await order('ok2')); const e3 = await entOf(3, 2);
    const k2 = await ks(2);
    check('FB4360', 'W2-2 (O3, nothing left in transit; round 2) ORD-K2 receives 4; ORD-E2 takes 1 in transit (200): nothing is due on k2 itself, so k2 reads STOCKED (4 / 4); ORD-E3 asks 1 more: taken from received stock (200, RESERVED, source STOCK), k2 quantity 3, inK2 4 on hand / 1 reserved (never a second in-transit unit)',
      r0.s === 200 && t.s[0] === 200 && n.s === 200 && JSON.stringify(e3) === JSON.stringify([[1, 0, 'RESERVED', 'STOCK']]) && k2.q === 3 && k2.st === 'STOCKED' && k2.inv.join() === '4,1', { n: brief(n), e3, k2 }); }
  { await takeIn(3, 4, 3, 3); await rb('oe4'); const s0 = await ks(3); const t = await takeIn(3, 5, 3, 0); const o = await order('oe5'); const pl = parts(o).map(c => [r2(c.quantity), c.status]); const x = await recvE(5, t.e, 2); const s2 = await ks(3);
    check('FB4361', 'W2-3 (O3, after units came back received) ORD-E4 takes 3 of k3, delivered, rolled back (k3 quantity 5 with 3 received, as in v1.0001344); ORD-E5 asks 3 in transit: 2 allocated (ORDERED) and 1 to procure; the entry receives its 2 (200); inK3 5 on hand / 2 reserved',
      s0.q === 5 && s0.r === 3 && t.s[0] === 200 && JSON.stringify(pl) === JSON.stringify([[2, 'ORDERED'], [1, 'PENDING_OFFER']]) && x.s === 200 && s2.inv.join() === '5,2', { s0, t: t.s, pl, x: brief(x), s2 }); }
  { const r0 = await recvK(4, 5); const t = await takeIn(4, 6, 3, 0); const e = await entOf(6, 4); const s1 = await ks(4);
    check('FB4362', 'W2-4 (O3 neighbour, unchanged) ORD-K4 receives all 5 (k4 STOCKED); ORD-E6 takes 3: allocated from received stock (RESERVED, source STOCK) as before; inK4 5 on hand / 3 reserved; k4 quantity 2',
      r0.s === 200 && t.s[0] === 200 && JSON.stringify(e) === JSON.stringify([[3, 0, 'RESERVED', 'STOCK']]) && s1.inv.join() === '5,3' && s1.q === 2, { e, s1 }); }
  { const t = await takeIn(5, 7, 3, 0); const e = await entOf(7, 5); const x = await recvK(5, 2); const y = await recvE(7, t.e, 3); const z = await recvK(5, 1); const s2 = await ks(5);
    check('FB4363', 'W2-5 (O3 neighbour, unchanged) nothing received yet: ORD-E7 takes 3 of k5 in transit (3 ORDERED, as before); ORD-K5 receives its 2 (200); the entry receives 3 (200); 1 more on ORD-K5 refused (400); inK5 5 on hand / 3 reserved',
      t.s[0] === 200 && JSON.stringify(e) === JSON.stringify([[3, 0, 'ORDERED', 'PROCUREMENT']]) && x.s === 200 && y.s === 200 && z.s === 400 && s2.inv.join() === '5,3', { e, x: brief(x), y: brief(y), z: brief(z), s2 }); }
  { const r0 = await recvK(6, 3); const a = await act('oe8', 'allocate-stock-component', { itemId: 'ie8', stockOrderId: 'ok6', stockCompId: 'k6', allocateQty: 3, remainderQty: 0 }); const pl = parts(await order('oe8')).map(c => [r2(c.quantity), c.status]);
    check('FB4364', 'W2-6 (O3, variant) Technical Review style request naming remainder 0: ORD-K6 receives 3; ORD-E8 asks 3 of k6 with remainderQty 0: 2 allocated in transit and the remainder raised to 1 (allocated + remainder = asked)',
      r0.s === 200 && a.s === 200 && JSON.stringify(pl) === JSON.stringify([[2, 'ORDERED'], [1, 'PENDING_OFFER']]), { a: brief(a), pl }); }
  { const r0 = await recvK(7, 2); const t = await takeIn(7, 9, 3, 0); const p = await pay(228, PO(7)); const v = await views(); const x = await recvE(9, t.e, 3); const s1 = await ks(7);
    check('FB4365', 'W2-7 (O3, money) ORD-K7 receives 2; ORD-E9 asks 3: all 3 allocated in transit (3 still to come); PO-K7-1 paid 228.00: PO-K7-1 rows ORD-E9 136.80 and ORD-K7 91.20 (228.00 in all, as before); the entry receives 3 (200); inK7 5 on hand / 3 reserved; the views agree',
      r0.s === 200 && t.s[0] === 200 && p.s === 200 && poOf(v, PO(7)) === 'ORD-E9:136.8/136.8 ORD-K7:91.2/91.2' && x.s === 200 && s1.inv.join() === '5,3' && agree(v), { t: t.s, v: pre(v, PO(7)), x: brief(x), s1 }); }
  { const rb_ = await resBad(); const v = await views();
    check('FB4366', 'W2-8 (end of W2) every stock row inK1-inK15 reserves exactly what the live orders hold; the supplier views agree', rb_.length === 0 && agree(v), { rb_, v: short(v) }); }
}
