// FB3710 section G (round 5, money): a part bought on a supplier PO that production CONSUMED stays in the AP on two more routes.
// C-NEW-3 (ERP-CNEW3-ALTERQTY-CONSUMED): alter-line-item-qty (Technical Review 'Line Items to be Altered') lowered such a part with its
// line: ORD-B2 line ib2 1 -> 0 took b2 2 -> 0 (Beta Metals payable 855 -> 171), ORD-A1 line ia1 1 -> 0 took a_buy 2 -> 0 (Alpha Parts
// 1,482 -> 1,254). Now refused (400, English and Arabic, nothing changed); a part whose unused units production released still moves
// units from used to released inside its PO lot (the payable stays).
// C-NEW-4 (ERP-CNEW4-REJECT-CONSUMED): reject-order on an order whose consumed PO part was still RECEIVED / RESERVED / STOCKED (consumed
// by hand before register-manufacturing) deleted its PO number and supplier and set it IN_STOCK: Alpha Parts 1,482 -> 1,254, and the
// cancel released the used units' reservation a second time (another order's reservation on the same stock row fell). Now the part keeps
// its PO, supplier, status and figures, is marked kept, and nothing of it goes back to stock.
// Seed variant 'g' (seed.mjs): + ORD-A9 (own-stock part a9_stk, 1 reserved on stock row inA) and ORD-A8 (a8_buy 3 x 100 of Gamma Tools on
// PO-A8-1, unpaid, AP 342). Started by launch.sh (BASE) on ONE private test server. Prints PASS/FAIL lines only.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info) => { results.push(!!cond); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1400))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ap = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = Math.round(Number(x.payable) * 100) / 100; }); return { total: r.j && Math.round(Number(r.j.total) * 100) / 100, A: by['Alpha Parts'], Bm: by['Beta Metals'], G: by['Gamma Tools'] || 0 }; };
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const part = async (oid, cid) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === cid) return c; return null; };
const slc = async (sid, cid) => { const r = await req('GET', '/api/v1/supplier-ledger/' + sid, undefined, 'fin1'); const c = ((r.j && r.j.components) || []).find(c => c.componentId === cid); return c ? Math.round(Number(c.totalCost) * 100) / 100 : null; };
const inv = async (id) => { const r = await req('GET', '/api/v1/inventory'); const a = Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); const x = a.find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const ar = (s) => /[؀-ۿ]/.test(String(s || ''));
const refused = (r, po) => r.s === 400 && /^Refused/.test(String(r.j && r.j.error)) && String(r.j && r.j.error).includes(po) && ar(r.j && r.j.errorAr);
const brief = (r) => [r.s, String((r.j && r.j.error) || '').slice(0, 160)];
const sh = (c) => c && [c.source, c.status, c.quantity, c.poReleasedQty || 0, c.consumedQty || 0, c.receivedQty || 0, c.poNumber || null, c.supplierId || null, c.unitCost];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const alter = (oid, iid, q, u = 'adm1') => act(oid, 'alter-line-item-qty', { itemId: iid, newQty: q, reason: 'made-up alteration' }, u);

// production: ORD-B1 b1 2 used + 2 released, ORD-B2 b2 used whole, ORD-B3 b3 1 used + 2 released (paid), ORD-B4 own stock used,
// ORD-A1 a_buy consumed by hand (still RECEIVED), ORD-A8 a8_buy 1 of 3 used (source stays PROCUREMENT)
const prep = [
  (await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 })).s, (await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true })).s,
  (await act('ob2', 'consume-factory-component', { itemId: 'ib2', compId: 'b2', qty: 2 })).s, (await act('ob2', 'register-manufacturing', { itemId: 'ib2', qty: 1, confirmRelease: true })).s,
  (await act('ob3', 'consume-factory-component', { itemId: 'ib3', compId: 'b3', qty: 1 })).s, (await act('ob3', 'register-manufacturing', { itemId: 'ib3', qty: 1, confirmRelease: true })).s,
  (await act('ob4', 'consume-factory-component', { itemId: 'ib4', compId: 'b4', qty: 4 })).s,
  (await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'a_buy', qty: 2 })).s,
  (await act('oa8', 'consume-factory-component', { itemId: 'ia8', compId: 'a8_buy', qty: 1 })).s];
