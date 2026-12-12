// FB3690 server checks (section A, ERP-AP-CONSUMED-UNKNOWN) against ONE private test server (made-up data, seed.mjs).
// Started by launch.sh (BASE, APP_DIR). The checks run in order on the same data: production is registered through the app
// (dispatch-action register-manufacturing as adm1), which consumes the stock parts (source CONSUMED). One PASS / FAIL line per check.
const B = process.env.BASE, APP = process.env.APP_DIR;
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 600))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const get = async (p, u = 'fin1') => { const r = await fetch(B + p, { headers: H(u) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = async (id, itemId, qty) => { const r = await fetch(`${B}/api/v1/orders/${id}/dispatch-action`, { method: 'POST', headers: H('adm1'), body: JSON.stringify({ action: 'register-manufacturing', payload: { itemId, qty } }) }); let j = null; try { j = await r.json(); } catch { } return r.status === 200 ? 200 : [r.status, j && j.error]; };
const acc = (pos, key) => { const a = ((pos.j && pos.j.accounts) || []).find(x => x && x.key === key); return a ? Number(a.balance) : null; };
const ap = async (u = 'fin1') => { const r = await get('/api/v1/ap', u); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = x.payable; }); return { s: r.s, total: r.j ? r.j.total : null, by, rows: (r.j && r.j.byOrderSupplier) || [] }; };
const parts = async () => { const r = await get('/api/v1/orders', 'adm1'); const m = {}; (Array.isArray(r.j) ? r.j : []).forEach(o => (o.items || []).forEach(it => (it.components || []).forEach(c => { m[c.id] = c; }))); return m; };
const stock = async () => { const r = await get('/api/v1/inventory', 'adm1'); const m = {}; (Array.isArray(r.j) ? r.j : []).forEach(i => { m[i.id] = i.quantityInStock; }); return m; };
const noUnknown = (a) => !Object.keys(a.by).some(n => /unknown/i.test(n)) && !a.rows.some(r => !r.supplierId);

const ar0 = await get('/api/v1/ar');
const ap0 = await ap();

// FB3690: own-stock part with no supplier used up by production
const m1 = await act('om1', 'im1', 2);
const p1 = await parts(); const a1 = await ap(); const pos1 = await get('/api/v1/finance/position');
check('FB3690', "consumed own-stock part with no supplier (ORD-M1 'stock bolt' 2 x 100 at 14%, register-manufacturing 2 of 2 -> source CONSUMED): no AP row and no 'Unknown' supplier; /api/v1/ap total stays 2,080 and equals the finance position summary payables (was 2,308 with 'Unknown' 228 against payables 2,080)",
  m1 === 200 && p1.mb1 && p1.mb1.source === 'CONSUMED' && ap0.total === 2080 && a1.total === 2080 && noUnknown(a1) && pos1.j && Number(pos1.j.summary.payables) === 2080,
  { m1, mb1: p1.mb1 && [p1.mb1.source, p1.mb1.consumedQty], before: ap0.total, after: a1.total, by: a1.by, payables: pos1.j && pos1.j.summary && pos1.j.summary.payables });

// FB3691: part bought on a supplier PO, received into stock, used up by production, still unpaid
const st = await get('/api/v1/finance/statement?kind=supplier&id=supa&from=2026-01-01&to=2026-12-31');
const sl = await get('/api/v1/supplier-ledger/supa');
const r1 = a1.rows.find(r => r.orderId === 'om1');
check('FB3691', "consumed part bought from a supplier and still unpaid (ORD-M1 'bought plate' 4 x 250 at 14% on PO-M1-1, CONSUMED with its PO number) stays payable 1,140 to Alpha Parts: /api/v1/ap row ORD-M1 committed 1,140 paid 0, finance position AP:supa 1,140, supplier statement current balance 1,140, supplier ledger lists it",
  p1.mp1 && p1.mp1.source === 'CONSUMED' && a1.by['Alpha Parts'] === 1140 && r1 && r1.supplierId === 'supa' && r1.committed === 1140 && r1.paid === 0 && a1.rows.filter(r => r.orderId === 'om1').length === 1
  && acc(pos1, 'AP:supa') === 1140 && st.s === 200 && st.j.currentBalance === 1140 && sl.s === 200 && ((sl.j && sl.j.components) || []).some(c => c.componentId === 'mp1' && Math.abs(c.totalCost - 1140) < 0.01),
  { mp1: p1.mp1 && p1.mp1.source, r1, apSupa: acc(pos1, 'AP:supa'), st: [st.s, st.j && st.j.currentBalance], sl: sl.s });

// FB3692: own-stock part partly used (2 of 4: still STOCK), then fully used (4 of 4: CONSUMED)
const m2 = await act('om2', 'im2', 2);
const p2 = await parts(); const a2 = await ap();
const m3 = await act('om2', 'im2', 2);
const p3 = await parts(); const a3 = await ap(); const s3 = await stock();
check('FB3692', "partly consumed own-stock part (ORD-M2 'stock nut' 4 x 75 at 14%): after 2 of 4 (source STOCK, consumed 2) and after 4 of 4 (source CONSUMED) there is no AP row for it and no 'Unknown'; AP total 2,080 both times (was 2,650 after 4 of 4); stock of the nut 10 -> 6, of the bolt 10 -> 8",
  m2 === 200 && m3 === 200 && p2.mb2 && p2.mb2.source === 'STOCK' && p2.mb2.consumedQty === 2 && p3.mb2 && p3.mb2.source === 'CONSUMED' && a2.total === 2080 && a3.total === 2080 && noUnknown(a2) && noUnknown(a3)
  && !a3.rows.some(r => r.orderId === 'om2') && s3.inv3 === 6 && s3.inv1 === 8,
  { m2, m3, mb2: [p2.mb2 && p2.mb2.source, p3.mb2 && p3.mb2.source], totals: [a2.total, a3.total], by: a3.by, inv: s3 });

// FB3693: parts not bought yet (one with no supplier, one with a supplier) on an order in production
const m4 = await act('om4', 'im4', 1);
const p4 = await parts(); const a4 = await ap(); const slAll = await get('/api/v1/supplier-ledger/all');
const ids = ((slAll.j && slAll.j.components) || []).map(c => c.componentId).sort();
check('FB3693', "parts not bought yet on an order in production (ORD-M4: NEW part with no supplier, NEW part of Beta Metals; register 1 of 4): no AP row, no 'Unknown'; Beta Metals payable stays 940 (PO-M3-1 1,140 - 200 paid); supplier ledger 'All Suppliers' lists only the bought parts mp1 and mp3 (no 'Unknown' rows for mb1 / mb2)",
  m4 === 200 && p4.mn4 && p4.mn4.status === 'NEW' && a4.total === 2080 && a4.by['Beta Metals'] === 940 && noUnknown(a4) && !a4.rows.some(r => r.orderId === 'om4')
  && slAll.s === 200 && JSON.stringify(ids) === JSON.stringify(['mp1', 'mp3']) && !((slAll.j && slAll.j.components) || []).some(c => c.supplierName === 'Unknown'),
  { m4, mn4: p4.mn4 && p4.mn4.status, total: a4.total, by: a4.by, ids });

// FB3694: role variant
const aM = await ap('mgr1'), aA = await ap('adm1'); const pM = await get('/api/v1/finance/position', 'mgr1'); const pS = await get('/api/v1/finance/position', 'sales1');
const stS = await get('/api/v1/finance/statement?kind=supplier&id=supa&from=2026-01-01&to=2026-12-31', 'sales1');
check('FB3694', "role variant: mgr1 (management) and adm1 (admin) read the same AP 2,080 with no 'Unknown' and the same summary payables 2,080; sales1 is refused the financial position and the supplier statement (403) as before",
  aM.total === 2080 && aA.total === 2080 && noUnknown(aM) && noUnknown(aA) && pM.s === 200 && Number(pM.j.summary.payables) === 2080 && pS.s === 403 && stS.s === 403,
  { mgr: aM.total, adm: aA.total, pM: pM.s, pS: pS.s, stS: stS.s });

// FB3695: neighbours
const ar1 = await get('/api/v1/ar'); const pos5 = await get('/api/v1/finance/position');
const stB = await get('/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2026-12-31');
check('FB3695', 'neighbours unchanged: /api/v1/ar total the same before and after production (no invoice); Cash / Bank -200 (the one supplier payment); Beta Metals statement current balance 940 = AP:supb; summary payables = sum of supplier AP accounts = /api/v1/ap total 2,080',
  ar0.s === 200 && ar1.s === 200 && ar0.j.total === ar1.j.total && acc(pos5, 'BANK') === -200 && stB.s === 200 && stB.j.currentBalance === 940 && acc(pos5, 'AP:supb') === 940
  && Number(pos5.j.summary.payables) === 2080 && acc(pos5, 'AP:supa') + acc(pos5, 'AP:supb') === 2080,
  { ar: [ar0.j && ar0.j.total, ar1.j && ar1.j.total], bank: acc(pos5, 'BANK'), stB: [stB.s, stB.j && stB.j.currentBalance], payables: pos5.j && pos5.j.summary && pos5.j.summary.payables });

// FB3696: the shared AP function itself (the same code the Finance screens run), the validator's case and its neighbours
const { computePayables, keptDeliveredPoCostByOrder } = await import('file://' + APP + '/shared/arap.js');
const ord = (comps, o = {}) => ({ orders: [{ id: 'o1', internalOrderNumber: 'ORD-X', customerName: 'Made Co', status: 'MANUFACTURING', items: [{ id: 'i1', quantity: 1, pricePerUnit: 1000, components: comps }], ...o }], suppliers: [{ id: 's1', name: 'Made Supplier' }], supplierPayments: [], ledger: [] });
const own = { id: 'c1', description: 'stock bolt', quantity: 2, unitCost: 100, taxPercent: 14, source: 'CONSUMED', inventoryItemId: 'inv1', status: 'RESERVED', consumedQty: 2 };
const bought = { ...own, id: 'c2', supplierId: 's1', supplierName: 'Made Supplier', poNumber: 'PO-X-1', status: 'Manufactured' };
const f1 = computePayables(ord([own])), f2 = computePayables(ord([bought])), f3 = computePayables(ord([{ ...own, source: 'PROCUREMENT', supplierId: 's1', poNumber: 'PO-X-2', status: 'ORDERED' }]));
const keptOwn = keptDeliveredPoCostByOrder([{ id: 'o9', status: 'REJECTED', items: [{ components: [{ ...own, keptOnOrderCancel: true }] }] }]);
const keptBought = keptDeliveredPoCostByOrder([{ id: 'o9', status: 'REJECTED', items: [{ components: [{ ...bought, keptOnOrderCancel: true }] }] }]);
check('FB3696', "shared AP function (shared/arap.js, used by /api/v1/ap and the Finance screens): the validator's case (2 x 100 at 14%, CONSUMED, no supplier, no PO) gives AP 0 and no row (was 228 to 'Unknown'); the same part bought on PO-X-1 from Made Supplier gives 228 to Made Supplier; an ORDERED part 228 as before; kept-PO cost of a cancelled order: 0 for own stock, 228 for the bought part",
  f1.total === 0 && f1.byOrderSupplier.length === 0 && f2.total === 228 && f2.bySupplier.length === 1 && f2.bySupplier[0].supplierName === 'Made Supplier' && f3.total === 228 && !keptOwn.has('o9') && keptBought.get('o9') === 228,
  { f1: [f1.total, f1.bySupplier], f2: [f2.total, f2.bySupplier], f3: f3.total, keptOwn: Array.from(keptOwn), keptBought: Array.from(keptBought) });

const ok = results.filter(r => r[1]).length;
console.log(`API ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
