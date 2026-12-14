// FB3710 section X (round 1345 round 2, sheet FB3701 ids FB4367-FB4384): seed variant t, three private servers (X1, X2, X3). Beta Metals
// (supb) stock POs PO-K<k>-1 5 x 40 + 14 % = 228 on ORD-K<k> (part k<k>, row inK<k>); ORD-E<n> takes units of k<k>. Prints PASS/FAIL only.
// Rules checked (stock): units production used never come back as stock or as units still to receive (they stay on the PO); the stock
// part receives exactly what the supplier still owes on it; it reads STOCKED only when nothing is due and with its stock row.
//  X1 (O2 round 2) the admin hard delete keeps used units used: in transit, taken from stock, after a rollback, a cancelled holder's
//     held entry, money, a neighbour holder's reservation.
//  X2 (N1) what the stock part may still receive = base - units live in-transit entries hold - received + used units it had received.
//  X3 (status) ORDERED while anything is due, STOCKED only when nothing is due and with its stock row; a drained part's restore books nothing.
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

const take = async (k, n, q) => (await act('oe' + n, 'allocate-stock-component', { itemId: 'ie' + n, stockOrderId: 'ok' + k, stockCompId: 'k' + k, allocateQty: q })).s;
const eOf = async (n, k) => parts(await order('oe' + n)).filter(c => c.allocatedFromStockOrderId === 'ok' + k).pop();
const useE = async (n, k, q) => (await consume(n, await eOf(n, k), q)).s;
const rcvE = async (n, k, q) => (await recvE(n, await eOf(n, k), q)).s;

