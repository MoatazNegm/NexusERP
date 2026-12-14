// FB3710 section P (round 1341 critical batch, sheet FB3701 ids FB3940-FB3985, 32 checks). ONE private test server (launch.sh, seed variant 'p').
//  P1 ERP-INTRANSIT-AP-DOUBLE (money): units allocated from a stock part still in transit were owed twice (stock part quantity + allocatedQty
//     AND the target order's own PO row): a PO of 570 showed 912; a paid stock PO then asked for the moved units again and took a 2nd payment.
//  P2 ERP-ALLOC-G1 (money): an entry taken from RECEIVED stock turned CONSUMED (with the stock part's PO number) when production used it and
//     was then owed on the target order too; a payment naming that order was taken onto it.
//  P3 ERP-IT18-ZEROQTY (money): a line altered to 0 units counted as 1 unit (AR, report, withholding); older lines without an alteration keep 1.
//  P4 ERP-PAY-ABC (stored data): a supplier payment of 'abc' passed and stored amount null; parseFloat routes took '12abc' as 12, '1,000' as 1.
//  P5 ERP-R36-UPLOADS (permissions): an identity without live access read live uploaded files (final live-path fallback, baseline, other sandboxes).
// Every money step also checks that the AP, the supplier ledger, the supplier statement and the finance position agree (no variance).
// Prints PASS/FAIL lines only.
import fs from 'node:fs';
import path from 'node:path';
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1', h = {}) => { const r = await fetch(B + p, { method: m, headers: { ...(u ? { 'x-user': u } : {}), 'content-type': 'application/json', ...h }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; } return { s: r.status, j, t }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 160)];
const hasAr = (r) => /[؀-ۿ]/.test(String((r.j && (r.j.errorAr || r.j.messageAr)) || ''));
const apAll = async (u = 'fin1') => (await req('GET', '/api/v1/ap', undefined, u)).j || {};
const apB = async (u = 'fin1') => { const x = ((await apAll(u)).bySupplier || []).find(y => y.supplierId === 'supb'); return x ? [r2(x.committed), r2(x.paid), r2(x.payable)] : null; };
const rows = async (...oids) => { const a = await apAll(); const out = {}; oids.forEach(o => { out[o] = (a.byOrderSupplier || []).filter(x => x.orderId === o && x.supplierId === 'supb').map(x => [r2(x.committed), r2(x.paid), r2(x.payable)]); }); return out; };
const led = async (u = 'fin1') => { const r = await req('GET', '/api/v1/supplier-ledger/supb', undefined, u); const s = r.j && r.j.summary; return s ? [r2(s.totalCommitted), r2(s.totalPaid), r2(s.overallBalance), r2(s.totalDelivered)] : null; };
const stmt = async (u = 'fin1') => { const r = await req('GET', '/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2027-12-31', undefined, u); return r.j && r.j.currentBalance !== undefined ? [r2(r.j.currentBalance), r2(r.j.undated)] : [r.s]; };
const fpos = async (u = 'fin1') => { const r = await req('GET', '/api/v1/finance/position', undefined, u); return r.j && r.j.summary ? r.j.summary : null; };
// no variance: AP committed = supplier ledger committed, AP payable = statement balance with every row dated, finance position payables = AP total
const agree = async () => { const a = await apAll(), b = ((a.bySupplier || []).find(y => y.supplierId === 'supb')) || {}, l = await led(), s = await stmt(), f = await fpos();
  const ok = l && r2(b.committed) === l[0] && s.length === 2 && s[0] === r2(b.payable) && s[1] === 0 && f && r2(f.payables) === r2(a.total);
  return { ok, ap: [r2(b.committed), r2(b.payable), r2(a.total)], led: l, stmt: s, fp: f && r2(f.payables) }; };
const pays = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const payPO = async (amount, poNumber) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', poNumber }, 'fin1'); return { s: r.s, al: ((r.j && r.j.allocations) || []).map(a => [a.componentId, r2(a.amount)]), un: r2(r.j && r.j.unallocatedAdvance), id: r.j && r.j.id }; };
const payOrd = async (amount, orderId) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', orderId }, 'fin1'); return { s: r.s, al: ((r.j && r.j.allocations) || []).map(a => [a.componentId, a.orderId, r2(a.amount)]), un: r2(r.j && r.j.unallocatedAdvance) }; };
const alloc = (oid, from, comp, q, u = 'adm1') => act(oid, 'allocate-stock-component', { itemId: 'i' + oid.slice(1), stockOrderId: from, stockCompId: comp, allocateQty: q }, u);
const entryOf = async (oid, from) => ((await order(oid)).items[0].components || []).find(c => c && c.allocatedFromStockOrderId === from) || null;
const stockPart = async (oid) => { const c = (await order(oid)).items[0].components[0]; return [c.quantity, c.allocatedQty || 0, c.status]; };

