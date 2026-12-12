// FB3710 section B (ERP-MFG-RELEASE-PO-AP-DROP) server checks against ONE private test server (made-up data, seed.mjs).
// Started by launch.sh (BASE, APP_DIR). Production is driven through the app as adm1: parts used by hand (consume-factory-component),
// then register-manufacturing up to the target with confirmRelease (the factory screen's "release the unused parts to stock").
const B = process.env.BASE, APP = process.env.APP_DIR;
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const get = async (p, u = 'fin1') => { const r = await fetch(B + p, { headers: H(u) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const send = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const post = (p, body, u = 'adm1') => send('POST', p, body, u);
const act = (id, action, payload, u = 'adm1') => post(`/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const acc = (pos, key) => { const a = ((pos.j && pos.j.accounts) || []).find(x => x && x.key === key); return a ? Number(a.balance) : null; };
const ap = async (u = 'fin1') => { const r = await get('/api/v1/ap', u); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = x.payable; }); return { s: r.s, total: r.j ? r.j.total : null, by, rows: (r.j && r.j.byOrderSupplier) || [] }; };
const orders = async () => { const r = await get('/api/v1/orders', 'adm1'); return Array.isArray(r.j) ? r.j : []; };
const parts = async () => { const m = {}; (await orders()).forEach(o => (o.items || []).forEach(it => (it.components || []).forEach(c => { if (c) m[c.id] = c; }))); return m; };
const stock = async () => { const r = await get('/api/v1/inventory', 'adm1'); const m = {}; (Array.isArray(r.j) ? r.j : []).forEach(i => { m[i.id] = [i.quantityInStock, i.quantityReserved]; }); return m; };
const rcost = async (on) => { const r = await get('/api/v1/reports/orders', 'adm1'); const o = ((r.j && r.j.orders) || []).find(x => x.internalOrderNumber === on); return o ? o.totalRealCost : null; };
const slc = async (sid, cid) => { const r = await get('/api/v1/supplier-ledger/' + sid); return ((r.j && r.j.components) || []).find(c => c.componentId === cid) || null; };
const stmt = async (sid, u = 'fin1') => get(`/api/v1/finance/statement?kind=supplier&id=${sid}&from=2026-01-01&to=2026-12-31`, u);
const noUnknown = (a) => !Object.keys(a.by).some(n => /unknown/i.test(n)) && !a.rows.some(r => !r.supplierId);
const r2 = (v) => Math.round(Number(v) * 100) / 100;

// before production: AP 2,337 (Alpha Parts 1,482 = 228 + 114 + 1,140; Beta Metals 855 = 171 + 684; Gamma Tools 0, PO-B3-1 paid 342)
const ar0 = await get('/api/v1/ar'); const ap0 = await ap(); const cost0 = await rcost('ORD-B1');
// B1: PO-B1-1 delivered 4 x 250, 2 used by hand, then production 2 of 2 with release of the unused 2
const c1 = await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 });
const r1 = await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true });
const p1 = await parts(); const a1 = await ap(); const row1 = a1.rows.find(r => r.orderId === 'ob1');
check('FB3716', "B1 partly used PO lot released to stock (ORD-B1 'bought plate' 4 x 250 at 14% on PO-B1-1, delivered 4, 2 used by hand, production 2 of 2 with release): the part shows 2 used of 2 as before (quantity 2, consumed 2), but Alpha Parts still owes 1,140 for the 4 delivered: /api/v1/ap row ORD-B1 committed 1,140, Alpha Parts payable stays 1,482 (was 912), AP total 2,337 (was 1,767)",
  c1.s === 200 && r1.s === 200 && p1.b1 && p1.b1.quantity === 2 && p1.b1.consumedQty === 2 && p1.b1.costBasisQty === 4 && row1 && r2(row1.committed) === 1140 && row1.paid === 0 && ap0.by['Alpha Parts'] === 1482 && a1.by['Alpha Parts'] === 1482 && ap0.total === 2337 && a1.total === 2337,
  { c1: c1.s, r1: [r1.s, r1.j && r1.j.error], b1: p1.b1 && [p1.b1.quantity, p1.b1.consumedQty, p1.b1.costBasisQty, p1.b1.poReleasedQty], row1, alpha: [ap0.by['Alpha Parts'], a1.by['Alpha Parts']], total: [ap0.total, a1.total] });
const l1 = await slc('supa', 'b1'); const stA = await stmt('supa'); const pos1 = await get('/api/v1/finance/position');
check('FB3717', 'B2 the same lot in the supplier ledger and statement: Alpha Parts ledger part b1 total 1,140 with nothing pending (4 delivered of 4; was 570), supplier statement current balance 1,482 = finance position AP:supa 1,482 (was 912)',
  l1 && Math.abs(l1.totalCost - 1140) < 0.01 && l1.pendingQty === 0 && stA.s === 200 && r2(stA.j.currentBalance) === 1482 && acc(pos1, 'AP:supa') === 1482,
  { l1: l1 && [l1.totalCost, l1.pendingQty, l1.receivedQty], st: stA.j && stA.j.currentBalance, apA: acc(pos1, 'AP:supa') });
const s1 = await stock(); const cost1 = await rcost('ORD-B1');
check('FB3718', "B3 stock and order cost unchanged by the fix: plate stock 4 -> 2 in stock (2 used), 0 reserved (the 2 released units are free stock, as before); report cost of ORD-B1 1,000 before and after (cost basis 4 x 250, ruling R31)",
  s1.inB1 && s1.inB1[0] === 2 && s1.inB1[1] === 0 && cost0 === 1000 && cost1 === 1000,
  { inB1: s1.inB1, cost: [cost0, cost1] });
// B2: fully used lot, nothing to release
const r2a = await act('ob2', 'register-manufacturing', { itemId: 'ib2', qty: 1, confirmRelease: true });
const p2 = await parts(); const a2 = await ap(); const s2 = await stock(); const l2 = await slc('supb', 'b2');
check('FB3719', "B4 fully used PO lot (ORD-B2 'bought shaft' 2 x 300 on PO-B2-1, production 1 of 1 with release): everything used, nothing released (no released units recorded), shaft stock 2 -> 0; Beta Metals still owes 684 for it (ledger 684), payable stays 855 as before",
  r2a.s === 200 && p2.b2 && p2.b2.quantity === 2 && p2.b2.consumedQty === 2 && !(Number(p2.b2.poReleasedQty) > 0) && s2.inB2 && s2.inB2[0] === 0 && a2.by['Beta Metals'] === 855 && l2 && Math.abs(l2.totalCost - 684) < 0.01,
  { r: r2a.s, b2: p2.b2 && [p2.b2.quantity, p2.b2.consumedQty, p2.b2.poReleasedQty], inB2: s2.inB2, beta: a2.by['Beta Metals'], l2: l2 && l2.totalCost });
// B3: paid lot
const c3 = await act('ob3', 'consume-factory-component', { itemId: 'ib3', compId: 'b3', qty: 1 });
const r3 = await act('ob3', 'register-manufacturing', { itemId: 'ib3', qty: 1, confirmRelease: true });
const a3 = await ap(); const l3 = await slc('supc', 'b3'); const st3 = await stmt('supc'); const spl = await get('/api/v1/supplierPayments');
const spb3 = (Array.isArray(spl.j) ? spl.j : (spl.j && spl.j.payments) || []).find(p => p.id === 'sp_b3');
check('FB3720', "B5 PO lot paid in full before the release (ORD-B3 'bought gear' 3 x 100 on PO-B3-1 of Gamma Tools, 342 paid; 1 used, 2 released): Gamma Tools owes nothing and holds no credit: AP 0, ledger part total 342 = paid (was 114, leaving 228 paid for nothing), statement 0, the payment keeps its 342 on the gear and no advance",
  c3.s === 200 && r3.s === 200 && a3.by['Gamma Tools'] === 0 && l3 && Math.abs(l3.totalCost - 342) < 0.01 && st3.s === 200 && r2(st3.j.currentBalance) === 0 && spb3 && r2(spb3.allocations.reduce((s, a) => s + Number(a.amount), 0)) === 342 && !(Number(spb3.unallocatedAdvance) > 0),
  { c3: c3.s, r3: r3.s, gamma: a3.by['Gamma Tools'], l3: l3 && l3.totalCost, st3: st3.j && st3.j.currentBalance, sp: spb3 && [spb3.allocations, spb3.unallocatedAdvance] });
// B4: own stock release
const c4 = await act('ob4', 'consume-factory-component', { itemId: 'ib4', compId: 'b4', qty: 1 });
const r4 = await act('ob4', 'register-manufacturing', { itemId: 'ib4', qty: 1, confirmRelease: true });
const p4 = await parts(); const a4 = await ap(); const s4 = await stock();
check('FB3721', "B6 own stock part released (ORD-B4 'stock spring' 4 x 50, no supplier, no PO; 1 used, 3 released): quantity goes to 1 as before, no released PO units recorded, no AP row and no 'Unknown' supplier; spring stock 10 -> 9, reserved 4 -> 0",
  c4.s === 200 && r4.s === 200 && p4.b4 && p4.b4.quantity === 1 && !(Number(p4.b4.poReleasedQty) > 0) && !a4.rows.some(r => r.orderId === 'ob4') && noUnknown(a4) && s4.inB4 && s4.inB4[0] === 9 && s4.inB4[1] === 0 && a4.total === 2337,
  { c4: c4.s, r4: r4.s, b4: p4.b4 && [p4.b4.quantity, p4.b4.poReleasedQty], inB4: s4.inB4, total: a4.total });
// B5: client writes cannot change the released units
const o1 = (await orders()).find(o => o.id === 'ob1');
const upd = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { notes: 'release checked', poReleasedQty: 0 } });
const o1b = (await orders()).find(o => o.id === 'ob1');
const saveBody = JSON.parse(JSON.stringify(o1b)); saveBody.items[0].components[0].poReleasedQty = 0; saveBody.notes = 'order saved after release';
const sv = await send('PUT', '/api/v1/orders/ob1', saveBody);
const lineBody = JSON.parse(JSON.stringify(o1b.items[0])); lineBody.components[0].poReleasedQty = 9;
const le = await send('PUT', '/api/v1/orders/ob1/items/ib1', lineBody);
const p5 = await parts(); const a5 = await ap();
check('FB3722', 'B7 the released units are server-owned: update-component sending poReleasedQty 0 with a note, an order save sending 0 and a line edit sending 9 all keep the stored 2 (each write answered, the note saved), Alpha Parts payable stays 1,482',
  upd.s === 200 && sv.s < 500 && le.s < 500 && p5.b1 && Number(p5.b1.poReleasedQty) === 2 && p5.b1.notes === 'release checked' && a5.by['Alpha Parts'] === 1482,
  { upd: [upd.s, upd.j && upd.j.error], sv: [sv.s, sv.j && sv.j.error], le: [le.s, le.j && le.j.error], b1: p5.b1 && [p5.b1.poReleasedQty, p5.b1.notes], alpha: a5.by['Alpha Parts'] });
console.log('INFO B7 writes: update ' + upd.s + ', order save ' + sv.s + ' ' + String((sv.j && sv.j.error) || '').slice(0, 120) + ', line edit ' + le.s + ' ' + String((le.j && le.j.error) || '').slice(0, 120));
// B6: pay after the release
const sp = await post('/api/v1/supplierPayments', { supplierId: 'supa', amount: 1140, poNumber: 'PO-B1-1', moneyAccount: 'ma_bank' }, 'fin1');
const a6 = await ap(); const row6 = a6.rows.find(r => r.orderId === 'ob1');
check('FB3723', 'B8 paying PO-B1-1 in full after the release (1,140 to Alpha Parts naming the PO): all 1,140 is allocated to the plate, no advance (was 570 allocated and 570 sent elsewhere); ORD-B1 AP row paid 1,140, payable 0; Alpha Parts payable 1,482 - 1,140 = 342',
  sp.s === 200 && (sp.j.allocations || []).length === 1 && sp.j.allocations[0].componentId === 'b1' && r2(sp.j.allocations[0].amount) === 1140 && !(Number(sp.j.unallocatedAdvance) > 0) && row6 && r2(row6.paid) === 1140 && r2(row6.payable) === 0 && a6.by['Alpha Parts'] === 342,
  { sp: [sp.s, sp.j && sp.j.allocations, sp.j && sp.j.unallocatedAdvance], row6, alpha: a6.by['Alpha Parts'] });
// B7: role variant
const aM = await ap('mgr1'), aA = await ap('adm1'), aF = await ap('fin1'); const pS = await get('/api/v1/finance/position', 'sales1'); const stS = await stmt('supa', 'sales1');
const lM = await get('/api/v1/supplier-ledger/supa', 'mgr1'); const lMb1 = ((lM.j && lM.j.components) || []).find(c => c.componentId === 'b1');
check('FB3724', 'B9 role variant: mgr1 (management), adm1 (admin) and fin1 (finance) read the same AP total 1,197 and mgr1 the same ledger total 1,140 for the released lot; sales1 is refused the financial position and the supplier statement (403) as before',
  aM.total === 1197 && aA.total === 1197 && aF.total === 1197 && lMb1 && Math.abs(lMb1.totalCost - 1140) < 0.01 && pS.s === 403 && stS.s === 403,
  { mgr: aM.total, adm: aA.total, fin: aF.total, lM: lMb1 && lMb1.totalCost, pS: pS.s, stS: stS.s });
// B8: neighbours
const ar1 = await get('/api/v1/ar'); const pos8 = await get('/api/v1/finance/position');
check('FB3725', 'B10 neighbours: /api/v1/ar total unchanged (no invoice); Cash / Bank -1,482 (seeded 342 + 1,140); summary payables 1,197 = /api/v1/ap total = AP:supa 342 + AP:supb 855 + AP:supc 0',
  ar0.s === 200 && ar1.s === 200 && ar0.j.total === ar1.j.total && acc(pos8, 'BANK') === -1482 && Number(pos8.j.summary.payables) === 1197 && acc(pos8, 'AP:supa') === 342 && acc(pos8, 'AP:supb') === 855 && (acc(pos8, 'AP:supc') || 0) === 0,
  { ar: [ar0.j && ar0.j.total, ar1.j && ar1.j.total], bank: acc(pos8, 'BANK'), payables: pos8.j && pos8.j.summary.payables, a: acc(pos8, 'AP:supa'), b: acc(pos8, 'AP:supb'), c: acc(pos8, 'AP:supc') });
// B9: the shared functions (the same code the Finance screens run)
const { computePayables, keptDeliveredPoCostByOrder } = await import('file://' + APP + '/shared/arap.js');
const { heldAwayQty, ownRowAllocIndex, poReleasedQty: prq } = await import('file://' + APP + '/shared/allocHeld.js');
const poReleasedQty = typeof prq === 'function' ? prq : () => NaN; // an older tree has no such function: the check fails instead of stopping
const lot = { id: 'c1', description: 'plate', quantity: 2, consumedQty: 2, poReleasedQty: 2, costBasisQty: 4, unitCost: 250, taxPercent: 14, source: 'CONSUMED', poNumber: 'PO-X-1', supplierId: 's1', supplierName: 'Made Supplier', status: 'Manufactured' };
const dbx = (comps, o = {}) => ({ orders: [{ id: 'o1', internalOrderNumber: 'ORD-X', customerName: 'Made Co', status: 'MANUFACTURING_COMPLETED', items: [{ id: 'i1', quantity: 1, pricePerUnit: 3000, components: comps }], ...o }], suppliers: [{ id: 's1', name: 'Made Supplier' }], supplierPayments: [], ledger: [] });
const f1 = computePayables(dbx([lot])); const f2 = computePayables(dbx([{ ...lot, poReleasedQty: undefined }]));
const own = { id: 'c2', description: 'own spring', quantity: 1, poReleasedQty: 3, unitCost: 50, source: 'STOCK', inventoryItemId: 'inv9', status: 'RESERVED' };
const kept = keptDeliveredPoCostByOrder([{ id: 'o9', status: 'REJECTED', items: [{ components: [{ ...lot, keptOnOrderCancel: true }] }] }]);
// in-transit allocation entry released after production: the PO counts once (entry 1 + 1 released, stock part holds 0 more)
const stockOrd = { id: 'so', status: 'IN_STOCK', items: [{ id: 'si', components: [{ id: 'sp', quantity: 3, allocatedQty: 2, unitCost: 10, source: 'PROCUREMENT', poNumber: 'PO-S', supplierId: 's1', status: 'ORDERED' }] }] };
const entryOrd = { id: 'eo', status: 'MANUFACTURING_COMPLETED', items: [{ id: 'ei', components: [{ id: 'en', quantity: 1, poReleasedQty: 1, allocatedFromStockOrderId: 'so', allocatedFromStockCompId: 'sp', unitCost: 10, source: 'PROCUREMENT', poNumber: 'PO-S', supplierId: 's1', status: 'RECEIVED' }] }] };
const idx = ownRowAllocIndex([stockOrd, entryOrd]);
const hStock = heldAwayQty(idx, stockOrd, stockOrd.items[0].components[0]); const hEntry = heldAwayQty(idx, entryOrd, entryOrd.items[0].components[0]);
check('FB3726', 'B11 shared functions (shared/arap.js, shared/allocHeld.js, used by /api/v1/ap and the Finance screens): a lot of 4 x 250 at 14% with 2 used and 2 released gives AP 1,140 (without the released units 570); an own-stock part never carries released PO units (0); a kept PO of a cancelled order counts its released units (1,140); an in-transit allocation entry released after production keeps its PO once (entry 1 + 1 released, stock part 3 + 0 held away: 5 units of PO-S, not 6)',
  f1.total === 1140 && f2.total === 570 && poReleasedQty(own) === 0 && heldAwayQty(null, null, own) === 0 && kept.get('o9') === 1140 && hEntry === 1 && hStock === 0
  && (1 + hEntry) + (3 + hStock) === 5,
  { f1: f1.total, f2: f2.total, own: poReleasedQty(own), kept: Array.from(kept), hEntry, hStock });

const ok = results.filter(r => r[1]).length;
console.log(`API B ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
