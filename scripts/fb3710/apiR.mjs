// FB3710 section R1 (round 1341 round 3, sheet FB3701 ids FB4030-FB4047 and FB4051, 19 checks). ONE private server on the stored data the BASE code (v1.0001340)
// wrote (seed 'rold' = oldr-db.json, made by oldr-make.mjs from variant q; one labeled field set by its --post step).
//  ERP-1341-R3 (money, older data): those versions left a stock part whose allocated units were all used, and whose using order was then
//  rolled back or lost the used entry (or the stock order was saved after a cancel), NEW / PENDING_OFFER with quantity 0 while the used
//  units stay recorded on the order that used them (allocUsedKept). Round 2's shared reading counted such a part as worth 0, so the money
//  paid on its delivered PO read as supplier general wallet (PO-S3-1 / PO-S4-1 456 in the validator's data). Such a part now reads as the
//  delivered DEPLETED part it is, in every view; actions on it move money once.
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
const strip = (s) => String(s).replace(/^rej_\d{4}-\d{2}-\d{2}_/, 'rej_');
const DMG = new Set(['ORD-RQ1', 'ORD-RQ2', 'ORD-RQ3', 'ORD-RQ4', 'ORD-RQ5', 'ORD-S1', 'ORD-S2', 'ORD-S3', 'ORD-Q1', 'ORD-Q2']);
const ledRows = async () => (((await req('GET', '/api/v1/supplier-ledger/supb', undefined, 'fin1')).j || {}).components || []);
const statusOf = (rows, po) => rows.filter(c => c.poNumber === po).map(c => c.status).join(',');
const stored = async (oid) => { const c = (((await order(oid)) || {}).items || [{}])[0]; const p = c && c.components ? c.components[0] : null; return p ? [p.status, r2(p.quantity), r2(p.allocatedQty), r2(p.originalQuantity)] : null; };
// everything outside the damaged stock orders: AP rows of the other orders, Beta Metals ledger rows of the other POs, Alpha Parts / Gamma Tools
const outsideR = async () => {
  const ap = (await req('GET', '/api/v1/ap', undefined, 'fin1')).j || {}; const led = await ledRows();
  const out = { rows: (ap.byOrderSupplier || []).filter(r => !DMG.has(strip(r.internalOrderNumber))).map(r => `${strip(r.internalOrderNumber)}/${r.supplierId}:${r2(r.committed)}/${r2(r.paid)}`).sort(),
    supb: led.filter(c => !DMG.has(strip(c.orderNumber))).map(c => `${c.poNumber}:${strip(c.orderNumber)}:${r2(c.totalCost)}/${r2(c.allocatedPayments)}/${c.status}`).sort() };
  for (const s of ['supa', 'supc']) { const l = (await req('GET', `/api/v1/supplier-ledger/${s}`)).j; const st = (await req('GET', `/api/v1/finance/statement?kind=supplier&id=${s}`)).j; const b = (ap.bySupplier || []).find(x => x.supplierId === s) || {};
    out[s] = [r2(b.committed), r2(b.paid), r2(b.payable), r2(l.summary.totalCommitted), r2(l.summary.overallBalance), (l.components || []).map(c => `${c.componentId}:${r2(c.totalCost)}/${r2(c.allocatedPayments)}`).join(','), r2(st.currentBalance), (st.rows || []).length]; }
  return out;
};
// measured on v1.0001341 round 2 (8f7c735, the code before this fix) with the same data: the fix must read them identically
const R2_OUTSIDE_R = {"rows":["ORD-A1/supa:228/0","ORD-A2/supb:171/0","ORD-A3/supa:114/0","ORD-A8/supc:342/0","ORD-B1/supa:1140/0","ORD-B2/supb:684/0","ORD-B3/supc:342/342","ORD-J1/supb:136.8/0","ORD-J3/supa:68.4/0","ORD-L2/supb:68.4/0","ORD-Q3/supb:228/0","ORD-Q4/supb:228/0","ORD-Q5/supb:228/0","ORD-Q6/supb:228/0","ORD-Q7/supb:228/0","ORD-Q8/supb:228/0","ORD-R1/supa:45.6/0","ORD-S4/supb:228/228","ORD-SJ/supb:228/0","ORD-U1/supc:34.2/0"],"supb":["PO-A2-1:ORD-A2:171/0/ORDERED","PO-B2-1:ORD-B2:684/0/RECEIVED","PO-J1-1:ORD-J1:136.8/0/RESERVED","PO-L2-1:ORD-L2:68.4/0/ORDERED","PO-Q3-1:ORD-Q3:228/0/ORDERED","PO-Q4-1:ORD-Q4:228/0/ORDERED","PO-Q5-1:ORD-Q5:228/0/ORDERED","PO-Q6-1:ORD-Q6:228/0/ORDERED","PO-Q7-1:ORD-Q7:228/0/ORDERED","PO-Q8-1:ORD-Q8:228/0/ORDERED","PO-S4-1:ORD-S4:228/228/DEPLETED","PO-SJ-1:ORD-SJ:228/0/ORDERED"],"supa":[1596,0,1596,1596,1596,"a_buy:228/0,a3_rec:114/0,b1:1140/0,j3_buy:68.4/0,r1_buy:45.6/0",1596,5],"supc":[718.2,342,376.2,718.2,376.2,"b3:342/342,a8_buy:342/0,u1_buy:34.2/0",376.2,4]};

