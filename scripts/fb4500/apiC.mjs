// FB4500 section C (hub, report cost, supplier advance fill; batch 1347) against ONE private test server (made-up data, seed.mjs).
// Started by launch.sh (BASE, OUT_DIR). One PASS / FAIL line per check (step id first); detail only on a FAIL. Checks run in order.
//  C1 part ordered for stock keeps its status at the hub move (ERP-1340-NONCRIT), C2 hub count of a kit line never above the line
//  (ERP-1340-NONCRIT), C3 report cost of own stock released after production (ERP-OWNSTOCK-RELEASED-COST), C4 supplier payment stored
//  without unallocatedAdvance: audit line, and the backup copy read when db.json cannot be read (ERP-1329-NICE 1/2).
import fs from 'node:fs'; import path from 'node:path';
const B = process.env.BASE; const DATA = path.join(path.dirname(process.env.OUT_DIR), 'data');
const check = (sid, name, cond, info = '') => console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700)));
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, b, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ords = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : (r.j && r.j.orders) || []; };
const O = async (id) => (await ords()).find(o => o.id === id);
const pt = (o, id) => o.items.flatMap(i => i.components || []).find(c => c && c.id === id);
const inv = async () => { const r = await req('GET', '/api/v1/inventory'); return Array.isArray(r.j) ? r.j : []; };
const stockOf = (l, d) => l.filter(i => i.description === d).reduce((t, i) => t + (Number(i.quantityInStock) || 0), 0);
const rcost = async (id) => { const r = await req('GET', '/api/v1/reports/orders'); const o = ((r.j && r.j.orders) || []).find(x => x.id === id); return o ? o.totalRealCost : null; };

