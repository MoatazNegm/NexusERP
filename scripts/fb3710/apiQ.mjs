// FB3710 section Q (round 1341 round 2, sheet FB3701 ids FB3990-FB4023, 34 checks). SECTION=Q1: ONE private server on the stored data the BASE code
// (v1.0001340) wrote (seed 'qold' = oldq-db.json, made by oldq-make.mjs); SECTION=Q2: ONE private server on seed 'q' (made-up data).
//  ERP-1341-F1 (money): older paid allocations count where v1.0001341 reads them (money on an entry taken from stock counts on its stock
//     part; a paid stock PO covers its in-transit entries, also one a cancel holds); supplier money beyond what is owed is supplier general
//     wallet. AP, supplier ledger, statement, Account Status, position, payment PO list and the shared view the Finance screen reads agree.
//  ERP-1341-F2 (money): a cancel that keeps a delivered in-transit entry no longer also returns its units to the stock part.
//  ERP-1341-O1 (money, older): a stock part whose allocated units were all used stays DEPLETED (committed) after rollback or removal.
//  ERP-1341-PAYFORM (stored data): record-payment reads a text amount like the other money routes ("1e3", "0x10" refused).
// Every money step checks that the views agree (agree() below). Prints PASS/FAIL lines only.
const B = process.env.BASE, SEC = process.env.SECTION || 'Q1', APP = process.env.APP_DIR;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { ...(u ? { 'x-user': u } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t.slice(0, 300); } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 120)];
const pays = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const pay = async (amount, k, v) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date: '2026-12-13', [k]: v }, 'fin1'); const p = (r.j && (r.j.payment || r.j)) || {}; return { s: r.s, al: (p.allocations || []).map(a => [a.orderNumber, r2(a.amount)]), adv: r2(p.unallocatedAdvance) }; };
const alloc = (oid, from, comp, q) => act(oid, 'allocate-stock-component', { itemId: 'i' + oid.slice(1), stockOrderId: from, stockCompId: comp, allocateQty: q });
const entryOf = async (oid, from) => { const o = await order(oid); for (const it of o.items || []) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === from) return c; return null; };
const part = async (oid) => { const c = (await order(oid)).items[0].components[0]; return [c.status, r2(c.quantity), r2(c.allocatedQty), r2(c.originalQuantity)]; };
// every view of Beta Metals (supb)
const views = async () => {
  const ap = (await req('GET', '/api/v1/ap', undefined, 'fin1')).j || {}; const b = (ap.bySupplier || []).find(y => y.supplierId === 'supb') || {};
  const led = (await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1')).j || {};
  const st = (await req('GET', '/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {};
  const pos = (await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {}; const pk = (k) => r2(((pos.accounts || []).find(a => a.key === k) || {}).balance);
  const as = (await req('GET', '/api/v1/finance/account-status?from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {}; const g = (as.accounts || []).find(a => a.key === 'SUP_GEN:supb') || {};
  const out = r2((await pays()).filter(p => p.supplierId === 'supb').reduce((t, p) => t + (Number(p.amount) || 0), 0));
  const po = {}; (led.components || []).forEach(c => { const k = c.poNumber; if (!po[k]) po[k] = []; po[k].push([c.orderNumber, r2(c.totalCost), r2(c.allocatedPayments)]); });
  return { apComm: r2(b.committed), apPaid: r2(b.paid), apPay: r2(b.payable), ledComm: r2(led.summary && led.summary.totalCommitted), ledNet: r2(led.summary && led.summary.overallBalance),
    stCur: r2(st.currentBalance), stOpen: r2(st.openingBalance), stInfo: (st.infoRows || []).map(x => r2(x.amount)), posAP: pk('AP:supb'), posGen: pk('SUP_GEN:supb'),
    asGen: r2(g.currentBalance), asGenRows: r2((g.rows || g.movements || []).reduce((t, x) => t + (Number(x.amount) || 0), 0)), out, po,
    owed: (led.components || []).filter(c => c.unallocatedBalance > 0.004).map(c => [c.poNumber, c.orderNumber, r2(c.unallocatedBalance)]) };
};
// the views agree: statement = AP (every row dated), position AP = AP, ledger committed = AP committed, Account Status general wallet = its rows
// = position; money paid out = money counted on POs + supplier general wallet; ledger net = AP payable - general wallet
const agree = (v) => v.stCur === v.apPay && v.stOpen === 0 && v.posAP === v.apPay && v.ledComm === v.apComm && v.asGen === v.posGen && v.asGenRows === v.asGen &&
  r2(v.apPaid + v.posGen) === v.out && r2(v.apPay - v.posGen) === v.ledNet;
const poOf = (v, po) => (v.po[po] || []).map(x => `${String(x[0]).replace(/^rej_\d{4}-\d{2}-\d{2}_/, 'rej_')}:${x[1]}/${x[2]}`).sort().join(' ');
// figures of everything outside allocations from stock (orders with no allocation entry and no allocated-from part; suppliers supa, supc)
const outside = async () => {
  const os = await orders(); const touched = new Set();
  os.forEach(o => (o.items || []).forEach(it => (it.components || []).forEach(c => { if (c && c.allocatedFromStockOrderId) { touched.add(o.id); touched.add(c.allocatedFromStockOrderId); } if (c && Number(c.allocatedQty) > 0) touched.add(o.id); })));
  const ap = (await req('GET', '/api/v1/ap')).j;
  const out = { rows: (ap.byOrderSupplier || []).filter(r => !touched.has(r.orderId)).map(r => `${r.internalOrderNumber}/${r.supplierId}:${r2(r.committed)}/${r2(r.paid)}`).sort() };
  for (const s of ['supa', 'supc']) { const l = (await req('GET', `/api/v1/supplier-ledger/${s}`)).j; const st = (await req('GET', `/api/v1/finance/statement?kind=supplier&id=${s}`)).j; const b = (ap.bySupplier || []).find(x => x.supplierId === s) || {};
    out[s] = [r2(b.committed), r2(b.paid), r2(b.payable), r2(l.summary.totalCommitted), r2(l.summary.overallBalance), (l.components || []).map(c => `${c.componentId}:${r2(c.totalCost)}/${r2(c.allocatedPayments)}`).join(','), r2(st.currentBalance), (st.rows || []).length]; }
  return out;
};
// measured on the BASE code (v1.0001340, 804626f) with the same data: the fix must read them identically
const BASE_OUTSIDE_QOLD = {"rows":["ORD-A1/supa:228/0","ORD-A2/supb:171/0","ORD-A3/supa:114/0","ORD-A8/supc:342/0","ORD-B1/supa:1140/0","ORD-B2/supb:684/91.2","ORD-B3/supc:342/342","ORD-J1/supb:136.8/0","ORD-J3/supa:68.4/0","ORD-L2/supb:68.4/0","ORD-R1/supa:45.6/0","ORD-U1/supc:34.2/0"],"supa":[1596,0,1596,1596,1596,"a_buy:228/0,a3_rec:114/0,b1:1140/0,j3_buy:68.4/0,r1_buy:45.6/0",1596,5],"supc":[718.2,342,376.2,718.2,376.2,"b3:342/342,a8_buy:342/0,u1_buy:34.2/0",376.2,4]};
const BASE_OUTSIDE_Q = {"rows":["ORD-A1/supa:228/0","ORD-A2/supb:171/0","ORD-A3/supa:114/0","ORD-A8/supc:342/0","ORD-B1/supa:1140/0","ORD-B2/supb:684/0","ORD-B3/supc:342/342","ORD-J1/supb:136.8/0","ORD-J3/supa:68.4/0","ORD-L2/supb:68.4/0","ORD-Q1/supb:228/0","ORD-Q2/supb:228/0","ORD-Q3/supb:228/0","ORD-Q4/supb:228/0","ORD-Q5/supb:228/0","ORD-Q6/supb:228/0","ORD-Q7/supb:228/0","ORD-Q8/supb:228/0","ORD-R1/supa:45.6/0","ORD-RQ1/supb:228/0","ORD-RQ2/supb:228/0","ORD-RQ3/supb:228/0","ORD-RQ4/supb:228/0","ORD-RQ5/supb:228/0","ORD-S1/supb:228/0","ORD-S2/supb:228/0","ORD-S3/supb:228/0","ORD-S4/supb:228/0","ORD-S5/supb:228/0","ORD-SJ/supb:228/0","ORD-U1/supc:34.2/0"],"supa":[1596,0,1596,1596,1596,"a_buy:228/0,a3_rec:114/0,b1:1140/0,j3_buy:68.4/0,r1_buy:45.6/0",1596,5],"supc":[718.2,342,376.2,718.2,376.2,"b3:342/342,a8_buy:342/0,u1_buy:34.2/0",376.2,4]};

if (SEC === 'Q1') {
  const o0 = await outside();
  check('FB3990', 'Q1-1 older data: everything outside allocations from stock (orders without an allocation, Alpha Parts and Gamma Tools AP, supplier ledger, statement) reads exactly as the base code read it', same(o0, BASE_OUTSIDE_QOLD), { o0 });
  const v = await views();
  check('FB3991', 'Q1-2 older paid allocation (base split a 228 payment of PO-S1-1 into 45.60 on the stock part + 182.40 on ORD-V3\'s used entry): PO-S1-1 reads ORD-S1 228/228 (one PO row), nothing owed on it, the views agree',
    poOf(v, 'PO-S1-1') === 'ORD-S1:228/228' && !v.owed.some(x => x[0] === 'PO-S1-1') && agree(v), v);
  check('FB3992', 'Q1-3 older double payment (228 on PO-SJ-1, then the old list asked for 3 in-transit units again: 136.80 naming ORD-V1): PO-SJ-1 reads ORD-SJ 91.20/91.20 + ORD-V1 136.80/136.80, the 136.80 extra is supplier general wallet in the position, Account Status (balance = its rows) and the statement note; paid out 1,340 = 1,203.20 on POs + 136.80 wallet',
    poOf(v, 'PO-SJ-1') === 'ORD-SJ:91.2/91.2 ORD-V1:136.8/136.8' && v.posGen === 136.8 && v.asGen === 136.8 && v.stInfo.includes(136.8) && v.out === 1340 && v.apPaid === 1203.2 && agree(v), v);
  check('FB3993', 'Q1-4 older partial / unpaid / paid-onto-entry: PO-S2-1 228/200 (28 owed), PO-S4-1 228/0 (228 owed), PO-S5-1 228/228 (the 91.20 paid naming ORD-V11 onto its used entry counts on the stock part); the views agree',
    poOf(v, 'PO-S2-1') === 'ORD-S2:228/200' && poOf(v, 'PO-S4-1') === 'ORD-S4:228/0' && poOf(v, 'PO-S5-1') === 'ORD-S5:228/228' && same(v.owed.filter(x => /^PO-S[245]-1$/.test(x[0])), [['PO-S2-1', 'ORD-S2', 28], ['PO-S4-1', 'ORD-S4', 228]]) && agree(v), v);
  { // the client Finance screen reads the same shared functions (PO view: supplierAllocViewAP, equation: computePayables().stockPoExcess)
    const m = await import(APP + '/shared/arap.js'); const os = await orders(), sps = await pays();
    const vw = typeof m.supplierAllocViewAP === 'function' ? m.supplierAllocViewAP(os, sps) : { perComp: {} }, pe = m.computePayables({ orders: os, supplierPayments: sps, suppliers: [], ledger: [] }).stockPoExcess || { bySupplier: {} };
    check('FB3994', 'Q1-5 the shared view the Finance screen uses (PO view and equation): s1 228, s3 228, sj 91.20, s2 200, s5 228, supplier money beyond what is owed 136.80 (as the server)',
      vw.perComp.s1 === 228 && vw.perComp.s3 === 228 && vw.perComp.sj === 91.2 && vw.perComp.s2 === 200 && vw.perComp.s5 === 228 && vw.excessTotal === 136.8 && pe.total === 136.8 && pe.bySupplier.supb === 136.8, { per: vw.perComp, ex: vw.excess, pe });
  }
  { const p = await pay(182.4, 'poNumber', 'PO-S1-1'); const v2 = await views();
    check('FB3995', 'Q1-6 a payment of 182.40 naming the fully paid PO-S1-1 puts nothing on PO-S1-1 (no second payment of the same units; the rest follows the auto-cover / wallet rule); PO-S1-1 stays 228/228, the views agree',
      p.s === 200 && !p.al.some(a => a[0] === 'ORD-S1') && poOf(v2, 'PO-S1-1') === 'ORD-S1:228/228' && agree(v2), { p, v2 }); }
  { const e = await entryOf('ov3', 'os1'); const g0 = (await views()).posGen; const r = await act('ov3', 'reject-order', {}); const v3 = await views();
    const moved = (await pays()).flatMap(p => p.allocations || []).filter(a => a.movedFromComponentId === (e && e.id));
    check('FB3996', 'Q1-7 cancel ORD-V3 (reject-order; its used entry held 182.40 of older money): the 182.40 is put onto the stock part s1 (allocation keeps movedFromComponentId), not released to the wallet; PO-S1-1 stays 228/228, wallet unchanged, the views agree',
      r.s === 200 && moved.length === 1 && moved[0].componentId === 's1' && r2(moved[0].amount) === 182.4 && poOf(v3, 'PO-S1-1') === 'ORD-S1:228/228' && v3.posGen === g0 && agree(v3), { r: brief(r), moved, v3 }); }
  { const r = await act('ov5', 'rollback-to-logged', {}); const v4 = await views();
    check('FB3997', 'Q1-8 rollback ORD-V5 to LOGGED (its used entry held 63.20 of older money): PO-S2-1 stays 228/200 (28 owed), the views agree', r.s === 200 && poOf(v4, 'PO-S2-1') === 'ORD-S2:228/200' && agree(v4), { r: brief(r), v4 }); }
  { const e = await entryOf('ov11', 'os5'); const r = await act('ov11', 'remove-component', { itemId: 'iv11', compId: e && e.id }); const v5 = await views();
    check('FB3998', 'Q1-9 remove-component of ORD-V11\'s used entry (91.20 of older money on it): PO-S5-1 stays 228/228, the views agree', r.s === 200 && poOf(v5, 'PO-S5-1') === 'ORD-S5:228/228' && agree(v5), { r: brief(r), v5 }); }
  { const g0 = (await views()).posGen; const r = await act('ov1', 'reject-order', {}); const v6 = await views(); const sj = await part('osj');
    check('FB3999', 'Q1-10 cancel ORD-V1 (older in-transit entry, not received, 136.80 paid on it): the 3 units go back to sj (5 x 40 ORDERED), PO-SJ-1 reads ORD-SJ 228/228, the 136.80 on the entry goes to the stored supplier general wallet and the extra reading is gone (wallet total unchanged), the views agree',
      r.s === 200 && sj[1] === 5 && sj[2] === 0 && poOf(v6, 'PO-SJ-1') === 'ORD-SJ:228/228' && v6.posGen === g0 && agree(v6), { r: brief(r), sj, v6 }); }
  { const s4b = await part('os4'); const r = await act('ov8', 'hard-delete-order', {}); const v7 = await views(); const s4 = await part('os4');
    check('FB4000', 'Q1-11 admin hard delete of ORD-V8 (older, 2 used units of s4, unpaid): the 2 used units stay used: s4 keeps its 3 units (RECEIVED 3/2/5 -> 3/0/3, the used 2 leave its allocation and base), PO-S4-1 stays 228/0, the views agree', r.s === 200 && same(s4b, ['RECEIVED', 3, 2, 5]) && same(s4, ['RECEIVED', 3, 0, 3]) && poOf(v7, 'PO-S4-1') === 'ORD-S4:228/0' && agree(v7), { r: brief(r), s4b, s4, v7 }); }
  { const p0 = r2((await pays()).filter(p => p.supplierId === 'supb').reduce((t, p) => t + (Number(p.amount) || 0), 0)); const s3b = await part('os3'); const r = await act('ov12', 'hard-delete-order', {}); const v8 = await views(); const s3 = await part('os3');
    check('FB4001', 'Q1-12 admin hard delete of ORD-V12 (older, 2 used units of s3; its used entry held 91.20 of the 228 paid naming PO-S3-1): the 91.20 moves to s3 first, so the payment stays 228 and PO-S3-1 stays 228 / 228 (not reverted with the order); the 2 used units stay used: s3 keeps its 3 units (RECEIVED 3/2/5 -> 3/0/3, the used 2 leave its allocation and base); the views agree',
      r.s === 200 && same(s3b, ['RECEIVED', 3, 2, 5]) && same(s3, ['RECEIVED', 3, 0, 3]) && poOf(v8, 'PO-S3-1') === 'ORD-S3:228/228' && v8.out === p0 && agree(v8), { r: brief(r), s3b, s3, p0, v8 }); }
}

if (SEC === 'Q2') {
  const o0 = await outside();
  check('FB4002', 'Q2-1 fresh data: everything outside allocations from stock reads exactly as the base code read it', same(o0, BASE_OUTSIDE_Q), { o0 });
  // ---- F1 fresh ----
  { const p = await pay(228, 'poNumber', 'PO-Q1-1'); await alloc('ow1', 'oq1', 'q1', 3); await alloc('ow2', 'oq1', 'q1', 1); const e = await entryOf('ow1', 'oq1');
    const rc = await act('ow1', 'receive-component', { itemId: 'iw1', compId: e.id, qty: 3 }); const rj = await act('ow1', 'reject-order', {}); const v = await views(); const w1 = await order('ow1');
    check('FB4003', 'Q2-2 PO-Q1-1 paid 228, 3 in transit to ORD-W1 (received on its entry) + 1 to ORD-W2, ORD-W1 cancelled: PO-Q1-1 reads ORD-Q1 45.60/45.60 + ORD-W2 45.60/45.60 + the kept W1 entry 136.80/136.80 (the paid stock PO covers the held entry), nothing owed on it, no wallet, the views agree',
      p.s === 200 && rc.s === 200 && rj.s === 200 && poOf(v, 'PO-Q1-1') === 'ORD-Q1:45.6/45.6 ORD-W2:45.6/45.6 rej_ORD-W1:136.8/136.8' && !v.owed.some(x => x[0] === 'PO-Q1-1') && v.posGen === 0 && same((w1.allocHeldOnCancel || []).map(x => x.qty), [3]) && agree(v), { p, rc: brief(rc), rj: brief(rj), v }); }
  { const p1 = await pay(228, 'poNumber', 'PO-Q2-1'); await alloc('ow3', 'oq2', 'q2', 3); const p2 = await pay(50, 'orderId', 'ow3'); const v = await views();
    check('FB4004', 'Q2-3 PO-Q2-1 paid 228, then 3 in transit to ORD-W3: a payment of 50 naming ORD-W3 puts nothing on PO-Q2-1 (the paid stock PO already covers W3\'s units); PO-Q2-1 reads ORD-Q2 91.20/91.20 + ORD-W3 136.80/136.80, the views agree',
      p1.s === 200 && p2.s === 200 && !p2.al.some(a => a[0] === 'ORD-W3' || a[0] === 'ORD-Q2') && poOf(v, 'PO-Q2-1') === 'ORD-Q2:91.2/91.2 ORD-W3:136.8/136.8' && agree(v), { p1, p2, v }); }
  { const p = await pay(100, 'poNumber', 'PO-Q3-1'); await alloc('ow4', 'oq3', 'q3', 3); const v = await views();
    check('FB4005', 'Q2-4 PO-Q3-1 paid 100 (partly), then 3 in transit to ORD-W4: PO-Q3-1 reads ORD-Q3 91.20/91.20 + ORD-W4 136.80/8.80 (128 owed on W4), total 228/100, no wallet item, the views agree',
      p.s === 200 && poOf(v, 'PO-Q3-1') === 'ORD-Q3:91.2/91.2 ORD-W4:136.8/8.8' && v.owed.some(x => x[0] === 'PO-Q3-1' && x[2] === 128) && agree(v), { p, v }); }
  { await alloc('ow5', 'orq1', 'rq1', 4); const e = await entryOf('ow5', 'orq1'); await act('ow5', 'consume-factory-component', { itemId: 'iw5', compId: e.id, qty: 4 }); const p = await pay(228, 'poNumber', 'PO-RQ1-1'); const v = await views();
    check('FB4006', 'Q2-5 received stock (neighbour of Q1-1, new data): 4 of rq1 taken by ORD-W5 and used, then 228 paid naming PO-RQ1-1: all 228 on the stock part (no split onto the used entry), PO-RQ1-1 228/228, the views agree',
      p.s === 200 && same(p.al, [['ORD-RQ1', 228]]) && poOf(v, 'PO-RQ1-1') === 'ORD-RQ1:228/228' && agree(v), { p, v }); }
  // ---- F2 ----
  { await alloc('ow6', 'oq4', 'q4', 3); await alloc('ow7', 'oq4', 'q4', 1); const e = await entryOf('ow6', 'oq4'); await act('ow6', 'receive-component', { itemId: 'iw6', compId: e.id, qty: 3 });
    const r = await act('ow6', 'reject-order', {}); const v = await views(); const q4 = await part('oq4'); const w6 = await order('ow6'); const ent = await entryOf('ow6', 'oq4');
    check('FB4007', 'Q2-6 3 of q4 in transit to ORD-W6 (received on its entry, unused) + 1 to ORD-W7, ORD-W6 cancelled: W6 keeps its delivered PO (3, kept) AND the units do not go back to q4 (q4: 1 left, 1 allocated, base 2); PO-Q4-1 reads 228 (ORD-Q4 45.60 + ORD-W7 45.60 + W6 136.80), server record 3 held, no used-units record, the views agree',
      r.s === 200 && ent && ent.keptOnOrderCancel === true && same(q4.slice(1), [1, 1, 2]) && poOf(v, 'PO-Q4-1') === 'ORD-Q4:45.6/0 ORD-W7:45.6/0 rej_ORD-W6:136.8/0' && same((w6.allocHeldOnCancel || []).map(x => x.qty), [3]) && !(w6.allocUsedKept || []).length && agree(v), { r: brief(r), q4, w6: w6.allocHeldOnCancel, v }); }
  { await alloc('ow8', 'oq5', 'q5', 3); const e = await entryOf('ow8', 'oq5'); await act('ow8', 'receive-component', { itemId: 'iw8', compId: e.id, qty: 3 }); const u = await act('ow8', 'consume-factory-component', { itemId: 'iw8', compId: e.id, qty: 1 });
    const r = await act('ow8', 'reject-order', {}); const v = await views(); const q5 = await part('oq5'); const w8 = await order('ow8');
    check('FB4008', 'Q2-7 3 of q5 in transit to ORD-W8, received, 1 used by production, ORD-W8 cancelled: the kept PO (3) holds the used unit too (no used-units record, q5: 2 left, base 2), PO-Q5-1 reads 228 (ORD-Q5 91.20 + W8 136.80), the views agree',
      u.s === 200 && r.s === 200 && same(q5.slice(1), [2, 0, 2]) && poOf(v, 'PO-Q5-1') === 'ORD-Q5:91.2/0 rej_ORD-W8:136.8/0' && !(w8.allocUsedKept || []).length && agree(v), { r: brief(r), q5, kept: w8.allocUsedKept, v });
    const ro = await act('ow8', 'rollback-to-logged', {}); const v2 = await views(); const q5b = await part('oq5'); const w8b = await order('ow8');
    const kp = (w8b.keptSupplierPos || []).find(c => c.id === e.id);
    const f = JSON.parse(JSON.stringify(w8b)); f.allocHeldOnCancel = [{ stockOrderId: 'oq5', stockItemId: 'iq5', stockPartId: 'q5', entryId: e.id, qty: -3 }]; f.notes = 'made-up note';
    const pu = await req('PUT', '/api/v1/orders/ow8', f); const w8c = await order('ow8'); const q5c = await part('oq5');
    check('FB4009', 'Q2-8 reopen ORD-W8 (rollback-to-logged): the kept PO moves to keptSupplierPos (3) and stays held (q5 unchanged: 2 left, base 2), PO-Q5-1 still 228, no used-units record; an order save sending a changed held record keeps the stored one (server-owned); the views agree',
      ro.s === 200 && kp && r2(kp.quantity) === 3 && same(q5b.slice(1), [2, 0, 2]) && poOf(v2, 'PO-Q5-1') === 'ORD-Q5:91.2/0 ORD-W8:136.8/0' && !(w8b.allocUsedKept || []).length && pu.s === 200 && same(w8c.allocHeldOnCancel, w8b.allocHeldOnCancel) && same(q5c, q5b) && agree(v2),
      { ro: brief(ro), kp: kp && kp.quantity, q5b, pu: brief(pu), held: w8c.allocHeldOnCancel, v2 }); }
  { await alloc('ow9', 'oq6', 'q6', 3); const e = await entryOf('ow9', 'oq6'); await act('ow9', 'receive-component', { itemId: 'iw9', compId: e.id, qty: 2 });
    const r = await act('ow9', 'reject-order', {}); const v = await views(); const q6 = await part('oq6'); const w9 = await order('ow9');
    check('FB4010', 'Q2-9 3 of q6 in transit to ORD-W9, only 2 received, ORD-W9 cancelled: the kept PO is amended to the 2 delivered and holds 2; the undelivered unit goes back to q6 (3 left, base 3); PO-Q6-1 reads 228 (ORD-Q6 136.80 + W9 91.20), the views agree',
      r.s === 200 && same((w9.allocHeldOnCancel || []).map(x => x.qty), [2]) && same(q6.slice(1), [3, 0, 3]) && poOf(v, 'PO-Q6-1') === 'ORD-Q6:136.8/0 rej_ORD-W9:91.2/0' && agree(v), { r: brief(r), q6, v }); }
  { const r = await act('ow6', 'hard-delete-order', {}); const v = await views(); const q4 = await part('oq4');
    check('FB4011', 'Q2-10 admin hard delete of the cancelled ORD-W6 (Q2-6): its 3 held units come back to q4 (4 left, 1 allocated, base 5), PO-Q4-1 reads ORD-Q4 182.40 + ORD-W7 45.60 = 228, the views agree',
      r.s === 200 && same(q4.slice(1), [4, 1, 5]) && poOf(v, 'PO-Q4-1') === 'ORD-Q4:182.4/0 ORD-W7:45.6/0' && agree(v), { r: brief(r), q4, v }); }
  { await alloc('ow10', 'osj', 'sj', 2); const r = await act('ow10', 'reject-order', {}); const v = await views(); const sj = await part('osj'); const w10 = await order('ow10');
    check('FB4012', 'Q2-11 neighbour: 2 of sj in transit to ORD-W10, nothing received, ORD-W10 cancelled: nothing held, the 2 units go back to sj (5, base 5), PO-SJ-1 reads ORD-SJ 228, the views agree',
      r.s === 200 && !(w10.allocHeldOnCancel || []).length && same(sj.slice(1), [5, 0, 5]) && poOf(v, 'PO-SJ-1') === 'ORD-SJ:228/0' && agree(v), { r: brief(r), sj, v }); }
  // ---- O1 ----
  const usedAll = async (w, from, comp, recv) => { await alloc(w, from, comp, 5); const e = await entryOf(w, from); if (recv) await act(w, 'receive-component', { itemId: 'i' + w.slice(1), compId: e.id, qty: 5 }); await act(w, 'consume-factory-component', { itemId: 'i' + w.slice(1), compId: e.id, qty: 5 }); return e; };
  { await usedAll('ow11', 'orq2', 'rq2', false); const r = await act('ow11', 'rollback-to-logged', {}); const v = await views(); const p = await part('orq2');
    check('FB4013', 'Q2-12 all 5 of received rq2 taken by ORD-W11 and used, ORD-W11 rolled back to LOGGED: rq2 stays DEPLETED (0 left, base 0), PO-RQ2-1 stays 228 in the AP, ledger and statement (was PENDING_OFFER and 0), the views agree',
      r.s === 200 && same(p, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-RQ2-1') === 'ORD-RQ2:228/0' && agree(v), { r: brief(r), p, v }); }
  { const e = await usedAll('ow12', 'orq3', 'rq3', false); const r = await act('ow12', 'remove-component', { itemId: 'iw12', compId: e.id }); const v = await views(); const p = await part('orq3');
    check('FB4014', 'Q2-13 the same with remove-component of the used entry (ORD-W12, rq3): rq3 stays DEPLETED, PO-RQ3-1 228, the views agree', r.s === 200 && same(p, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-RQ3-1') === 'ORD-RQ3:228/0' && agree(v), { r: brief(r), p, v }); }
  { await usedAll('ow13', 'oq7', 'q7', true); const r = await act('ow13', 'rollback-to-logged', {}); const v = await views(); const p = await part('oq7');
    check('FB4015', 'Q2-14 all 5 of in-transit q7 to ORD-W13, received on its entry and used, ORD-W13 rolled back: q7 stays DEPLETED, PO-Q7-1 reads ORD-Q7 228 (was PENDING_OFFER, 0), the views agree', r.s === 200 && same(p, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-Q7-1') === 'ORD-Q7:228/0' && agree(v), { r: brief(r), p, v }); }
  { const e = await usedAll('ow14', 'oq8', 'q8', true); const r = await act('ow14', 'remove-component', { itemId: 'iw14', compId: e.id }); const v = await views(); const p = await part('oq8');
    check('FB4016', 'Q2-15 the same with remove-component (ORD-W14, q8): q8 stays DEPLETED, PO-Q8-1 228, the views agree', r.s === 200 && same(p, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-Q8-1') === 'ORD-Q8:228/0' && agree(v), { r: brief(r), p, v }); }
  { await alloc('ow15', 'orq4', 'rq4', 5); const e = await entryOf('ow15', 'orq4'); await act('ow15', 'consume-factory-component', { itemId: 'iw15', compId: e.id, qty: 2 }); const r = await act('ow15', 'rollback-to-logged', {}); const v = await views(); const p = await part('orq4');
    check('FB4017', 'Q2-16 neighbour: 5 of rq4 to ORD-W15, 2 used, rollback: the 3 unused come back and rq4 takes its received status again (3 left, base 3), PO-RQ4-1 228, the views agree',
      r.s === 200 && p[0] !== 'DEPLETED' && p[0] !== 'PENDING_OFFER' && same(p.slice(1), [3, 0, 3]) && poOf(v, 'PO-RQ4-1') === 'ORD-RQ4:228/0' && agree(v), { r: brief(r), p, v }); }
  { await usedAll('ow16', 'orq5', 'rq5', false); const r = await act('ow16', 'reject-order', {}); const v = await views(); const p = await part('orq5');
    check('FB4018', 'Q2-17 neighbour: all 5 of rq5 used by ORD-W16, ORD-W16 cancelled (reject-order): rq5 DEPLETED, PO-RQ5-1 228 (as before), the views agree', r.s === 200 && same(p, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-RQ5-1') === 'ORD-RQ5:228/0' && agree(v), { r: brief(r), p, v }); }
  // ---- PAYFORM ----
  const npay = async () => ((await order('ov2')).payments || []).length;
  const rp = async (amount, u = 'fin1', x = {}) => { const n0 = await npay(); const r = await act('ov2', 'record-payment', { amount, date: '2026-12-13', method: 'Bank Transfer', moneyAccount: 'ma_bank', ...x }, u); return { s: r.s, added: (await npay()) - n0, e: String((r.j && r.j.error) || '').slice(0, 80) }; };
  { const a = await rp('1e3'); check('FB4019', 'Q2-18 record-payment amount "1e3" is refused (400, nothing stored; was stored as 1,000)', a.s === 400 && a.added === 0 && /number above 0/.test(a.e), a); }
  { const a = await rp('0x10'); check('FB4020', 'Q2-19 record-payment amount "0x10" is refused (400, nothing stored; was stored as 16)', a.s === 400 && a.added === 0, a); }
  { const a = [await rp(' 1e3'), await rp('1E3'), await rp('Infinity'), await rp('12abc')]; check('FB4021', 'Q2-20 record-payment amounts " 1e3", "1E3", "Infinity", "12abc" are refused (400, nothing stored)', a.every(x => x.s === 400 && x.added === 0), a); }
  { const a = [await rp(250), await rp('250'), await rp(' 12.50 ')]; const ps = ((await order('ov2')).payments || []).slice(-3).map(p => r2(p.amount));
    check('FB4022', 'Q2-21 neighbours: record-payment 250 (number), "250" and " 12.50 " (plain decimal text) are stored as 250, 250, 12.50', a.every(x => x.s === 200 && x.added === 1) && same(ps, [250, 250, 12.5]), { a, ps }); }
  { const a = await rp('250', 'wh1'); const b = await rp('1e3', 'fin1', { fromWallet: true });
    check('FB4023', 'Q2-22 roles and the wallet path: warehouse may not record a payment (403); a wallet payment of "1e3" is refused (400), nothing stored', a.s === 403 && a.added === 0 && b.s === 400 && b.added === 0, { a, b }); }
}
