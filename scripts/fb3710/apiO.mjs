// FB3710 section O (round 1340 round 2, validator V1340-G1, money): revert-po of a part whose PO has a sibling part (same supplier PO) that an
//   earlier revert already kept. Before: reattachKeptSupplierAllocations started every kept record at its full gross value, so the money the
//   second revert released went onto the first kept record although it was already fully covered (made-up PO with 2 parts x 68.40, paid
//   136.80: first kept record 136.80, second 0, payable +68.40, Ledger variance). Now a kept record starts at its gross value minus the money
//   supplier payments already allocate to it, and the money goes first to the record kept from the same part; only the excess stays in the
//   supplier general wallet (unallocated advance).
// Seed variant 'o' (seed.mjs): the variant n data + the section O orders. ONE private test server (launch.sh). Prints PASS/FAIL lines only.
import fs from 'node:fs';
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const apB = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const x = ((r.j && r.j.bySupplier) || []).find(y => y.supplierName === 'Beta Metals'); return x ? [r2(x.committed), r2(x.paid), r2(x.payable)] : null; };
const apRow = async (oid) => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); return ((r.j && r.j.byOrderSupplier) || []).filter(x => x.orderId === oid).map(x => [r2(x.committed), r2(x.paid), r2(x.payable)]); };
const led = async () => { const r = await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1'); const s = r.j && r.j.summary; return s ? r2(s.overallBalance) : null; };
const pays = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : []; };
const sp = async (id) => { const p = (await pays()).find(x => x.id === id); return p ? { un: r2(p.unallocatedAdvance), al: (p.allocations || []).map(a => [a.componentId, r2(a.amount)]).sort() } : null; };
const allOf = async (oid) => { const m = {}; (await pays()).forEach(p => (p.allocations || []).forEach(a => { if (a.orderId === oid) m[a.componentId] = r2((m[a.componentId] || 0) + (Number(a.amount) || 0)); })); return m; };
const unSum = async () => r2((await pays()).filter(p => p.supplierId === 'supb').reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0));
const pay = async (amount, orderId) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', orderId }, 'fin1'); return { s: r.s, id: r.j && r.j.id }; };
const rcv = (oid, pid, q) => act(oid, 'receive-component', { itemId: 'i' + oid, compId: pid, qty: q }, 'inv1');
const rev = (oid, pid, u = 'proc1') => act(oid, 'revert-po', { itemId: 'i' + oid, componentId: pid, reason: 'made-up revert' }, u);
const kp = (o) => ((o && o.keptSupplierPos) || []).map(c => [c.id, c.poNumber, c.quantity]);
const ok = (...rs) => rs.every(r => r && r.s === 200);

