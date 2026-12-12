// FB3710 section A (ERP-MFG-COMPLETE-UNBOUGHT-PARTS) server checks against ONE private test server (made-up data, seed.mjs).
// Started by launch.sh (BASE, APP_DIR). The checks run in order on the same data; production is driven through the app as adm1.
// One PASS / FAIL line per check.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const get = async (p, u = 'fin1') => { const r = await fetch(B + p, { headers: H(u) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const post = async (p, body, u = 'adm1') => { const r = await fetch(B + p, { method: 'POST', headers: H(u), body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = async (id, action, payload, u = 'adm1') => (await post(`/api/v1/orders/${id}/dispatch-action`, { action, payload }, u));
const acc = (pos, key) => { const a = ((pos.j && pos.j.accounts) || []).find(x => x && x.key === key); return a ? Number(a.balance) : null; };
const ap = async (u = 'fin1') => { const r = await get('/api/v1/ap', u); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = x.payable; }); return { s: r.s, total: r.j ? r.j.total : null, by, rows: (r.j && r.j.byOrderSupplier) || [] }; };
const orders = async () => { const r = await get('/api/v1/orders', 'adm1'); return Array.isArray(r.j) ? r.j : []; };
const parts = async () => { const m = {}; (await orders()).forEach(o => (o.items || []).forEach(it => (it.components || []).forEach(c => { if (c) m[c.id] = c; }))); return m; };
const stock = async () => { const r = await get('/api/v1/inventory', 'adm1'); const m = {}; (Array.isArray(r.j) ? r.j : []).forEach(i => { m[i.id] = i.quantityInStock; }); return m; };
const rcost = async (on) => { const r = await get('/api/v1/reports/orders', 'adm1'); const o = ((r.j && r.j.orders) || []).find(x => x.internalOrderNumber === on); return o ? o.totalRealCost : null; };
const slIds = async (sid) => { const r = await get('/api/v1/supplier-ledger/' + sid); return ((r.j && r.j.components) || []).map(c => c.componentId); };
const noUnknown = (a) => !Object.keys(a.by).some(n => /unknown/i.test(n)) && !a.rows.some(r => !r.supplierId);
const r2 = (v) => Math.round(Number(v) * 100) / 100;

// before production: AP 2,337 (Alpha Parts 1,482 = 228 + 114 + 1,140; Beta Metals 855 = 171 + 684), report cost of ORD-A1 300
const ar0 = await get('/api/v1/ar'); const ap0 = await ap(); const pos0 = await get('/api/v1/finance/position'); const cost0 = await rcost('ORD-A1');
const reg = await act('oa1', 'register-manufacturing', { itemId: 'ia1', qty: 1 });
const p1 = await parts(); const a1 = await ap(); const pos1 = await get('/api/v1/finance/position'); const cost1 = await rcost('ORD-A1');
const slb = await slIds('supb'); const sla = await slIds('supa');
const a1rows = a1.rows.filter(r => r.orderId === 'oa1');
const o1 = (await orders()).find(o => o.id === 'oa1');

check('FB3701', "A1 NEW part with a supplier picked (ORD-A1 'not bought, supplier picked' 1 x 300 of Beta Metals) when production completes (register-manufacturing 1 of 1 -> MANUFACTURING_COMPLETED): stays NEW; no AP row of Beta Metals on ORD-A1, Beta Metals payable stays 855 (was 855 + 342 + 57 = 1,254), not in the Beta Metals supplier ledger",
  reg.s === 200 && o1 && o1.status === 'MANUFACTURING_COMPLETED' && p1.a_new && p1.a_new.status === 'NEW' && ap0.by['Beta Metals'] === 855 && a1.by['Beta Metals'] === 855 && !a1rows.some(r => r.supplierId === 'supb') && !slb.includes('a_new') && !slb.includes('a_rfp'),
  { reg: reg.s, st: o1 && o1.status, a_new: p1.a_new && p1.a_new.status, beta: [ap0.by['Beta Metals'], a1.by['Beta Metals']], slb });
