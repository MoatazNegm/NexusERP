// FB3710 section D2 (ERP-MFG-RELEASE-PO-AP-DROP round 2, M2) server checks against ONE private test server (made-up data, seed.mjs).
// Started by launch.sh (BASE, APP_DIR). After a PO lot release, the part's quantity + released units is the PO lot: a later quantity
// change on any client route (update-component, order save, line edit) moves units between the two, never counts them twice, and a
// quantity above the PO lot is refused. Prints PASS/FAIL lines only.
const B = process.env.BASE, APP = process.env.APP_DIR;
const results = [];
const check = (sid, name, cond, info = '') => { results.push(!!cond); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ap = async (u = 'fin1') => { const r = await req('GET', '/api/v1/ap', undefined, u); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = x.payable; }); return { s: r.s, total: r.j && r.j.total, by, rows: (r.j && r.j.byOrderSupplier) || [] }; };
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (id) => (await orders()).find(o => o.id === id);
const part = async (oid, cid) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === cid) return c; return null; };
const slc = async (sid, cid, u = 'fin1') => { const r = await req('GET', '/api/v1/supplier-ledger/' + sid, undefined, u); return ((r.j && r.j.components) || []).find(c => c.componentId === cid) || null; };
const stmt = async (sid, u = 'fin1') => req('GET', `/api/v1/finance/statement?kind=supplier&id=${sid}&from=2026-01-01&to=2026-12-31`, undefined, u);
const r2 = (v) => Math.round(Number(v) * 100) / 100;
const pr = (c) => c && [c.quantity, c.poReleasedQty];
const saveWith = async (oid, cid, q, extra = {}) => { const o = JSON.parse(JSON.stringify(await order(oid))); o.items.forEach(it => (it.components || []).forEach(c => { if (c && c.id === cid) Object.assign(c, { quantity: q }, extra); })); return req('PUT', `/api/v1/orders/${oid}`, o); };
const lineWith = async (oid, iid, cid, q) => { const o = await order(oid); const line = JSON.parse(JSON.stringify(o.items.find(i => i.id === iid))); line.components.find(c => c.id === cid).quantity = q; return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, line); };
const ok3 = (rr) => rr.s === 400 && /^Refused: .*above that PO/.test(String(rr.j && rr.j.error)) && /PO-B1-1/.test(String(rr.j && rr.j.error)) && /[؀-ۿ]/.test(String(rr.j && rr.j.errorAr));

// B1 release: PO-B1-1 delivered 4 x 250, 2 used by hand, production 2 of 2 with release (quantity 2, 2 released)
const rel = [(await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 })).s, (await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true })).s];
const p0 = await part('ob1', 'b1'); const a0 = await ap();
// D7: update-component raise inside the released units
const u7 = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 3 } });
const p7 = await part('ob1', 'b1'); const a7 = await ap(); const l7 = await slc('supa', 'b1');
check('FB3737', 'D7 update-component raise inside the released units (ORD-B1 b1 after the release: quantity 2, 2 released; quantity 3): 200, quantity 3 with 1 released unit left; Alpha Parts payable stays 1,482 (not 1,767), ledger part b1 total 1,140 with nothing pending',
  rel.join() === '200,200' && pr(p0).join() === '2,2' && a0.by['Alpha Parts'] === 1482 && u7.s === 200 && pr(p7).join() === '3,1' && a7.by['Alpha Parts'] === 1482 && l7 && Math.abs(l7.totalCost - 1140) < 0.01 && l7.pendingQty === 0,
  { rel, p0: pr(p0), u7: [u7.s, u7.j && u7.j.error], p7: pr(p7), alpha: [a0.by['Alpha Parts'], a7.by['Alpha Parts']], l7: l7 && [l7.totalCost, l7.pendingQty] });
// D8: order save raise up to the PO lot
const s8 = await saveWith('ob1', 'b1', 4);
const p8 = await part('ob1', 'b1'); const a8 = await ap(); const l8 = await slc('supa', 'b1');
check('FB3738', 'D8 order save raising b1 to the PO lot (PUT /api/v1/orders/ob1 with quantity 4): 200, quantity 4, 0 released; Alpha Parts payable 1,482 and ledger b1 total 1,140 with nothing pending (before the fix: 2,052 and 1,710 with 2 pending on a PO of 4 fully delivered)',
  s8.s === 200 && pr(p8).join() === '4,0' && a8.by['Alpha Parts'] === 1482 && l8 && Math.abs(l8.totalCost - 1140) < 0.01 && l8.pendingQty === 0,
  { s8: [s8.s, s8.j && s8.j.error], p8: pr(p8), alpha: a8.by['Alpha Parts'], l8: l8 && [l8.totalCost, l8.pendingQty] });
