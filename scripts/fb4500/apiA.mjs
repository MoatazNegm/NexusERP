// FB4500 section A (server input checks, batch 1347) against ONE private test server (made-up data, seed.mjs). Started by launch.sh (BASE).
// One PASS / FAIL line per check (step id first); detail only on a FAIL. Checks run in order on the same data.
//  A1 record-payment amount text / size (ERP-1341-NONCRIT), A2 award with no supplier (ERP-AWARD-NOSUPPLIER), A3 issue-po with an empty PO
//  number (ERP-AWARD-NOSUPPLIER), A4 supplier refund naming an order or PO (ERP-REFUND-ORDERID), A5 line edit id kept (ERP-1338-NOTES c).
const B = process.env.BASE;
const check = (sid, name, cond, info = '') => console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700)));
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, b, u) => { const r = await fetch(B + p, { method: m, headers: H(u), ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const get = (p, u = 'adm1') => req('GET', p, undefined, u);
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ord = async (id) => { const r = await get('/api/v1/orders'); return (Array.isArray(r.j) ? r.j : (r.j && r.j.orders) || []).find(o => o.id === id); };
const partOf = (o, pid) => { for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === pid) return c; return null; };
const spList = async () => { const r = await get('/api/v1/supplierPayments', 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const ledN = async () => { const r = await get('/api/v1/ledger', 'fin1'); return Array.isArray(r.j) ? r.j.length : -1; };
const refused = (r) => r.s >= 400 && r.s < 500;
const bilingual = (r) => r.j && typeof r.j.error === 'string' && r.j.error.length > 10 && typeof r.j.errorAr === 'string' && /[؀-ۿ]/.test(r.j.errorAr);

// ---- A1 record-payment amount (ERP-1341-NONCRIT)
const pay = (amount) => act('op', 'record-payment', { amount, moneyAccount: 'ma_bank', method: 'Bank Transfer', note: 'made-up' }, 'fin1');
const paidOf = (o) => ((o && o.payments) || []).filter(p => p && !p.voided && !p.isVoided).reduce((t, p) => t + (Number(p.amount) || 0), 0);
{
  const o0 = await ord('op'); const l0 = await ledN();
  const r1 = await pay('1e3'); const r2 = await pay('0x10');
  const o1 = await ord('op'); const l1 = await ledN();
  check('FB4500', 'record-payment refuses the amount texts "1e3" and "0x10" (400), nothing written', refused(r1) && refused(r2) && paidOf(o1) === paidOf(o0) && l1 === l0, { r1, r2, p0: paidOf(o0), p1: paidOf(o1), l0, l1 });
  const r3 = await pay(5e12); const r4 = await pay('5000000000000');
  const o2 = await ord('op'); const l2 = await ledN();
  check('FB4501', 'record-payment refuses an amount above 1,000,000,000,000 (number and text), English and Arabic, nothing written', refused(r3) && refused(r4) && bilingual(r3) && /1,000,000,000,000/.test(r3.j.error) && paidOf(o2) === paidOf(o0) && l2 === l0, { r3, r4: r4.s, p: paidOf(o2), l2 });
  const r7 = await pay(250.5); const o4 = await ord('op'); const r8 = await pay('100'); const o5 = await ord('op');
  check('FB4503', 'record-payment normal: 250.50 (number) and "100" (text) are accepted and added to the order', r7.s === 200 && r8.s === 200 && Math.abs(paidOf(o5) - paidOf(o4) - 100) < 0.01 && Math.abs(paidOf(o4) - paidOf(o0) - 250.5) < 0.01, { r7: r7.s, r8: r8.s, p0: paidOf(o0), p4: paidOf(o4), p5: paidOf(o5) });
  const l5 = await ledN();
  const r6 = await pay(1e12 + 0.01); const l6 = await ledN();
  const r5 = await pay(1e12);
  check('FB4502', 'record-payment edge: 1,000,000,000,000.01 is refused (nothing written) and exactly 1,000,000,000,000 is accepted (200)', refused(r6) && l6 === l5 && r5.s === 200, { r5: r5.s, r6, l5, l6 });
}

// ---- A2 award with no supplier (ERP-AWARD-NOSUPPLIER)
{
  const a0 = await act('oa', 'award-tender-batch', { components: [{ id: 'pa1', unitCost: 450 }], taxPercent: 14 }, 'proc1');
  const a1 = await act('oa', 'award-tender-batch', { components: [{ id: 'pa1', unitCost: 450 }], supplierId: '   ', supplierName: '', taxPercent: 14 }, 'proc1');
  const p = partOf(await ord('oa'), 'pa1');
  check('FB4504', 'award on a TRADING part with no supplier (none / blank) is refused (400, English and Arabic); the part stays PENDING_OFFER with no supplier', refused(a0) && refused(a1) && bilingual(a0) && p && p.status === 'PENDING_OFFER' && !p.supplierId, { a0, a1, st: p && p.status, sup: p && p.supplierId });
  const a2 = await act('oa', 'award-tender-batch', { components: [{ id: 'pa1', unitCost: 450 }], supplierId: 'nosuch', supplierName: 'Ghost', taxPercent: 14 }, 'proc1');
  const p2 = partOf(await ord('oa'), 'pa1');
  check('FB4505', 'award naming a supplier id that does not exist is refused (400); nothing changes', refused(a2) && p2.status === 'PENDING_OFFER' && !p2.supplierId, { a2, st: p2.status });
  const a3 = await act('oa', 'award-tender-batch', { components: [{ id: 'pa1', unitCost: 450 }], supplierId: 'supb', supplierName: 'Beta Metals', taxPercent: 14 }, 'proc1');
  const p3 = partOf(await ord('oa'), 'pa1');
  check('FB4506', 'award normal: a known supplier is accepted (part AWARDED to Beta Metals at 450)', a3.s === 200 && p3.status === 'AWARDED' && p3.supplierId === 'supb' && Number(p3.unitCost) === 450, { a3: a3.s, p3 });
  const a4 = await act('oo', 'award-tender-batch', { components: [{ id: 'po1', unitCost: 1000 }], taxPercent: 14 }, 'proc1');
  const p4 = partOf(await ord('oo'), 'po1');
  check('FB4507', 'outsourcing part (user ruling 2026-12-14: no supplier) can still be awarded with no supplier (200, AWARDED, no supplier)', a4.s === 200 && p4.status === 'AWARDED' && !p4.supplierId, { a4, p4 });
  const a5 = await act('oa', 'award-tender-batch', { components: [{ id: 'pa1', unitCost: 1 }], taxPercent: 14 }, 'sales1');
  check('FB4508', 'role variant: sales may not award (refused before the supplier check); part unchanged', refused(a5) && partOf(await ord('oa'), 'pa1').supplierId === 'supb', { a5 });
}

// ---- A3 issue-po with an empty PO number (ERP-AWARD-NOSUPPLIER)
{
  const i0 = await act('oa', 'issue-po-batch', { components: ['pa1', 'pa2'], poNumber: '' }, 'proc1');
  const i1 = await act('oa', 'issue-po-batch', { components: ['pa1', 'pa2'], poNumber: '   ' }, 'proc1');
  const i2 = await act('oa', 'issue-po-batch', { components: ['pa1', 'pa2'] }, 'proc1');
  const o = await ord('oa'); const q1 = partOf(o, 'pa1'), q2 = partOf(o, 'pa2');
  check('FB4509', 'issue-po with an empty, blank or missing PO number is refused (400, English and Arabic); both parts stay AWARDED with no PO number', refused(i0) && refused(i1) && refused(i2) && bilingual(i0) && q1.status === 'AWARDED' && q2.status === 'AWARDED' && !q1.poNumber && !q2.poNumber, { i0, i1: i1.s, i2: i2.s, s1: q1.status, s2: q2.status, n1: q1.poNumber });
  const i3 = await act('oa', 'issue-po-batch', { components: ['pa1', 'pa2'], poNumber: 'PO-A-1' }, 'proc1');
  const o2 = await ord('oa'); const w1 = partOf(o2, 'pa1'), w2 = partOf(o2, 'pa2');
  check('FB4510', 'issue-po normal: PO-A-1 is accepted, both parts ORDERED on PO-A-1', i3.s === 200 && w1.status === 'ORDERED' && w2.status === 'ORDERED' && w1.poNumber === 'PO-A-1' && w2.poNumber === 'PO-A-1', { i3, w1: w1.status, w2: w2.status });
}

// ---- A4 supplier refund naming an order / PO (ERP-REFUND-ORDERID)
{
  const s0 = await spList(); const l0 = await ledN();
  const un = (l) => l.filter(p => p.supplierId === 'supa').reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0);
  const f0 = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 100, memo: 'made-up', moneyAccount: 'ma_bank', orderId: 'op' }, 'fin1');
  const f1 = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 100, memo: 'made-up', moneyAccount: 'ma_bank', poNumber: 'PO-P-1' }, 'fin1');
  const s1 = await spList(); const l1 = await ledN();
  check('FB4511', 'supplier refund that names an order (orderId) or a PO (poNumber) is refused (400, English and Arabic); no record, no ledger row, wallet unchanged', refused(f0) && refused(f1) && bilingual(f0) && s1.length === s0.length && l1 === l0 && un(s1) === un(s0), { f0, f1: f1.s, n0: s0.length, n1: s1.length, l0, l1 });
  const f2 = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 100, memo: 'made-up', moneyAccount: 'ma_bank', orderId: '', poNumber: null }, 'fin1');
  const s2 = await spList();
  check('FB4512', 'supplier refund normal (no order named; empty orderId / null poNumber count as none): accepted 201, wallet 500 -> 400, the record carries no orderId / poNumber', f2.s === 201 && Math.abs(un(s2) - (un(s0) - 100)) < 0.01 && f2.j && !f2.j.orderId && !f2.j.poNumber, { f2, u: un(s2) });
  const fb = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 10, memo: 'made-up', moneyAccount: 'ma_bank', orderId: '   ', poNumber: '' }, 'fin1');
  const sb = await spList();
  const f0n = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 10, memo: 'made-up', moneyAccount: 'ma_bank', orderId: 0 }, 'fin1');
  check('FB4519', 'edge: blank orderId "   " counts as none (201, wallet 400 -> 390); orderId 0 (a number) is named and refused 400', fb.s === 201 && Math.abs(un(sb) - (un(s0) - 110)) < 0.01 && refused(f0n), { fb: fb.s, u: un(sb), f0n: f0n.s });
  const f3 = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supa', amount: 50, memo: 'made-up', moneyAccount: 'ma_bank' }, 'sales1');
  check('FB4513', 'role variant: a sales user is still refused (403) for a plain refund', f3.s === 403, { f3 });
  const pp = await get('/api/v1/ap', 'fin1');
  const apA = ((pp.j && pp.j.bySupplier) || []).find(x => x.supplierId === 'supa');
  check('FB4514', 'neighbour: Alpha Parts AP after the refunds is still its PO commitments (PO-P-1 456 + PO-A-1 bolt 114 = 570)', apA && Math.abs(Number(apA.payable) - 570) < 0.01, { apA });
}