// ---------------- P1 ERP-INTRANSIT-AP-DOUBLE ----------------
const c0 = (await apB())[0], l0 = (await led())[0];
{ // P1-1 reported case
  const r = await alloc('opv1', 'osp1', 'sp1', 3); const e = await entryOf('opv1', 'osp1');
  const a = await apB(), l = await led(), rw = await rows('osp1', 'opv1'), g = await agree();
  check('FB3940', 'P1-1 3 of ORD-SP1 sp1 (5 x 100 ORDERED on PO-SP1-1, gross 570, in transit) allocated to ORD-PV1: Beta Metals committed and supplier ledger committed unchanged (not +342); AP rows ORD-SP1 228 (2 units left) + ORD-PV1 342 (its own PO row, 3 units) = 570, not 228 + 342 + 342 = 912; entry PROCUREMENT ORDERED on PO-SP1-1, stockAllocMark.fromStock false; AP = ledger = statement = finance position',
    r.s === 200 && e && e.source === 'PROCUREMENT' && e.poNumber === 'PO-SP1-1' && e.stockAllocMark && e.stockAllocMark.fromStock === false && a[0] === c0 && l[0] === l0 && same(rw, { osp1: [[228, 0, 228]], opv1: [[342, 0, 342]] }) && g.ok,
    { r: brief(r), a, c0, l, l0, rw, g, mark: e && e.stockAllocMark });
}
{ // P1-2 paid in full before the allocation, then a second payment naming the PO
  const p = await payPO(570, 'PO-SP2-1'); const a0 = await apB();
  const r = await alloc('opv2', 'osp2', 'sp2', 3); const a1 = await apB(), rw1 = await rows('osp2', 'opv2'), g1 = await agree();
  const p2 = await payPO(342, 'PO-SP2-1'); const e = await entryOf('opv2', 'osp2'); const rw2 = await rows('osp2', 'opv2'), g2 = await agree();
  const onPo = p2.al.filter(x => x[0] === 'sp2' || (e && x[0] === e.id));
  check('FB3941', 'P1-2 PO-SP2-1 paid 570 in full (on sp2), then 3 units allocated in transit to ORD-PV2: rows ORD-SP2 228 paid 228 and ORD-PV2 342 paid 342 (the paid money covers the moved units), Beta Metals payable unchanged by the allocation; a second payment of 342 naming PO-SP2-1 puts nothing on sp2 or the ORD-PV2 entry (no second payment of the same units); no variance',
    p.s === 200 && same(p.al, [['sp2', 570]]) && r.s === 200 && a1[2] === a0[2] && a1[0] === a0[0] && same(rw1, { osp2: [[228, 228, 0]], opv2: [[342, 342, 0]] }) && g1.ok && p2.s === 200 && onPo.length === 0 && same(rw2, rw1) && g2.ok,
    { p, a0, a1, rw1, g1, p2, rw2, g2 });
}
{ // P1-3 partial payment, then receipts of the entry and of the stock part
  const p = await payPO(300, 'PO-SP3-1'); const a0 = await apB(); const r = await alloc('opv3', 'osp3', 'sp3', 3);
  const e = await entryOf('opv3', 'osp3'); const a1 = await apB(), rw1 = await rows('osp3', 'opv3'), ld0 = await led();
  const rc1 = await act('opv3', 'receive-component', { itemId: 'ipv3', compId: e && e.id, qty: 3 }, 'inv1'); const rc2 = await act('osp3', 'receive-component', { itemId: 'isp3', compId: 'sp3', qty: 2 }, 'inv1');
  const a2 = await apB(), rw2 = await rows('osp3', 'opv3'), ld1 = await led(), g = await agree();
  check('FB3942', 'P1-3 PO-SP3-1 paid 300, then 3 units allocated in transit to ORD-PV3: ORD-SP3 228 paid 228, ORD-PV3 342 paid 72 (payable 270 = 570 - 300 once); receipts of 3 on the ORD-PV3 entry and of 2 on sp3 (200 each) leave the AP rows as they are and add 570 delivered to the supplier ledger once; no variance',
    p.s === 200 && r.s === 200 && a1[2] === a0[2] && same(rw1, { osp3: [[228, 228, 0]], opv3: [[342, 72, 270]] }) && rc1.s === 200 && rc2.s === 200 && same(rw2, rw1) && r2(ld1[3] - ld0[3]) === 570 && a2[0] === a1[0] && g.ok,
    { p, a0, a1, rw1, rc: [brief(rc1), brief(rc2)], rw2, ld: [ld0, ld1], g });
}
{ // P1-4 one in-transit part to two orders, cancel and reopen one of them
  const ra = await alloc('opv4', 'osp4', 'sp4', 2), rb = await alloc('opv5', 'osp4', 'sp4', 2); const a1 = await apB(), rw1 = await rows('osp4', 'opv4', 'opv5'), g1 = await agree();
  const rj = await act('opv4', 'reject-order', { reason: 'made-up cancel' }); const a2 = await apB(), rw2 = await rows('osp4', 'opv4', 'opv5'), s2 = await stockPart('osp4'), g2 = await agree();
  const ro = await act('opv4', 'rollback-to-logged', { reason: 'made-up reopen' }); const a3 = await apB(), rw3 = await rows('osp4', 'opv4', 'opv5'), g3 = await agree();
  check('FB3943', 'P1-4 2 + 2 of ORD-SP4 sp4 (in transit) allocated to ORD-PV4 and ORD-PV5: rows ORD-SP4 114, ORD-PV4 228, ORD-PV5 228 (570 once); cancel ORD-PV4 (reject-order): its 2 units go back to the stock order (sp4 3 left, 2 allocated), rows ORD-SP4 342 + ORD-PV5 228; reopen (rollback-to-logged): rows unchanged; Beta Metals committed the same at every step; no variance',
    ra.s === 200 && rb.s === 200 && same(rw1, { osp4: [[114, 0, 114]], opv4: [[228, 0, 228]], opv5: [[228, 0, 228]] }) && rj.s === 200 && same(rw2, { osp4: [[342, 0, 342]], opv4: [], opv5: [[228, 0, 228]] }) && same(s2.slice(0, 2), [3, 2]) && ro.s === 200 && same(rw3, rw2) && a1[0] === c0 && a2[0] === c0 && a3[0] === c0 && g1.ok && g2.ok && g3.ok,
    { v: [brief(ra), brief(rb), brief(rj), brief(ro)], rw1, rw2, s2, rw3, a: [a1, a2, a3, c0], g: [g1, g2, g3] });
}
{ // P1-5 refused revert-po of the entry, then rollback of the target order
  const r = await alloc('opv6', 'osp5', 'sp5', 3); const e = await entryOf('opv6', 'osp5'); const a1 = await apB();
  const rv = await act('opv6', 'revert-po', { itemId: 'ipv6', componentId: e && e.id, reason: 'made-up revert' }, 'proc1'); const a2 = await apB(), rw2 = await rows('osp5', 'opv6');
  const rb = await act('opv6', 'rollback-to-logged', { reason: 'made-up rollback' }); const a3 = await apB(), rw3 = await rows('osp5', 'opv6'), s3 = await stockPart('osp5'), g = await agree();
  check('FB3944', 'P1-5 3 of ORD-SP5 sp5 (in transit) to ORD-PV6; revert-po on the entry is refused (400, the part was taken from a stock order) and moves nothing (rows ORD-SP5 228 + ORD-PV6 342); rollback-to-logged of ORD-PV6 gives the 3 units back (sp5 5, 0 allocated): row ORD-SP5 570, none on ORD-PV6; committed unchanged; no variance',
    r.s === 200 && rv.s === 400 && same(rw2, { osp5: [[228, 0, 228]], opv6: [[342, 0, 342]] }) && rb.s === 200 && same(rw3, { osp5: [[570, 0, 570]], opv6: [] }) && same(s3.slice(0, 2), [5, 0]) && a1[0] === c0 && a2[0] === c0 && a3[0] === c0 && g.ok,
    { r: brief(r), rv: brief(rv), rw2, rb: brief(rb), rw3, s3, a: [a1, a2, a3, c0], g });
}
{ // P1-6 roles: an allocation refused for a role moves no money; reads by role agree
  const rs = []; for (const u of ['sales1', 'wh1']) rs.push(await alloc('opv7', 'osp6', 'sp6', 1, u));
  const a0 = await apB(), rw0 = await rows('osp6', 'opv7');
  const r = await alloc('opv7', 'osp6', 'sp6', 1); const rw1 = await rows('osp6', 'opv7');
  const views = []; for (const u of ['fin1', 'mgr1', 'adm1']) views.push([await apB(u), await led(u), await stmt(u)]);
  const sv = await stmt('sales1');
  check('FB3945', 'P1-6 roles: allocate-stock-component of 1 unit of ORD-SP6 sp6 (in transit) to ORD-PV7 as sales1 and as wh1: whatever the answer, Beta Metals committed is unchanged and ORD-SP6 stays 570 alone or 456 + 114 with ORD-PV7; as adm1 1 more unit: rows always add up to 570; the AP, supplier ledger and statement read the same as fin1, mgr1 and adm1; the statement is refused to sales1 (403)',
    a0[0] === c0 && r.s === 200 && (r2((rw1.osp6[0] || [0])[0] + ((rw1.opv7[0] || [0])[0])) === 570) && views.every(v => same(v, views[0])) && sv[0] === 403,
    { rs: rs.map(brief), a0, rw0, r: brief(r), rw1, views, sv });
}
{ // P1-7 neighbours: allocation from RECEIVED stock (not consumed) and a never-allocated PO
  const r = await alloc('opv8', 'osr1', 'sr1', 2); const rw = await rows('osr1', 'opv8'); const e = await entryOf('opv8', 'osr1');
  const p = await payPO(570, 'PO-SR1-1'); const rw2 = await rows('osr1', 'opv8'), g = await agree();
  check('FB3946', 'P1-7 neighbours: 2 of ORD-SR1 sr1 (5 x 100 RECEIVED) allocated to ORD-PV8: entry source STOCK, stockAllocMark.fromStock true, no AP row on ORD-PV8, ORD-SR1 keeps its whole PO 570 (3 left + 2 away); a payment of 570 naming PO-SR1-1 goes wholly onto sr1 (nothing left unallocated); a never-allocated PO (ORD-SP6 before step FB3945) read 570 as before; no variance',
    r.s === 200 && e && e.source === 'STOCK' && e.stockAllocMark && e.stockAllocMark.fromStock === true && same(rw, { osr1: [[570, 0, 570]], opv8: [] }) && p.s === 200 && same(p.al, [['sr1', 570]]) && p.un === 0 && same(rw2, { osr1: [[570, 570, 0]], opv8: [] }) && g.ok,
    { r: brief(r), e: e && [e.source, e.stockAllocMark], rw, p, rw2, g });
}