// D9: above the PO lot on all three routes
const r9a = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 5 } });
const r9b = await saveWith('ob1', 'b1', 6);
const r9c = await lineWith('ob1', 'ib1', 'b1', 5);
const p9 = await part('ob1', 'b1'); const a9 = await ap();
check('FB3739', 'D9 a raise above the PO lot is refused on every route: update-component quantity 5, order save 6 and line edit 5 each answer 400 with an English text naming PO-B1-1 and an Arabic text; nothing changed (quantity 4, 0 released, Alpha Parts payable 1,482)',
  ok3(r9a) && ok3(r9b) && ok3(r9c) && pr(p9).join() === '4,0' && a9.by['Alpha Parts'] === 1482,
  { a: [r9a.s, String(r9a.j && r9a.j.error).slice(0, 160)], b: [r9b.s, String(r9b.j && r9b.j.error).slice(0, 160)], c: [r9c.s, String(r9c.j && r9c.j.error).slice(0, 160)], p9: pr(p9), alpha: a9.by['Alpha Parts'] });
// D10: paid lot, line edit raise
const rel3 = [(await act('ob3', 'consume-factory-component', { itemId: 'ib3', compId: 'b3', qty: 1 })).s, (await act('ob3', 'register-manufacturing', { itemId: 'ib3', qty: 1, confirmRelease: true })).s];
const p10a = await part('ob3', 'b3');
const e10 = await lineWith('ob3', 'ib3', 'b3', 3);
const p10 = await part('ob3', 'b3'); const a10 = await ap(); const l10 = await slc('supc', 'b3'); const st10 = await stmt('supc');
const row10 = a10.rows.find(r => r.orderId === 'ob3');
check('FB3740', 'D10 line edit raise on a lot paid in full before its release (ORD-B3 b3 3 x 100 on PO-B3-1 paid 342; 1 used, 2 released; line edit quantity 3): 200, quantity 3, 0 released; Gamma Tools payable 0 (before the fix 228), ORD-B3 AP row 342 committed = 342 paid, ledger b3 342, statement 0',
  rel3.join() === '200,200' && pr(p10a).join() === '1,2' && e10.s === 200 && pr(p10).join() === '3,0' && a10.by['Gamma Tools'] === 0 && row10 && r2(row10.committed) === 342 && r2(row10.paid) === 342 && l10 && Math.abs(l10.totalCost - 342) < 0.01 && st10.s === 200 && r2(st10.j.currentBalance) === 0,
  { rel3, p10a: pr(p10a), e10: [e10.s, e10.j && e10.j.error], p10: pr(p10), gamma: a10.by['Gamma Tools'], row10, l10: l10 && l10.totalCost, st: st10.j && st10.j.currentBalance });
// D11: a lowering keeps the PO whole; raising back; the field stays server-owned; a part never released is untouched
const d11a = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 3 } });
const p11a = await part('ob1', 'b1'); const a11a = await ap();
const d11b = await lineWith('ob1', 'ib1', 'b1', 4);
const p11b = await part('ob1', 'b1');
const d11c = await saveWith('ob1', 'b1', 4, { poReleasedQty: 7 });
const p11c = await part('ob1', 'b1'); const a11 = await ap();
const d11d = await act('ob2', 'update-component', { itemId: 'ib2', compId: 'b2', updates: { notes: 'never released' } });
const p11d = await part('ob2', 'b2');
check('FB3741', "D11 a lowering keeps the PO whole and the units can come back: update-component b1 4 -> 3 gives 3 with 1 released (payable stays 1,482), a line edit back to 4 gives 4 with 0; an order save sending poReleasedQty 7 keeps 0; ORD-B2 b2 (fully used, never released) gets no released-units field from an update",
  d11a.s === 200 && pr(p11a).join() === '3,1' && a11a.by['Alpha Parts'] === 1482 && d11b.s === 200 && pr(p11b).join() === '4,0' && d11c.s === 200 && pr(p11c).join() === '4,0' && a11.by['Alpha Parts'] === 1482
  && d11d.s === 200 && p11d && !Object.prototype.hasOwnProperty.call(p11d, 'poReleasedQty') && p11d.notes === 'never released',
  { a: [d11a.s, pr(p11a), a11a.by['Alpha Parts']], b: [d11b.s, pr(p11b)], c: [d11c.s, d11c.j && d11c.j.error, pr(p11c)], alpha: a11.by['Alpha Parts'], d: [d11d.s, p11d && p11d.poReleasedQty] });