// ---- A5 line edit keeps the line id (ERP-1338-NOTES c)
{
  const put = (item, body, u = 'adm1') => req('PUT', `/api/v1/orders/ol/items/${item}`, body, u);
  const e0 = await put('il1', { id: null, description: 'line L1 renamed' });
  const o0 = await ord('ol');
  const ok0 = o0.items.some(it => it.id === 'il1' && it.description === 'line L1 renamed') && o0.items.every(it => it.id);
  const e1 = await put('il1', { id: '', description: 'line L1 again' });
  const o1 = await ord('ol');
  check('FB4515', 'line edit with id null then id "" keeps the stored line id il1 (the edit of the other fields goes through)', e0.s === 200 && e1.s === 200 && ok0 && o1.items.some(it => it.id === 'il1' && it.description === 'line L1 again') && o1.items.length === 2, { e0: e0.s, e1: e1.s, ids: o1.items.map(i => i.id) });
  const e2 = await put('il1', { id: 'il9', description: 'x' });
  const o2 = await ord('ol');
  const e2b = await put('il9', { id: 'il1', description: 'line L1' });
  const o2b = await ord('ol');
  check('FB4516', 'neighbour (round 1338 d): a rename of the line to a free id (il1 -> il9) passes, and back to il1', e2.s === 200 && o2.items.some(it => it.id === 'il9') && e2b.s === 200 && o2b.items.map(i => i.id).join(',') === 'il1,il2', { e2: e2.s, e2b: e2b.s, ids: o2b.items.map(i => i.id) });
  const e3 = await put('il1', { id: 'il2', description: 'dup' });
  const o3 = await ord('ol');
  check('FB4517', 'neighbour: line edit that sends the id of the other line is refused (400); ids il1, il2 unchanged', refused(e3) && o3.items.map(i => i.id).join(',') === 'il1,il2', { e3, ids: o3.items.map(i => i.id) });
  const e5 = await put('il1', { id: '   ', description: 'line L1 spaces' });
  const o5 = await ord('ol');
  check('FB4535', 'edge: line edit with id "   " (blank text) keeps il1 and stores the new description', e5.s === 200 && o5.items.some(it => it.id === 'il1' && it.description === 'line L1 spaces') && o5.items.length === 2, { e5: e5.s, ids: o5.items.map(i => [i.id, i.description]) });
  const e4 = await put('il2', { quantity: 2 });
  const o4 = await ord('ol');
  check('FB4518', 'neighbour: line edit of the quantity (1 -> 2) with no id in the body keeps il2 and stores 2', e4.s === 200 && o4.items.find(i => i.id === 'il2') && Number(o4.items.find(i => i.id === 'il2').quantity) === 2, { e4, it: o4.items.map(i => [i.id, i.quantity]) });
}