let roleRs = [], roleAfter = null, roleBefore = null;
// O1 siblings both delivered in full, paid in full, revert a then b
{ const p = await pay(136.8, 'oos1'); const r1 = await rcv('oos1', 'os1a', 2), r2_ = await rcv('oos1', 'os1b', 2);
  const ap0 = await apB(), l0 = await led(), s0 = await sp(p.id);
  for (const u of ['sales1', 'wh1', 'fin1', 'inv1', 'om1']) roleRs.push(await rev('oos1', 'os1a', u));
  roleAfter = [await apB(), await sp(p.id), (await order('oos1')).items[0].components.map(c => [c.id, c.status, c.poNumber || null]), kp(await order('oos1'))]; roleBefore = [ap0, s0];
  const va = await rev('oos1', 'os1a'); const sa = await sp(p.id); const vb = await rev('oos1', 'os1b');
  const s1 = await sp(p.id), ap1 = await apB(), l1 = await led(), row = await apRow('oos1'), o = await order('oos1');
  check('FB3920', 'O1 ORD-OS1 siblings os1a / os1b (PO-OS1-1, 2 x 68.40) both received 2 of 2, paid 136.80; revert-po os1a then os1b (200 each): the payment covers os1a__kept_rv1 68.40 and os1b__kept_rv1 68.40 (not 136.80 + 0), nothing unallocated; ORD-OS1 AP row 136.80 / 136.80 / 0; Beta Metals AP and supplier ledger balance unchanged by the two reverts',
    p.s === 200 && ok(r1, r2_, va, vb) && same(s0.al, [['os1a', 68.4], ['os1b', 68.4]]) && same(sa.al, [['os1a__kept_rv1', 68.4], ['os1b', 68.4]]) && same(s1, { un: 0, al: [['os1a__kept_rv1', 68.4], ['os1b__kept_rv1', 68.4]] }) && same(row, [[136.8, 136.8, 0]]) && same(ap0, ap1) && l0 === l1 && kp(o).length === 2,
    { p, s0, sa, s1, ap: [ap0, ap1], l: [l0, l1], row, kp: kp(o), v: [brief(va), brief(vb)] });
}
// O2 a 2 of 2, b 1 of 2, paid in full, revert a then b (validator table: a 68.40, b 34.20, 34.20 in the supplier general wallet, payable unchanged)
let o2pay = null, o2ap = null;
{ const p = await pay(136.8, 'oos2'); o2pay = p.id; await rcv('oos2', 'os2a', 2); await rcv('oos2', 'os2b', 1);
  const ap0 = await apB(), u0 = await unSum(); const va = await rev('oos2', 'os2a'); const vb = await rev('oos2', 'os2b');
  const s1 = await sp(p.id), ap1 = await apB(), u1 = await unSum(), row = await apRow('oos2'); o2ap = ap1;
  check('FB3921', 'O2 ORD-OS2 siblings, os2a received 2 of 2, os2b 1 of 2, paid 136.80; revert-po os2a then os2b: os2a__kept_rv1 68.40, os2b__kept_rv1 34.20 (1 unit), 34.20 unallocated (supplier general wallet); ORD-OS2 AP row 102.60 / 102.60 / 0; Beta Metals payable unchanged (committed and paid each 34.20 lower)',
    p.s === 200 && ok(va, vb) && same(s1, { un: 34.2, al: [['os2a__kept_rv1', 68.4], ['os2b__kept_rv1', 34.2]] }) && same(row, [[102.6, 102.6, 0]]) && ap1[2] === ap0[2] && r2(ap0[0] - ap1[0]) === 34.2 && r2(ap0[1] - ap1[1]) === 34.2 && r2(u1 - u0) === 34.2,
    { s1, row, ap: [ap0, ap1], u: [u0, u1], v: [brief(va), brief(vb)] });
}
// O3 same as O2, reverse revert order (b first, by src1; then a by mgr1: role variants that may revert)
{ const p = await pay(136.8, 'oos3'); await rcv('oos3', 'os3a', 2); await rcv('oos3', 'os3b', 1);
  const ap0 = await apB(); const vb = await rev('oos3', 'os3b', 'src1'); const sb = await sp(p.id); const va = await rev('oos3', 'os3a', 'mgr1');
  const s1 = await sp(p.id), ap1 = await apB(), row = await apRow('oos3');
  check('FB3922', 'O3 ORD-OS3 as O2 but revert-po os3b first (src1) then os3a (mgr1), 200 each: after the first revert os3b__kept_rv1 34.20 + os3a 68.40 + 34.20 unallocated; after the second os3a__kept_rv1 68.40 (not 34.20), os3b__kept_rv1 34.20 (not 68.40), 34.20 unallocated; AP row 102.60 / 102.60 / 0; Beta Metals payable unchanged',
    p.s === 200 && ok(va, vb) && same(sb, { un: 34.2, al: [['os3a', 68.4], ['os3b__kept_rv1', 34.2]] }) && same(s1, { un: 34.2, al: [['os3a__kept_rv1', 68.4], ['os3b__kept_rv1', 34.2]] }) && same(row, [[102.6, 102.6, 0]]) && ap1[2] === ap0[2],
    { sb, s1, row, ap: [ap0, ap1], v: [brief(vb), brief(va)] });
}
// O4 partial payment 100 (os4a 68.40, os4b 31.60), both delivered, revert b then a
{ const p = await pay(100, 'oos4'); await rcv('oos4', 'os4a', 2); await rcv('oos4', 'os4b', 2); const s0 = await sp(p.id);
  const ap0 = await apB(); const vb = await rev('oos4', 'os4b'); const va = await rev('oos4', 'os4a');
  const s1 = await sp(p.id), ap1 = await apB(), row = await apRow('oos4');
  check('FB3923', 'O4 ORD-OS4 siblings both received, partial payment 100 (os4a 68.40, os4b 31.60); revert-po os4b then os4a: os4b__kept_rv1 31.60, os4a__kept_rv1 68.40 (the money follows its own part, no move to the sibling), nothing unallocated; AP row 136.80 / 100 / 36.80; Beta Metals AP unchanged',
    p.s === 200 && ok(va, vb) && same(s0.al, [['os4a', 68.4], ['os4b', 31.6]]) && same(s1, { un: 0, al: [['os4a__kept_rv1', 68.4], ['os4b__kept_rv1', 31.6]] }) && same(row, [[136.8, 100, 36.8]]) && same(ap0, ap1),
    { s0, s1, row, ap: [ap0, ap1], v: [brief(vb), brief(va)] });
}
// O5 unpaid siblings, both delivered, revert both: no money moves
{ await rcv('oos5', 'os5a', 2); await rcv('oos5', 'os5b', 2); const ap0 = await apB(), u0 = await unSum();
  const va = await rev('oos5', 'os5a'); const vb = await rev('oos5', 'os5b'); const ap1 = await apB(), u1 = await unSum(), row = await apRow('oos5'), al = await allOf('oos5'), o = await order('oos5');
  check('FB3924', 'O5 ORD-OS5 siblings both received, NOT paid; revert-po os5a then os5b: two kept records (2 units each), no payment allocation on ORD-OS5, the unallocated advances of Beta Metals unchanged (no money taken from the wallet), AP row 136.80 / 0 / 136.80, Beta Metals AP unchanged',
    ok(va, vb) && same(al, {}) && u0 === u1 && same(row, [[136.8, 0, 136.8]]) && same(ap0, ap1) && same(kp(o), [['os5a__kept_rv1', 'PO-OS5-1', 2], ['os5b__kept_rv1', 'PO-OS5-1', 2]]),
    { al, u: [u0, u1], row, ap: [ap0, ap1], kp: kp(o), v: [brief(va), brief(vb)] });
}
// O6 three siblings, third revert
{ const p = await pay(205.2, 'oos6'); for (const x of ['a', 'b', 'c']) await rcv('oos6', 'os6' + x, 2); const ap0 = await apB();
  const vs = []; for (const x of ['a', 'b', 'c']) vs.push(await rev('oos6', 'os6' + x)); const s1 = await sp(p.id), ap1 = await apB(), row = await apRow('oos6');
  check('FB3925', 'O6 ORD-OS6 three siblings on PO-OS6-1 (2 x 68.40 each) all received, paid 205.20; revert-po a, b, c (200 each, the third revert included): 68.40 on each kept record, nothing unallocated; AP row 205.20 / 205.20 / 0; Beta Metals AP unchanged',
    p.s === 200 && ok(...vs) && same(s1, { un: 0, al: [['os6a__kept_rv1', 68.4], ['os6b__kept_rv1', 68.4], ['os6c__kept_rv1', 68.4]] }) && same(row, [[205.2, 205.2, 0]]) && same(ap0, ap1),
    { s1, row, ap: [ap0, ap1], v: vs.map(brief) });
}
// O7 overpaid 150: 136.80 on the PO, the excess auto-covers another open Beta Metals PO; reverts keep that other allocation
{ const p = await pay(150, 'oos7'); await rcv('oos7', 'os7a', 2); await rcv('oos7', 'os7b', 2); const s0 = await sp(p.id); const ap0 = await apB();
  const va = await rev('oos7', 'os7a'); const vb = await rev('oos7', 'os7b'); const s1 = await sp(p.id), ap1 = await apB(), row = await apRow('oos7');
  const other0 = s0.al.filter(a => !/^os7/.test(a[0])), other1 = s1.al.filter(a => !/^os7/.test(a[0]));
  const mine = s1.al.filter(a => /^os7/.test(a[0]));
  check('FB3926', 'O7 ORD-OS7 siblings both received, overpaid 150 (136.80 on PO-OS7-1, the 13.20 excess on another open Beta Metals PO); revert-po os7a then os7b: os7a__kept_rv1 68.40, os7b__kept_rv1 68.40, the other allocation unchanged, nothing unallocated; AP row 136.80 / 136.80 / 0; Beta Metals AP unchanged',
    p.s === 200 && ok(va, vb) && same(s0.al.filter(a => /^os7/.test(a[0])), [['os7a', 68.4], ['os7b', 68.4]]) && same(mine, [['os7a__kept_rv1', 68.4], ['os7b__kept_rv1', 68.4]]) && same(other0, other1) && r2(other1.reduce((t, a) => t + a[1], 0)) === 13.2 && s1.un === 0 && same(row, [[136.8, 136.8, 0]]) && same(ap0, ap1),
    { s0, s1, row, ap: [ap0, ap1], v: [brief(va), brief(vb)] });
}
// O8 revert, re-buy on the SAME PO number, receive, pay, revert again: two kept records of one part on one PO number
{ const p1 = await pay(68.4, 'oor1'); await rcv('oor1', 'or1', 2); const v1 = await rev('oor1', 'or1');
  const ib = await act('oor1', 'issue-po-batch', { components: ['or1'], poNumber: 'PO-OR1-1' }, 'proc1'); const rb = await rcv('oor1', 'or1', 2);
  const p2 = await pay(68.4, 'oor1'); const s2a = await sp(p2.id); const ap0 = await apB(); const v2 = await rev('oor1', 'or1');
  const s1 = await sp(p1.id), s2 = await sp(p2.id), ap1 = await apB(), row = await apRow('oor1'), o = await order('oor1');
  check('FB3927', 'O8 ORD-OR1 or1 received 2, paid 68.40, revert-po (kept rv1 68.40); re-bought on the same PO number PO-OR1-1 (200), received 2, paid 68.40 again (on or1), revert-po again (200): kept rv1 keeps the first payment 68.40, kept rv2 gets the second 68.40 (not rv1 136.80), nothing unallocated; AP row 136.80 / 136.80 / 0; Beta Metals AP unchanged by the second revert',
    ok(v1, ib, rb, v2) && p1.s === 200 && p2.s === 200 && same(s2a.al, [['or1', 68.4]]) && same(s1, { un: 0, al: [['or1__kept_rv1', 68.4]] }) && same(s2, { un: 0, al: [['or1__kept_rv2', 68.4]] }) && same(row, [[136.8, 136.8, 0]]) && same(ap0, ap1) && same(kp(o), [['or1__kept_rv1', 'PO-OR1-1', 2], ['or1__kept_rv2', 'PO-OR1-1', 2]]),
    { s1, s2a, s2, row, ap: [ap0, ap1], kp: kp(o), v: [brief(v1), brief(ib), brief(rb), brief(v2)] });
}
// O9 the same PO number on two orders: each order's money stays with its own kept record
{ const a = await pay(68.4, 'ood1'), b = await pay(68.4, 'ood2'); await rcv('ood1', 'od1', 2); await rcv('ood2', 'od2', 2);
  const v1 = await rev('ood1', 'od1'); const v2 = await rev('ood2', 'od2'); const sa = await sp(a.id), sb = await sp(b.id);
  const ra = await apRow('ood1'), rb = await apRow('ood2');
  check('FB3928', 'O9 ORD-OD1 and ORD-OD2 each with one part on the same PO number PO-OD-1 (same supplier), each paid 68.40 and received 2; revert-po in both orders: od1__kept_rv1 68.40 from the ORD-OD1 payment, od2__kept_rv1 68.40 from the ORD-OD2 payment (no money crosses to the other order), nothing unallocated; AP rows 68.40 / 68.40 / 0 each',
    ok(v1, v2) && same(sa, { un: 0, al: [['od1__kept_rv1', 68.4]] }) && same(sb, { un: 0, al: [['od2__kept_rv1', 68.4]] }) && same(ra, [[68.4, 68.4, 0]]) && same(rb, [[68.4, 68.4, 0]]),
    { sa, sb, ra, rb, v: [brief(v1), brief(v2)] });
}
// O10 the O2 order rejected (order cancel) and reopened after the two reverts: nothing moves
{ const s0 = await sp(o2pay), ap0 = await apB(), row0 = await apRow('oos2');
  const rj = await act('oos2', 'reject-order', { reason: 'made-up' }, 'adm1'); const s1 = await sp(o2pay), ap1 = await apB();
  const rb = await act('oos2', 'rollback-to-logged', { reason: 'made-up' }, 'adm1'); const s2 = await sp(o2pay), ap2 = await apB(), row2 = await apRow('oos2'), o = await order('oos2');
  check('FB3929', 'O10 ORD-OS2 after O2 (kept a 68.40, kept b 34.20, 34.20 unallocated): reject-order 200 and rollback-to-logged 200 (LOGGED): the payment keeps exactly a 68.40, b 34.20 and 34.20 unallocated after each; Beta Metals AP and the ORD-OS2 AP row unchanged',
    ok(rj, rb) && same(s0, { un: 34.2, al: [['os2a__kept_rv1', 68.4], ['os2b__kept_rv1', 34.2]] }) && same(s1, s0) && same(s2, s0) && same(ap0, ap1) && same(ap0, ap2) && same(row0, row2) && o && o.status === 'LOGGED',
    { s0, s1, s2, ap: [ap0, ap1, ap2], row: [row0, row2], st: o && o.status, v: [brief(rj), brief(rb)] });
}
// O11 roles (run inside O1, before its reverts): revert-po without the procurement role is refused and moves no money
check('FB3930', 'O11 ORD-OS1 after both receipts, before the O1 reverts: revert-po of os1a by sales1, wh1, fin1, inv1, om1 (403 each): no money moves (the payment and Beta Metals AP unchanged), os1a stays RESERVED (received for the order) on PO-OS1-1, no kept record',
  roleRs.length === 5 && roleRs.every(r => r.s === 403) && same(roleAfter[0], roleBefore[0]) && same(roleAfter[1], roleBefore[1]) && same(roleAfter[2][0], ['os1a', 'RESERVED', 'PO-OS1-1']) && roleAfter[3].length === 0,
  { rs: roleRs.map(brief), roleBefore, roleAfter });