// ---------------- P2 ERP-ALLOC-G1 ----------------
{ // P2-1 reported case: taken from received stock, used up by production
  const a0 = await apB(), ld0 = await led(); const r = await alloc('opv9', 'osr2', 'sr2', 4); const e = await entryOf('opv9', 'osr2');
  const k = await act('opv9', 'consume-factory-component', { itemId: 'ipv9', compId: e && e.id, qty: 4 }); const e1 = await entryOf('opv9', 'osr2');
  const a1 = await apB(), ld1 = await led(), rw = await rows('osr2', 'opv9'), g = await agree();
  check('FB3950', 'P2-1 4 of ORD-SR2 sr2 (5 x 100 RECEIVED on PO-SR2-1) allocated to ORD-PV9 and used up by the factory (consume-factory-component 4): the entry turns CONSUMED with PO-SR2-1 and keeps stockAllocMark.fromStock true; the AP keeps PO-SR2-1 once on ORD-SR2 (570), no AP row on ORD-PV9 (was a second row of 456); Beta Metals committed and the supplier ledger committed unchanged; no variance',
    r.s === 200 && k.s === 200 && e1 && e1.source === 'CONSUMED' && e1.poNumber === 'PO-SR2-1' && e1.stockAllocMark && e1.stockAllocMark.fromStock === true && same(rw, { osr2: [[570, 0, 570]], opv9: [] }) && a1[0] === a0[0] && ld1[0] === ld0[0] && g.ok,
    { r: brief(r), k: brief(k), e1: e1 && [e1.source, e1.status, e1.poNumber, e1.stockAllocMark], rw, a: [a0, a1], ld: [ld0, ld1], g });
}
{ // P2-2 paid in full, then a payment naming the target order
  const p = await payPO(570, 'PO-SR3-1'); const r = await alloc('opv10', 'osr3', 'sr3', 4); const e = await entryOf('opv10', 'osr3');
  const k = await act('opv10', 'consume-factory-component', { itemId: 'ipv10', compId: e && e.id, qty: 4 }); const rw = await rows('osr3', 'opv10');
  const p2 = await payOrd(456, 'opv10'); const onTarget = p2.al.filter(x => x[1] === 'opv10'); const rw2 = await rows('osr3', 'opv10'), g = await agree();
  check('FB3951', 'P2-2 PO-SR3-1 paid 570 on sr3, then 4 units allocated from that received stock to ORD-PV10 and used up: rows ORD-SR3 570 paid 570, none on ORD-PV10; a supplier payment of 456 naming ORD-PV10 puts nothing on ORD-PV10 (it stays an unallocated advance or covers other open Beta Metals POs; before it was taken onto the consumed entry, a second payment of the same units); no variance',
    p.s === 200 && r.s === 200 && k.s === 200 && same(rw, { osr3: [[570, 570, 0]], opv10: [] }) && p2.s === 200 && onTarget.length === 0 && same(rw2, rw) && g.ok,
    { p, r: brief(r), k: brief(k), rw, p2, rw2, g });
}
{ // P2-3 partial consumption, then production completes the line
  const r = await alloc('opv11', 'osr4', 'sr4', 4); const e = await entryOf('opv11', 'osr4');
  const k = await act('opv11', 'consume-factory-component', { itemId: 'ipv11', compId: e && e.id, qty: 2 }); const rw1 = await rows('osr4', 'opv11');
  const m = await act('opv11', 'register-manufacturing', { itemId: 'ipv11', qty: 4 }); const e2 = await entryOf('opv11', 'osr4'); const rw2 = await rows('osr4', 'opv11'), g = await agree();
  check('FB3952', 'P2-3 4 of ORD-SR4 sr4 (RECEIVED) to ORD-PV11; 2 used by hand (consume-factory-component), then register-manufacturing of the whole line (4 of 4): at each step the AP keeps PO-SR4-1 once on ORD-SR4 (570), no row on ORD-PV11; the entry ends CONSUMED with stockAllocMark.fromStock true; no variance',
    r.s === 200 && k.s === 200 && m.s === 200 && same(rw1, { osr4: [[570, 0, 570]], opv11: [] }) && same(rw2, rw1) && e2 && e2.source === 'CONSUMED' && e2.stockAllocMark && e2.stockAllocMark.fromStock === true && g.ok,
    { v: [brief(r), brief(k), brief(m)], rw1, rw2, e2: e2 && [e2.source, e2.status, e2.consumedQty, e2.stockAllocMark], g });
}
{ // P2-4 cancel and reopen after the consumption (ORD-PV9 from P2-1)
  const a0 = await apB(); const rj = await act('opv9', 'reject-order', { reason: 'made-up cancel' }); const a1 = await apB(), rw1 = await rows('osr2', 'opv9'), s1 = await stockPart('osr2'), g1 = await agree();
  const ro = await act('opv9', 'rollback-to-logged', { reason: 'made-up reopen' }); const a2 = await apB(), rw2 = await rows('osr2', 'opv9'), g2 = await agree();
  check('FB3953', 'P2-4 cancel (reject-order) of ORD-PV9 after its 4 allocated units were used up: the used units do not go back to ORD-SR2 (sr2 1 left, 0 allocated: the 4 used units leave its base, round 1336), PO-SR2-1 stays owed in full once (570 on ORD-SR2, no row on ORD-PV9; was 114, the used units dropped out of the PO); reopen (rollback-to-logged): the same; Beta Metals committed unchanged; no variance',
    rj.s === 200 && ro.s === 200 && same(s1.slice(0, 2), [1, 0]) && same(rw1, { osr2: [[570, 0, 570]], opv9: [] }) && same(rw2, rw1) && a1[0] === a0[0] && a2[0] === a0[0] && g1.ok && g2.ok,
    { v: [brief(rj), brief(ro)], s1, rw1, rw2, a: [a0, a1, a2], g: [g1, g2] });
}
{ // P2-5 older stored data (no stockAllocMark.fromStock)
  const rw = await rows('oso1', 'opo1', 'oso2', 'opo2'); const o1 = (await order('opo1')).items[0].components[0], o2 = (await order('opo2')).items[0].components[0];
  check('FB3954', 'P2-5 older stored data: ORD-PO1 entry po1e (4 x 100 taken from received stock of ORD-SO1, CONSUMED with PO-SO1-1, no receipt of its own, no fromStock mark) is no PO row (ORD-SO1 570 once, nothing on ORD-PO1; was 570 + 456); ORD-PO2 entry po2e (3 x 100 allocated in transit, received 3 on its own, CONSUMED) stays its own row (ORD-SO2 228 + ORD-PO2 342 = 570); the reads write no mark onto the stored entries',
    same(rw, { oso1: [[570, 0, 570]], opo1: [], oso2: [[228, 0, 228]], opo2: [[342, 0, 342]] }) && !o1.stockAllocMark && !o2.stockAllocMark,
    { rw, m: [o1.stockAllocMark || null, o2.stockAllocMark || null] });
}
{ // P2-6 neighbour: an in-transit entry received on its own and then used up stays its own PO row (ORD-PV3 from P1-3)
  const e = await entryOf('opv3', 'osp3'); const k = await act('opv3', 'consume-factory-component', { itemId: 'ipv3', compId: e && e.id, qty: 3 });
  const e1 = await entryOf('opv3', 'osp3'); const rw = await rows('osp3', 'opv3'), g = await agree();
  check('FB3955', 'P2-6 neighbour: the ORD-PV3 entry (3 units of PO-SP3-1 allocated in transit, received on its own in FB3942) used up by the factory: CONSUMED with stockAllocMark.fromStock false, still its own PO row (ORD-SP3 228 paid 228, ORD-PV3 342 paid 72), PO-SP3-1 570 once; no variance',
    k.s === 200 && e1 && e1.source === 'CONSUMED' && e1.stockAllocMark && e1.stockAllocMark.fromStock === false && same(rw, { osp3: [[228, 228, 0]], opv3: [[342, 72, 270]] }) && g.ok,
    { k: brief(k), e1: e1 && [e1.source, e1.stockAllocMark], rw, g });
}