const owedDmg = (v) => v.owed.filter(x => DMG.has(strip(x[1]))).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const overpaid = (L) => L.filter(c => r2(c.allocatedPayments) > r2(c.totalCost) + 0.004).map(c => [c.poNumber, c.orderNumber]);

{ const o0 = await outsideR();
  check('FB4030', 'R-1 older data: everything outside the ten damaged stock orders (AP rows of the other orders, the Beta Metals ledger rows of the other POs incl. the DEPLETED control PO-S4-1, Alpha Parts / Gamma Tools AP, ledger and statement) reads exactly as v1.0001341 round 2 (8f7c735) read it; ORD-S5, which holds its 5 units back with no used units recorded (base hard delete), stays not owed as stored',
    same(o0, R2_OUTSIDE_R) && !o0.rows.some(r => r.startsWith('ORD-S5/')), { o0 }); }
const v0 = await views(); const L0 = await ledRows();
const PAID = [['PO-RQ1-1', 'ORD-RQ1'], ['PO-RQ2-1', 'ORD-RQ2'], ['PO-S1-1', 'ORD-S1'], ['PO-Q1-1', 'ORD-Q1'], ['PO-S2-1', 'ORD-S2'], ['PO-S3-1', 'ORD-S3'], ['PO-Q2-1', 'ORD-Q2']];
check('FB4031', 'R-2 paid before use (PO-RQ1-1 user rolled back, PO-RQ2-1 used entry removed, PO-S1-1, PO-Q1-1 bought in transit, PO-S2-1 with 2 units still held by ORD-V3, PO-S3-1 stock order saved after a cancel, PO-Q2-1 the NEW variant): each reads its stock order 228/228 (5 used units x 40 + 14%) with status DEPLETED in the supplier ledger, nothing owed on it',
  PAID.every(([po, o]) => poOf(v0, po) === `${o}:228/228` && statusOf(L0, po) === 'DEPLETED') && !v0.owed.some(x => PAID.some(p => p[0] === x[0])), { po: PAID.map(([po]) => [po, poOf(v0, po), statusOf(L0, po)]), owed: v0.owed });