// O12 invariant over every order: no kept record carries more money than its gross value; Ledger line wording (source)
{ const os = await orders(); const ps = await pays(); const over = [];
  os.forEach(o => (o.keptSupplierPos || []).forEach(k => { const g = r2((Number(k.quantity) || 0) * (Number(k.unitCost) || 0) * (1 + (k.taxPercent ?? 14) / 100)); let t = 0; ps.forEach(p => (p.allocations || []).forEach(a => { if (a.componentId === k.id && (!a.orderId || a.orderId === o.id)) t += Number(a.amount) || 0; })); if (r2(t) > g + 0.004) over.push([o.id, k.id, r2(t), g]); }));
  let src = ''; try { src = fs.readFileSync((process.env.SRC_DIR || process.env.APP_DIR) + '/components/FinanceModule.tsx', 'utf8'); } catch { }
  const nKept = os.reduce((t, o) => t + ((o.keptSupplierPos || []).length), 0);
  check('FB3931', 'O12 every kept supplier PO record of every order (all sections above) carries at most its gross value in payment allocations; the Ledger line reads "Kept delivered POs of cancelled or reopened orders or reverted POs (cost)" (Arabic too)',
    over.length === 0 && nKept >= 18 && src.includes('Kept delivered POs of cancelled or reopened orders or reverted POs (cost)') && src.includes('أو لأوامر شراء مُرجَعة (تكلفة)'),
    { over, nKept, src: src.length });
}