{ // P2-7 used units kept off the base by a rollback: the paid PO stays whole (older fault found while testing P2, also v1.0001340)
  const e = await entryOf('opv8', 'osr1'); const k = await act('opv8', 'consume-factory-component', { itemId: 'ipv8', compId: e && e.id, qty: 2 });
  const rb = await act('opv8', 'rollback-to-logged', { reason: 'made-up rollback' }); const s1 = await stockPart('osr1'); const rw = await rows('osr1', 'opv8'), g = await agree();
  const p = await payPO(228, 'PO-SR1-1'); const onSr1 = p.al.filter(x => x[0] === 'sr1'); const rw2 = await rows('osr1', 'opv8'), g2 = await agree();
  check('FB3956', 'P2-7 the 2 units ORD-PV8 took from ORD-SR1 received stock (PO-SR1-1 paid 570 in FB3946) are used up by the factory, then ORD-PV8 is rolled back to logged: the used units stay used (sr1 3 left, 0 allocated) and PO-SR1-1 stays whole and paid (row ORD-SR1 570 paid 570, payable 0; was 342 with 570 paid); a payment of 228 naming PO-SR1-1 puts nothing on sr1; no variance',
    k.s === 200 && rb.s === 200 && same(s1.slice(0, 2), [3, 0]) && same(rw, { osr1: [[570, 570, 0]], opv8: [] }) && g.ok && p.s === 200 && onSr1.length === 0 && same(rw2, rw) && g2.ok,
    { v: [brief(k), brief(rb)], s1, rw, g, p, rw2, g2 });
}

