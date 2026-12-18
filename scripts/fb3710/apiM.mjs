// FB3710 section M (round 1339 critical batch, ERP-1339-O1, stored stock; found by the 1338 validator, older: also on e70cda4 / v1.0001337):
// revert-po of a part received through the warehouse (viaWarehouse) on a TRADING line sent its units to free stock but left them counted
// at the hub: the order stayed IN_PRODUCT_HUB with the hub count and the dispatch flow delivered those units while they also stayed free
// stock (made-up ORD-L2: total stock +2). Now the revert takes the part's received units off the line's hub, lowers the finance clearance
// for dispatch to what is left at the hub, moves an all-trading order at the hub back to WAITING_SUPPLIERS, and is refused (400, English
// and Arabic, nothing changed) when units of that line already left the hub (shipped / delivered).
// M11 is a neighbour guard for ERP-1339-O2 (not changed in this round): a stock order receipt reserves nothing and an allocation reserves
// what it takes, also when the trading line moves to the hub at once.
// Seed variant 'm' (seed.mjs): the variant l data + users proc1 / src1 / inv1 + the section M orders. ONE private test server (launch.sh).
// Prints PASS/FAIL lines only.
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
const ap = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = Math.round(Number(x.payable) * 100) / 100; }); return by; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const ar = (r) => Boolean(r.j && typeof r.j.errorAr === 'string' && r.j.errorAr.includes('مرفوض'));
const CNT = ['hubReceivedQty', 'approvedForDispatchQty', 'dispatchedQty', 'deliveredQty'];
const ln = (o, iid) => { const l = o && (o.items || []).find(i => i && i.id === iid); return l ? CNT.map(f => Number(l[f]) || 0) : null; };
const pt = (o, pid) => { for (const it of (o && o.items) || []) for (const c of (it && it.components) || []) if (c && c.id === pid) return [c.status, c.poNumber || null, Number(c.receivedQty) || 0, Number(c.releasedToStockQty) || 0, c.inventoryItemId ? 'row' : null]; return null; };
const st = (o) => o && o.status;
const logHas = (o, re) => Boolean(o && (o.logs || []).some(l => l && re.test(String(l.message || ''))));
const rcv = (oid, iid, pid, q, u = 'adm1') => act(oid, 'receive-component', { itemId: iid, compId: pid, qty: q }, u);
const rev = (oid, iid, pid, u = 'proc1') => act(oid, 'revert-po', { itemId: iid, componentId: pid, reason: 'made-up revert' }, u);
const appr = (oid, iid, q) => act(oid, 'approve-dispatch-receipt', { items: [{ itemId: iid, qty: q }] }, 'fin1');
const rel = (oid, iid, q) => act(oid, 'release-delivery', { items: [{ itemId: iid, qty: q }] }, 'inv1');
const ship = (oid, iid, q) => act(oid, 'ship-items', { items: [{ itemId: iid, qty: q }] });
const conf = (oid, iid, q) => act(oid, 'confirm-delivery', { items: [{ itemId: iid, qty: q }], podFilePath: 'uploads/pod/pod-1700000000000-1.pdf' /* NC7: upload-route shape (ERP-NC7-1) */ });