check('FB4032', 'R-3 partly paid PO-RQ4-1 reads 228/100 (128 owed), unpaid PO-RQ5-1 228/0 (228 owed), paid after use PO-RQ3-1 228/0 (228 owed: the old rollback of ORD-W3 released its payment to the wallet); no other damaged PO is owed',
  poOf(v0, 'PO-RQ4-1') === 'ORD-RQ4:228/100' && poOf(v0, 'PO-RQ5-1') === 'ORD-RQ5:228/0' && poOf(v0, 'PO-RQ3-1') === 'ORD-RQ3:228/0' &&
  same(owedDmg(v0), [['PO-RQ3-1', 'ORD-RQ3', 228], ['PO-RQ4-1', 'ORD-RQ4', 128], ['PO-RQ5-1', 'ORD-RQ5', 228]]), { owed: owedDmg(v0), rq: [poOf(v0, 'PO-RQ3-1'), poOf(v0, 'PO-RQ4-1'), poOf(v0, 'PO-RQ5-1')] });
{ const st = {}; for (const id of ['orq1', 'orq2', 'orq3', 'orq4', 'orq5', 'os1', 'os2', 'os3', 'oq1', 'oq2']) st[id] = await stored(id);
  check('FB4033', 'R-4 the views agree (statement = AP, position AP = AP, ledger committed = AP committed, Account Status wallet = its rows = position, paid out 2,224 = 1,924 on POs + 300 wallet); the supplier general wallet is 300.00 (72.00 paid naming no PO + the 228.00 the old rollback released), none of the damaged POs\' money is wallet; reading rewrote nothing (the parts stay stored NEW / PENDING_OFFER with quantity 0)',
    agree(v0) && v0.posGen === 300 && v0.asGen === 300 && v0.out === 2224 && v0.apPaid === 1924 && Object.entries(st).every(([id, s]) => s && s[0] === (id === 'oq2' ? 'NEW' : 'PENDING_OFFER') && s[1] === 0), { v0, st }); }
{ const m = await import(APP + '/shared/arap.js'); const os = await orders(), sps = await pays();
  const vw = m.supplierAllocViewAP(os, sps), cp = m.computePayables({ orders: os, supplierPayments: sps, suppliers: [], ledger: [] }); const b = (cp.bySupplier || []).find(x => x.supplierId === 'supb') || {};
  const pc = vw.perComp; const want = { rq1: 228, rq2: 228, rq4: 100, s1: 228, q1: 228, s2: 228, s3: 228, q2: 228 };
  check('FB4034', 'R-5 the shared view the Finance screen reads (supplier PO view and equation) gives the same: money counted on rq1 228, rq2 228, rq4 100, s1 228, q1 228, s2 228, s3 228, q2 228, no supplier money beyond what is owed (0), Beta Metals committed 5,164.20 / paid 1,924 as the server AP',
    Object.entries(want).every(([k, x]) => r2(pc[k]) === x) && r2(vw.excessTotal) === 0 && r2((cp.stockPoExcess || {}).total) === 0 && r2(b.committed) === v0.apComm && r2(b.paid) === v0.apPaid, { pc, ex: vw.excessTotal, b: [b.committed, b.paid] }); }