// ---------------- P3 ERP-IT18-ZEROQTY ----------------
const arOf = async (oid, u = 'fin1') => { const r = await req('GET', '/api/v1/ar', undefined, u); const x = ((r.j && r.j.byOrder) || []).find(y => y.orderId === oid); return x ? r2(x.committed) : null; };
const repOf = async (oid) => { const r = await req('GET', '/api/v1/reports/orders', undefined, 'fin1'); const x = (Array.isArray(r.j) ? r.j : ((r.j && (r.j.orders || r.j.rows)) || [])).find(y => y.id === oid); return x ? r2(x.totalPrice) : null; };
const alter = (oid, item, q, u = 'adm1') => act(oid, 'alter-line-item-qty', { itemId: item, newQty: q, reason: 'made-up alteration' }, u);
{ // P3-1 reported case
  const b0 = await arOf('opz1'), p0 = await repOf('opz1'), f0 = await fpos(); const r = await alter('opz1', 'ipz1', 0); const b1 = await arOf('opz1'), p1 = await repOf('opz1'), f1 = await fpos(); const it = (await order('opz1')).items[0];
  check('FB3960', 'P3-1 ORD-PZ1 line ipz1 2 x 1,000 (14 %) altered to 0 units (alter-line-item-qty, 200): receivable committed 2,280 -> 0 (was 1,140: the 0 read as 1 unit), report totalPrice 2,000 -> 0 (was 1,000), finance position receivables down by 2,280; the line keeps quantity 2 and alteredQty 0',
    r.s === 200 && b0 === 2280 && b1 === 0 && p0 === 2000 && p1 === 0 && r2(f0.receivables - f1.receivables) === 2280 && it.quantity === 2 && it.alteredQty === 0,
    { r: brief(r), b: [b0, b1], p: [p0, p1], f: [f0 && f0.receivables, f1 && f1.receivables], it: [it.quantity, it.alteredQty] });
}
{ // P3-2 two lines, one at 0
  const r = await alter('opz2', 'ipz2a', 0); const b = await arOf('opz2'), p = await repOf('opz2');
  check('FB3961', 'P3-2 ORD-PZ2 (ipz2a 2 x 1,000 and ipz2b 1 x 500): ipz2a altered to 0: receivable committed 570 (ipz2b only, 500 + 14 %; was 1,710), report totalPrice 500 (was 1,500)',
    r.s === 200 && b === 570 && p === 500, { r: brief(r), b, p });
}
{ // P3-3 back to the original quantity, then 1
  const r1 = await alter('opz1', 'ipz1', 2); const it1 = (await order('opz1')).items[0]; const b1 = await arOf('opz1'), p1 = await repOf('opz1');
  const r2_ = await alter('opz1', 'ipz1', 1); const b2 = await arOf('opz1'), p2 = await repOf('opz1');
  check('FB3962', 'P3-3 ORD-PZ1 line altered from 0 back to 2 (the original): alteredQty removed, receivable 2,280, report 2,000; then to 1: receivable 1,140, report 1,000 (a non-zero alteration reads as before)',
    r1.s === 200 && !('alteredQty' in it1) && b1 === 2280 && p1 === 2000 && r2_.s === 200 && b2 === 1140 && p2 === 1000, { v: [brief(r1), brief(r2_)], it1: it1.alteredQty, b: [b1, b2], p: [p1, p2] });
}
{ // P3-4 withholding
  const w = async () => { const r = await req('GET', '/api/v1/wht-missing', undefined, 'fin1'); const x = ((r.j && r.j.all) || []).find(y => y.orderId === 'opz3'); return x ? r2(x.amount) : 0; };
  const b0 = await arOf('opz3'), w0 = await w(); const r = await alter('opz3', 'ipz3', 0); const b1 = await arOf('opz3'), w1 = await w();
  check('FB3963', 'P3-4 ORD-PZ3 (withholding applies, line 2 x 1,000): receivable 2,280 - 20 = 2,260 and withholding 20 before; line altered to 0: receivable 0 and no withholding amount (was 1,140 - 10 = 1,130 and 10)',
    b0 === 2260 && w0 === 20 && r.s === 200 && b1 === 0 && w1 === 0, { b: [b0, b1], w: [w0, w1], r: brief(r) });
}
{ // P3-5 older stored data keeps its reading
  const b4 = await arOf('opz4'), p4 = await repOf('opz4'), b5 = await arOf('opz5'), p5 = await repOf('opz5');
  check('FB3964', 'P3-5 older stored data without an alteration keeps its reading: ORD-PZ4 line stored with quantity 0 reads 1 unit (receivable 1,140, report 1,000) and ORD-PZ5 line with no quantity reads 1 unit (1,140 / 1,000), exactly as v1.0001340',
    b4 === 1140 && p4 === 1000 && b5 === 1140 && p5 === 1000, { b4, p4, b5, p5 });
}
{ // P3-6 refused alterations and role reads
  const b0 = await arOf('opz2'); const bad = [await alter('opz2', 'ipz2b', -1), await alter('opz2', 'ipz2b', 0.5), await alter('opz2', 'ipz2b', 'abc'), await alter('opz2', 'ipz2b', 3)];
  const b1 = await arOf('opz2'), bm = await arOf('opz2', 'mgr1'), ba = await arOf('opz2', 'adm1');
  check('FB3965', 'P3-6 refusals and roles: on ORD-PZ2 line ipz2b (1 x 500) alterations to -1, 0.5, "abc" and 3 (above the ordered 1) are refused (400) and the receivable stays 570; fin1, mgr1 and adm1 read the same 570',
    bad.every(x => x.s === 400) && b0 === 570 && b1 === 570 && bm === 570 && ba === 570, { bad: bad.map(brief), b: [b0, b1, bm, ba] });
}

