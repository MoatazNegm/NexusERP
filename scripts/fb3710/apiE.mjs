// FB3710 section E2 (round 3, C-NEW, money): a part bought on a supplier PO that production CONSUMED (it keeps its PO number) may not
// leave the order on any route that drops a part (remove-component, line delete, order save, line edit, set-production-type): before,
// each answered 200, the part was gone, Alpha Parts payable fell 1,482 -> 342 and the supplier ledger row went (1,140 owed lost).
// Own-stock consumed parts (no PO), parts never bought and CANCELLED PO parts stay removable; order cancel keeps the PO as before.
// Started by launch.sh (BASE) on ONE private test server (made-up data seed.mjs). Prints PASS/FAIL lines only.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info) => { results.push(!!cond); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 900))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ap = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = Math.round(Number(x.payable) * 100) / 100; }); return { total: r.j && Math.round(Number(r.j.total) * 100) / 100, by }; };
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const part = async (oid, cid) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === cid) return c; return null; };
const slc = async (sid, cid) => { const r = await req('GET', '/api/v1/supplier-ledger/' + sid, undefined, 'fin1'); return ((r.j && r.j.components) || []).find(c => c.componentId === cid) || null; };
const ar = (s) => /[؀-ۿ]/.test(String(s || ''));
const refused = (r, po) => r.s === 400 && String(r.j && r.j.error).includes(po) && /would drop or replace/.test(String(r.j && r.j.error)) && ar(r.j && r.j.errorAr);
const brief = (r) => [r.s, String((r.j && r.j.error) || '').slice(0, 160)];
const saveWithout = async (oid, cid) => { const o = JSON.parse(JSON.stringify((await order(oid)) || { items: [] })); o.items.forEach(it => { it.components = (it.components || []).filter(c => !(c && c.id === cid)); }); return req('PUT', `/api/v1/orders/${oid}`, o); };
const lineWithout = async (oid, iid, cid) => { const o = await order(oid); const it = o && (o.items || []).find(i => i.id === iid); if (!it) return { s: 0, j: { error: 'line not found' } }; const l = JSON.parse(JSON.stringify(it)); l.components = (l.components || []).filter(c => !(c && c.id === cid)); return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, l); };
const sh = (c) => c && [c.source, c.status, c.quantity, c.poReleasedQty || 0, c.poNumber || null];

// E8: consume + release ORD-B1, then remove-component on the consumed PO part
const ap0 = await ap();
const rel = [(await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 })).s, (await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true })).s];
const p1 = await part('ob1', 'b1'); const ap1 = await ap(); const l1 = await slc('supa', 'b1');
const r8 = await act('ob1', 'remove-component', { itemId: 'ib1', compId: 'b1' });
const p8 = await part('ob1', 'b1'); const ap8 = await ap(); const l8 = await slc('supa', 'b1');
check('FB3751', 'E8 remove-component on a consumed part bought on a PO (ORD-B1 b1, PO-B1-1 4 x 250 unpaid: 2 consumed, 2 released): 400 in English (names PO-B1-1) and Arabic, the part stays (CONSUMED, quantity 2, 2 released), Alpha Parts payable stays 1,482 (was 342) and the supplier ledger row of b1 stays 1,140',
  rel.join() === '200,200' && ap0.by['Alpha Parts'] === 1482 && sh(p1).join() === 'CONSUMED,Manufactured,2,2,PO-B1-1' && ap1.by['Alpha Parts'] === 1482 && refused(r8, 'PO-B1-1') && sh(p8).join() === sh(p1).join() && ap8.by['Alpha Parts'] === 1482 && l8 && Math.abs(l8.totalCost - 1140) < 0.01,
  { rel, ap0: ap0.by, p1: sh(p1), r8: brief(r8), p8: sh(p8), ap8: ap8.by, l1: l1 && l1.totalCost, l8: l8 && l8.totalCost });
// E9: line delete
const r9 = await req('DELETE', '/api/v1/orders/ob1/items/ib1');
const p9 = await part('ob1', 'b1'); const ap9 = await ap();
check('FB3752', 'E9 DELETE /api/v1/orders/ob1/items/ib1 (the line that holds the consumed PO part): 400 English and Arabic naming PO-B1-1; line and part stay; Alpha Parts payable 1,482, AP total unchanged',
  refused(r9, 'PO-B1-1') && sh(p9).join() === sh(p1).join() && ap9.by['Alpha Parts'] === 1482 && ap9.total === ap1.total, { r9: brief(r9), p9: sh(p9), ap9 });