// D12: role variant
const aM = await ap('mgr1'), aA = await ap('adm1'), aF = await ap('fin1'); const lM = await slc('supa', 'b1', 'mgr1'); const stS = await stmt('supa', 'sales1');
const sR = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 9 } }, 'sales1');
const mR = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 9 } }, 'mgr1');
const p12 = await part('ob1', 'b1'); const a12 = await ap();
check('FB3742', 'D12 role variant: mgr1, adm1 and fin1 read the same AP total and mgr1 the ledger b1 total 1,140; sales1 is refused the supplier statement (403); a raise to 9 by sales1 and by mgr1 is refused (not 2xx) and changes nothing (b1 4 / 0, Alpha Parts 1,482)',
  aM.total === aF.total && aA.total === aF.total && aF.total === a11.total && lM && Math.abs(lM.totalCost - 1140) < 0.01 && stS.s === 403 && sR.s >= 400 && mR.s >= 400 && pr(p12).join() === '4,0' && a12.by['Alpha Parts'] === 1482,
  { totals: [aM.total, aA.total, aF.total, a11.total], lM: lM && lM.totalCost, stS: stS.s, sR: [sR.s, sR.j && String(sR.j.error).slice(0, 120)], mR: [mR.s, mR.j && String(mR.j.error).slice(0, 120)], p12: pr(p12) });
// D13: the shared functions (shared/allocHeld.js), used by processedOrderInternal on every route and by the three client routes
const { releasedLotAfter, settleReleasedRaise, poReleasedRaiseRefusal } = await import('file://' + APP + '/shared/allocHeld.js');
const ok13 = typeof releasedLotAfter === 'function' && typeof settleReleasedRaise === 'function' && typeof poReleasedRaiseRefusal === 'function';
let f = {};
if (ok13) {
  const st = { id: 'o1', internalOrderNumber: 'ORD-X', items: [{ id: 'i1', components: [{ id: 'p', quantity: 2, poReleasedQty: 2, source: 'CONSUMED', poNumber: 'PO-X' }, { id: 'n', quantity: 2, source: 'CONSUMED', poNumber: 'PO-N' }, { id: 's', quantity: 1, poReleasedQty: 3, source: 'STOCK' }] }] };
  const nw = (q, extra = []) => ({ id: 'o1', items: [{ id: 'i1', components: [{ id: 'p', quantity: q, poReleasedQty: 2, source: 'CONSUMED', poNumber: 'PO-X' }, { id: 'n', quantity: 9, source: 'CONSUMED', poNumber: 'PO-N' }, { id: 's', quantity: 4, poReleasedQty: 3, source: 'STOCK' }, ...extra] }] });
  const o1 = nw('3', [{ id: 'p', quantity: 5, source: 'CONSUMED', poNumber: 'PO-X' }]); settleReleasedRaise(st, o1);
  const o2 = nw(1); settleReleasedRaise(st, o2);
  f = { str: o1.items[0].components[0].poReleasedQty, copy: Object.prototype.hasOwnProperty.call(o1.items[0].components[3], 'poReleasedQty'), never: Object.prototype.hasOwnProperty.call(o1.items[0].components[1], 'poReleasedQty'), stock: o1.items[0].components[2].poReleasedQty,
        low: o2.items[0].components[0].poReleasedQty, over: releasedLotAfter(st.items[0].components[0], 5), same: releasedLotAfter(st.items[0].components[0], 2), txt: releasedLotAfter(st.items[0].components[0], 'abc'),
        refOver: !!poReleasedRaiseRefusal(st, nw(5).items), refIn: poReleasedRaiseRefusal(st, nw(4).items), refNever: poReleasedRaiseRefusal(st, [{ id: 'i1', components: [{ id: 'n', quantity: 50, source: 'CONSUMED', poNumber: 'PO-N' }] }]) };
}
check('FB3743', "D13 shared functions (shared/allocHeld.js): a raise sent as text '3' leaves 1 released; a lowering to 1 gives 3 released (the lot stays 4); a copy of the part and a part never released get no field; an own-stock part is left as it is; 5 is 1 over the lot of 4 and refused, 4 is not; the same quantity or a text quantity changes nothing; a part never released is never refused",
  ok13 && f.str === 1 && f.low === 3 && f.copy === false && f.never === false && f.stock === 3 && f.over && f.over.over === 1 && f.over.rel === 0 && f.same === null && f.txt === null && f.refOver === true && f.refIn === null && f.refNever === null,
  { ok13, f });

const n = results.filter(Boolean).length;
console.log(`API D ${n} of ${results.length} checks passed`);
process.exit(n === results.length ? 0 : 1);