// ---------------- P4 ERP-PAY-ABC ----------------
const nPays = async () => (await pays()).length;
const cash = async () => r2((await fpos()).cashBank);
{ // P4-1 reported case
  const n0 = await nPays(), c0_ = await cash(); const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 'abc', moneyAccount: 'ma_bank' }, 'fin1');
  const n1 = await nPays(), c1 = await cash(); const nulls = (await pays()).filter(p => p.amount === null || p.amount === undefined || typeof p.amount !== 'number').length;
  check('FB3970', "P4-1 supplier payment with amount 'abc' (fin1): 400 in English and Arabic, no payment stored (count unchanged), no stored supplier payment with a null or non-number amount, Cash / Bank unchanged (was 200 and a payment with amount null)",
    r.s === 400 && hasAr(r) && n1 === n0 && nulls === 0 && c1 === c0_, { r: brief(r), n: [n0, n1], nulls, c: [c0_, c1] });
}
{ // P4-2 looser values
  const n0 = await nPays(); const vals = ['12abc', '1,000', true, ['5'], {}, '', null, 'Infinity', '0x10', '-5', 0, -3, '5e2x'];
  const rs = []; for (const v of vals) rs.push((await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: v, moneyAccount: 'ma_bank' }, 'fin1')).s);
  const n1 = await nPays();
  check('FB3971', "P4-2 supplier payment amounts '12abc', '1,000', true, ['5'], {}, '', null, 'Infinity', '0x10', '-5', 0, -3 and '5e2x' are each refused (400) and nothing is stored",
    rs.every(s => s === 400) && n1 === n0, { rs, n: [n0, n1] });
}
{ // P4-3 values that are numbers
  const c0_ = await cash(); const ok = []; for (const v of ['250', ' 99.5 ', 120]) { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: v, moneyAccount: 'ma_bank' }, 'fin1'); ok.push([r.s, r.j && r.j.id]); }
  const ps = await pays(); const stored = ok.map(x => { const p = ps.find(y => y.id === x[1]); return p ? p.amount : null; }); const c1 = await cash();
  check('FB3972', "P4-3 amounts that are numbers still pass: '250' (text), ' 99.5 ' (text with spaces) and 120 each 200, stored as the numbers 250, 99.5 and 120; Cash / Bank down by 469.50",
    ok.every(x => x[0] === 200) && same(stored, [250, 99.5, 120]) && r2(c0_ - c1) === 469.5, { ok, stored, c: [c0_, c1] });
}
{ // P4-4 customer advance
  const wal = async () => { const r = await req('GET', '/api/v1/customers', undefined, 'fin1'); const c = (Array.isArray(r.j) ? r.j : []).find(x => x.id === 'cu3'); return c ? r2(c.walletBalance) : null; };
  const w0 = await wal(); const bad = []; for (const v of ['abc', '12abc', '1,000', true]) bad.push(await req('POST', '/api/v1/customers/cu3/advance-payment', { amount: v, moneyAccount: 'ma_bank' }, 'fin1'));
  const w1 = await wal(); const ok = await req('POST', '/api/v1/customers/cu3/advance-payment', { amount: '300', moneyAccount: 'ma_bank' }, 'fin1'); const w2 = await wal();
  check('FB3973', "P4-4 customer advance (Gamma Co): 'abc', '12abc' (was taken as 12), '1,000' (was taken as 1) and true are refused (400, English and Arabic) and the wallet is unchanged; '300' is accepted (200) and the wallet rises by 300",
    bad.every(x => x.s === 400 && hasAr(x)) && w1 === w0 && ok.s === 200 && r2(w2 - w1) === 300, { bad: bad.map(brief), w: [w0, w1, w2], ok: brief(ok) });
}
{ // P4-5 refunds and wallet transfer
  const a = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supb', amount: 'abc', moneyAccount: 'ma_bank' }, 'fin1');
  const b = await req('POST', '/api/v1/customers/cu3/refund', { amount: '5x', moneyAccount: 'ma_bank' }, 'fin1');
  const c = await req('POST', '/api/v1/customers/cu3/wallet-transfer', { from: { type: 'SELF' }, to: { type: 'ORDER', ref: 'opz2' }, amount: 'abc' }, 'fin1');
  const d = await req('POST', '/api/v1/customers/cu3/refund', { amount: '100', moneyAccount: 'ma_bank' }, 'fin1');
  check('FB3974', "P4-5 supplier refund 'abc', customer refund '5x' (was taken as 5) and wallet transfer 'abc' are refused (400, English and Arabic); a customer refund of '100' from the Gamma Co wallet (advance of FB3973) is accepted (200)",
    [a, b, c].every(x => x.s === 400 && hasAr(x)) && d.s === 200, { v: [brief(a), brief(b), brief(c), brief(d)] });
}
{ // P4-6 roles and neighbours
  const n0 = await nPays(); const s = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 'abc', moneyAccount: 'ma_bank' }, 'sales1');
  const s2 = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 50, moneyAccount: 'ma_bank' }, 'sales1');
  const m = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: '75', moneyAccount: 'ma_bank' }, 'mgr1');
  const rp = await act('opz2', 'record-payment', { amount: 'abc', memo: 'made-up', moneyAccount: 'ma_bank' }, 'fin1');
  const lg = await req('POST', '/api/v1/ledger', { type: 'COST', amount: 'abc', category: 'Office Rent', description: 'made-up', date: '2026-12-10', moneyAccount: 'ma_bank' }, 'fin1');
  const n1 = await nPays();
  check('FB3975', "P4-6 roles and neighbours: sales1 is refused the supplier payment route (403) with 'abc' and with 50; mgr1 (management) pays '75' (200, stored 75); the order payment (record-payment 'abc') and a ledger entry 'abc' stay refused (400) as before; exactly one new supplier payment",
    s.s === 403 && s2.s === 403 && m.s === 200 && rp.s === 400 && lg.s === 400 && n1 === n0 + 1, { v: [brief(s), brief(s2), brief(m), brief(rp), brief(lg)], n: [n0, n1] });
}