// M1 normal: full receipt through the warehouse, revert by procurement, the dispatch flow can no longer hand out the units
{
  const t0 = await tot(); const r = await rcv('mrv1', 'irv1', 'rv1', 2); const o0 = await order('mrv1'); const t1 = await tot();
  const v = await rev('mrv1', 'irv1', 'rv1'); const o1 = await order('mrv1'); const t2 = await tot(); const rows = await rowsOf('trading valve 1');
  const a = await appr('mrv1', 'irv1', 2); const d = await rel('mrv1', 'irv1', 2); const o2 = await order('mrv1'); const t3 = await tot();
  check('FB3870', "M1 ORD-RV1: receipt of 2 through the warehouse 200 (IN_PRODUCT_HUB, hub 2, total +2); revert-po by proc1 200: part AWARDED without PO number, hub 2 -> 0, order back to WAITING_SUPPLIERS, a log line names the hub change, the 2 units free on their row (2 / 0), total unchanged; finance clearance and release of 2 refused (400), nothing delivered, total still +2",
    r.s === 200 && st(o0) === 'IN_PRODUCT_HUB' && same(ln(o0, 'irv1'), [2, 0, 0, 0]) && t1 - t0 === 2 && v.s === 200 && same(pt(o1, 'rv1'), ['AWARDED', null, 0, 2, null]) &&
    same(ln(o1, 'irv1'), [0, 0, 0, 0]) && st(o1) === 'WAITING_SUPPLIERS' && logHas(o1, /left the Product Hub of line 1 .*hub 2 -> 0/) && same(rows, [[2, 0]]) && t2 === t1 &&
    a.s === 400 && d.s === 400 && same(ln(o2, 'irv1'), [0, 0, 0, 0]) && st(o2) === 'WAITING_SUPPLIERS' && t3 === t1,
    { r: brief(r), st0: st(o0), l0: ln(o0, 'irv1'), t: [t0, t1, t2, t3], v: brief(v), p1: pt(o1, 'rv1'), l1: ln(o1, 'irv1'), st1: st(o1), rows, a: brief(a), d: brief(d), l2: ln(o2, 'irv1'), st2: st(o2) });
}
// M2 edge: partial receipt (1 of 2) then revert by sourcing
{
  const r = await rcv('mrv2', 'irv2', 'rv2', 1); const o0 = await order('mrv2');
  const v = await rev('mrv2', 'irv2', 'rv2', 'src1'); const o1 = await order('mrv2'); const a = await appr('mrv2', 'irv2', 1); const o2 = await order('mrv2');
  check('FB3871', 'M2 ORD-RV2: partial receipt of 1 of 2 (order stays WAITING_SUPPLIERS, hub 1); revert-po by src1 200: part AWARDED, hub 1 -> 0, order WAITING_SUPPLIERS, the 1 unit free (row 1 / 0); finance clearance of 1 refused (400)',
    r.s === 200 && st(o0) === 'WAITING_SUPPLIERS' && same(ln(o0, 'irv2'), [1, 0, 0, 0]) && v.s === 200 && same(pt(o1, 'rv2'), ['AWARDED', null, 0, 1, null]) &&
    same(ln(o1, 'irv2'), [0, 0, 0, 0]) && st(o1) === 'WAITING_SUPPLIERS' && same(await rowsOf('trading valve 2'), [[1, 0]]) && a.s === 400 && same(ln(o2, 'irv2'), [0, 0, 0, 0]),
    { r: brief(r), st0: st(o0), l0: ln(o0, 'irv2'), v: brief(v), p1: pt(o1, 'rv2'), l1: ln(o1, 'irv2'), st1: st(o1), rows: await rowsOf('trading valve 2'), a: brief(a), l2: ln(o2, 'irv2') });
}
// M3 variant: own-stock part + bought part on one trading line
{
  const k0 = await inv('inRVK'); const r = await rcv('mrvk', 'irvk', 'rvk', 2); const o0 = await order('mrvk');
  const v = await rev('mrvk', 'irvk', 'rvk'); const o1 = await order('mrvk'); const k1 = await inv('inRVK'); const a = await appr('mrvk', 'irvk', 2);
  const own = (o) => { const c = ((o.items[0] || {}).components || []).find(x => x && x.id === 'rvk_stk'); return c && [c.status, c.source, c.inventoryItemId || null]; };
  check('FB3872', 'M3 ORD-RVK (own-stock part 2 on inRVK + bought part 2): receipt of the bought part 200 (IN_PRODUCT_HUB, hub 2); revert-po 200: hub 2 -> 0, order WAITING_SUPPLIERS, the bought 2 free (row 2 / 0), the own-stock part keeps its stock link and reservation (inRVK 4 / 2 before and after); clearance of 2 refused (400)',
    r.s === 200 && st(o0) === 'IN_PRODUCT_HUB' && same(ln(o0, 'irvk'), [2, 0, 0, 0]) && v.s === 200 && same(ln(o1, 'irvk'), [0, 0, 0, 0]) && st(o1) === 'WAITING_SUPPLIERS' &&
    same(await rowsOf('trading valve k'), [[2, 0]]) && same(k0, [4, 2]) && same(k1, [4, 2]) && same(own(o1), ['RESERVED', 'STOCK', 'inRVK']) && a.s === 400,
    { r: brief(r), st0: st(o0), l0: ln(o0, 'irvk'), v: brief(v), l1: ln(o1, 'irvk'), st1: st(o1), k0, k1, own: own(o1), rows: await rowsOf('trading valve k'), a: brief(a) });
}
// M4 edge: finance had already cleared the units for dispatch
{
  await rcv('mrv3', 'irv3', 'rv3', 2); const a = await appr('mrv3', 'irv3', 2); const o0 = await order('mrv3');
  const v = await rev('mrv3', 'irv3', 'rv3'); const o1 = await order('mrv3'); const d = await rel('mrv3', 'irv3', 2); const o2 = await order('mrv3');
  check('FB3873', 'M4 ORD-RV3: receipt, finance clearance of 2 (hub 2, cleared 2); revert-po 200: hub 2 -> 0 and clearance 2 -> 0 (log names both), order WAITING_SUPPLIERS; release of 2 refused (400), nothing dispatched',
    a.s === 200 && same(ln(o0, 'irv3'), [2, 2, 0, 0]) && v.s === 200 && same(ln(o1, 'irv3'), [0, 0, 0, 0]) && logHas(o1, /hub 2 -> 0, cleared for dispatch 2 -> 0/) && st(o1) === 'WAITING_SUPPLIERS' &&
    d.s === 400 && same(ln(o2, 'irv3'), [0, 0, 0, 0]),
    { a: brief(a), l0: ln(o0, 'irv3'), v: brief(v), l1: ln(o1, 'irv3'), st1: st(o1), d: brief(d), l2: ln(o2, 'irv3') });
}
// M5 negative: units already delivered / shipped -> refused, nothing changed (part, PO, counts, stock, payable)
{
  await rcv('mrv4', 'irv4', 'rv4', 2); const f4 = [await appr('mrv4', 'irv4', 2), await rel('mrv4', 'irv4', 2), await ship('mrv4', 'irv4', 2), await conf('mrv4', 'irv4', 2)].map(x => x.s);
  await rcv('mrv5', 'irv5', 'rv5', 2); const f5 = [await appr('mrv5', 'irv5', 2), await rel('mrv5', 'irv5', 2), await ship('mrv5', 'irv5', 2)].map(x => x.s);
  const o40 = await order('mrv4'), o50 = await order('mrv5'), t0 = await tot(), ap0 = await ap(), w0 = [await rowsOf('trading valve 4'), await rowsOf('trading valve 5')];
  const v4 = await rev('mrv4', 'irv4', 'rv4'); const v5 = await rev('mrv5', 'irv5', 'rv5', 'adm1');
  const o41 = await order('mrv4'), o51 = await order('mrv5'), t1 = await tot(), ap1 = await ap(), w1 = [await rowsOf('trading valve 4'), await rowsOf('trading valve 5')];
  check('FB3874', 'M5 ORD-RV4 delivered (DELIVERED, 2 delivered) and ORD-RV5 shipped (2 dispatched, not delivered): revert-po refused 400 with an English text naming the units that left the hub and the way out (PO Extension & Amendment) and an Arabic text; nothing changed: part status and PO number, line counts, order status, stock rows, total stock, Beta Metals payable',
    same(f4, [200, 200, 200, 200]) && same(f5, [200, 200, 200]) && v4.s === 400 && v5.s === 400 && /left the hub/.test(brief(v4)[1]) && /left the hub/.test(brief(v5)[1]) &&
    /PO Extension & Amendment/.test(String(v4.j && v4.j.error)) && ar(v4) && ar(v5) &&
    same(pt(o41, 'rv4'), pt(o40, 'rv4')) && pt(o41, 'rv4')[1] === 'PO-RV4-1' && same(ln(o41, 'irv4'), ln(o40, 'irv4')) && st(o41) === st(o40) &&
    same(pt(o51, 'rv5'), pt(o50, 'rv5')) && pt(o51, 'rv5')[1] === 'PO-RV5-1' && same(ln(o51, 'irv5'), ln(o50, 'irv5')) && st(o51) === st(o50) &&
    t1 === t0 && same(w1, w0) && ap1['Beta Metals'] === ap0['Beta Metals'],
    { f4, f5, v4: brief(v4), v5: brief(v5), ar: [ar(v4), ar(v5)], p4: [pt(o40, 'rv4'), pt(o41, 'rv4')], l4: [ln(o40, 'irv4'), ln(o41, 'irv4')], s4: [st(o40), st(o41)],
      p5: [pt(o50, 'rv5'), pt(o51, 'rv5')], l5: [ln(o50, 'irv5'), ln(o51, 'irv5')], s5: [st(o50), st(o51)], t: [t0, t1], w0, w1, ap: [ap0['Beta Metals'], ap1['Beta Metals']] });
}
// M6 normal follow-on: revert, buy again on a new PO, receive, deliver: stock adds up
{
  const t0 = await tot(); await rcv('mrv6', 'irv6', 'rv6', 2); const v = await rev('mrv6', 'irv6', 'rv6');
  const po = await act('mrv6', 'issue-po-batch', { components: ['rv6'], poNumber: 'PO-RV6-2' }); const r2 = await rcv('mrv6', 'irv6', 'rv6', 2); const o1 = await order('mrv6');
  const f = [await appr('mrv6', 'irv6', 2), await rel('mrv6', 'irv6', 2), await ship('mrv6', 'irv6', 2), await conf('mrv6', 'irv6', 2)].map(x => x.s); const o2 = await order('mrv6'); const t1 = await tot();
  check('FB3875', 'M6 ORD-RV6: receipt, revert-po 200, new PO PO-RV6-2 200, receipt of 2 again 200 (IN_PRODUCT_HUB, hub 2: only the new units), clearance / release / ship / delivery 200 (DELIVERED, 2 delivered); total stock +2 against the start (the 2 first units stay free, the 2 delivered left), no double count',
    v.s === 200 && po.s === 200 && r2.s === 200 && st(o1) === 'IN_PRODUCT_HUB' && same(ln(o1, 'irv6'), [2, 0, 0, 0]) && same(f, [200, 200, 200, 200]) && st(o2) === 'DELIVERED' &&
    same(ln(o2, 'irv6'), [2, 2, 2, 2]) && t1 - t0 === 2,
    { v: brief(v), po: brief(po), r2: brief(r2), st1: st(o1), l1: ln(o1, 'irv6'), f, st2: st(o2), l2: ln(o2, 'irv6'), t: [t0, t1] });
}
// M7 variant: mixed order at the hub (trading line received through the warehouse + a manufacturing line already at the hub)
{
  const y0 = await inv('inRVY'); const v = await rev('mrvy', 'irvy', 'rvy'); const o1 = await order('mrvy'); const y1 = await inv('inRVY');
  check('FB3876', 'M7 ORD-RVY (older mixed order at the hub: trading line hub 2 from a warehouse-received part, manufacturing line 1 made and at the hub): revert-po 200: the trading line hub 2 -> 0, the manufacturing line keeps hub 1, the order stays IN_PRODUCT_HUB (it has a manufacturing line), inRVY 2 / 2 -> 2 / 0',
    v.s === 200 && same(ln(o1, 'irvy'), [0, 0, 0, 0]) && same(ln(o1, 'irvy2'), [1, 0, 0, 0]) && st(o1) === 'IN_PRODUCT_HUB' && same(y0, [2, 2]) && same(y1, [2, 0]),
    { v: brief(v), l1: ln(o1, 'irvy'), l2: ln(o1, 'irvy2'), st1: st(o1), y0, y1 });
}
// M8 roles: procurement / sourcing (M1 / M2) and management / admin may revert; a refused caller changes nothing
{
  await rcv('mrv7', 'irv7', 'rv7', 2, 'inv1'); const o0 = await order('mrv7'); const res = {};
  for (const u of ['sales1', 'wh1', 'fin1', 'inv1', 'om1']) res[u] = (await rev('mrv7', 'irv7', 'rv7', u)).s;
  const o1 = await order('mrv7'); const v = await rev('mrv7', 'irv7', 'rv7', 'mgr1'); const o2 = await order('mrv7');
  check('FB3877', 'M8 ORD-RV7 received by inv1 (IN_PRODUCT_HUB, hub 2): revert-po by sales1, wh1, fin1, inv1 and om1 answered 403 and changed nothing (part RESERVED on PO-RV7-1, hub 2, IN_PRODUCT_HUB); then mgr1 (management) 200 (hub 0, WAITING_SUPPLIERS)',
    st(o0) === 'IN_PRODUCT_HUB' && Object.values(res).every(s => s === 403) && same(pt(o1, 'rv7'), pt(o0, 'rv7')) && pt(o1, 'rv7')[1] === 'PO-RV7-1' && same(ln(o1, 'irv7'), [2, 0, 0, 0]) && st(o1) === 'IN_PRODUCT_HUB' &&
    v.s === 200 && same(ln(o2, 'irv7'), [0, 0, 0, 0]) && st(o2) === 'WAITING_SUPPLIERS',
    { st0: st(o0), res, p: [pt(o0, 'rv7'), pt(o1, 'rv7')], l1: ln(o1, 'irv7'), st1: st(o1), v: brief(v), l2: ln(o2, 'irv7'), st2: st(o2) });
}
// M9 neighbours unchanged: revert of an ORDERED (not received) trading part; revert of a received part on a MANUFACTURING line (as FB3813)
{
  const v1 = await rev('mrv8', 'irv8', 'rv8'); const o1 = await order('mrv8');
  const r0 = await inv('inR'); const v2 = await act('or1', 'revert-po', { itemId: 'ir1', componentId: 'r1_buy', reason: 'made-up revert' }); const o2 = await order('or1'); const r1 = await inv('inR');
  check('FB3878', 'M9 neighbours: revert-po of ORD-RV8 part ORDERED, nothing received: 200, AWARDED, hub stays 0, order stays WAITING_SUPPLIERS; revert-po of ORD-R1 r1_buy (manufacturing line, RECEIVED 2 on inR): 200, AWARDED, inR 3 / 3 -> 3 / 1 as before (FB3813), order MANUFACTURING -> WAITING_SUPPLIERS as before',
    v1.s === 200 && pt(o1, 'rv8')[0] === 'AWARDED' && same(ln(o1, 'irv8'), [0, 0, 0, 0]) && st(o1) === 'WAITING_SUPPLIERS' &&
    v2.s === 200 && pt(o2, 'r1_buy')[0] === 'AWARDED' && same(r0, [3, 3]) && same(r1, [3, 1]) && st(o2) === 'WAITING_SUPPLIERS',
    { v1: brief(v1), p1: pt(o1, 'rv8'), l1: ln(o1, 'irv8'), st1: st(o1), v2: brief(v2), p2: pt(o2, 'r1_buy'), r0, r1, st2: st(o2) });
}
// M10 sibling: revert then the order cancel (the cancel finds nothing more at the hub: no phantom 'line' row, total unchanged)
{
  const o0 = await order('mrv1'); const t0 = await tot(); const c = await act('mrv1', 'reject-order', { reason: 'made-up cancel' }); const o1 = await order('mrv1'); const t1 = await tot();
  const phantom = (await invAll()).filter(i => /line RV1|SKU-RV1/.test(String(i.description || '') + ' ' + String(i.sku || ''))).reduce((s, i) => s + (Number(i.quantityInStock) || 0), 0);
  check('FB3879', "M10 ORD-RV1 after the revert of M1 (hub 0, WAITING_SUPPLIERS): reject-order 200, REJECTED, total stock unchanged, no 'line RV1' / SKU-RV1 stock row with units, the 2 reverted units stay free on their row (2 / 0)",
    st(o0) === 'WAITING_SUPPLIERS' && same(ln(o0, 'irv1'), [0, 0, 0, 0]) && c.s === 200 && st(o1) === 'REJECTED' && t1 === t0 && phantom === 0 && same(await rowsOf('trading valve 1'), [[2, 0]]),
    { st0: st(o0), l0: ln(o0, 'irv1'), c: brief(c), st1: st(o1), t: [t0, t1], phantom, rows: await rowsOf('trading valve 1') });
}
// M11 neighbour guard for ERP-1339-O2 (not changed): stock order receipt reserves nothing; allocations reserve what they take
{
  const r = await act('osj', 'receive-component', { itemId: 'isj', compId: 'sj', qty: 5 }, 'inv1'); const v0 = await inv('inSJ');
  const a = await act('mrvt', 'allocate-stock-component', { itemId: 'irvt', stockOrderId: 'osj', stockCompId: 'sj', allocateQty: 2 }); const o1 = await order('mrvt'); const v1 = await inv('inSJ');
  const m = await act('ov11', 'allocate-stock-component', { itemId: 'iv11', stockOrderId: 'osj', stockCompId: 'sj', allocateQty: 1 }); const v2 = await inv('inSJ');
  const so = await order('osj'); const e = await req('PUT', '/api/v1/orders/osj', { ...so, notes: 'unchanged save' }); const v3 = await inv('inSJ');
  const c = await act('mrvt', 'reject-order', { reason: 'made-up cancel' }); const v4 = await inv('inSJ');
  check('FB3880', 'M11 (O2 neighbour guard) ORD-SJ receives its 5 tubes: inSJ 5 / 0 (stock order stock is free); 2 allocated onto the trading line of ORD-RVT (moves to the hub at once): inSJ 5 / 2; 1 onto ORD-V11 (manufacturing): 5 / 3; an unchanged save of ORD-SJ keeps 5 / 3; the cancel of ORD-RVT lets its 2 go: 5 / 1',
    r.s === 200 && same(v0, [5, 0]) && a.s === 200 && st(o1) === 'IN_PRODUCT_HUB' && same(v1, [5, 2]) && m.s === 200 && same(v2, [5, 3]) && e.s === 200 && same(v3, [5, 3]) && c.s === 200 && same(v4, [5, 1]),
    { r: brief(r), v0, a: brief(a), st1: st(o1), v1, m: brief(m), v2, e: brief(e), v3, c: brief(c), v4 });
}