// E10: order save without the part
const r10 = await saveWithout('ob1', 'b1');
const p10 = await part('ob1', 'b1'); const ap10 = await ap(); const l10 = await slc('supa', 'b1');
check('FB3753', 'E10 order save PUT /api/v1/orders/ob1 with every field as stored but without part b1: 400 English and Arabic naming PO-B1-1; part stays, Alpha Parts payable 1,482, supplier ledger row 1,140',
  refused(r10, 'PO-B1-1') && sh(p10).join() === sh(p1).join() && ap10.by['Alpha Parts'] === 1482 && l10 && Math.abs(l10.totalCost - 1140) < 0.01, { r10: brief(r10), p10: sh(p10), ap10: ap10.by });
// E11: line edit without the part, and set-production-type TRADING (it clears the parts of a manufacturing line)
const r11 = await lineWithout('ob1', 'ib1', 'b1');
const r11b = await act('ob1', 'set-production-type', { itemId: 'ib1', type: 'TRADING' });
const r11c = await act('ob1', 'rollback-to-logged', { reason: 'made-up rollback' });
const st11 = (await order('ob1')).status;
const p11 = await part('ob1', 'b1'); const ap11 = await ap(); const o11 = await order('ob1');
check('FB3754', 'E11 line edit PUT /api/v1/orders/ob1/items/ib1 without part b1: 400 English and Arabic naming PO-B1-1; set-production-type TRADING on the line (it clears the parts) and rollback-to-logged (it clears every part): each refused 400 naming PO-B1-1 (English and Arabic); order status unchanged, line still MANUFACTURING, part stays, Alpha Parts payable 1,482',
  refused(r11, 'PO-B1-1') && r11b.s === 400 && String(r11b.j && r11b.j.error).includes('PO-B1-1') && ar(r11b.j && r11b.j.errorAr) && r11c.s === 400 && String(r11c.j && r11c.j.error).includes('PO-B1-1') && ar(r11c.j && r11c.j.errorAr) && st11 === o11.status && st11 !== 'LOGGED' && o11 && (o11.items || [])[0] && o11.items[0].productionType === 'MANUFACTURING' && sh(p11).join() === sh(p1).join() && ap11.by['Alpha Parts'] === 1482,
  { r11: brief(r11), r11b: brief(r11b), r11c: brief(r11c), st11, type: o11 && (o11.items || [])[0] && o11.items[0].productionType, p11: sh(p11), ap11: ap11.by });
// E12: consumed without any release (ORD-B2 b2, PO-B2-1 2 x 300 all used) and its drop routes
const rel2 = [(await act('ob2', 'consume-factory-component', { itemId: 'ib2', compId: 'b2', qty: 2 })).s, (await act('ob2', 'register-manufacturing', { itemId: 'ib2', qty: 1, confirmRelease: true })).s];
const p12a = await part('ob2', 'b2'); const ap12a = await ap();
const r12 = [await act('ob2', 'remove-component', { itemId: 'ib2', compId: 'b2' }), await saveWithout('ob2', 'b2'), await req('DELETE', '/api/v1/orders/ob2/items/ib2')];
const p12 = await part('ob2', 'b2'); const ap12 = await ap();
check('FB3755', 'E12 a PO part consumed whole with no release (ORD-B2 b2, PO-B2-1 2 x 300, Beta Metals): remove-component, order save without it and line delete each 400 naming PO-B2-1 (English and Arabic); part stays CONSUMED 2; Beta Metals payable stays 855 (684 + 171)',
  rel2.join() === '200,200' && sh(p12a).join() === 'CONSUMED,Manufactured,2,0,PO-B2-1' && ap12a.by['Beta Metals'] === 855 && r12.every(r => refused(r, 'PO-B2-1')) && sh(p12).join() === sh(p12a).join() && ap12.by['Beta Metals'] === 855,
  { rel2, p12a: sh(p12a), r12: r12.map(brief), p12: sh(p12), ap12: ap12.by });
// E13: a consumed PO part paid in full (ORD-B3 b3, PO-B3-1 3 x 100 paid 342 by sp_b3): refused as a paid PROCUREMENT part is
const rel3 = [(await act('ob3', 'consume-factory-component', { itemId: 'ib3', compId: 'b3', qty: 1 })).s, (await act('ob3', 'register-manufacturing', { itemId: 'ib3', qty: 1, confirmRelease: true })).s];
const r13 = [await act('ob3', 'remove-component', { itemId: 'ib3', compId: 'b3' }), await lineWithout('ob3', 'ib3', 'b3')];
const p13 = await part('ob3', 'b3'); const ap13 = await ap(); const l13 = await slc('supc', 'b3');
const sps = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); const sp13 = (Array.isArray(sps.j) ? sps.j : []).find(x => x.id === 'sp_b3');
check('FB3756', 'E13 a consumed PO part paid in full (ORD-B3 b3, PO-B3-1 paid 342; 1 consumed, 2 released): remove-component and line edit without it both 400 naming PO-B3-1, as for a paid part still on PROCUREMENT; part stays, the 342 allocation to b3 stays, Gamma Tools payable 0 and its supplier ledger row 342',
  rel3.join() === '200,200' && r13.every(r => refused(r, 'PO-B3-1')) && sh(p13).join() === 'CONSUMED,Manufactured,1,2,PO-B3-1' && (ap13.by['Gamma Tools'] || 0) === 0 && l13 && Math.abs(l13.totalCost - 342) < 0.01 && sp13 && (sp13.allocations || []).some(a => a.componentId === 'b3' && Number(a.amount) === 342),
  { rel3, r13: r13.map(brief), p13: sh(p13), ap13: ap13.by, l13: l13 && l13.totalCost, sp13: sp13 && sp13.allocations });