check('FB3702', "A2 CANCELLED PO part (ORD-A1 'cancelled PO part' 1 x 400 of Alpha Parts, PO-A1-9 cancelled) stays CANCELLED and does not come back payable: Alpha Parts payable stays 1,482 (was + 456 + 228 = 2,166), not in the Alpha Parts supplier ledger",
  p1.a_can && p1.a_can.status === 'CANCELLED' && ap0.by['Alpha Parts'] === 1482 && a1.by['Alpha Parts'] === 1482 && !sla.includes('a_can') && !sla.includes('a_awd'),
  { a_can: p1.a_can && p1.a_can.status, alpha: [ap0.by['Alpha Parts'], a1.by['Alpha Parts']], sla });
check('FB3703', "A3 RFP_SENT part (1 x 50 of Beta Metals) and PENDING_OFFER part with no supplier (1 x 100) keep their status; no 'Unknown' supplier (was 'Unknown' 114); /api/v1/ap total 2,337 before and after = finance position summary payables 2,337 (was 3,420 against 3,306)",
  p1.a_rfp && p1.a_rfp.status === 'RFP_SENT' && p1.a_pend && p1.a_pend.status === 'PENDING_OFFER' && noUnknown(a1) && ap0.total === 2337 && a1.total === 2337 && pos1.j && Number(pos1.j.summary.payables) === 2337,
  { a_rfp: p1.a_rfp && p1.a_rfp.status, a_pend: p1.a_pend && p1.a_pend.status, by: a1.by, total: [ap0.total, a1.total], payables: pos1.j && pos1.j.summary && pos1.j.summary.payables });
check('FB3704', "A4 AWARDED part with no PO issued (1 x 200 of Alpha Parts) stays AWARDED; ORD-A1 has exactly one AP row: Alpha Parts committed 228 (the bought bracket only; was 228 + 456 + 228 = 912)",
  p1.a_awd && p1.a_awd.status === 'AWARDED' && a1rows.length === 1 && a1rows[0].supplierId === 'supa' && r2(a1rows[0].committed) === 228,
  { a_awd: p1.a_awd && p1.a_awd.status, rows: a1rows.map(r => [r.supplierName, r.committed]) });
const s1 = await stock();
check('FB3705', "A5 bought part (ORD-A1 'bought bracket' 2 x 100 on PO-A1-1, received) and own-stock part ('stock washer' 1 x 100) become 'Manufactured' as before; the bracket stays payable 228 to Alpha Parts, the washer is consumed from stock (10 -> 9) and is no supplier payable",
  p1.a_buy && p1.a_buy.status === 'Manufactured' && p1.a_stk && p1.a_stk.status === 'Manufactured' && p1.a_stk.source === 'CONSUMED' && s1.inS === 9 && a1rows.some(r => r.supplierId === 'supa' && r2(r.committed) === 228) && noUnknown(a1),
  { a_buy: p1.a_buy && p1.a_buy.status, a_stk: p1.a_stk && [p1.a_stk.status, p1.a_stk.source], inS: s1.inS });
// a second pass on the completed order (update-component notes on the bracket) must not add the log line again
const logLine = (o) => ((o && o.logs) || []).filter(l => /keep their status and are not marked Manufactured/.test(String(l.message || '')));
const upd = await act('oa1', 'update-component', { itemId: 'ia1', compId: 'a_buy', updates: { notes: 'checked after completion' } });
const o1b = (await orders()).find(o => o.id === 'oa1'); const ll = logLine(o1b);
const names = ['not bought, supplier picked (NEW)', 'cancelled PO part (CANCELLED)', 'asked for offers (RFP_SENT)', 'waiting for an offer, no supplier (PENDING_OFFER)', 'awarded, no PO issued (AWARDED)'];
check('FB3706', 'A6 the order log names the five parts left as they are, once: one line naming each (with its status), and a later pass on the completed order (update-component notes) adds no second line; the five parts still keep their status',
  ll.length === 1 && names.every(n => ll[0].message.includes(n)) && !ll[0].message.includes('bought bracket') && upd.s === 200 && logLine(o1).length === 1,
  { n: ll.length, msg: ll[0] && ll[0].message, upd: upd.s });