if (SEC === 'X1') {
  { const t = await takeIn(1, 1, 3, 3); const u = await useE(1, 1, 3); const h = await hd('oe1'); const s1 = await ks(1); const rc = await recvAB(1, 2, 1); const s2 = await ks(1);
    const tk = await take(1, 2, 5); const e = await entOf(2, 1); const i1 = await invOf(1); const u2 = await useE(2, 1, 2); const i2 = await invOf(1);
    check('FB4367', 'X1-1 (O2 round 2, the reported case) ORD-E1 takes 3 of k1 in transit, all delivered and used; hard-delete-order ORD-E1: k1 quantity 2 with 0 received (round 1: 5 / 3); ORD-K1 receives 2 (200), 1 more refused (400), k1 STOCKED; ORD-E2 asks 5 of k1: 2 taken from stock (inK1 2 on hand / 2 reserved; round 1: 5 reserved with 2 on hand) and its use of 2 is accepted (inK1 0 / 0)',
      okAll(t.s) && u === 200 && h.s === 200 && s1.q === 2 && s1.r === 0 && rc.join() === '200,400' && s2.st === 'STOCKED' && tk === 200 && e.length && e[0][0] === 2 && e[0][3] === 'STOCK' && i1.join() === '2,2' && u2 === 200 && i2.join() === '0,0', { s1, rc, s2, tk, e, i1, u2, i2 }); }
  { const r = await recvK(2, 5); const t = await take(2, 3, 3); const u = await useE(3, 2, 1); const h = await hd('oe3'); const s1 = await ks(2); const tk = await take(2, 4, 4); const i1 = await invOf(2); const u2 = await useE(4, 2, 4); const i2 = await invOf(2);
    check('FB4368', 'X1-2 (O2 round 2, taken from stock, partly used) ORD-K2 receives 5; ORD-E3 takes 3 from stock, production uses 1; hard-delete-order ORD-E3: k2 quantity 4 (a1bdaa9 and round 1: 5 with 4 on hand), inK2 4 / 0; ORD-E4 takes all 4 from stock (4 / 4) and uses them (200, 0 / 0)',
      r.s === 200 && t === 200 && u === 200 && h.s === 200 && s1.q === 4 && s1.st === 'STOCKED' && tk === 200 && i1.join() === '4,4' && u2 === 200 && i2.join() === '0,0', { s1, tk, i1, u2, i2 }); }
  { await recvK(3, 5); const t = await take(3, 5, 3); const u = await useE(5, 3, 3); const r = await rb('oe5'); const s0 = await ks(3); const h = await hd('oe5'); const s1 = await ks(3); const i1 = await invOf(3); const x = await recvK(3, 1);
    check('FB4369', 'X1-3 (O2 round 2, from stock, rollback then hard delete) ORD-K3 receives 5; ORD-E5 takes 3 from stock and uses all 3; rollback-to-logged ORD-E5 (k3 quantity 2, as before); hard-delete-order ORD-E5: k3 stays quantity 2 (before: 5 with 2 on hand), inK3 2 / 0; nothing more receivable (400)',
      t === 200 && u === 200 && r.s === 200 && s0.q === 2 && h.s === 200 && s1.q === 2 && s1.st === 'STOCKED' && i1.join() === '2,0' && x.s === 400, { s0, s1, i1, x: brief(x) }); }
  { const t = await takeIn(4, 6, 5, 5); const u = await useE(6, 4, 2); const c = await cancel('oe6'); const h = await hd('oe6'); const s1 = await ks(4); const x = await recvK(4, 1); const tk = await take(4, 7, 3); const i1 = await invOf(4); const u2 = await useE(7, 4, 3);
    check('FB4370', 'X1-4 (O2 round 2, cancelled holder, held entry) ORD-E6 takes all 5 of k4 in transit, receives 5, uses 2; reject-order ORD-E6; hard-delete-order ORD-E6: k4 quantity 3 with 3 received, STOCKED with its stock row (round 1: 5 received); nothing more receivable (400); ORD-E7 takes the 3 from stock (inK4 3 / 3) and uses them (200)',
      okAll(t.s) && u === 200 && c.s === 200 && h.s === 200 && s1.q === 3 && s1.r === 3 && s1.st === 'STOCKED' && x.s === 400 && tk === 200 && i1.join() === '3,3' && u2 === 200, { s1, x: brief(x), tk, i1, u2 }); }
  { const t = await takeIn(5, 8, 3, 3); const u = await useE(8, 5, 3); const p = await pay(228, PO(5)); const v0 = await views(); const h = await hd('oe8'); const v1 = await views(); const s1 = await ks(5); const rc = await recvAB(5, 2, 1); const v2 = await views();
    check('FB4371', 'X1-5 (O2 round 2, money) ORD-E8 takes 3 of k5 in transit, all delivered and used; pay 228.00 naming PO-K5-1; hard-delete-order ORD-E8: PO-K5-1 ORD-K5 228.00 / 228.00 (the 3 used units stay on the PO), payable and supplier general wallet unchanged, k5 quantity 2 with 0 received; ORD-K5 receives 2 (200), 1 more refused (400); the views agree at every step',
      okAll(t.s) && u === 200 && p.s === 200 && h.s === 200 && poOf(v1, PO(5)) === 'ORD-K5:228/228' && poOf(v2, PO(5)) === 'ORD-K5:228/228' && v1.apPay === v0.apPay && v1.posGen === v0.posGen && v2.apPay === v0.apPay && s1.q === 2 && s1.r === 0 && rc.join() === '200,400' && agree(v0) && agree(v1) && agree(v2), { s1, rc, v0: pre(v0, PO(5)), v1: pre(v1, PO(5)), v2: pre(v2, PO(5)) }); }
  { await recvK(6, 5); const a = await take(6, 9, 2); const b = await take(6, 10, 2); const u = await useE(10, 6, 1); const c = await cancel('oe10'); const i0 = await invOf(6); const h = await hd('oe10'); const i1 = await invOf(6); const s1 = await ks(6); const u2 = await useE(9, 6, 2); const i2 = await invOf(6); const rb_ = await resBad();
    check('FB4372', 'X1-6 (O2 round 2 / reservations, neighbour) ORD-K6 receives 5; ORD-E9 and ORD-E10 take 2 each from stock; ORD-E10 uses 1 and is cancelled (inK6 4 / 2: ORD-E9 holds 2); hard-delete-order ORD-E10: inK6 stays 4 / 2 (nothing released twice), k6 quantity 2 = its free stock (4 on hand - 2 held by ORD-E9; the used unit stays used); ORD-E9 uses its 2 (200, 2 / 0); every row reserves what the live orders hold',
      a === 200 && b === 200 && u === 200 && c.s === 200 && i0.join() === '4,2' && h.s === 200 && i1.join() === '4,2' && s1.q === 2 && u2 === 200 && i2.join() === '2,0' && rb_.length === 0, { i0, i1, s1, u2, i2, rb_ }); }
}
if (SEC === 'X2') {
  { await takeIn(1, 1, 2, 2); const t2 = await take(1, 2, 2); const r1 = await recvK(1, 1); const t3 = await take(1, 3, 1); const r = await rb('oe2'); const s1 = await ks(1); const rc = await recvAB(1, 2, 1); const s2 = await ks(1); const rb_ = await resBad();
    check('FB4373', 'X2-1 (N1, the reported case) ORD-E1 takes 2 of k1 in transit, delivered; ORD-E2 takes 2 in transit; ORD-K1 receives 1; ORD-E3 takes that 1 from stock; rollback-to-logged ORD-E2 (undelivered): k1 ORDERED, quantity 2 with 1 received; ORD-K1 receives 2 (200; before: only 1, so 1 owed unit could never be received), 1 more refused (400); inK1 5 on hand / 3 reserved',
      t2 === 200 && r1.s === 200 && t3 === 200 && r.s === 200 && s1.st === 'ORDERED' && s1.q === 2 && s1.r === 1 && rc.join() === '200,400' && s2.st === 'STOCKED' && s2.inv.join() === '5,3' && rb_.length === 0, { s1, rc, s2, rb_ }); }
  { await takeIn(2, 4, 2, 2); await useE(4, 2, 2); await take(2, 5, 2); await recvK(2, 1); const t6 = await take(2, 6, 1); const u6 = await useE(6, 2, 1); const a = await rb('oe4'); const b = await rb('oe5'); const s1 = await ks(2); const rc = await recvAB(2, 2, 1); const s2 = await ks(2);
    check('FB4374', 'X2-2 (N1 with used units) ORD-E4 takes 2 of k2 in transit, delivered and used; ORD-E5 takes 2 in transit; ORD-K2 receives 1; ORD-E6 takes it from stock and uses it; rollback-to-logged ORD-E4 and ORD-E5: k2 receives 2 (200), 1 more refused (400): 5 delivered on PO-K2-1 (2 used on ORD-E4, 1 used on ORD-E6, 2 on hand)',
      t6 === 200 && u6 === 200 && a.s === 200 && b.s === 200 && rc.join() === '200,400' && s2.inv.join() === '2,0' && s2.st === 'STOCKED', { s1, rc, s2 }); }
  { const t8 = await take(3, 8, 2); const r3 = await recvK(3, 3); const t7 = await take(3, 7, 3); const u7 = await useE(7, 3, 3); const a = await rb('oe7'); const b = await rb('oe8'); const s1 = await ks(3); const rc = await recvAB(3, 2, 1); const s2 = await ks(3);
    check('FB4375', 'X2-3 (N1, used units the stock part had received) ORD-E8 takes 2 of k3 in transit; ORD-K3 receives its 3 (STOCKED); ORD-E7 takes the 3 from stock and uses them; rollback-to-logged ORD-E7 (the 3 used stay used) and ORD-E8 (undelivered): k3 ORDERED, 2 still due; ORD-K3 receives 2 (200), 1 more refused (400): 5 delivered, 3 used, inK3 2 on hand',
      t8 === 200 && r3.s === 200 && t7 === 200 && u7 === 200 && a.s === 200 && b.s === 200 && s1.st === 'ORDERED' && rc.join() === '200,400' && s2.inv.join() === '2,0' && s2.st === 'STOCKED', { s1, rc, s2 }); }
  { const t = await takeIn(4, 9, 3, 3); const r = await recvK(4, 2); const s1 = await ks(4); const x = await recvK(4, 1); const s2 = await ks(4);
    check('FB4376', 'X2-4 (N1, negative) ORD-E9 takes 3 of k4 in transit, delivered; ORD-K4 receives 2 (200, STOCKED, FULFILLED); 1 more refused (400, nothing changed): never more than PO-K4-1',
      okAll(t.s) && r.s === 200 && s1.st === 'STOCKED' && s1.so === 'FULFILLED' && x.s === 400 && /Left: 0/.test(brief(x)[1]) && JSON.stringify(s1) === JSON.stringify(s2), { s1, x: brief(x), s2 }); }
  { await takeIn(5, 10, 2, 2); await take(5, 11, 2); await recvK(5, 1); await take(5, 12, 1); const r = await rb('oe11'); const s0 = await ks(5); const t = await take(5, 13, 2); const e = await entOf(13, 5); const x = await rcvE(13, 5, 2); const s1 = await ks(5); const y = await recvK(5, 1);
    check('FB4377', 'X2-5 (N1, in-transit take) k5 with ORD-E10 2 delivered, 1 received and taken from stock by ORD-E12, ORD-E11 rolled back: k5 ORDERED with 2 due; ORD-E13 asks 2 of k5: both in transit (ORDERED; before: 1 and 1 to procure); its entry receives 2 (200); ORD-K5 receiving 1 more refused (400); inK5 5 on hand / 5 reserved',
      r.s === 200 && s0.st === 'ORDERED' && t === 200 && JSON.stringify(e) === JSON.stringify([[2, 0, 'ORDERED', 'PROCUREMENT']]) && x === 200 && y.s === 400 && s1.inv.join() === '5,5', { s0, e, x, s1, y: brief(y) }); }
  { const a = await recvK(6, 3); const s0 = await ks(6); const b = await recvK(6, 2); const c = await recvK(6, 1); const s1 = await ks(6); const v = await views(); const rb_ = await resBad();
    check('FB4378', 'X2-6 (N1 neighbour, unchanged; end of X2) a stock part never allocated: ORD-K6 receives 3 (ORDERED), 2 (STOCKED, FULFILLED), 1 more refused (400); inK6 5 / 0; every row reserves what the live orders hold; the views agree',
      a.s === 200 && s0.st === 'ORDERED' && b.s === 200 && c.s === 400 && s1.st === 'STOCKED' && s1.so === 'FULFILLED' && s1.inv.join() === '5,0' && rb_.length === 0 && agree(v), { s0, c: brief(c), s1, rb_ }); }
}
if (SEC === 'X3') {
  { await takeIn(1, 1, 2, 2); await take(1, 2, 2); await recvK(1, 1); await take(1, 3, 1); const s0 = await ks(1); const r = await rb('oe2'); const s1 = await ks(1); const k = await kp(1);
    check('FB4379', 'X3-1 (status, the reported case) k1 STOCKED by its own receipt of 1 while ORD-E2 holds 2 in transit; ORD-E3 takes the 1 (k1 drained); rollback-to-logged ORD-E2 (undelivered): k1 reads ORDERED (before: STOCKED) and nothing is booked: inK1 3 on hand / 3 reserved (before: 4 on hand, a unit that never came)',
      s0.st === 'DEPLETED' && r.s === 200 && s1.st === 'ORDERED' && s1.inv.join() === '3,3' && !(k.c && k.c.statusBeforeDepleted), { s0, s1 }); }
  { await takeIn(2, 4, 3, 3); await take(2, 5, 2); const r = await rb('oe4'); const s1 = await ks(2); const k = await kp(2); const t = await take(2, 6, 3); const e = await entOf(6, 2); const i1 = await invOf(2); const u = await useE(6, 2, 3);
    check('FB4380', 'X3-2 (stock row link) k2 never received itself: ORD-E4 takes 3 in transit, delivered, ORD-E5 takes 2; rollback-to-logged ORD-E4: k2 quantity 3 with 3 received, STOCKED with its stock row inK2 (round 1: no row); ORD-E6 takes 3 from stock (RESERVED, inK2 3 / 3; before: nothing reserved) and uses them (200)',
      r.s === 200 && s1.q === 3 && s1.r === 3 && s1.st === 'STOCKED' && Boolean(k.c && k.c.inventoryItemId === 'inK2') && t === 200 && e.length && e[0][3] === 'STOCK' && i1.join() === '3,3' && u === 200, { s1, row: k.c && k.c.inventoryItemId, t, e, i1, u }); }
  { await take(3, 7, 3); await recvK(3, 2); const s0 = await ks(3); await take(3, 8, 2); const m = await act('oe7', 'remove-component', { itemId: 'ie7', compId: ((await eOf(7, 3)) || {}).id }); const s1 = await ks(3); const rc = await recvAB(3, 3, 1); const s2 = await ks(3);
    check('FB4381', 'X3-3 (status back to ORDERED, removal) ORD-E7 takes 3 of k3 in transit; ORD-K3 receives its 2 (STOCKED); ORD-E8 takes them from stock; remove-component of ORD-E7s undelivered entry: k3 ORDERED with 3 due; ORD-K3 receives 3 (200), 1 more refused (400): STOCKED, inK3 5 / 2',
      s0.st === 'STOCKED' && m.s === 200 && s1.st === 'ORDERED' && rc.join() === '200,400' && s2.st === 'STOCKED' && s2.inv.join() === '5,2', { s0, m: brief(m), s1, rc, s2 }); }
  { await take(4, 9, 2); await recvK(4, 3); const s0 = await ks(4); const c = await cancel('oe9'); const s1 = await ks(4); const rc = await recvAB(4, 2, 1); const s2 = await ks(4);
    check('FB4382', 'X3-4 (status back to ORDERED, cancel) ORD-E9 takes 2 of k4 in transit; ORD-K4 receives its 3 (STOCKED); reject-order ORD-E9 (undelivered): k4 ORDERED with 2 due; ORD-K4 receives 2 (200), 1 more refused (400): STOCKED, ORD-K4 FULFILLED, inK4 5 / 0',
      s0.st === 'STOCKED' && c.s === 200 && s1.st === 'ORDERED' && rc.join() === '200,400' && s2.st === 'STOCKED' && s2.so === 'FULFILLED' && s2.inv.join() === '5,0', { s0, s1, rc, s2 }); }
  { await takeIn(5, 10, 5, 5); await useE(10, 5, 2); await cancel('oe10'); const h = await hd('oe10'); const s1 = await ks(5); const k = await kp(5); const t = await take(5, 11, 3); const i1 = await invOf(5); const u = await useE(11, 5, 3); const i2 = await invOf(5);
    check('FB4383', 'X3-5 (stock row from the inventory) ORD-E10 takes all 5 of k5 in transit, receives 5, uses 2, is cancelled and hard deleted: k5 quantity 3 with 3 received, STOCKED with row inK5 (found as the receipt does); ORD-E11 takes the 3 from stock (inK5 3 / 3) and uses them (200, 0 / 0)',
      h.s === 200 && s1.q === 3 && s1.r === 3 && s1.st === 'STOCKED' && Boolean(k.c && k.c.inventoryItemId === 'inK5') && t === 200 && i1.join() === '3,3' && u === 200 && i2.join() === '0,0', { s1, row: k.c && k.c.inventoryItemId, t, i1, u, i2 }); }
  { const a = await recvK(6, 2); const t = await take(6, 12, 2); const s0 = await ks(6); const b = await recvK(6, 1); const s1 = await ks(6); const t2 = await take(6, 13, 1); const e = await entOf(13, 6); const s2 = await ks(6); const v = await views(); const rb_ = await resBad();
    check('FB4384', 'X3-6 (neighbour; end of X3 and of section X) ORD-K6 receives 2; ORD-E12 takes 2 in transit: k6 still ORDERED (1 due); ORD-K6 receives 1: STOCKED (3 / 3); ORD-E13 takes 1 from stock (RESERVED, source STOCK), inK6 3 / 1; every row reserves what the live orders hold; the views agree',
      a.s === 200 && t === 200 && s0.st === 'ORDERED' && b.s === 200 && s1.st === 'STOCKED' && t2 === 200 && JSON.stringify(e) === JSON.stringify([[1, 0, 'RESERVED', 'STOCK']]) && s2.inv.join() === '3,1' && rb_.length === 0 && agree(v), { s0, s1, e, s2, rb_ }); }
}