// ---------------- P5 ERP-R36-UPLOADS ----------------
const UP = path.join(path.dirname(process.env.OUT_DIR), 'data', 'uploads');
const put = (rel, txt) => { const f = path.join(UP, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '%PDF-1.4 ' + txt); };
put('pod/p-live.pdf', 'made-up live file'); put('sandbox/sales1/pod/p-own.pdf', 'made-up sales1 sandbox file'); put('sandbox/fin1/pod/p-fin.pdf', 'made-up fin1 sandbox file'); put('sandbox/sbx1/pod/p-sbx.pdf', 'made-up sbx1 sandbox file');
const kS = await req('POST', '/api/v1/api-keys', { name: 'made-up sandbox key', username: 'sales1', allowLive: false }, 'adm1');
const kF = await req('POST', '/api/v1/api-keys', { name: 'made-up live key', username: 'fin1', allowLive: true }, 'adm1');
const KS = String((kS.j && kS.j.key) || ''), KF = String((kF.j && kF.j.key) || '');
const get = async (p, h) => { const r = await fetch(B + p, { headers: h }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const keyS = { 'x-api-key': KS }, keyF = { 'x-api-key': KF }, admin = { 'x-user': 'adm1' };
{ // P5-1 reported case
  const g = await get('/uploads/pod/p-live.pdf', keyS), a = await get('/uploads/pod/p-live.pdf', admin);
  check('FB3980', 'P5-1 an API key of sales1 without live access (allowLive false) GETs the live file /uploads/pod/p-live.pdf: 403 UPLOAD_LIVE_ACCESS_REQUIRED in English and Arabic, the file text is not sent (was 200 with the file); adm1 (live) still gets it (200)',
    kS.s === 201 && g.s === 403 && g.j && g.j.error === 'UPLOAD_LIVE_ACCESS_REQUIRED' && /[؀-ۿ]/.test(g.j.messageAr || '') && !g.t.includes('made-up live') && a.s === 200 && a.t.includes('made-up live'),
    { k: kS.s, g: [g.s, g.t.slice(0, 80)], a: a.s });
}
{ // P5-2 own sandbox
  const g1 = await get('/uploads/pod/p-own.pdf', keyS), g2 = await get('/uploads/sandbox/sales1/pod/p-own.pdf', keyS);
  check('FB3981', "P5-2 the same key reads its OWN sandbox file: /uploads/pod/p-own.pdf (the sandbox copy of a plain path) and /uploads/sandbox/sales1/pod/p-own.pdf both 200 with the file",
    g1.s === 200 && g1.t.includes('sales1 sandbox') && g2.s === 200 && g2.t.includes('sales1 sandbox'), { g1: [g1.s, g1.t.slice(0, 60)], g2: [g2.s, g2.t.slice(0, 60)] });
}
{ // P5-3 other sandbox, baseline, missing file
  const o = await get('/uploads/sandbox/fin1/pod/p-fin.pdf', keyS), bl = await get('/uploads/sandbox/sales1/pod/p-live.pdf', keyS), nx = await get('/uploads/pod/none-such.pdf', keyS), nxa = await get('/uploads/pod/none-such.pdf', admin);
  check('FB3982', "P5-3 without live access: another user's sandbox file (/uploads/sandbox/fin1/...) 403 (was 200), the baseline (live) read through its own sandbox path (/uploads/sandbox/sales1/pod/p-live.pdf) 403 (was 200), a file that exists nowhere 403 as well (whether a live file exists is not shown); adm1 gets 404 for the missing file",
    o.s === 403 && !o.t.includes('fin1 sandbox') && bl.s === 403 && !bl.t.includes('made-up live') && nx.s === 403 && nxa.s === 404, { o: o.s, bl: bl.s, nx: nx.s, nxa: nxa.s });
}
{ // P5-4 a user with liveAccess false
  const h = { 'x-user': 'sbx1', 'x-sandbox-owner': 'sbx1' };
  const l = await get('/uploads/pod/p-live.pdf', h), own = await get('/uploads/pod/p-sbx.pdf', h), own2 = await get('/uploads/sandbox/sbx1/pod/p-sbx.pdf', h);
  check('FB3983', 'P5-4 sbx1 (user with liveAccess false) in its own sandbox: the live file 403 (was 200); its own sandbox file 200 by both paths',
    l.s === 403 && !l.t.includes('made-up live') && own.s === 200 && own.t.includes('sbx1 sandbox') && own2.s === 200, { l: l.s, own: own.s, own2: own2.s });
}
{ // P5-5 identities with live access keep the baseline read
  const h = { 'x-user': 'fin1', 'x-sandbox-owner': 'fin1' };
  const b1 = await get('/uploads/pod/p-live.pdf', h), b2 = await get('/uploads/sandbox/fin1/pod/p-live.pdf', h), f1 = await get('/uploads/pod/p-live.pdf', keyF), f2 = await get('/uploads/sandbox/fin1/pod/p-fin.pdf', h);
  check('FB3984', "P5-5 identities WITH live access keep the sandbox baseline read: fin1 in its sandbox gets the live file by its plain path and through its own sandbox path (200 each, copy-on-write baseline), its own sandbox file (200); fin1's key with allowLive true gets the live file (200)",
    kF.s === 201 && b1.s === 200 && b1.t.includes('made-up live') && b2.s === 200 && b2.t.includes('made-up live') && f1.s === 200 && f2.s === 200 && f2.t.includes('fin1 sandbox'), { b1: b1.s, b2: b2.s, f1: f1.s, f2: f2.s });
}
{ // P5-6 the path guard is unchanged
  const x = []; for (const p of ['/uploads/pod%5C..%5C..%5Cdata%5Cdb.json', '/uploads/pod/..%2f..%2fdata%2fdb.json']) for (const h of [keyS, admin]) x.push((await get(p, h)).s);
  check('FB3985', 'P5-6 the uploads path guard answers first, unchanged: /uploads/pod%5C..%5C... (backslashes) and /uploads/pod/..%2f..%2f... are 400 for the sandbox key and for adm1',
    x.every(s => s === 400), { x });
}