const ap0 = await ap();
const prepOk = prep.every(s => s === 200) && ap0.A === 1482 && ap0.Bm === 855 && ap0.G === 342;
if (!prepOk) console.log('PREP', JSON.stringify({ prep, ap0 }));

// G1: ORD-B2 line ib2 1 -> 0, b2 consumed whole (PO-B2-1 2 x 300, Beta Metals)
const b2a = sh(await part('ob2', 'b2')); const iB2a = await inv('inB2'); const l2a = await slc('supb', 'b2');
const r1 = await alter('ob2', 'ib2', 0);
const b2b = sh(await part('ob2', 'b2')); const ap1 = await ap(); const iB2b = await inv('inB2'); const l2b = await slc('supb', 'b2'); const o1 = await order('ob2');
check('FB3768', 'G1 alter-line-item-qty ORD-B2 line ib2 1 -> 0 with b2 consumed whole: refused 400 (English and Arabic, names PO-B2-1); b2 unchanged (CONSUMED, 2 used, PO-B2-1, Beta Metals); line not altered; Beta Metals payable 855, ledger row b2 684; stock row inB2 unchanged',
  prepOk && refused(r1, 'PO-B2-1') && same(b2a, b2b) && b2b[6] === 'PO-B2-1' && ap1.Bm === 855 && ap1.A === 1482 && l2a === 684 && l2b === 684 && same(iB2a, iB2b) && o1 && o1.items[0].alteredQty === undefined,
  { prep, ap0, r1: brief(r1), b2a, b2b, ap1, l2a, l2b, iB2a, iB2b, alt: o1 && o1.items[0].alteredQty });

// G2: ORD-A1 line ia1 1 -> 0, a_buy consumed by hand and still RECEIVED (PO-A1-1 2 x 100, Alpha Parts); the line's other parts unchanged
const o2a = await order('oa1'); const iAa = await inv('inA');
const r2 = await alter('oa1', 'ia1', 0);
const o2b = await order('oa1'); const ap2 = await ap(); const iAb = await inv('inA'); const la2 = await slc('supa', 'a_buy');
const ab2 = o2b && o2b.items[0].components.find(c => c.id === 'a_buy');
check('FB3769', 'G2 alter-line-item-qty ORD-A1 line ia1 1 -> 0 with a_buy consumed by hand (still RECEIVED): refused 400 (names PO-A1-1); every part of the line unchanged (a_buy 2, a_new, a_stk ...); Alpha Parts payable 1,482, ledger row a_buy 228; stock row inA unchanged',
  refused(r2, 'PO-A1-1') && o2a && o2b && same(o2a.items[0].components.map(sh), o2b.items[0].components.map(sh)) && ab2 && ab2.quantity === 2 && ab2.poNumber === 'PO-A1-1' && ap2.A === 1482 && la2 === 228 && same(iAa, iAb),
  { r2: brief(r2), a: o2a && o2a.items[0].components.map(sh), b: o2b && o2b.items[0].components.map(sh), ap2, la2, iAa, iAb });

// G3: role variant: mgr1 (management), fin1 (finance), sales1 (sales) send the same change on ORD-B2; never 200, nothing moves
const r3 = {}; for (const u of ['mgr1', 'fin1', 'sales1']) r3[u] = await alter('ob2', 'ib2', 0, u);
const b2c = sh(await part('ob2', 'b2')); const ap3 = await ap();
check('FB3770', 'G3 role variant: alter-line-item-qty ORD-B2 ib2 1 -> 0 as mgr1, fin1 and sales1: none answers 200 (400 refused or 403 by role); b2 unchanged; Beta Metals payable 855',
  Object.values(r3).every(r => r.s === 400 || r.s === 403) && r3.mgr1.s === 400 && refused(r3.mgr1, 'PO-B2-1') && same(b2a, b2c) && ap3.Bm === 855 && ap3.A === 1482,
  { r3: Object.fromEntries(Object.entries(r3).map(([k, r]) => [k, brief(r)])), b2c, ap3 });