// E14: own-stock consumed part (no PO) stays removable
const rel4 = [(await act('ob4', 'consume-factory-component', { itemId: 'ib4', compId: 'b4', qty: 2 })).s, (await act('ob4', 'register-manufacturing', { itemId: 'ib4', qty: 1, confirmRelease: true })).s];
const p14a = await part('ob4', 'b4'); const ap14a = await ap();
const r14 = await act('ob4', 'remove-component', { itemId: 'ib4', compId: 'b4' });
const p14 = await part('ob4', 'b4'); const ap14 = await ap();
check('FB3757', 'E14 an own-stock part consumed by production (ORD-B4 b4, no supplier, no PO) is still removable as before: remove-component 200, the part is gone; AP total unchanged (it was never owed to a supplier)',
  rel4.join() === '200,200' && p14a && p14a.source === 'CONSUMED' && !p14a.poNumber && r14.s === 200 && p14 === null && ap14.total === ap14a.total, { rel4, p14a: sh(p14a), r14: brief(r14), p14: sh(p14), ap: [ap14a.total, ap14.total] });
// E15: parts never bought and a CANCELLED PO part stay removable (ORD-A1)
const r15 = [await act('oa1', 'remove-component', { itemId: 'ia1', compId: 'a_new' }), await act('oa1', 'remove-component', { itemId: 'ia1', compId: 'a_can' })];
const p15 = [await part('oa1', 'a_new'), await part('oa1', 'a_can'), await part('oa1', 'a_buy')]; const ap15 = await ap();
check('FB3758', 'E15 a part never bought (ORD-A1 a_new, NEW) and a part whose PO was cancelled (a_can, PO-A1-9 CANCELLED) are still removable: both remove-component 200 and gone; the bought part a_buy stays; AP total unchanged',
  r15.every(r => r.s === 200) && p15[0] === null && p15[1] === null && p15[2] && ap15.total === ap14.total, { r15: r15.map(brief), p15: p15.map(sh), ap: [ap14.total, ap15.total] });
// E16: role variant: management and sales on the consumed PO part
const r16 = [await act('ob1', 'remove-component', { itemId: 'ib1', compId: 'b1' }, 'mgr1'), await act('ob1', 'remove-component', { itemId: 'ib1', compId: 'b1' }, 'sales1')];
const p16 = await part('ob1', 'b1'); const ap16 = await ap();
check('FB3759', 'E16 role variant: mgr1 (management) remove-component on b1: 400 with the same PO-B1-1 refusal; sales1: refused (400 or 403, roles unchanged); the part stays and Alpha Parts payable stays 1,482',
  refused(r16[0], 'PO-B1-1') && [400, 403].includes(r16[1].s) && sh(p16).join() === sh(p1).join() && ap16.by['Alpha Parts'] === 1482, { r16: r16.map(brief), p16: sh(p16), ap16: ap16.by });
// E17: order cancel keeps working: ORD-B1 cancelled, the consumed PO stays owed (kept PO)
const r17 = await act('ob1', 'reject-order', { reason: 'made-up cancel' });
const o17 = await order('ob1'); const p17 = await part('ob1', 'b1'); const ap17 = await ap(); const l17 = await slc('supa', 'b1');
check('FB3760', 'E17 order cancel still works: reject-order on ORD-B1 200, the order REJECTED; the consumed PO part is kept (keptOnOrderCancel, PO-B1-1) and still owed: Alpha Parts payable stays 1,482, supplier ledger row b1 1,140',
  r17.s === 200 && o17 && o17.status === 'REJECTED' && p17 && p17.keptOnOrderCancel === true && p17.poNumber === 'PO-B1-1' && ap17.by['Alpha Parts'] === 1482 && l17 && Math.abs(l17.totalCost - 1140) < 0.01,
  { r17: brief(r17), st: o17 && o17.status, p17: sh(p17), kept: p17 && p17.keptOnOrderCancel, ap17: ap17.by, l17: l17 && l17.totalCost });
const ok = results.filter(Boolean).length;
console.log(`API E ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