// actions on such records
{ const sp = (await pays()).find(p => p.poNumber === 'PO-RQ3-1' && r2(p.unallocatedAdvance) === 228); const r = sp ? await req('POST', `/api/v1/supplierPayments/${sp.id}/allocate`, { poNumber: 'PO-RQ3-1' }, 'fin1') : { s: 0, j: null };
  const v = await views();
  check('FB4035', 'R-6 Allocate: the 228.00 the old rollback released from PO-RQ3-1 (paid after use) is allocated to PO-RQ3-1 from the payment: 228.00 on ORD-RQ3, nothing left unallocated; PO-RQ3-1 reads 228/228, the wallet falls by 228 to 72, the views agree',
    r.s === 200 && r.j && same((r.j.allocations || []).map(a => [a.orderNumber, r2(a.amount)]), [['ORD-RQ3', 228]]) && r2(r.j.unallocatedAdvance) === 0 && poOf(v, 'PO-RQ3-1') === 'ORD-RQ3:228/228' && v.posGen === 72 && agree(v), { r: brief(r), al: r.j && r.j.allocations, v }); }
{ const p = await pay(128, 'poNumber', 'PO-RQ4-1'); const v = await views();
  check('FB4036', 'R-7 record payment of 128 naming the partly paid PO-RQ4-1: 128 on ORD-RQ4, no advance; PO-RQ4-1 reads 228/228, wallet unchanged (72), the views agree',
    p.s === 200 && same(p.al, [['ORD-RQ4', 128]]) && p.adv === 0 && poOf(v, 'PO-RQ4-1') === 'ORD-RQ4:228/228' && v.posGen === 72 && agree(v), { p, v }); }
{ const v1 = await views(); const p = await pay(300, 'poNumber', 'PO-RQ5-1'); const v = await views(); const L = await ledRows();
  const onRq5 = r2(p.al.filter(a => a[0] === 'ORD-RQ5').reduce((t, a) => t + a[1], 0)), rest = r2(p.al.filter(a => a[0] !== 'ORD-RQ5').reduce((t, a) => t + a[1], 0) + p.adv);
  check('FB4037', 'R-8 overpay: record payment of 300 naming the unpaid PO-RQ5-1: exactly 228 on ORD-RQ5, the other 72 follows the auto-cover / wallet rule (never on ORD-RQ5); PO-RQ5-1 reads 228/228, no PO reads more paid than it is worth, paid out +300 counted once, the views agree',
    p.s === 200 && onRq5 === 228 && rest === 72 && poOf(v, 'PO-RQ5-1') === 'ORD-RQ5:228/228' && !overpaid(L).length && v.out === r2(v1.out + 300) && agree(v), { p, v, over: overpaid(L) }); }
{ const v1 = await views(); const p = await pay(100, 'poNumber', 'PO-RQ1-1'); const v = await views();
  check('FB4038', 'R-9 record payment of 100 naming the fully paid PO-RQ1-1: nothing on ORD-RQ1 (no second payment of the same used units; the 100 follows the auto-cover / wallet rule); PO-RQ1-1 stays 228/228, paid out +100 counted once, the views agree',
    p.s === 200 && !p.al.some(a => a[0] === 'ORD-RQ1') && poOf(v, 'PO-RQ1-1') === 'ORD-RQ1:228/228' && v.out === r2(v1.out + 100) && r2(v.apPaid + v.posGen) === r2(v1.apPaid + v1.posGen + 100) && agree(v), { p, v }); }
{ const v1 = await views(); const r = await req('POST', '/api/v1/supplierRefunds', { supplierId: 'supb', amount: 50, moneyAccount: 'ma_bank', date: '2026-12-13' }, 'fin1'); const v = await views();
  check('FB4039', 'R-10 supplier refund of 50 from Beta Metals: the wallet falls by 50, money counted on POs is unchanged (the damaged POs keep their paid money), paid out -50, the views agree',
    (r.s === 200 || r.s === 201) && v.posGen === r2(v1.posGen - 50) && v.apPaid === v1.apPaid && v.out === r2(v1.out - 50) && PAID.every(([po, o]) => poOf(v, po) === `${o}:228/228`) && agree(v), { r: brief(r), v1, v }); }
{ const v1 = await views(); const s0 = await stored('orq2'); const r = await act('ow2', 'hard-delete-order', {}); const v = await views(); const s = await stored('orq2'); const L = await ledRows();
  check('FB4040', 'R-11 hard delete of ORD-W2 (it used all 5 units of rq2, its used entry was removed before): the 5 used units stay used (supervisor decision 2026-12-14), the stock part stays as stored (PENDING_OFFER 0/0/0, the older used-up shape) and still reads DEPLETED; PO-RQ2-1 stays 228/228 (status DEPLETED), the wallet and paid money unchanged, the views agree',
    r.s === 200 && same(s0, s) && same(s, ['PENDING_OFFER', 0, 0, 0]) && poOf(v, 'PO-RQ2-1') === 'ORD-RQ2:228/228' && statusOf(L, 'PO-RQ2-1') === 'DEPLETED' && !v.owed.some(x => x[0] === 'PO-RQ2-1') && v.posGen === v1.posGen && v.apPaid === v1.apPaid && agree(v), { r: brief(r), s0, s, st: statusOf(L, 'PO-RQ2-1'), v }); }
{ const v1 = await views(); const r = await act('ov3', 'rollback-to-logged', {}); const v = await views(); const s = await stored('os2'); const L = await ledRows();
  check('FB4041', 'R-12 units another order held come back: rollback of ORD-V3 (held 2 unused units of s2, whose other 3 units ORD-V2 used): the stock part takes its kept status RECEIVED holding 2 (stored RECEIVED 2/0/2); PO-S2-1 stays 228/228 (3 used + 2 in stock), the wallet and paid money unchanged, the views agree',
    r.s === 200 && same(s, ['RECEIVED', 2, 0, 2]) && poOf(v, 'PO-S2-1') === 'ORD-S2:228/228' && statusOf(L, 'PO-S2-1') === 'RECEIVED' && v.posGen === v1.posGen && v.apPaid === v1.apPaid && agree(v), { r: brief(r), s, v }); }
{ const v1 = await views(); const s0 = await stored('os3'), c0 = await stored('os4'); const r = await act('ov4', 'rollback-to-logged', {}); const rc = await act('ov5', 'rollback-to-logged', {}); const v = await views(); const s = await stored('os3'), c = await stored('os4');
  check('FB4042', 'R-13 reopen of the cancelled ORD-V4 (rollback to Logged; it used all 5 units of s3 and ORD-S3 was saved after that cancel) gives what the reopen of the control ORD-V5 (DEPLETED s4) gives: the used entry leaves the order, its 5 used units stay used, the stock parts stay as stored (s3 PENDING_OFFER 0/0/0 read DEPLETED, s4 DEPLETED 0/0/0); PO-S3-1 and PO-S4-1 stay 228/228, the wallet and paid money unchanged, the views agree',
    r.s === 200 && rc.s === 200 && same(s, s0) && same(c, c0) && same(c, ['DEPLETED', 0, 0, 0]) && poOf(v, 'PO-S3-1') === 'ORD-S3:228/228' && poOf(v, 'PO-S4-1') === 'ORD-S4:228/228' && v.posGen === v1.posGen && v.apPaid === v1.apPaid && agree(v), { r: brief(r), rc: brief(rc), s0, s, c, v });
  const r2b = await act('ov4', 'reject-order', {}); const w = await views(); const s2 = await stored('os3');
  check('FB4043', 'R-14 cancel of the reopened ORD-V4 again (no entry left on it): nothing moves, s3 stays as stored; PO-S3-1 stays 228/228, the wallet and paid money unchanged, the views agree',
    r2b.s === 200 && same(s2, s0) && poOf(w, 'PO-S3-1') === 'ORD-S3:228/228' && w.posGen === v.posGen && w.apPaid === v.apPaid && agree(w), { r: brief(r2b), s2, w }); }
{ const v1 = await views(); const s0 = await stored('os1'); const a = await act('ov1', 'reject-order', {}); const b = await act('ov1', 'rollback-to-logged', {}); const v = await views(); const s = await stored('os1');
  check('FB4044', 'R-15 cancel, then reopen, of the rolled-back ORD-V1 (it used all 5 units of s1, nothing left on it): nothing moves: s1 stays as stored, PO-S1-1 stays 228/228, the wallet and paid money unchanged, the views agree',
    a.s === 200 && b.s === 200 && same(s, s0) && poOf(v, 'PO-S1-1') === 'ORD-S1:228/228' && v.posGen === v1.posGen && v.apPaid === v1.apPaid && agree(v), { a: brief(a), b: brief(b), s0, s, v }); }
{ const s0 = await stored('orq4'); const r = await act('orq4', 'rollback-to-logged', {}); const c = await act('os4', 'rollback-to-logged', {}); const s = await stored('orq4'); const v = await views();
  check('FB4045', 'R-16 rollback of the stock order ORD-RQ4 to Logged (its part is such an older used-up part) is refused like the rollback of the control ORD-S4 (DEPLETED): both answer 400 "active supplier PO"; nothing changed, PO-RQ4-1 stays 228/228, the views agree',
    r.s === 400 && c.s === 400 && /active supplier PO/.test(String(r.j && r.j.error)) && /active supplier PO/.test(String(c.j && c.j.error)) && same(s, s0) && poOf(v, 'PO-RQ4-1') === 'ORD-RQ4:228/228' && agree(v), { r: brief(r), c: brief(c), s0, s }); }
{ const v1 = await views(); const r = await act('orq1', 'reject-order', {}); const v2 = await views(); const c = await act('os4', 'reject-order', {}); const v3 = await views(); const L = await ledRows();
  const d1 = r2(v2.posGen - v1.posGen), d2 = r2(v3.posGen - v2.posGen);
  check('FB4046', 'R-17 cancel of the stock order ORD-RQ1 (its part is such an older used-up part) gives the same as the cancel of the control ORD-S4 (DEPLETED): each PO is kept as a delivered PO on the cancelled order (228 owed, ledger status DEPLETED) and the money paid on it moves the same way (wallet change equal); the views agree after each',
    r.s === 200 && c.s === 200 && poOf(v3, 'PO-RQ1-1').startsWith('rej_ORD-RQ1:228/') && poOf(v3, 'PO-S4-1').startsWith('rej_ORD-S4:228/') && statusOf(L, 'PO-RQ1-1') === 'DEPLETED' && statusOf(L, 'PO-S4-1') === 'DEPLETED' &&
    poOf(v3, 'PO-RQ1-1').split('/')[1] === poOf(v3, 'PO-S4-1').split('/')[1] && d1 === d2 && agree(v2) && agree(v3), { r: brief(r), c: brief(c), d1, d2, rq1: poOf(v3, 'PO-RQ1-1'), s4: poOf(v3, 'PO-S4-1') }); }