check('FB3707', 'A7 report cost of ORD-A1 stays 300 (bought bracket 200 + stock washer 100; was 1,350) and the finance position Net VAT (summary taxes) is the same before and after completion (was -357 -> -504)',
  cost0 === 300 && cost1 === 300 && pos0.j && pos1.j && r2(pos0.j.summary.taxes) === r2(pos1.j.summary.taxes),
  { cost: [cost0, cost1], taxes: [pos0.j && pos0.j.summary.taxes, pos1.j && pos1.j.summary.taxes] });

// finish-production path
const fin = await act('oa2', 'finish-production', {});
const p2 = await parts(); const a2 = await ap();
check('FB3708', "A8 'finish-production' (ORD-A2 in MANUFACTURING -> MANUFACTURING_COMPLETED): the NEW part (1 x 500 of Beta Metals) stays NEW, the ordered rod on PO-A2-1 becomes 'Manufactured' and stays payable 171; Beta Metals payable stays 855 (was 855 + 570 = 1,425)",
  fin.s === 200 && p2.a2_new && p2.a2_new.status === 'NEW' && p2.a2_buy && p2.a2_buy.status === 'Manufactured' && a2.by['Beta Metals'] === 855 && a2.total === 2337 && a2.rows.some(r => r.orderId === 'oa2' && r2(r.committed) === 171),
  { fin: fin.s, a2_new: p2.a2_new && p2.a2_new.status, a2_buy: p2.a2_buy && p2.a2_buy.status, beta: a2.by['Beta Metals'] });
// part added after completion
const ac = await act('oa2', 'add-component', { itemId: 'ia2', component: { description: 'added after completion', quantity: 1, unitCost: 80, taxPercent: 14, source: 'PROCUREMENT', supplierId: 'supb', supplierName: 'Beta Metals' } });
const o2 = (await orders()).find(o => o.id === 'oa2'); const added = o2 && o2.items[0].components.find(c => c && c.description === 'added after completion');
const a3 = await ap();
check('FB3709', "A9 a part added to ORD-A2 after completion (add-component 1 x 80 of Beta Metals, no PO) keeps its new-part status (NEW), is no AP (Beta Metals stays 855, was + 91.20) and the completed order still holds the earlier NEW part as NEW",
  ac.s === 200 && added && added.status === 'NEW' && a3.by['Beta Metals'] === 855 && a3.total === 2337 && o2.items[0].components.find(c => c.id === 'a2_new').status === 'NEW',
  { ac: [ac.s, ac.j && ac.j.error], added: added && added.status, beta: a3.by['Beta Metals'] });
// trading lines moving to the hub
const tr = await act('oa3', 'update-component', { itemId: 'ia3', compId: 'a3_rec', updates: { notes: 'cable checked' } });
const o3 = (await orders()).find(o => o.id === 'oa3'); const p3 = await parts(); const a4 = await ap();
check('FB3710', "A10 trading line moves to the hub (ORD-A3 WAITING_SUPPLIERS -> IN_PRODUCT_HUB once its received cable is in): the received cable becomes 'Manufactured' (payable 114 kept), the NEW clip (1 x 60 Beta Metals) stays NEW and the cancelled tape (PO-A3-9) stays CANCELLED; AP total 2,337 (was + 68.40 + 45.60)",
  tr.s === 200 && o3 && o3.status === 'IN_PRODUCT_HUB' && p3.a3_rec.status === 'Manufactured' && p3.a3_new.status === 'NEW' && p3.a3_can.status === 'CANCELLED' && a4.total === 2337 && a4.rows.some(r => r.orderId === 'oa3' && r.supplierId === 'supa' && r2(r.committed) === 114) && !a4.rows.some(r => r.orderId === 'oa3' && r.supplierId === 'supb'),
  { tr: tr.s, st: o3 && o3.status, parts: [p3.a3_rec.status, p3.a3_new.status, p3.a3_can.status], total: a4.total });