// G4: released lots: ORD-B1 ib1 2 -> 1 (b1 2 used + 2 released, unpaid) and, as mgr1, ORD-B3 ib3 1 -> 0 (b3 paid in full).
// v1.0001335 (ERP-P1-LINE-LOWER-STOCK): both lines have units manufactured (2 and 1), so both are refused now (before: 200, and the used
// units went back to free stock: inB1 2 -> 3, inB3 2 -> 3); nothing moves, the PO lots and payables stay.
const r4a = await alter('ob1', 'ib1', 1);
const b14 = await part('ob1', 'b1'); const ap4a = await ap(); const lb1 = await slc('supa', 'b1');
const r4b = await alter('ob3', 'ib3', 0, 'mgr1');
const b34 = await part('ob3', 'b3'); const ap4 = await ap(); const lb3 = await slc('supc', 'b3');
check('FB3771', 'G4 released PO lots below the made units (v1.0001335): ORD-B1 ib1 2 -> 1 (2 made) refused 400 (b1 stays 2 used + 2 released = the lot of 4, Alpha Parts 1,482, ledger b1 1,140); as mgr1 ORD-B3 ib3 1 -> 0 (1 made) refused 400 (b3 stays 1 used + 2 released, paid lot: Gamma Tools payable unchanged, ledger b3 342)',
  refused(r4a, '2 units manufactured') && b14 && b14.quantity === 2 && b14.poReleasedQty === 2 && b14.poNumber === 'PO-B1-1' && ap4a.A === 1482 && lb1 === 1140 &&
  refused(r4b, '1 units manufactured') && b34 && b34.quantity === 1 && b34.poReleasedQty === 2 && b34.poNumber === 'PO-B3-1' && ap4.G === ap0.G && lb3 === 342 && ap4.Bm === 855,
  { r4a: brief(r4a), b14: sh(b14), ap4a, lb1, r4b: brief(r4b), b34: sh(b34), ap4, lb3 });

// G5: neighbours keep their old rules: issued not consumed a2_buy (ORDERED) refused as before; part-used a8_buy (PROCUREMENT) refused as
// before; own-stock part b4 used whole by hand (no PO): v1.0001335 refuses the line below the 4 used units (before: 200, b4 4 -> 0)
const r5a = await alter('oa2', 'ia2', 0); const r5b = await alter('oa8', 'ia8', 0); const r5c = await alter('ob4', 'ib4', 0);
const a8 = sh(await part('oa8', 'a8_buy')); const b45 = await part('ob4', 'b4'); const ap5 = await ap();
check('FB3772', 'G5 neighbours: ORD-A2 ia2 2 -> 0 with a2_buy ORDERED on PO-A2-1 refused 400 as before; ORD-A8 ia8 1 -> 0 with a8_buy used 1 of 3 (PO-A8-1) refused 400 as before; ORD-B4 ib4 1 -> 0 with own-stock b4 used whole by hand (no PO) refused 400 (4 units already used by production, v1.0001335), b4 stays 4; payables unchanged (Alpha 1,482, Beta 855, Gamma as before)',
  refused(r5a, 'PO-A2-1') && refused(r5b, 'PO-A8-1') && refused(r5c, '4 units already used by production') && b45 && b45.quantity === 4 && !b45.poNumber && a8 && a8[2] === 3 && a8[6] === 'PO-A8-1' && ap5.A === 1482 && ap5.Bm === 855 && ap5.G === ap0.G,
  { r5a: brief(r5a), r5b: brief(r5b), r5c: brief(r5c), a8, b45: sh(b45), ap5 });

