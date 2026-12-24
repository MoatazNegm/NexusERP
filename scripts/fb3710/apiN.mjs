// FB3710 section N (round 1340 critical batch; older faults found by the 1339 validator, also on v1.0001339):
// F1 (ERP-1340-F1, money): revert-po of a part whose supplier already delivered units dropped the whole PO from the AP and the supplier
//   ledger (part AWARDED without PO) while the delivered units stayed in free stock; money paid on the PO went to the supplier general
//   wallet. Now the delivered part of the PO stays owed: a kept PO record (keptOnPoRevert, order.keptSupplierPos) with the delivered
//   quantity, the paid money goes back onto it; refused for a service with delivered periods and a stock part already allocated.
// F2 (ERP-1340-F2, stored stock): convert-to-stock-order had no status check: on a received trading part it let go of the reservation while
//   the hub kept the units. Now only for parts whose goods have not arrived (400 English and Arabic otherwise); Cancel PO role gate.
// F3 (ERP-1340-F3, stored stock): a ready trading line's hub count was set to the full line quantity (line 4, one bought part of 2: hub 4);
//   now it follows the units that came.
// Seed variant 'n' (seed.mjs): the variant m data + the section N orders. ONE private test server (launch.sh). Prints PASS/FAIL lines only.
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const invAll = async () => { const r = await req('GET', '/api/v1/inventory'); return Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); };
const inv = async (id) => { const x = (await invAll()).find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const rowsOf = async (desc) => (await invAll()).filter(i => String(i.description || '') === desc).map(i => [Number(i.quantityInStock) || 0, Number(i.quantityReserved) || 0]);
const tot = async () => (await invAll()).reduce((s, i) => s + (Number(i.quantityInStock) || 0), 0);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const apB = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const x = ((r.j && r.j.bySupplier) || []).find(y => y.supplierName === 'Beta Metals'); return x ? [r2(x.committed), r2(x.paid), r2(x.payable)] : null; };
const apRowsOf = async (oid) => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); return ((r.j && r.j.byOrderSupplier) || []).filter(x => x.orderId === oid).map(x => [x.supplierName, r2(x.committed), r2(x.paid)]); };
const led = async () => { const r = await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1'); const s = r.j && r.j.summary; return s ? [r2(s.totalCommitted), r2(s.totalPaid), r2(s.overallBalance)] : [r.s]; };
const ledHas = async (po) => { const r = await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1'); return JSON.stringify(r.j || {}).includes('"' + po + '"'); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const full = (r) => String((r.j && (r.j.error || r.j.message)) || '');
const rowsRe = async (re) => (await invAll()).filter(i => re.test(String(i.description || '') + '|' + String(i.sku || ''))).map(i => [i.description, Number(i.quantityInStock) || 0, Number(i.quantityReserved) || 0]);
const ar = (r) => Boolean(r.j && typeof r.j.errorAr === 'string' && r.j.errorAr.includes('مرفوض'));
const CNT = ['hubReceivedQty', 'approvedForDispatchQty', 'dispatchedQty', 'deliveredQty'];
const ln = (o, iid) => { const l = o && (o.items || []).find(i => i && i.id === iid); return l ? CNT.map(f => Number(l[f]) || 0) : null; };
const pt = (o, pid) => { for (const it of (o && o.items) || []) for (const c of (it && it.components) || []) if (c && c.id === pid) return [c.status, c.poNumber || null, Number(c.receivedQty) || 0, Number(c.releasedToStockQty) || 0]; return null; };
const kp = (o) => ((o && o.keptSupplierPos) || []).map(c => [c.id, c.poNumber, Number(c.quantity) || 0, c.status, Boolean(c.keptOnPoRevert)]);
const st = (o) => o && o.status;
const logHas = (o, re) => Boolean(o && (o.logs || []).some(l => l && re.test(String(l.message || ''))));
const rcv = (oid, iid, pid, q, u = 'inv1') => act(oid, 'receive-component', { itemId: iid, compId: pid, qty: q }, u);
const rev = (oid, iid, pid, u = 'proc1') => act(oid, 'revert-po', { itemId: iid, componentId: pid, reason: 'made-up revert' }, u);
const cts = (oid, iid, pid, u = 'proc1') => act(oid, 'convert-to-stock-order', { itemId: iid, compId: pid }, u);
const appr = (oid, iid, q) => act(oid, 'approve-dispatch-receipt', { items: [{ itemId: iid, qty: q }] }, 'fin1');
const rel = (oid, iid, q) => act(oid, 'release-delivery', { items: [{ itemId: iid, qty: q }] }, 'inv1');
const ship = (oid, iid, q) => act(oid, 'ship-items', { items: [{ itemId: iid, qty: q }] });
const conf = (oid, iid, q) => act(oid, 'confirm-delivery', { items: [{ itemId: iid, qty: q }], podFilePath: 'uploads/pod/pod-1700000000000-1.pdf' /* NC7: upload-route shape (ERP-NC7-1) */ });
const PO1 = 68.4; // 2 x 30 x 1.14

// ---- F1 (money) ----
// N1 the reported case: full receipt, revert: the delivered PO stays owed
{
  const t0 = await tot(), a0 = await apB(), l0 = await led();
  const r = await rcv('nna1', 'inna1', 'na1', 2); const t1 = await tot(), a1 = await apB();
  const v = await rev('nna1', 'inna1', 'na1'); const o = await order('nna1'); const t2 = await tot(), a2 = await apB(), l2 = await led();
  const rows = await rowsOf('n valve a1'); const rowsAp = await apRowsOf('nna1');
  check('FB3890', 'N1 ORD-NA1: receipt of 2 200 (total +2); revert-po by proc1 200: na1 AWARDED without PO; a kept record PO-NA1-1 of 2 units (IN_STOCK, keptOnPoRevert) in keptSupplierPos; Beta Metals AP committed / payable and supplier ledger committed / balance unchanged (before: 68.40 less); PO-NA1-1 still in the supplier ledger; the AP row of ORD-NA1 commits 68.40; the 2 units free (row 2 / 0), total unchanged; a log line says the delivered PO was kept',
    r.s === 200 && t1 === t0 + 2 && v.s === 200 && same(pt(o, 'na1').slice(0, 2), ['AWARDED', null]) && same(kp(o), [['na1__kept_rv1', 'PO-NA1-1', 2, 'IN_STOCK', true]])
    && same(a2, a1) && same(a1, a0) && same(l2, l0) && await ledHas('PO-NA1-1') && same(rowsAp, [['Beta Metals', PO1, 0]]) && same(rows, [[2, 0]]) && t2 === t1 && logHas(o, /kept on revert/),
    { r: r.s, t: [t0, t1, t2], v: brief(v), p: pt(o, 'na1'), kp: kp(o), a: [a0, a1, a2], l: [l0, l2], rowsAp, rows });
}
// N2 follow-on: buy again on a new PO, receive, deliver: both POs owed, every unit counted once
{
  const t0 = await tot(), a0 = await apB();
  const po = await act('nna1', 'issue-po-batch', { components: ['na1'], poNumber: 'PO-NA1-2' }, 'proc1'); const a1 = await apB();
  const r = await rcv('nna1', 'inna1', 'na1', 2); const f = [await appr('nna1', 'inna1', 2), await rel('nna1', 'inna1', 2), await ship('nna1', 'inna1', 2), await conf('nna1', 'inna1', 2)].map(x => x.s);
  const o = await order('nna1'); const t1 = await tot(), a2 = await apB(); const rowsAp = await apRowsOf('nna1');
  check('FB3891', 'N2 ORD-NA1 after N1: new PO PO-NA1-2 200: Beta Metals committed and payable +68.40 (the new PO) and stay so after its receipt and the dispatch flow (200 each, DELIVERED 2 / 2 / 2 / 2); ORD-NA1 AP rows commit 136.80 (kept PO-NA1-1 + PO-NA1-2): 4 units received, 4 owed; total stock unchanged against N1 end (2 first units still free, the 2 new ones delivered)',
    po.s === 200 && a1[0] === r2(a0[0] + PO1) && a1[2] === r2(a0[2] + PO1) && same(a2, a1) && r.s === 200 && same(f, [200, 200, 200, 200]) && st(o) === 'DELIVERED' && same(ln(o, 'inna1'), [2, 2, 2, 2])
    && rowsAp.reduce((s, x) => s + x[1], 0) === r2(2 * PO1) && t1 === t0 && same(kp(o).length, 1),
    { po: po.s, a: [a0, a1, a2], r: r.s, f, st: st(o), l: ln(o, 'inna1'), rowsAp, t: [t0, t1] });
}
// N3 edge: partial receipt (1 of 2), revert by sourcing: only the delivered unit stays owed
{
  const a0 = await apB(); const r = await rcv('nna2', 'inna2', 'na2', 1); const v = await rev('nna2', 'inna2', 'na2', 'src1'); const o = await order('nna2'); const a1 = await apB();
  check('FB3892', 'N3 ORD-NA2: receipt of 1 of 2, revert-po by src1 200: kept record PO-NA2-1 of 1 unit (originalPoQuantity 2); na2 AWARDED with quantity 2; Beta Metals committed and payable 34.20 lower (the undelivered unit is no longer owed), not 68.40 lower; the 1 unit free',
    r.s === 200 && v.s === 200 && same(kp(o), [['na2__kept_rv1', 'PO-NA2-1', 1, 'IN_STOCK', true]]) && (o.keptSupplierPos[0].originalPoQuantity === 2) && pt(o, 'na2')[0] === 'AWARDED'
    && a1[0] === r2(a0[0] - 34.2) && a1[2] === r2(a0[2] - 34.2) && same(await rowsOf('n valve a2'), [[1, 0]]),
    { r: r.s, v: brief(v), kp: kp(o), a: [a0, a1] });
}
// N4 paid PO: the money paid on it stays on the delivered PO, not in the supplier general wallet
{
  const sp = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: PO1, orderId: 'nna3', moneyAccount: 'ma_bank' }, 'fin1');
  const spId = sp.j && (sp.j.id || (sp.j.payment && sp.j.payment.id));
  const a0 = await apB(), l0 = await led(); const r = await rcv('nna3', 'inna3', 'na3', 2); const v = await rev('nna3', 'inna3', 'na3'); const o = await order('nna3'); const a1 = await apB(), l1 = await led();
  const sps = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); const p = (Array.isArray(sps.j) ? sps.j : []).find(x => x.id === spId);
  const al = p ? (p.allocations || []).map(a => [a.componentId, r2(a.amount)]) : null; const adv = p ? r2(p.unallocatedAdvance) : null;
  const as = await req('GET', '/api/v1/finance/account-status?from=2026-01-01&to=2027-12-31', undefined, 'fin1'); const acc = ((as.j && as.j.accounts) || []).find(a => a.key === 'PO:nna3');
  check('FB3893', 'N4 ORD-NA3: supplier payment 68.40 on the order (allocated to na3); receipt 2 and revert-po 200: the allocation moves to the kept record na3__kept_rv1 (68.40), unallocated advance 0 (before: 68.40 back in the supplier general wallet); Beta Metals committed / paid / payable unchanged; supplier ledger unchanged; Account Status of PO ORD-NA3 closes at 0 (the kept PO money is a company cost, as on an order cancel)',
    sp.s === 200 && r.s === 200 && v.s === 200 && same(al, [['na3__kept_rv1', PO1]]) && adv === 0 && same(a1, a0) && same(l1, l0) && acc && r2(acc.closingBalance) === 0,
    { sp: sp.s, r: r.s, v: brief(v), al, adv, a: [a0, a1], l: [l0, l1], acc: acc && [acc.closingBalance, acc.entered, acc.paid] });
}
// N5 negative: a service with delivered periods and a stock purchase already allocated are refused, nothing changed
{
  const a0 = await apB(); const rs = await rcv('nns1', 'ins1', 'ns1', 2); const o0 = await order('nns1');
  const vs = await rev('nns1', 'ins1', 'ns1'); const o1 = await order('nns1'); const a1 = await apB();
  const rx = await rcv('nnsx', 'insx', 'nsx', 5); const al = await act('nnt1', 'allocate-stock-component', { itemId: 'innt1', stockOrderId: 'nnsx', stockCompId: 'nsx', allocateQty: 2 });
  const x0 = await order('nnsx'), i0 = await inv('inNSX'), a2 = await apB(); const vx = await rev('nnsx', 'insx', 'nsx'); const x1 = await order('nnsx'), i1 = await inv('inNSX'), a3 = await apB();
  check('FB3894', 'N5 ORD-NS1 service 2 of 3 months received: revert-po 400 (English names the delivered periods and PO Extension & Amendment, Arabic errorAr), ns1 keeps RUNNING_CONTRACT, PO-NS1-1, 2 received, no kept record, AP unchanged; ORD-NSX stock tubes 5 received, 2 allocated onto ORD-NT1: revert-po 400 (names the allocated units), nsx keeps status / PO, inNSX unchanged, AP unchanged',
    rs.s === 200 && vs.s === 400 && /already delivered/.test(full(vs)) && /PO Extension/.test(full(vs)) && ar(vs) && same(pt(o1, 'ns1'), pt(o0, 'ns1')) && pt(o1, 'ns1')[1] === 'PO-NS1-1' && kp(o1).length === 0 && same(a1, a0)
    && rx.s === 200 && al.s === 200 && vx.s === 400 && /allocated/.test(full(vx)) && ar(vx) && same(pt(x1, 'nsx'), pt(x0, 'nsx')) && kp(x1).length === 0 && same(i1, i0) && same(a3, a2),
    { rs: rs.s, vs: brief(vs), p: [pt(o0, 'ns1'), pt(o1, 'ns1')], a: [a0, a1, a2, a3], rx: rx.s, al: brief(al), vx: brief(vx), px: [pt(x0, 'nsx'), pt(x1, 'nsx')], i: [i0, i1] });
}
// N6 neighbours: ORDERED part nothing received (no kept record, the PO leaves the AP as before); manufacturing part and stock purchase
// without allocation received then reverted (kept like the trading part)
{
  const a0 = await apB(); const v4 = await rev('nna4', 'inna4', 'na4'); const o4 = await order('nna4'); const a1 = await apB();
  const rm = await rcv('nnm1', 'innm1', 'nm1', 2); const vm = await rev('nnm1', 'innm1', 'nm1'); const om = await order('nnm1'); const a2 = await apB();
  const ry = await rcv('nnsy', 'insy', 'nsy', 3); const vy = await rev('nnsy', 'insy', 'nsy'); const oy = await order('nnsy'); const a3 = await apB(); const iy = await inv('inNSY');
  check('FB3895', 'N6 neighbours: ORD-NA4 revert-po of an ORDERED part, nothing received: 200, AWARDED, no kept record, Beta Metals committed and payable 68.40 lower (unchanged rule); ORD-NM1 (manufacturing line) receipt 2 + revert 200: kept record PO-NM1-1 of 2, AP unchanged; ORD-NSY stock purchase receipt 3 + revert 200: kept record PO-NSY-1 of 3, AP unchanged, inNSY 3 free',
    v4.s === 200 && pt(o4, 'na4')[0] === 'AWARDED' && kp(o4).length === 0 && a1[0] === r2(a0[0] - PO1) && a1[2] === r2(a0[2] - PO1)
    && rm.s === 200 && vm.s === 200 && same(kp(om), [['nm1__kept_rv1', 'PO-NM1-1', 2, 'IN_STOCK', true]]) && same(a2, a1)
    && ry.s === 200 && vy.s === 200 && same(kp(oy), [['nsy__kept_rv1', 'PO-NSY-1', 3, 'IN_STOCK', true]]) && same(a3, a2) && same(iy, [3, 0]),
    { v4: brief(v4), kp4: kp(o4), a: [a0, a1, a2, a3], rm: rm.s, vm: brief(vm), kpm: kp(om), ry: ry.s, vy: brief(vy), kpy: kp(oy), iy });
}
// N7 roles, then siblings: the order cancel and the reopen keep the kept PO owed once; a second revert after a re-buy keeps a second record
{
  const rr = await rcv('nna6', 'inna6', 'na6', 2); const o0 = await order('nna6'); const a0 = await apB();
  const den = {}; for (const u of ['sales1', 'wh1', 'fin1', 'inv1', 'om1']) den[u] = (await rev('nna6', 'inna6', 'na6', u)).s; const o1 = await order('nna6'); const a1 = await apB();
  const r5 = await rcv('nna5', 'inna5', 'na5', 2); const v5 = await rev('nna5', 'inna5', 'na5'); const a2 = await apB();
  const c5 = await act('nna5', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const o5 = await order('nna5'); const a3 = await apB(); const ap5 = await apRowsOf('nna5');
  const rb5 = await act('nna5', 'rollback-to-logged', { reason: 'made-up reopen' }, 'adm1'); const o5b = await order('nna5'); const a4 = await apB();
  const v6 = await rev('nna6', 'inna6', 'na6', 'mgr1'); const p6 = await act('nna6', 'issue-po-batch', { components: ['na6'], poNumber: 'PO-NA6-2' }, 'proc1');
  const r6 = await rcv('nna6', 'inna6', 'na6', 2); const v6b = await rev('nna6', 'inna6', 'na6'); const o6 = await order('nna6'); const a5 = await apB();
  check('FB3896', 'N7 ORD-NA6 received 2: revert-po by sales1, wh1, fin1, inv1, om1 403, nothing changed (RESERVED on PO-NA6-1, no kept record, AP same). ORD-NA5 receipt + revert, then reject-order 200 (REJECTED) and rollback-to-logged 200: AP unchanged at each step and ORD-NA5 still commits 68.40 once (kept PO-NA5-1). ORD-NA6 revert by mgr1 200, re-buy PO-NA6-2, receipt, revert again 200: two kept records (PO-NA6-1 and PO-NA6-2, 2 each), AP +68.40 against before the re-buy (4 units delivered, 4 owed)',
    rr.s === 200 && Object.values(den).every(s => s === 403) && same(pt(o1, 'na6'), pt(o0, 'na6')) && kp(o1).length === 0 && same(a1, a0)
    && r5.s === 200 && v5.s === 200 && same(a2, a1) && c5.s === 200 && st(o5) === 'REJECTED' && same(a3, a2) && same(ap5, [['Beta Metals', PO1, 0]]) && rb5.s === 200 && same(a4, a3) && kp(o5b).length === 1
    && v6.s === 200 && p6.s === 200 && r6.s === 200 && v6b.s === 200 && same(kp(o6), [['na6__kept_rv1', 'PO-NA6-1', 2, 'IN_STOCK', true], ['na6__kept_rv2', 'PO-NA6-2', 2, 'IN_STOCK', true]]) && a5[0] === r2(a4[0] + PO1),
    { rr: rr.s, den, p: [pt(o0, 'na6'), pt(o1, 'na6')], a: [a0, a1, a2, a3, a4, a5], c5: brief(c5), st5: st(o5), ap5, rb5: brief(rb5), kp5: kp(o5b), v6: brief(v6), p6: p6.s, r6: r6.s, v6b: brief(v6b), kp6: kp(o6) });
}

// ---- F2 (stored stock) ----
// N8 the reported case: received trading part, convert refused; the reservation stays, nobody else can take the units, the delivery works
{
  const t0 = await tot(); await rcv('nnb1', 'innb1', 'nb1', 2); const o0 = await order('nnb1'); const rid = (o0.items[0].components[0] || {}).inventoryItemId; const i0 = await inv(rid);
  const c = await cts('nnb1', 'innb1', 'nb1'); const o1 = await order('nnb1'); const i1 = await inv(rid);
  const add = await act('nnb6', 'add-component', { itemId: 'innb6', component: { description: 'n valve b1', quantity: 2, unit: 'pcs', unitCost: 30, taxPercent: 14, source: 'STOCK', inventoryItemId: rid, status: 'RESERVED' } }, 'adm1');
  const i2 = await inv(rid); const f = [await appr('nnb1', 'innb1', 2), await rel('nnb1', 'innb1', 2), await ship('nnb1', 'innb1', 2), await conf('nnb1', 'innb1', 2)].map(x => x.s); const o3 = await order('nnb1'); const i3 = await inv(rid);
  check('FB3900', 'N8 ORD-NB1 receipt of 2 (IN_PRODUCT_HUB, row 2 / 2): convert-to-stock-order 400 (English: already received, only for goods not arrived; Arabic errorAr), nb1 stays RESERVED on its PO and row, row 2 / 2 (before: 2 / 0); an own-stock part of those 2 units on ORD-NB6 is refused (no free units); dispatch flow 200 each, DELIVERED, row 0 / 0 (before: 0 / 2, a reservation of nothing), total back to the start',
    c.s === 400 && /already received/.test(brief(c)[1]) && ar(c) && same(pt(o1, 'nb1'), pt(o0, 'nb1')) && same(i0, [2, 2]) && same(i1, [2, 2]) && add.s >= 400 && same(i2, [2, 2])
    && same(f, [200, 200, 200, 200]) && st(o3) === 'DELIVERED' && same(i3, [0, 0]) && (await tot()) === t0,
    { c: brief(c), p: [pt(o0, 'nb1'), pt(o1, 'nb1')], i: [i0, i1, i2, i3], add: brief(add), f, st: st(o3) });
}
// N9 legitimate use: an outstanding PO (ORDERED, nothing received) converts; nothing else moves
{
  const t0 = await tot(), a0 = await apB(); const c = await cts('nnb2', 'innb2', 'nb2'); const o = await order('nnb2');
  check('FB3901', 'N9 ORD-NB2 convert-to-stock-order of nb2 (ORDERED on PO-NB2-1, nothing received) by proc1: 200, ORDERED_FOR_STOCK, PO kept, a log line; total stock and Beta Metals AP unchanged',
    c.s === 200 && same(pt(o, 'nb2'), ['ORDERED_FOR_STOCK', 'PO-NB2-1', 0, 0]) && logHas(o, /converted to stock order/) && (await tot()) === t0 && same(await apB(), a0),
    { c: brief(c), p: pt(o, 'nb2') });
}
// N10 a part back at AWARDED (reverted before anything came) has no supplier PO: refused since t117 (it would be money owed with no PO)
{
  const v = await rev('nnb3', 'innb3', 'nb3'); const o0 = await order('nnb3'); const c = await cts('nnb3', 'innb3', 'nb3', 'om1'); const o = await order('nnb3');
  check('FB3902', 'N10 ORD-NB3 revert-po of nb3 (ORDERED, nothing received) 200 -> AWARDED; convert-to-stock-order by om1 (order management, as the rollback dialog) 400 (no supplier PO yet, Arabic errorAr), nb3 stays AWARDED',
    v.s === 200 && c.s === 400 && /no supplier PO yet/.test(String(c.j && c.j.error)) && ar(c) && pt(o0, 'nb3')[0] === 'AWARDED' && same(pt(o, 'nb3'), pt(o0, 'nb3')), { v: brief(v), c: brief(c), p: [pt(o0, 'nb3'), pt(o, 'nb3')] });
}
// N11 negatives: partial receipt and own stock refused, nothing changed
{
  await rcv('nnb4', 'innb4', 'nb4', 1); const o0 = await order('nnb4'); const c1 = await cts('nnb4', 'innb4', 'nb4'); const o1 = await order('nnb4');
  const s0 = await inv('inNC2'); const c2 = await cts('nnc2', 'innc2', 'nc2s'); const oc = await order('nnc2'); const s1 = await inv('inNC2');
  check('FB3903', 'N11 ORD-NB4 1 of 2 received (still ORDERED): convert 400 (names 1 unit received), nb4 unchanged; ORD-NC2 own-stock part nc2s (RESERVED on inNC2): convert 400 (own stock, not bought), nc2s stays RESERVED linked to inNC2, inNC2 5 / 2 unchanged; both with Arabic errorAr',
    c1.s === 400 && /1 unit\(s\) of it were already received/.test(brief(c1)[1]) && ar(c1) && same(pt(o1, 'nb4'), pt(o0, 'nb4')) && pt(o1, 'nb4')[0] === 'ORDERED'
    && c2.s === 400 && /own stock/.test(brief(c2)[1]) && ar(c2) && pt(oc, 'nc2s')[0] === 'RESERVED' && same(s0, [5, 2]) && same(s1, [5, 2]),
    { c1: brief(c1), p: [pt(o0, 'nb4'), pt(o1, 'nb4')], c2: brief(c2), pc: pt(oc, 'nc2s'), s: [s0, s1] });
}
// N12 roles: warehouse / inventory callers refused (403, nothing changed); finance (Cancel PO role) allowed
{
  const o0 = await order('nnb5'); const den = {}; for (const u of ['wh1', 'inv1']) den[u] = (await cts('nnb5', 'innb5', 'nb5', u)).s; const o1 = await order('nnb5');
  const ok = await cts('nnb5', 'innb5', 'nb5', 'fin1'); const o2 = await order('nnb5');
  check('FB3904', 'N12 ORD-NB5 convert-to-stock-order by wh1 and inv1: 403, nb5 stays ORDERED; by fin1 (a Cancel PO role): 200, ORDERED_FOR_STOCK',
    den.wh1 === 403 && den.inv1 === 403 && same(pt(o1, 'nb5'), pt(o0, 'nb5')) && pt(o1, 'nb5')[0] === 'ORDERED' && ok.s === 200 && pt(o2, 'nb5')[0] === 'ORDERED_FOR_STOCK',
    { den, ok: brief(ok), p: [pt(o1, 'nb5'), pt(o2, 'nb5')] });
}
// N13 neighbours: a received part of a manufacturing line and a received stock purchase are refused too
{
  const o0 = await order('or1'); const i0 = await inv('inR'); const c1 = await cts('or1', 'ir1', 'r1_buy', 'adm1'); const o1 = await order('or1'); const i1 = await inv('inR');
  const rz = await rcv('nnsz', 'insz', 'nsz', 3); const z0 = await order('nnsz'); const c2 = await cts('nnsz', 'insz', 'nsz'); const z1 = await order('nnsz');
  check('FB3905', 'N13 ORD-R1 r1_buy (manufacturing line, RECEIVED 2 on inR) convert 400 by adm1, r1_buy and inR unchanged; ORD-NSZ stock purchase nsz received 3 (STOCKED): convert 400, nsz unchanged',
    c1.s === 400 && ar(c1) && same(pt(o1, 'r1_buy'), pt(o0, 'r1_buy')) && same(i1, i0) && rz.s === 200 && c2.s === 400 && same(pt(z1, 'nsz'), pt(z0, 'nsz')),
    { c1: brief(c1), p: [pt(o0, 'r1_buy'), pt(o1, 'r1_buy')], i: [i0, i1], rz: rz.s, c2: brief(c2), pz: [pt(z0, 'nsz'), pt(z1, 'nsz')] });
}

// ---- F3 (stored stock) ----
// N14 the reported case: line of 4, one bought part of 2: the hub shows the 2 units that came; revert leaves no phantom units
{
  const t0 = await tot(); const r = await rcv('nnc1', 'innc1', 'nc1', 2); const o0 = await order('nnc1'); const t1 = await tot(); const i0 = await rowsOf('n valve c1');
  const v = await rev('nnc1', 'innc1', 'nc1'); const o1 = await order('nnc1'); const t2 = await tot();
  check('FB3910', "N14 ORD-NC1 (line of 4, one bought part of 2): receipt of 2 200: IN_PRODUCT_HUB, hub 2 (before: 4), total +2, row 'n valve c1' 2 / 2; revert-po 200: hub 0, WAITING_SUPPLIERS, total unchanged, no 'line NC1' / SKU-NC1 stock row (before: +2 phantom units, total +4)",
    r.s === 200 && st(o0) === 'IN_PRODUCT_HUB' && same(ln(o0, 'innc1'), [2, 0, 0, 0]) && t1 === t0 + 2 && same(i0, [[2, 2]]) && v.s === 200 && same(ln(o1, 'innc1'), [0, 0, 0, 0]) && st(o1) === 'WAITING_SUPPLIERS' && t2 === t1
    && (await rowsOf('line NC1')).length === 0 && !(await invAll()).some(i => String(i.sku || '') === 'SKU-NC1'),
    { r: r.s, st: [st(o0), st(o1)], l: [ln(o0, 'innc1'), ln(o1, 'innc1')], t: [t0, t1, t2], i0, v: brief(v) });
}
// N15 the cancel variant
{
  const r = await rcv('nnc4', 'innc4', 'nc4', 2); const o0 = await order('nnc4'); const t1 = await tot(); const c = await act('nnc4', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const t2 = await tot();
  check('FB3911', "N15 ORD-NC4 (line 4, part 2): receipt 200, hub 2; reject-order 200: total unchanged, no 'line NC4' row, 'n valve c4' 2 / 0 (free)",
    r.s === 200 && same(ln(o0, 'innc4'), [2, 0, 0, 0]) && c.s === 200 && t2 === t1 && (await rowsOf('line NC4')).length === 0 && same(await rowsOf('n valve c4'), [[2, 0]]),
    { r: r.s, l: ln(o0, 'innc4'), c: brief(c), t: [t1, t2], rows: await rowsOf('n valve c4') });
}
// N16 dispatch: only the 2 real units can be cleared and delivered
{
  await rcv('nnc5', 'innc5', 'nc5', 2); const t0 = await tot(); const a4 = await appr('nnc5', 'innc5', 4); const o0 = await order('nnc5');
  const f = [await appr('nnc5', 'innc5', 2), await rel('nnc5', 'innc5', 2), await ship('nnc5', 'innc5', 2), await conf('nnc5', 'innc5', 2)].map(x => x.s); const o1 = await order('nnc5'); const t1 = await tot();
  check('FB3912', "N16 ORD-NC5 (line 4, part 2) received 2: clearance of 4 refused (400), line still 2 / 0; clearance, release, ship and delivery of 2: 200 each, line 2 / 2 / 2 / 2; total -2 (the 2 real units left), 'n valve c5' 0 / 0",
    a4.s === 400 && same(ln(o0, 'innc5'), [2, 0, 0, 0]) && same(f, [200, 200, 200, 200]) && same(ln(o1, 'innc5'), [2, 2, 2, 2]) && t1 === t0 - 2 && same(await rowsOf('n valve c5'), [[0, 0]]),
    { a4: brief(a4), f, l: [ln(o0, 'innc5'), ln(o1, 'innc5')], t: [t0, t1] });
}
// N17 neighbours: own stock + bought part (2 + 2 on a line of 4) and a kit (2 + 2 on a line of 2) keep their hub count
{
  const r2a = await rcv('nnc2', 'innc2', 'nc2b', 2); const o2 = await order('nnc2'); const r3a = await rcv('nnc3', 'innc3', 'nc3a', 2); const r3b = await rcv('nnc3', 'innc3', 'nc3b', 2); const o3 = await order('nnc3');
  check('FB3913', 'N17 ORD-NC2 (own stock 2 + bought 2, line 4): receipt 200, IN_PRODUCT_HUB, hub 4; ORD-NC3 (kit bolt 2 + nut 2, line 2): both receipts 200, IN_PRODUCT_HUB, hub 2 (the line quantity stays the top)',
    r2a.s === 200 && st(o2) === 'IN_PRODUCT_HUB' && same(ln(o2, 'innc2'), [4, 0, 0, 0]) && r3a.s === 200 && r3b.s === 200 && st(o3) === 'IN_PRODUCT_HUB' && same(ln(o3, 'innc3'), [2, 0, 0, 0]),
    { r: [r2a.s, r3a.s, r3b.s], o2: [st(o2), ln(o2, 'innc2')], o3: [st(o3), ln(o3, 'innc3')] });
}
// N18 neighbour: an allocation from a stock order onto a trading line without parts moves it to the hub with the allocated units
{
  const i0 = await inv('inNSZ'); const a = await act('nnt2', 'allocate-stock-component', { itemId: 'innt2', stockOrderId: 'nnsz', stockCompId: 'nsz', allocateQty: 2 }); const o = await order('nnt2'); const i1 = await inv('inNSZ');
  check('FB3914', 'N18 ORD-NT2 (line 2, no parts): allocation of 2 from ORD-NSZ 200: IN_PRODUCT_HUB, hub 2; inNSZ 3 / 0 -> 3 / 2',
    a.s === 200 && st(o) === 'IN_PRODUCT_HUB' && same(ln(o, 'innt2'), [2, 0, 0, 0]) && same(i0, [3, 0]) && same(i1, [3, 2]), { a: brief(a), st: st(o), l: ln(o, 'innt2'), i: [i0, i1] });
}
// N19 sibling: a part converted to stock before receipt: its goods go to free stock, not to the hub
{
  const t0 = await tot(); const c = await cts('nnc6', 'innc6', 'nc6'); const r = await rcv('nnc6', 'innc6', 'nc6', 2); const o = await order('nnc6'); const t1 = await tot();
  check('FB3915', "N19 ORD-NC6 nc6 converted to stock (200) then received 2 (200): the 2 units are free stock (total +2, one row of the part (CMP-nc6, named after the trading line) 2 / 0) and the line's hub stays 0 (before: hub 2, the same 2 units also at the hub)",
    c.s === 200 && r.s === 200 && t1 === t0 + 2 && same((await rowsRe(/c6|NC6/)).map(x => [x[1], x[2]]), [[2, 0]]) && (ln(o, 'innc6') || [])[0] === 0,
    { c: brief(c), r: brief(r), t: [t0, t1], rows: await rowsRe(/c6/), l: ln(o, 'innc6'), st: st(o) });
}