// supplier payment naming the order
const sp = await post('/api/v1/supplierPayments', { supplierId: 'supb', amount: 342, orderId: 'oa1', moneyAccount: 'ma_bank' }, 'fin1');
const alloc = (sp.j && sp.j.allocations) || [];
check('FB3711', "A11 a supplier payment of 342 to Beta Metals naming ORD-A1 is NOT allocated to the never-bought part (before: all 342 went to 'not bought, supplier picked'): no allocation on ORD-A1; the money goes to the supplier's open POs elsewhere or stays as advance (allocated + advance = 342)",
  sp.s === 200 && !alloc.some(a => a.orderId === 'oa1' || a.componentId === 'a_new' || a.componentId === 'a_rfp') && r2(alloc.reduce((s, a) => s + Number(a.amount), 0) + Number(sp.j.unallocatedAdvance || 0)) === 342,
  { s: sp.s, alloc, adv: sp.j && sp.j.unallocatedAdvance });
// role variant
const aM = await ap('mgr1'), aA = await ap('adm1'), aF = await ap('fin1'); const pS = await get('/api/v1/finance/position', 'sales1'); const pM = await get('/api/v1/finance/position', 'mgr1');
const stS = await get('/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2026-12-31', 'sales1');
check('FB3712', 'A12 role variant: mgr1 (management), adm1 (admin) and fin1 (finance) read the same AP total with no Unknown and the same summary payables; sales1 is refused the financial position and the supplier statement (403) as before',
  aM.total === aF.total && aA.total === aF.total && noUnknown(aM) && pM.s === 200 && Number(pM.j.summary.payables) === aF.total && pS.s === 403 && stS.s === 403,
  { mgr: aM.total, adm: aA.total, fin: aF.total, pM: pM.s, pS: pS.s, stS: stS.s });
// neighbours
const ar1 = await get('/api/v1/ar'); const pos5 = await get('/api/v1/finance/position'); const a5 = await ap();
const stB = await get('/api/v1/finance/statement?kind=supplier&id=supb&from=2026-01-01&to=2026-12-31');
const stA = await get('/api/v1/finance/statement?kind=supplier&id=supa&from=2026-01-01&to=2026-12-31');
check('FB3713', 'A13 neighbours: /api/v1/ar total unchanged (no invoice); Cash / Bank -684 (seeded 342 + the 342 payment); summary payables = /api/v1/ap total = AP:supa + AP:supb + AP:supc; supplier statements of Alpha Parts and Beta Metals equal their AP accounts',
  ar0.s === 200 && ar1.s === 200 && ar0.j.total === ar1.j.total && acc(pos5, 'BANK') === -684 && Number(pos5.j.summary.payables) === a5.total
  && r2((acc(pos5, 'AP:supa') || 0) + (acc(pos5, 'AP:supb') || 0) + (acc(pos5, 'AP:supc') || 0)) === r2(a5.total) && stB.s === 200 && r2(stB.j.currentBalance) === r2(acc(pos5, 'AP:supb')) && stA.s === 200 && r2(stA.j.currentBalance) === r2(acc(pos5, 'AP:supa')),
  { ar: [ar0.j && ar0.j.total, ar1.j && ar1.j.total], bank: acc(pos5, 'BANK'), payables: pos5.j && pos5.j.summary.payables, ap: a5.total, apA: acc(pos5, 'AP:supa'), apB: acc(pos5, 'AP:supb'), stA: stA.j && stA.j.currentBalance, stB: stB.j && stB.j.currentBalance });

const ok = results.filter(r => r[1]).length;
console.log(`API A ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
