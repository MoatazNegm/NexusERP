// FB3710 section S (round 1342 critical batch, sheet FB3701 ids FB4052-FB4079): S1 = seed variant s (FB4052-FB4074), S2 = seed variant
// sold (FB4075-FB4079, the stored data the BASE code v1.0001341 wrote with olds-make.mjs). ONE private server per section, Beta Metals (supb)
// POs 5 x 40 + 14 % = 228. Prints PASS/FAIL lines only.
//  ERP-AP-CARD-UNKNOWN (money display, user ruling 2026-12-14 'outsourcing parts have no supplier'): an outsourcing part with no supplier and
//   no PO number is no supplier payable: /api/v1/ap, the Finance payables card and the supplier ledger 'All suppliers' leave it out (up to
//   v1.0001341: payable to 'Unknown'); its cost stays a cost; a real debt (supplier PO part, supplier record deleted, PO part with no
//   supplier = data fault) keeps counting.
//  ERP-STOCKCANCEL-KEPT (money): cancelling a stock order whose part's used units are kept (allocUsedKept on the order that used them,
//   allocatedQty 0) puts the released payment back on the kept PO up to the AP figure of that PO (quantity + heldAwayQty); up to v1.0001341
//   the cap left the kept used units out, the PO read owed again and the paid money sat in the supplier general wallet (payable twice).
// Every money step checks that the views agree (agree() below).
const B = process.env.BASE, SEC = process.env.SECTION || 'S1', APP = process.env.APP_DIR;
// the Alpha Parts / Beta Metals / Gamma Tools supplier ledger and statement figures read on v1.0001341 (09f2056, the code before this fix)
// with the same data, before any action: [ledger committed, ledger net, ledger rows, statement balance, statement rows]
const S_BASE_SUPPLIERS = {"supa":[1596,1596,5,1596,5],"supb":[7900.2,7900.2,34,7900.2,34],"supc":[1858.2,1516.2,4,1516.2,5]};
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { ...(u ? { 'x-user': u } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t.slice(0, 200); } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 120)];
const strip = (s) => String(s).replace(/^rej_\d{4}-\d{2}-\d{2}_/, 'rej_');
const pays = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const pay = async (amount, po) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date: '2026-12-13', ...(po ? { poNumber: po } : {}) }, 'fin1'); const p = (r.j && (r.j.payment || r.j)) || {}; return { s: r.s, id: p.id, al: (p.allocations || []).map(a => [a.componentId, r2(a.amount)]), un: r2(p.unallocatedAdvance) }; };
const payOf = async (id) => (await pays()).find(p => p.id === id) || {};
const entryOf = async (oid, from) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === from) return c; return null; };
// allocate all 5 units of stock part z<k> (ORD-Z<k>) to ORD-Y<n> and let production use `used` of them
const takeAndUse = async (k, n, used) => {
  const a = await act('oy' + n, 'allocate-stock-component', { itemId: 'iy' + n, stockOrderId: 'oz' + k, stockCompId: 'z' + k, allocateQty: 5 });
  const e = await entryOf('oy' + n, 'oz' + k);
  const c = await act('oy' + n, 'consume-factory-component', { itemId: 'iy' + n, compId: e && e.id, qty: used });
  return [a.s, c.s];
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

if (SEC === 'S1') {
  // ---------- ERP-AP-CARD-UNKNOWN ----------
  const ap = (await req('GET', '/api/v1/ap', undefined, 'fin1')).j || {};
  const rows = (ap.byOrderSupplier || []).map(r => `${r.internalOrderNumber}/${r.supplierId || '-'}/${r.supplierName}:${r2(r.committed)}`).sort();
  const bySup = (ap.bySupplier || []).map(r => `${r.supplierId || '-'}/${r.supplierName}:${r2(r.payable)}`).sort();
  const xRows = rows.filter(r => /^ORD-X/.test(r));
  check('FB4052', 'S1-1 /api/v1/ap leaves the outsourcing parts with no supplier out (ORD-X1 11,400, ORD-X2 2,280 older part without the No RFP flag, ORD-X4 line X4 5,700; ORD-X3 cancelled): total 11,582.40 (v1.0001341: 30,962.40 with a 19,722.00 "Unknown" supplier); per supplier Alpha Parts 1,596.00, Beta Metals 7,900.20, Gamma Tools 1,516.20, "Unknown" 342.00 (ORD-X5), Zeta Old 228.00 (ORD-X6)',
    r2(ap.total) === 11582.4 && same(bySup, ['-/Unknown:342', 'supa/Alpha Parts:1596', 'supb/Beta Metals:7900.2', 'supc/Gamma Tools:1516.2', 'supz/Zeta Old:228']) &&
    same(xRows, ['ORD-X4/supb/Beta Metals:228', 'ORD-X5/-/Unknown:342', 'ORD-X6/supz/Zeta Old:228', 'ORD-X7/supc/Gamma Tools:1140']), { total: ap.total, bySup, xRows });
  const all = (await req('GET', '/api/v1/supplier-ledger/all', undefined, 'fin1')).j || {};
  const allX = (all.components || []).filter(c => /^ORD-X/.test(strip(c.orderNumber))).map(c => `${strip(c.orderNumber)}/${c.supplierName}:${r2(c.totalCost)}`).sort();
  const apComm = r2((ap.bySupplier || []).reduce((t, r) => t + (Number(r.committed) || 0), 0));
  const pos = (await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {};
  const posAP = (pos.accounts || []).filter(a => String(a.key).startsWith('AP:')).map(a => `${a.key}:${r2(a.balance)}`).sort();
  const sx = {}; for (const s of ['supa', 'supb', 'supc']) { const l = (await req('GET', `/api/v1/supplier-ledger/${s}`, undefined, 'fin1')).j || {}; const st = (await req('GET', `/api/v1/finance/statement?kind=supplier&id=${s}&from=2026-01-01&to=2027-12-31`, undefined, 'fin1')).j || {};
    sx[s] = [r2(l.summary && l.summary.totalCommitted), r2(l.summary && l.summary.overallBalance), (l.components || []).length, r2(st.currentBalance), (st.rows || []).length]; }
  check('FB4053', 'S1-2 the supplier ledger "All suppliers" lists no outsourcing part (v1.0001341: ORD-X1/X2/X3/X4 as "Unknown") and its committed total equals the AP committed total (11,924.40); finance position AP and the Beta Metals / Gamma Tools / Alpha Parts ledgers and statements read as on v1.0001341 (they never counted outsourcing)',
    same(allX, ['ORD-X4/Beta Metals:228', 'ORD-X5/Unknown:342', 'ORD-X6/Zeta Old:228', 'ORD-X7/Gamma Tools:1140']) && r2(all.summary && all.summary.totalCommitted) === apComm && apComm === 11924.4 &&
    same(posAP, ['AP:supa:1596', 'AP:supb:7900.2', 'AP:supc:1516.2']) && same(sx, S_BASE_SUPPLIERS), { allX, ledAll: all.summary && all.summary.totalCommitted, apComm, posAP, sx });
  const m = await import(APP + '/shared/arap.js'); const rc = await import(APP + '/shared/reportCost.js');
  const os = await orders(); const x1 = os.find(o => o.id === 'ox1').items[0].components[0], x2 = os.find(o => o.id === 'ox2').items[0].components[0], x4a = os.find(o => o.id === 'ox4').items[0].components[0];
  check('FB4054', 'S1-3 the outsourcing cost stays a cost: the parts of ORD-X1, ORD-X2 and line X4 count as report cost (WIP, Profitability: shared/reportCost.js) with their stored cost 10,000 / 2,000 / 5,000 and 14 % untouched, and the stored parts were not changed (no supplier, no PO number added)',
    [x1, x2, x4a].every(c => rc.countsAsReportCost(c) && !c.supplierId && !c.poNumber) && [x1, x2, x4a].map(c => r2(c.unitCost)).join() === '10000,2000,5000' && [x1, x2, x4a].every(c => Number(c.taxPercent) === 14),
    [x1, x2, x4a].map(c => [c.status, c.unitCost, c.taxPercent, c.supplierId, c.poNumber]));
  const st5 = (await req('GET', '/api/v1/finance/statement?kind=supplier&id=supc&from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {};
  const ledC = ((await req('GET', '/api/v1/supplier-ledger/supc', undefined, 'fin1')).j || {}).components || [];
  check('FB4055', 'S1-4 a real debt is never hidden: ORD-X5 (PO-X5-1 with no supplier, a data fault, not outsourcing) stays payable 342.00 as "Unknown"; ORD-X6 (supplier record supz deleted) stays payable 228.00, shown under its stored name Zeta Old; ORD-X7 (an outsourcing line bought from Gamma Tools on PO-X7-1) stays 1,140.00 in the AP, the Gamma Tools ledger and statement; ORD-X4 keeps its Beta Metals PO-X4-1 228.00',
    xRows.includes('ORD-X5/-/Unknown:342') && xRows.includes('ORD-X6/supz/Zeta Old:228') && xRows.includes('ORD-X7/supc/Gamma Tools:1140') && xRows.includes('ORD-X4/supb/Beta Metals:228') &&
    ledC.some(c => c.poNumber === 'PO-X7-1' && r2(c.totalCost) === 1140) && (st5.rows || []).some(x => String(x.description || '').includes('PO-X7-1')), { xRows, ledC: ledC.map(c => c.poNumber), st5: (st5.rows || []).map(x => String(x.description).slice(0, 40)) });
  const v0 = await views();
  const p4 = await pay(300, null); const p4b = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 300, moneyAccount: 'ma_bank', date: '2026-12-13', orderId: 'ox4' }, 'fin1');
  const p4r = (p4b.j && (p4b.j.payment || p4b.j)) || {};
  const ax = await req('POST', `/api/v1/supplierPayments/${p4.id}/allocate`, { componentId: 'x4a', amount: 50 }, 'fin1');
  const v1 = await views(); const p4after = await payOf(p4.id);
  const apX4 = ((await req('GET', '/api/v1/ap', undefined, 'fin1')).j.byOrderSupplier || []).filter(r => r.internalOrderNumber === 'ORD-X4').map(r => `${r.supplierId}:${r2(r.committed)}/${r2(r.paid)}`);
  const p4al = (p4r.allocations || []).map(a => [a.componentId, r2(a.amount)]);
  check('FB4056', 'S1-5 paying Beta Metals 300 naming order ORD-X4 covers its supplier PO part x4b (228.00) first; the 72.00 above it goes by the existing auto-cover to another open Beta Metals PO, never to the outsourcing part x4a; Allocate of a 300.00 wallet payment to x4a is refused (400, nothing moves); ORD-X4 AP row 228/228; the views agree',
    p4b.s === 200 && same(p4al[0], ['x4b', 228]) && !p4al.some(a => a[0] === 'x4a') && r2(p4al.reduce((t2, a) => t2 + a[1], 0)) === 300 && r2(p4r.unallocatedAdvance) === 0 && ax.s === 400 && r2(p4after.unallocatedAdvance) === 300 &&
    same(apX4, ['supb:228/228']) && agree(v1) && r2(v1.posGen - v0.posGen) === 300, { p4b: brief(p4b), al: p4r.allocations, ax: brief(ax), un: p4after.unallocatedAdvance, apX4, v1: short(v1), d: r2(v1.posGen - v0.posGen) });
  const apP = (await req('GET', '/api/v1/ap?projectName=Delta%20Site', undefined, 'fin1')).j || {};
  const apZ = (await req('GET', '/api/v1/ap?supplierId=supz', undefined, 'fin1')).j || {};
  check('FB4057', 'S1-6 the AP filters read the same way: project Delta Site (ORD-X1, outsourcing only) owes suppliers 0.00 with no row (v1.0001341: 11,400.00 to "Unknown"); supplier Zeta Old (deleted record) still owes 228.00',
    r2(apP.total) === 0 && (apP.byOrderSupplier || []).length === 0 && r2(apZ.total) === 228, { p: [apP.total, (apP.byOrderSupplier || []).length], z: apZ.total });
  const base = { source: 'PROCUREMENT', status: 'ORDERED', quantity: 1, unitCost: 100, taxPercent: 14 };
  const t = (o) => (typeof m.isOutsourcingNoSupplierPartAP === 'function' ? m.isOutsourcingNoSupplierPartAP({ ...base, ...o }) : 'missing');
  const marks = [t({ noRfpNeeded: true }), t({ status: 'RUNNING_OUTSOURCING_CONTRACT' }), t({ isOutsourcingRequest: true }), t({ contractNumber: 'CON-1' })];
  const notMarks = [t({}), t({ noRfpNeeded: true, supplierId: 'supc' }), t({ noRfpNeeded: true, supplierName: 'Gamma Tools' }), t({ noRfpNeeded: true, poNumber: 'PO-1' }), t({ noRfpNeeded: true, source: 'STOCK' }), t({ noRfpNeeded: false })];
  const cp = JSON.parse(JSON.stringify(os)); const cx1 = cp.find(o => o.id === 'ox1').items[0].components[0]; Object.assign(cx1, { supplierId: 'supc', supplierName: 'Gamma Tools', poNumber: 'PO-X1-1' });
  const withSup = m.computePayables({ orders: cp, supplierPayments: [], suppliers: [{ id: 'supc', name: 'Gamma Tools' }], ledger: [] });
  const rowX1 = (withSup.byOrderSupplier || []).filter(r => r.internalOrderNumber === 'ORD-X1').map(r => `${r.supplierId}:${r2(r.committed)}`);
  check('FB4058', 'S1-7 shared test (in memory): a part with no supplier and no PO number is an outsourcing part when it carries any one outsourcing mark (No RFP needed, RUNNING_OUTSOURCING_CONTRACT, the outsourcing request mark, a contract number) and is not with a supplier id, a supplier name, a PO number, from stock or with no mark; the same ORD-X1 part bought from Gamma Tools on PO-X1-1 is a payable of 11,400.00',
    marks.every(x => x === true) && notMarks.every(x => x === false) && same(rowX1, ['supc:11400']), { marks, notMarks, rowX1 });

  // ---------- ERP-STOCKCANCEL-KEPT ----------
  const cancel = (oid, u = 'adm1') => act(oid, 'reject-order', { reason: 'made-up cancel' }, u);
  // a) fully used, paid 228
  const pa = await pay(228, 'PO-Z1-1'); const ta = await takeAndUse(1, 1, 5); const ya = await cancel('oy1'); const va = await views();
  const za = await cancel('oz1'); const va2 = await views(); const spa = await payOf(pa.id); const z1 = ((await order('oz1')).items[0].components || [])[0] || {};
  check('FB4060', 'S1-8 stock order ORD-Z1 (PO-Z1-1 paid 228.00, all 5 rods used by ORD-Y1, ORD-Y1 cancelled first: used units kept, part DEPLETED 0 / allocated 0) cancelled: the 228.00 goes back on the kept PO (228/228, nothing due), the Beta Metals general wallet and the payable do not move (v1.0001341: 228 owed again and 228 in the wallet), the views agree',
    pa.s === 200 && same(ta, [200, 200]) && ya.s === 200 && za.s === 200 && poOf(va2, 'PO-Z1-1') === 'rej_ORD-Z1:228/228' && r2(spa.unallocatedAdvance) === 0 && same((spa.allocations || []).map(a => [a.componentId, r2(a.amount)]), [['z1', 228]]) &&
    va2.posGen === va.posGen && va2.apPay === va.apPay && z1.keptOnOrderCancel === true && agree(va2), { ta, ya: brief(ya), za: brief(za), po: poOf(va2, 'PO-Z1-1'), sp: [spa.unallocatedAdvance, spa.allocations], v: short(va), v2: short(va2) });
  // b) partly used (3 of 5), paid 228
  const pb = await pay(228, 'PO-Z2-1'); const tb = await takeAndUse(2, 2, 3); const yb = await cancel('oy2'); const z2a = ((await order('oz2')).items[0].components || [])[0] || {}; const vb = await views();
  const zb = await cancel('oz2'); const vb2 = await views(); const spb = await payOf(pb.id);
  check('FB4061', 'S1-9 partly used: ORD-Y2 used 3 of the 5 rods of ORD-Z2 (PO-Z2-1 paid 228.00) and was cancelled (2 rods back on the stock part); cancelling ORD-Z2 keeps the whole 228.00 on PO-Z2-1 (228/228; v1.0001341 kept 91.20 for the 2 rods and moved 136.80 to the wallet); wallet and payable unchanged; the views agree',
    pb.s === 200 && same(tb, [200, 200]) && yb.s === 200 && zb.s === 200 && r2(z2a.quantity) === 2 && poOf(vb2, 'PO-Z2-1') === 'rej_ORD-Z2:228/228' && r2(spb.unallocatedAdvance) === 0 && vb2.posGen === vb.posGen && vb2.apPay === vb.apPay && agree(vb2),
    { tb, z2: [z2a.status, z2a.quantity, z2a.allocatedQty], zb: brief(zb), po: poOf(vb2, 'PO-Z2-1'), un: spb.unallocatedAdvance, v: short(vb), v2: short(vb2) });
  // c) partly paid 100, fully used
  const pc = await pay(100, 'PO-Z3-1'); const tc = await takeAndUse(3, 3, 5); const yc = await cancel('oy3'); const vc = await views();
  const zc = await cancel('oz3'); const vc2 = await views(); const spc = await payOf(pc.id);
  check('FB4062', 'S1-10 partly paid: PO-Z3-1 paid 100.00, all 5 rods used by ORD-Y3 (cancelled first); cancelling ORD-Z3 keeps the 100.00 on PO-Z3-1 (228 / 100, 128.00 due); wallet and payable unchanged; the views agree',
    pc.s === 200 && same(tc, [200, 200]) && yc.s === 200 && zc.s === 200 && poOf(vc2, 'PO-Z3-1') === 'rej_ORD-Z3:228/100' && r2(spc.unallocatedAdvance) === 0 && vc2.posGen === vc.posGen && vc2.apPay === vc.apPay && agree(vc2),
    { po: poOf(vc2, 'PO-Z3-1'), un: spc.unallocatedAdvance, v: short(vc), v2: short(vc2) });
  // d) overpaid: 300 naming PO-Z4-1 -> 228 on the PO, 72 wallet
  const pd = await pay(300, 'PO-Z4-1'); const td = await takeAndUse(4, 4, 5); const yd = await cancel('oy4'); const vd = await views();
  const zd = await cancel('oz4'); const vd2 = await views(); const spd = await payOf(pd.id);
  const alOf = (p) => (p.allocations || []).map(a => `${a.componentId}:${r2(a.amount)}`).sort().join(' ');
  check('FB4063', 'S1-11 overpaid: 300.00 paid naming PO-Z4-1 (228.00 on the PO, the 72.00 above it moved by the existing auto-cover onto another open Beta Metals PO), all 5 rods used by ORD-Y4 (cancelled first); cancelling ORD-Z4 keeps 228/228 on PO-Z4-1 and the payment\'s allocations as they were; wallet and payable unchanged; the views agree',
    pd.s === 200 && same(pd.al[0], ['z4', 228]) && r2(pd.al.reduce((t2, a) => t2 + a[1], 0)) === 300 && zd.s === 200 && poOf(vd2, 'PO-Z4-1') === 'rej_ORD-Z4:228/228' && alOf(spd) === pd.al.map(a => `${a[0]}:${a[1]}`).sort().join(' ') && r2(spd.unallocatedAdvance) === 0 && vd2.posGen === vd.posGen && vd2.apPay === vd.apPay && agree(vd2),
    { pd, po: poOf(vd2, 'PO-Z4-1'), un: spd.unallocatedAdvance, v: short(vd), v2: short(vd2) });
  // e) unpaid
  const te = await takeAndUse(5, 5, 5); const ye = await cancel('oy5'); const ve = await views(); const ze = await cancel('oz5'); const ve2 = await views();
  check('FB4064', 'S1-12 unpaid: all 5 rods of ORD-Z5 used by ORD-Y5 (cancelled first), nothing paid; cancelling ORD-Z5 leaves PO-Z5-1 228.00 due, no money moves (wallet, payable and money paid out unchanged); the views agree',
    same(te, [200, 200]) && ye.s === 200 && ze.s === 200 && poOf(ve2, 'PO-Z5-1') === 'rej_ORD-Z5:228/0' && ve2.posGen === ve.posGen && ve2.apPay === ve.apPay && ve2.out === ve.out && agree(ve2), { po: poOf(ve2, 'PO-Z5-1'), v: short(ve), v2: short(ve2) });
  // reopen of the cancelled stock order ORD-Z1
  const ro = await act('oz1', 'rollback-to-logged', { reason: 'made-up reopen' }); const vr = await views(); const o1 = await order('oz1'); const spa2 = await payOf(pa.id);
  check('FB4065', 'S1-13 reopening the cancelled stock order ORD-Z1 (rollback to Logged) keeps PO-Z1-1 as a kept delivered PO with its 228.00 (228/228, nothing due), the wallet and the payable unchanged; the views agree',
    ro.s === 200 && (o1.keptSupplierPos || []).some(c => c.id === 'z1') && poOf(vr, 'PO-Z1-1') === 'ORD-Z1:228/228' && r2(spa2.unallocatedAdvance) === 0 && vr.posGen === ve2.posGen && vr.apPay === ve2.apPay && agree(vr),
    { ro: brief(ro), kept: (o1.keptSupplierPos || []).map(c => c.id), po: poOf(vr, 'PO-Z1-1'), un: spa2.unallocatedAdvance, v: short(vr) });
  // hard delete of the using order ORD-Y1 after its stock order ORD-Z1 was cancelled and reopened (the kept PO sits in keptSupplierPos)
  const hy = await act('oy1', 'hard-delete-order', {}); const vy = await views(); const o1b = await order('oz1'); const spa3 = await payOf(pa.id);
  check('FB4059', 'S1-13b hard delete of ORD-Y1 (it used all 5 rods of ORD-Z1) after ORD-Z1 was cancelled and reopened: the 5 used rods stay on the kept delivered PO-Z1-1 (record moved to ORD-Z1), PO-Z1-1 stays 228/228 with nothing due, the wallet and the payable unchanged (v1.0001341: the PO dropped to 0.00 with the deleted order); the views agree',
    hy.s === 200 && poOf(vy, 'PO-Z1-1') === 'ORD-Z1:228/228' && r2(spa3.unallocatedAdvance) === 0 && (o1b.allocUsedKept || []).some(r => r.stockPartId === 'z1' && Number(r.qty) === 5 && r.movedFromOrderId === 'oy1') && vy.posGen === vr.posGen && vy.apPay === vr.apPay && agree(vy),
    { hy: brief(hy), po: poOf(vy, 'PO-Z1-1'), kept: o1b.allocUsedKept, v: short(vy) });
  // the using order rolled back instead of cancelled
  const pf = await pay(228, 'PO-Z6-1'); const tf = await takeAndUse(6, 6, 5); const yf = await act('oy6', 'rollback-to-logged', { reason: 'made-up' }); const kf = (await order('oy6')).allocUsedKept || [];
  const vf = await views(); const zf = await cancel('oz6'); const vf2 = await views(); const spf = await payOf(pf.id);
  check('FB4066', 'S1-14 the using order rolled back instead: ORD-Y6 used all 5 rods of ORD-Z6 (PO-Z6-1 paid 228.00) and was rolled back to Logged (used units kept); cancelling ORD-Z6 keeps 228/228 on PO-Z6-1; wallet and payable unchanged; the views agree',
    pf.s === 200 && same(tf, [200, 200]) && yf.s === 200 && kf.some(r => r.stockOrderId === 'oz6' && Number(r.qty) === 5) && zf.s === 200 && poOf(vf2, 'PO-Z6-1') === 'rej_ORD-Z6:228/228' && r2(spf.unallocatedAdvance) === 0 && vf2.posGen === vf.posGen && vf2.apPay === vf.apPay && agree(vf2),
    { yf: brief(yf), kf, zf: brief(zf), po: poOf(vf2, 'PO-Z6-1'), un: spf.unallocatedAdvance, v: short(vf), v2: short(vf2) });
  // revert-po of a partly used stock part whose used units are kept
  const pg = await pay(228, 'PO-Z7-1'); const tg = await takeAndUse(7, 7, 3); const yg = await cancel('oy7'); const vg = await views();
  const rv = await act('oz7', 'revert-po', { itemId: 'iz7', componentId: 'z7', reason: 'made-up revert' }); const vg2 = await views(); const spg = await payOf(pg.id);
  const z7 = await order('oz7'); const z7parts = [...((z7.items[0] || {}).components || []), ...(z7.keptSupplierPos || [])].map(c => [c.id, c.status, r2(c.quantity), c.poNumber || '']);
  if (process.env.S_DEBUG) console.log('DEBUG FB4067', JSON.stringify({ rv: brief(rv), po: vg2.po['PO-Z7-1'], un: spg.unallocatedAdvance, z7parts }));
  check('FB4067', 'S1-15 revert-po of a stock part whose used units are kept (ORD-Z7: PO-Z7-1 paid 228.00, 3 of 5 rods used by ORD-Y7, cancelled first): the money is counted once: what the PO keeps owed plus what is paid on it equals 228.00, money on the PO + wallet = 228.00 paid, nothing is paid above a PO row, the views agree',
    pg.s === 200 && same(tg, [200, 200]) && yg.s === 200 && r2((vg2.po['PO-Z7-1'] || []).reduce((t2, x) => t2 + x[1], 0)) === 228 && r2(r2((vg2.po['PO-Z7-1'] || []).reduce((t2, x) => t2 + x[2], 0)) + r2(spg.unallocatedAdvance)) === 228 && r2(vg2.posGen - vg.posGen) === r2(spg.unallocatedAdvance) && agree(vg2),
    { rv: brief(rv), po: vg2.po['PO-Z7-1'], un: spg.unallocatedAdvance, z7parts, v: short(vg), v2: short(vg2) });
  // hard delete of the using order after the stock order was cancelled (ORD-Y2 used 3 rods of ORD-Z2)
  const hd = await act('oy2', 'hard-delete-order', {}); const vh = await views(); const spb2 = await payOf(pb.id);
  const z2h = await order('oz2'); const z2parts = [...((z2h.items[0] || {}).components || []), ...(z2h.keptSupplierPos || [])].map(c => [c.id, c.status, r2(c.quantity)]);
  if (process.env.S_DEBUG) console.log('DEBUG FB4068', JSON.stringify({ po: vh.po['PO-Z2-1'], z2parts, kept: (z2h.allocUsedKept || []).map(r => [r.stockPartId, r.qty, r.movedFromOrderId]) }));
  check('FB4068', 'S1-16 hard delete of the using order ORD-Y2 after its stock order ORD-Z2 was cancelled: the 3 used rods come back to the stock order, PO-Z2-1 stays 228.00 with its 228.00 paid (228/228), the wallet unchanged; the views agree',
    hd.s === 200 && r2((vh.po['PO-Z2-1'] || []).reduce((t2, x) => t2 + x[1], 0)) === 228 && r2((vh.po['PO-Z2-1'] || []).reduce((t2, x) => t2 + x[2], 0)) === 228 && r2(spb2.unallocatedAdvance) === 0 && vh.posGen === vg2.posGen && agree(vh),
    { hd: brief(hd), po: vh.po['PO-Z2-1'], un: spb2.unallocatedAdvance, z2parts, v: short(vh) });
  // hard delete of the cancelled stock order ORD-Z3 (partly paid 100). Changed in v1.0001349 (ERP-1340-R2-NOTES N3, supervisor decision
  // 2026-12-17): an admin hard delete is refused while the order's delivered (kept) POs carry supplier payments, so the 100.00 stays.
  // Before v1.0001349: 200, the order and its payment were removed (money paid out -100.00).
  const hz = await act('oz3', 'hard-delete-order', {}); const vz = await views(); const kept = (await pays()).some(p => p.id === pc.id);
  const z3there = (((await req('GET', '/api/v1/orders')).j) || []).some(o => o.id === 'oz3');
  check('FB4069', 'S1-17 hard delete of the cancelled stock order ORD-Z3 (its 100.00 payment named only PO-Z3-1) is refused (400, names PO-Z3-1: 100.00; changed in v1.0001349, before: 200 and the payment erased): the order and its payment stay, PO-Z3-1 and the money paid out unchanged, the wallet unchanged; the views agree',
    hz.s === 400 && /PO-Z3-1: 100\.00/.test(String(hz.j && hz.j.error)) && kept && z3there && JSON.stringify(vz.po['PO-Z3-1']) === JSON.stringify(vh.po['PO-Z3-1']) && r2(vh.out - vz.out) === 0 && vz.posGen === vh.posGen && agree(vz), { hz: brief(hz), kept, z3there, po: vz.po['PO-Z3-1'], v: short(vz) });
  // payment PO list and Allocate after the cancel: the unpaid kept PO-Z5-1
  const led5 = (((await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1')).j || {}).components || []).filter(c => c.poNumber === 'PO-Z5-1').map(c => r2(c.unallocatedBalance));
  const p5 = await pay(50, 'PO-Z5-1'); const w5 = await pay(200, null);
  const a5 = await req('POST', `/api/v1/supplierPayments/${w5.id}/allocate`, { poNumber: 'PO-Z5-1' }, 'fin1'); const v5 = await views(); const w5a = await payOf(w5.id);
  const a5b = await req('POST', `/api/v1/supplierPayments/${w5.id}/allocate`, { poNumber: 'PO-Z5-1' }, 'fin1');
  check('FB4070', 'S1-18 the cancelled order\'s kept PO-Z5-1 is in the payment PO list with 228.00 due; a payment of 50.00 naming it lands on it, Allocate of a 200.00 wallet payment adds only the 178.00 still due (22.00 stays in the wallet), PO 228/228, a second Allocate is refused (400, already covered); the views agree',
    same(led5, [228]) && same(p5.al, [['z5', 50]]) && a5.s === 200 && r2(w5a.unallocatedAdvance) === 22 && poOf(v5, 'PO-Z5-1') === 'rej_ORD-Z5:228/228' && a5b.s === 400 && agree(v5),
    { led5, p5, a5: brief(a5), un: w5a.unallocatedAdvance, po: poOf(v5, 'PO-Z5-1'), a5b: brief(a5b), v: short(v5) });
  // roles: a warehouse user cannot cancel the stock order
  const tw = await takeAndUse(8, 8, 5); const yw = await cancel('oy8'); const vw0 = await views(); const zw = await cancel('oz8', 'wh1'); const vw = await views(); const o8 = await order('oz8');
  check('FB4071', 'S1-19 roles: a warehouse user (wh1) is refused the cancel of stock order ORD-Z8 (403), the order stays as it was and no money moves',
    same(tw, [200, 200]) && yw.s === 200 && zw.s === 403 && o8.status !== 'REJECTED' && same(short(vw), short(vw0)), { zw: brief(zw), st: o8.status, v: short(vw) });
  // neighbour: an ordinary order cancel keeping a delivered PO reads as before (ORD-B2: b2 2 x 300 received on PO-B2-1, 684)
  const pn = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 684, moneyAccount: 'ma_bank', date: '2026-12-13', poNumber: 'PO-B2-1' }, 'fin1'); const vn0 = await views();
  const cn = await cancel('ob2'); const vn = await views(); const spn = await payOf((pn.j && (pn.j.payment || pn.j) || {}).id);
  check('FB4072', 'S1-20 neighbour: cancelling customer order ORD-B2 (delivered PO-B2-1 2 x 300, 684.00 paid) keeps the PO with its 684.00 as before (684/684), wallet and payable unchanged; the views agree',
    pn.s === 200 && cn.s === 200 && poOf(vn, 'PO-B2-1') === 'rej_ORD-B2:684/684' && r2(spn.unallocatedAdvance) === 0 && vn.posGen === vn0.posGen && vn.apPay === vn0.apPay && agree(vn), { cn: brief(cn), po: poOf(vn, 'PO-B2-1'), v: short(vn) });
  // in transit neighbour: a stock part with units allocated in transit (own PO rows) is not given more than its AP figure on a cancel
  const pq = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 228, moneyAccount: 'ma_bank', date: '2026-12-13', poNumber: 'PO-RQ1-1' }, 'fin1');
  const tq = await act('ow1', 'allocate-stock-component', { itemId: 'iw1', stockOrderId: 'orq1', stockCompId: 'rq1', allocateQty: 2 });
  const cq0 = await views(); const cq = await cancel('orq1'); const vq = await views(); const spq = await payOf((pq.j && (pq.j.payment || pq.j) || {}).id);
  check('FB4073', 'S1-21 neighbour: ORD-RQ1 (PO-RQ1-1 228.00 paid, 2 of 5 received rods allocated to ORD-W1, not used) cancelled: PO-RQ1-1 stays one 228.00 PO paid 228.00 in total (on the stock part and the entry), no row paid above its value, the wallet unchanged; the views agree',
    pq.s === 200 && tq.s === 200 && cq.s === 200 && r2((vq.po['PO-RQ1-1'] || []).reduce((t2, x) => t2 + x[1], 0)) === 228 && r2((vq.po['PO-RQ1-1'] || []).reduce((t2, x) => t2 + x[2], 0)) === 228 && r2(spq.unallocatedAdvance) === 0 && vq.posGen === cq0.posGen && agree(vq),
    { cq: brief(cq), po: vq.po['PO-RQ1-1'], un: spq.unallocatedAdvance, v: short(vq) });
  const vend = await views();
  check('FB4074', 'S1-22 end of section: every Beta Metals PO row is paid at most its value, money paid out = money on POs + general wallet, and AP, ledger, statement, position and Account Status agree',
    agree(vend) && vend.over.length === 0, short(vend));
}

if (SEC === 'S2') {
  // older data: the base code (v1.0001341) cancelled ORD-Z9 and ORD-Z10 (olds-make.mjs)
  const fs = await import('node:fs'); const fx = JSON.parse(fs.readFileSync(new URL('./olds-db.json', import.meta.url), 'utf8'));
  const os = await orders(); const sps = await pays();
  const pick = (list, id) => { const o = { ...(list.find(x => x.id === id) || {}) }; delete o.isOverdue; delete o.recordRev; return JSON.stringify(o); }; // isOverdue, recordRev: computed by GET /orders, not stored
  const asStored = ['oz9', 'oz10', 'oy9', 'oy10'].every(id => pick(os, id) === pick(fx.orders, id)) && ['PO-Z9-1', 'PO-Z10-1'].every(po => JSON.stringify(sps.find(p => p.poNumber === po)) === JSON.stringify(fx.supplierPayments.find(p => p.poNumber === po)));
  const v0 = await views(); const p9 = sps.find(p => p.poNumber === 'PO-Z9-1') || {}, p10 = sps.find(p => p.poNumber === 'PO-Z10-1') || {};
  check('FB4075', 'S2-1 older data (cancelled by v1.0001341): read as stored, nothing rewritten (orders ORD-Z9 / ORD-Z10 / ORD-Y9 / ORD-Y10 and their payments byte-equal to the fixture); PO-Z9-1 reads 228.00 due with its 228.00 in the Beta Metals general wallet, PO-Z10-1 91.20 paid / 136.80 due with 8.80 in the wallet: the views agree (the money is visible, not lost)',
    asStored && poOf(v0, 'PO-Z9-1') === 'rej_ORD-Z9:228/0' && poOf(v0, 'PO-Z10-1') === 'rej_ORD-Z10:228/91.2' && r2(p9.unallocatedAdvance) === 228 && r2(p10.unallocatedAdvance) === 8.8 && agree(v0),
    { asStored, z9: poOf(v0, 'PO-Z9-1'), z10: poOf(v0, 'PO-Z10-1'), un: [p9.unallocatedAdvance, p10.unallocatedAdvance], v: short(v0) });
  const a9 = await req('POST', `/api/v1/supplierPayments/${p9.id}/allocate`, { poNumber: 'PO-Z9-1' }, 'fin1'); const v1 = await views(); const p9b = await payOf(p9.id);
  check('FB4076', 'S2-2 the user\'s repair: Allocate of the PO-Z9-1 payment\'s 228.00 wallet money onto PO-Z9-1 is accepted (200): PO-Z9-1 228/228, nothing due, the wallet falls by 228.00, the payable by 228.00; the views agree',
    a9.s === 200 && poOf(v1, 'PO-Z9-1') === 'rej_ORD-Z9:228/228' && r2(p9b.unallocatedAdvance) === 0 && r2(v0.posGen - v1.posGen) === 228 && r2(v0.apPay - v1.apPay) === 228 && agree(v1), { a9: brief(a9), po: poOf(v1, 'PO-Z9-1'), v1: short(v1) });
  const a10 = await req('POST', `/api/v1/supplierPayments/${p10.id}/allocate`, { poNumber: 'PO-Z10-1' }, 'fin1'); const v2 = await views(); const p10b = await payOf(p10.id);
  check('FB4077', 'S2-3 Allocate of the 8.80 left of the PO-Z10-1 payment puts the whole 100.00 on PO-Z10-1 (228 / 100, 128.00 due), wallet 0 for it; the views agree',
    a10.s === 200 && poOf(v2, 'PO-Z10-1') === 'rej_ORD-Z10:228/100' && r2(p10b.unallocatedAdvance) === 0 && agree(v2), { a10: brief(a10), po: poOf(v2, 'PO-Z10-1'), v2: short(v2) });
  const ro = await act('oz9', 'rollback-to-logged', { reason: 'made-up reopen' }); const v3 = await views(); const p9c = await payOf(p9.id);
  check('FB4078', 'S2-4 reopening the older cancelled ORD-Z9 after the repair keeps PO-Z9-1 228/228 (the cap now reads its kept used units), the wallet and the payable unchanged; the views agree',
    ro.s === 200 && poOf(v3, 'PO-Z9-1') === 'ORD-Z9:228/228' && r2(p9c.unallocatedAdvance) === 0 && v3.posGen === v2.posGen && v3.apPay === v2.apPay && agree(v3), { ro: brief(ro), po: poOf(v3, 'PO-Z9-1'), v3: short(v3) });
  const a9b = await req('POST', `/api/v1/supplierPayments/${p9.id}/allocate`, { poNumber: 'PO-Z9-1', amount: 1 }, 'fin1'); const v4 = await views();
  check('FB4079', 'S2-5 the same money cannot be used twice: a further Allocate on the PO-Z9-1 payment is refused (400, nothing left), the views unchanged and agree',
    a9b.s === 400 && same(short(v4), short(v3)) && agree(v4), { a9b: brief(a9b), v4: short(v4) });
}