// G6: edge: the same quantity sent back (1 -> 1, a restore) passes and changes nothing; a text quantity is refused as before
const r6a = await alter('ob2', 'ib2', 1); const r6b = await alter('ob2', 'ib2', 'abc');
const b26 = sh(await part('ob2', 'b2')); const ap6 = await ap();
check('FB3773', 'G6 edge: ORD-B2 ib2 1 -> 1 (same quantity, a restore) 200 and b2 unchanged; newQty "abc" refused 400 as before; Beta Metals payable 855',
  r6a.s === 200 && r6b.s === 400 && same(b2a, b26) && ap6.Bm === 855 && ap6.A === 1482,
  { r6a: brief(r6a), r6b: brief(r6b), b26, ap6 });

// G7: reject-order on ORD-A1 (a_buy consumed by hand, still RECEIVED); ORD-A9 holds 1 reserved unit on the same stock row inA
const iA7a = await inv('inA'); const ab7a = await part('oa1', 'a_buy');
const r7 = await act('oa1', 'reject-order', { reason: 'made-up cancel' });
const ab7 = await part('oa1', 'a_buy'); const ap7 = await ap(); const la7 = await slc('supa', 'a_buy'); const iA7 = await inv('inA'); const o7 = await order('oa1');
check('FB3774', 'G7 reject-order ORD-A1 with a_buy consumed by hand (RECEIVED): 200, REJECTED; a_buy keeps PO-A1-1, Alpha Parts, source CONSUMED, status RECEIVED, 2 used, and is marked kept; Alpha Parts payable 1,482, ledger row a_buy 228; stock row inA unchanged (ORD-A9 keeps its reserved unit, no used unit back in stock)',
  r7.s === 200 && o7 && o7.status === 'REJECTED' && ab7 && ab7.poNumber === 'PO-A1-1' && ab7.supplierId === 'supa' && ab7.supplierName === 'Alpha Parts' && ab7.source === 'CONSUMED' && ab7.status === ab7a.status && ab7.consumedQty === 2 && ab7.keptOnOrderCancel === true &&
  ap7.A === 1482 && la7 === 228 && same(iA7a, iA7) && iA7[1] >= 1,
  { r7: brief(r7), st: o7 && o7.status, ab7: sh(ab7), kept: ab7 && ab7.keptOnOrderCancel, ap7, la7, iA7a, iA7 });

// G8: reopen ORD-A1 (rollback-to-logged on the cancelled order): the kept PO moves to keptSupplierPos and stays owed; stock unchanged
const r8 = await act('oa1', 'rollback-to-logged', { reason: 'made-up reopen' });
const o8 = await order('oa1'); const ap8 = await ap(); const la8 = await slc('supa', 'a_buy'); const iA8 = await inv('inA');
const k8 = ((o8 && o8.keptSupplierPos) || []).find(c => c && c.id === 'a_buy');
check('FB3775', 'G8 reopen ORD-A1 (rollback-to-logged): 200; a_buy is in keptSupplierPos with PO-A1-1 (Alpha Parts); Alpha Parts payable 1,482, ledger row a_buy 228; stock row inA unchanged',
  r8.s === 200 && k8 && k8.poNumber === 'PO-A1-1' && k8.supplierId === 'supa' && ap8.A === 1482 && la8 === 228 && same(iA7, iA8),
  { r8: brief(r8), st: o8 && o8.status, k8: sh(k8), ap8, la8, iA7, iA8 });