// R-19 (FB4051): the reading needs all of it: a PO number (a never-ordered part has none: PO cancel / revert delete it) and used units
// recorded. Two in-memory copies of the stored orders, LABELED HAND EDITS of the copy only (nothing is sent to the server): (a) rq5 with its
// PO number taken away (the never-ordered shape), (b) the used-units records of rq5 taken away. Each must read rq5 as stored (not owed).
try { const m = await import(APP + '/shared/arap.js'); const ah = await import(APP + '/shared/allocHeld.js'); const os = await orders(), sps = await pays();
  const supb = (list) => r2(((m.computePayables({ orders: list, supplierPayments: sps, suppliers: [], ledger: [] }).bySupplier || []).find(x => x.supplierId === 'supb') || {}).committed);
  const cp = () => JSON.parse(JSON.stringify(os)); const rq5 = (list) => list.find(o => o.id === 'orq5').items[0].components[0];
  const a = cp(); delete rq5(a).poNumber; const b = cp(); b.forEach(o => { if (Array.isArray(o.allocUsedKept)) o.allocUsedKept = o.allocUsedKept.filter(r => !(r && r.stockOrderId === 'orq5')); });
  const st = (list) => ah.partStatusAP(ah.ownRowAllocIndex(list), list.find(o => o.id === 'orq5'), rq5(list));
  const base = supb(os), ca = supb(a), cb = supb(b), sa = st(a), sb = st(b), s0 = st(os), stored0 = rq5(os).status;
  check('FB4051', 'R-19 a genuinely never-ordered part does not become debt: the same rq5 (stored PENDING_OFFER, quantity 0) read as DEPLETED with its PO number and used units recorded, but as stored (PENDING_OFFER, not owed: Beta Metals committed 228 lower) once its PO number is taken away (never ordered) or once no used units are recorded (in-memory copies only, nothing sent)',
    stored0 === 'PENDING_OFFER' && s0 === 'DEPLETED' && sa === 'PENDING_OFFER' && sb === 'PENDING_OFFER' && ca === r2(base - 228) && cb === r2(base - 228), { stored0, s0, sa, sb, base, ca, cb }); } catch (e) { check('FB4051', 'R-19 a genuinely never-ordered part does not become debt', false, String(e && e.message || e)); }
{ const v = await views(); const L = await ledRows();
  check('FB4047', 'R-18 after every action: the views agree, paid out = money counted on POs + supplier general wallet, no PO reads more paid than it is worth',
    agree(v) && r2(v.apPaid + v.posGen) === v.out && !overpaid(L).length, { v, over: overpaid(L) }); }