// ---- C1 ORD-H1: hinge received 2, latch converted to stock -> the order moves to the hub; the latch keeps ORDERED_FOR_STOCK
{
  const a = await act('oh1', 'receive-component', { itemId: 'ih1', compId: 'h1a', qty: 2 });
  const b = await act('oh1', 'convert-to-stock-order', { itemId: 'ih1', compId: 'h1b' });
  const o = await O('oh1'); const l = pt(o, 'h1b'), h = pt(o, 'h1a');
  check('FB4520', 'ORD-H1 hinge 2 received, latch converted to stock: the order moves to the Product Hub (hub 2), the hinge reads Manufactured and the latch keeps ORDERED_FOR_STOCK (was Manufactured)', a.s === 200 && b.s === 200 && o.status === 'IN_PRODUCT_HUB' && Number(o.items[0].hubReceivedQty) === 2 && h.status === 'Manufactured' && l.status === 'ORDERED_FOR_STOCK', { a: a.s, b: b.s, st: o.status, hub: o.items[0].hubReceivedQty, h: h.status, l: l.status });
  const i0 = await inv();
  const c = await act('oh1', 'receive-component', { itemId: 'ih1', compId: 'h1b', qty: 2 });
  const o2 = await O('oh1'); const i1 = await inv(); const l2 = pt(o2, 'h1b');
  check('FB4521', 'the latch received later (2) goes to free warehouse stock (latch stock +2, part STOCKED), not to the line: hub stays 2', c.s === 200 && stockOf(i1, 'latch') - stockOf(i0, 'latch') === 2 && Number(o2.items[0].hubReceivedQty) === 2 && l2.status === 'STOCKED', { c, d: [stockOf(i0, 'latch'), stockOf(i1, 'latch')], hub: o2.items[0].hubReceivedQty, l: l2.status });
}
// ---- C2 ORD-H2: kit line of 4 (bolt 4 + nut 4), partial receipts
{
  const a = await act('oh2', 'receive-component', { itemId: 'ih2', compId: 'h2a', qty: 4 });
  const o1 = await O('oh2');
  const b = await act('oh2', 'receive-component', { itemId: 'ih2', compId: 'h2b', qty: 2 });
  const o2 = await O('oh2');
  check('FB4522', 'ORD-H2 kit line of 4: after bolt 4 the hub reads 4, after nut 2 it still reads 4 (never above the line; was 6), the order waits for the rest', a.s === 200 && b.s === 200 && Number(o1.items[0].hubReceivedQty) === 4 && Number(o2.items[0].hubReceivedQty) === 4 && o2.status === 'WAITING_SUPPLIERS', { h1: o1.items[0].hubReceivedQty, h2: o2.items[0].hubReceivedQty, st: o2.status });
  const c = await act('oh2', 'receive-component', { itemId: 'ih2', compId: 'h2b', qty: 2 });
  const o3 = await O('oh2');
  check('FB4523', 'neighbour: the last 2 nuts complete the kit: the order moves to the Product Hub with hub 4 (as before)', c.s === 200 && o3.status === 'IN_PRODUCT_HUB' && Number(o3.items[0].hubReceivedQty) === 4, { st: o3.status, hub: o3.items[0].hubReceivedQty });
  const d = await act('oh3', 'receive-component', { itemId: 'ih3', compId: 'h3a', qty: 1 });
  const o4 = await O('oh3');
  const e = await act('oh3', 'receive-component', { itemId: 'ih3', compId: 'h3a', qty: 1 });
  const o5 = await O('oh3');
  check('FB4524', 'neighbour ORD-H3 single part line of 2 received 1 + 1: hub 1 then 2, order to the Product Hub', d.s === 200 && e.s === 200 && Number(o4.items[0].hubReceivedQty) === 1 && Number(o5.items[0].hubReceivedQty) === 2 && o5.status === 'IN_PRODUCT_HUB', { h: [o4.items[0].hubReceivedQty, o5.items[0].hubReceivedQty], st: o5.status });
  const ap = await act('oh2', 'approve-dispatch-receipt', { items: [{ itemId: 'ih2', qty: 5 }] });
  const ap2 = await act('oh2', 'approve-dispatch-receipt', { items: [{ itemId: 'ih2', qty: 4 }] });
  check('FB4525', 'edge: the dispatch receipt of ORD-H2 may authorise 4 (the hub count), 5 is refused', ap.s >= 400 && ap2.s === 200, { ap: ap.s, ap2: ap2.s });
}
// ---- C3 report cost after a production release
{
  const c0 = await rcost('om4');
  const a = await act('om4', 'consume-factory-component', { itemId: 'im4', compId: 'm4', qty: 2 });
  const b = await act('om4', 'register-manufacturing', { itemId: 'im4', qty: 1, confirmRelease: true });
  const o = await O('om4'); const m = pt(o, 'm4'); const c1 = await rcost('om4');
  check('FB4526', 'ORD-M4 own stock spring 4 x 50, 2 used, production done with release: report cost 200 before, 100 after (2 used x 50; the 2 released are free stock again; was 200)', a.s === 200 && b.s === 200 && c0 === 200 && c1 === 100 && Number(m.quantity) === 2, { a: a.s, b: b.s, c0, c1, q: m.quantity, cb: m.costBasisQty });
  const s = (await inv()).find(i => i.id === 'inM4');
  check('FB4527', 'neighbour: spring stock 10 -> 8 in stock, 0 reserved (2 used; the release frees the reservation, as before)', s && Number(s.quantityInStock) === 8 && Number(s.quantityReserved) === 0, { s: s && [s.quantityInStock, s.quantityReserved] });
  const k0 = await rcost('om1');
  const d = await act('om1', 'consume-factory-component', { itemId: 'im1', compId: 'm1', qty: 2 });
  const e = await act('om1', 'register-manufacturing', { itemId: 'im1', qty: 2, confirmRelease: true });
  const k1 = await rcost('om1'); const m1 = pt(await O('om1'), 'm1');
  check('FB4528', 'neighbour ORD-M1 PO part 4 x 250 on PO-M1-1, 2 used, release of 2: report cost stays 1,000 (whole PO lot, ruling R31), part quantity 2 + 2 released', d.s === 200 && e.s === 200 && k0 === 1000 && k1 === 1000 && Number(m1.quantity) === 2 && Number(m1.poReleasedQty) === 2, { k0, k1, q: m1.quantity, rel: m1.poReleasedQty });
}
// ---- C4 supplier payment stored without unallocatedAdvance (older data)
{
  const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1');
  const p = (Array.isArray(r.j) ? r.j : []).find(x => x.id === 'sp_nofill');
  const logOk = (x, n = 300) => x && Array.isArray(x.logs) && x.logs.filter(l => /unallocatedAdvance was not stored/.test(String(l.message))).length === 1 && x.logs.some(l => String(l.message).endsWith(': ' + n));
  check('FB4529', 'older payment sp_nofill (300 to Beta Metals, no unallocatedAdvance stored) reads 300 and carries one audit line naming the filled figure', p && Number(p.unallocatedAdvance) === 300 && logOk(p), { p: p && [p.unallocatedAdvance, p.logs] });
  const all = Array.isArray(r.j) ? r.j : []; const rf = all.find(x => x.id === 'sp_ref0'), h0 = all.find(x => x.id === 'sp_has0');
  check('FB4532', 'older refund record sp_ref0 (-40, no refundOf, no stored advance) reads -40 with its audit line ending ": -40"', rf && Number(rf.unallocatedAdvance) === -40 && logOk(rf, -40), { rf });
  check('FB4533', 'neighbour: a payment with a stored advance of 0 (sp_has0) keeps 0 and gets no audit line', h0 && Number(h0.unallocatedAdvance) === 0 && !(h0.logs || []).some(l => /was not stored/.test(String(l.message))), { h0 });
  const w = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supb', amount: 50, memo: 'made-up', moneyAccount: 'ma_bank' }, 'fin1');
  const st = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8')).supplierPayments.find(x => x.id === 'sp_nofill');
  const r2 = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); const p2 = (r2.j || []).find(x => x.id === 'sp_nofill');
  check('FB4530', 'the next write (a refund of 50) stores 250 with exactly one audit line; a later read adds none', w.s === 201 && st && Number(st.unallocatedAdvance) === 250 && logOk(st) && logOk(p2), { w: w.s, st: st && [st.unallocatedAdvance, (st.logs || []).length], p2: p2 && (p2.logs || []).length });
  const db = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
  db.supplierPayments.push({ id: 'sp_bak', supplierId: 'supb', supplierName: 'Beta Metals', amount: 120, date: '2026-12-03T11:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'older advance in the backup', allocations: [] });
  fs.writeFileSync(path.join(DATA, 'db.json.local.bak'), JSON.stringify(db));
  fs.writeFileSync(path.join(DATA, 'db.json'), '{ this is not json');
  const r3 = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); const p3 = (Array.isArray(r3.j) ? r3.j : []).find(x => x.id === 'sp_bak');
  check('FB4531', 'db.json unreadable: the backup copy is served with the same fill (sp_bak 120 with no stored advance reads 120 with its audit line; was missing)', r3.s === 200 && p3 && Number(p3.unallocatedAdvance) === 120 && logOk(p3, 120), { s: r3.s, p3 });
}