// G9: role variant fin1: reject-order ORD-B2 (b2 consumed whole, Manufactured): kept as before, payable unchanged, stock unchanged
const iB9a = await inv('inB2');
const r9 = await act('ob2', 'reject-order', { reason: 'made-up cancel' }, 'fin1');
const b29 = await part('ob2', 'b2'); const ap9 = await ap(); const l29 = await slc('supb', 'b2'); const iB9 = await inv('inB2');
check('FB3776', 'G9 as fin1 reject-order ORD-B2 (b2 consumed whole, Manufactured): 200; b2 keeps PO-B2-1, Beta Metals, kept; Beta Metals payable 855, ledger row b2 684; stock row inB2 unchanged',
  r9.s === 200 && b29 && b29.poNumber === 'PO-B2-1' && b29.supplierId === 'supb' && b29.keptOnOrderCancel === true && b29.source === 'CONSUMED' && ap9.Bm === 855 && l29 === 684 && same(iB9a, iB9),
  { r9: brief(r9), b29: sh(b29), ap9, l29, iB9a, iB9 });

// G10: role variant sales1: reject-order ORD-B1 (b1 2 used + 2 released; G4 is refused since v1.0001335): kept, payable unchanged, the released units stay free stock
const iB10a = await inv('inB1');
const r10 = await act('ob1', 'reject-order', { reason: 'made-up cancel' }, 'sales1');
const b110 = await part('ob1', 'b1'); const ap10 = await ap(); const l110 = await slc('supa', 'b1'); const iB10 = await inv('inB1');
check('FB3777', 'G10 as sales1 reject-order ORD-B1 (b1 2 used + 2 released): 200; b1 keeps PO-B1-1, kept, lot 2 + 2; Alpha Parts payable 1,482, ledger row b1 1,140; stock row inB1 unchanged',
  r10.s === 200 && b110 && b110.poNumber === 'PO-B1-1' && b110.keptOnOrderCancel === true && b110.quantity === 2 && b110.poReleasedQty === 2 && ap10.A === 1482 && l110 === 1140 && same(iB10a, iB10),
  { r10: brief(r10), b110: sh(b110), ap10, l110, iB10a, iB10 });

// G11: role variant mgr1: reject-order ORD-A8 (a8_buy used 1 of 3, source PROCUREMENT): PO kept as before; the 2 unused units leave the
// reservation, the used unit does not come back to stock
const iG11a = await inv('inG');
const r11 = await act('oa8', 'reject-order', { reason: 'made-up cancel' }, 'mgr1');
const a811 = await part('oa8', 'a8_buy'); const ap11 = await ap(); const l811 = await slc('supc', 'a8_buy'); const iG11 = await inv('inG');
check('FB3778', 'G11 as mgr1 reject-order ORD-A8 (a8_buy used 1 of 3, PO-A8-1): 200; a8_buy keeps PO-A8-1 (Gamma Tools), kept; Gamma Tools payable unchanged, ledger row a8_buy 342; stock row inG: in stock unchanged (2), reserved 2 -> 0',
  r11.s === 200 && a811 && a811.poNumber === 'PO-A8-1' && a811.keptOnOrderCancel === true && ap11.G === ap0.G && l811 === 342 && iG11a && iG11 && iG11[0] === iG11a[0] && iG11[0] === 2 && iG11[1] === 0,
  { r11: brief(r11), a811: sh(a811), ap11, l811, iG11a, iG11 });

// G12: own-stock part used whole (b4, no PO): reject-order ORD-B4 as adm1 as before: no PO, payables unchanged, stock not raised
const iB12a = await inv('inB4');
const r12 = await act('ob4', 'reject-order', { reason: 'made-up cancel' });
const b412 = await part('ob4', 'b4'); const ap12 = await ap(); const iB12 = await inv('inB4');
check('FB3779', 'G12 reject-order ORD-B4 (own-stock b4, no PO): 200; b4 has no PO and no supplier; payables unchanged (Alpha 1,482, Beta 855, Gamma as before); stock row inB4: in stock not raised',
  r12.s === 200 && b412 && !b412.poNumber && !b412.supplierId && ap12.A === 1482 && ap12.Bm === 855 && ap12.G === ap0.G && iB12a && iB12 && iB12[0] <= iB12a[0],
  { r12: brief(r12), b412: sh(b412), ap12, iB12a, iB12 });

const ok = results.filter(Boolean).length;
console.log(`API G ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
