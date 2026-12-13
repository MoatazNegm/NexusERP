// FB3710 section H (round 1335, stored stock): ERP-P1-LINE-LOWER-STOCK. Lowering a production line below the units already manufactured
// gave the parts production had used back to free stock: alter-line-item-qty ORD-B1 line ib1 2 -> 0 (2 made from 2 of 4 bought plates, the
// other 2 released) set b1's used count 2 -> 0 and stock row inB1 2 -> 4 (500 L.E. of plates that do not exist); restoring the line did not
// take them back; an own-stock line (4 springs used for 1 made unit) 1 -> 0 gave all 4 back. Now refused (400, English and Arabic, nothing
// changed) on alter-line-item-qty, and on the other routes that change a line or a part (line edit, line delete, order save,
// update-component): no line below its manufactured units, no line with manufactured units removed, no part below the units production
// used; manufacturedQty / consumedQty are server-owned. A line may still go down to its manufactured units (the unused reservation is freed).
// Seed variant 'h' (seed.mjs): the variant g data + ORD-H1 (own-stock h_stk 6 on inH, line 3), ORD-H2 (own-stock h2_stk 4 on inH2, line 2),
// ORD-H3 (older data: line 1 with 2 made). Started by launch.sh (BASE) on ONE private test server. Prints PASS/FAIL lines only.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info) => { results.push(!!cond); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1400))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ap = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = Math.round(Number(x.payable) * 100) / 100; }); return { A: by['Alpha Parts'], Bm: by['Beta Metals'], G: by['Gamma Tools'] || 0 }; };
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const part = async (oid, cid) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === cid) return c; return null; };
const line = async (oid, iid) => { const o = await order(oid); return ((o && o.items) || []).find(i => i && i.id === iid) || null; };
const slc = async (sid, cid) => { const r = await req('GET', '/api/v1/supplier-ledger/' + sid, undefined, 'fin1'); const c = ((r.j && r.j.components) || []).find(c => c.componentId === cid); return c ? Math.round(Number(c.totalCost) * 100) / 100 : null; };
const inv = async (id) => { const r = await req('GET', '/api/v1/inventory'); const a = Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); const x = a.find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const ar = (s) => /[؀-ۿ]/.test(String(s || ''));
const refused = (r, txt) => r.s === 400 && /^Refused/.test(String(r.j && r.j.error)) && String(r.j && r.j.error).includes(txt) && ar(r.j && r.j.errorAr);
const brief = (r) => [r.s, String((r.j && r.j.error) || '').slice(0, 170)];
const sh = (c) => c && [c.source, c.status, c.quantity, c.poReleasedQty || 0, c.consumedQty || 0, c.receivedQty || 0, c.poNumber || null];
const shl = (l) => l && [l.quantity, l.alteredQty === undefined ? 'none' : l.alteredQty, l.manufacturedQty || 0];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const alter = (oid, iid, q, u = 'adm1') => act(oid, 'alter-line-item-qty', { itemId: iid, newQty: q, reason: 'made-up alteration' }, u);
const putLine = async (oid, iid, patch, u = 'adm1') => { const l = await line(oid, iid); return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, { ...JSON.parse(JSON.stringify(l)), ...patch }, u); };
const save = async (oid, f, u = 'adm1') => { const o = JSON.parse(JSON.stringify(await order(oid))); f(o); return req('PUT', `/api/v1/orders/${oid}`, o, u); };
const MADE = 'units manufactured', USED = 'already used by production';

// production: ORD-B1 b1 2 used for 2 made + 2 released (PO-B1-1 4 x 250, unpaid); ORD-B4 own-stock b4 4 used for 1 made (auto-consume)
const prep = [
  (await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 })).s, (await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true })).s,
  (await act('ob4', 'register-manufacturing', { itemId: 'ib4', qty: 1 })).s];
const ap0 = await ap(); const b1a = sh(await part('ob1', 'b1')); const l1a = shl(await line('ob1', 'ib1')); const iB1a = await inv('inB1'); const lb1a = await slc('supa', 'b1');
const prepOk = prep.every(s => s === 200) && ap0.A === 1482 && same(b1a, ['CONSUMED', 'Manufactured', 2, 2, 2, 4, 'PO-B1-1']) && same(iB1a, [2, 0]) && lb1a === 1140;
if (!prepOk) console.log('PREP', JSON.stringify({ prep, ap0, b1a, iB1a, lb1a }));

// H1: the reported case: ORD-B1 ib1 2 -> 0 and 2 -> 1 (2 made); then the same quantity (2, a restore) passes and changes nothing
const r1a = await alter('ob1', 'ib1', 0); const r1b = await alter('ob1', 'ib1', 1); const r1c = await alter('ob1', 'ib1', 2);
const b1b = sh(await part('ob1', 'b1')); const l1b = shl(await line('ob1', 'ib1')); const iB1b = await inv('inB1'); const ap1 = await ap(); const lb1b = await slc('supa', 'b1');
check('FB3780', 'H1 alter-line-item-qty ORD-B1 ib1 2 -> 0 and 2 -> 1 (2 made): both refused 400 (English names the 2 manufactured units, Arabic text); 2 -> 2 (restore) 200; b1 unchanged (2 used + 2 released of PO-B1-1), line not altered, stock row inB1 2 in stock / 0 reserved (not 4), Alpha Parts payable 1,482, ledger row b1 1,140',
  prepOk && refused(r1a, `2 ${MADE}`) && refused(r1b, `2 ${MADE}`) && r1c.s === 200 && same(b1a, b1b) && same(l1b, [2, 'none', 2]) && same(iB1b, [2, 0]) && ap1.A === 1482 && lb1b === 1140,
  { prep, r1a: brief(r1a), r1b: brief(r1b), r1c: brief(r1c), b1a, b1b, l1a, l1b, iB1b, ap1, lb1b });

// H2: own-stock part used for a made unit (no PO): ORD-B4 ib4 1 -> 0 refused; the 4 used springs stay used, nothing back to stock
const b4a = sh(await part('ob4', 'b4')); const iB4a = await inv('inB4');
const r2 = await alter('ob4', 'ib4', 0);
const b4b = sh(await part('ob4', 'b4')); const iB4b = await inv('inB4'); const l4 = shl(await line('ob4', 'ib4'));
check('FB3781', 'H2 own-stock part, no PO: ORD-B4 ib4 1 -> 0 after 1 unit made (b4 4 springs used): refused 400 (1 manufactured unit, Arabic text); b4 still 4 used, line not altered; stock row inB4 stays 6 in stock (not 10)',
  refused(r2, `1 ${MADE}`) && same(b4a, b4b) && b4b && b4b[4] === 4 && same(iB4a, iB4b) && iB4b[0] === 6 && same(l4, [1, 'none', 1]),
  { r2: brief(r2), b4a, b4b, iB4a, iB4b, l4 });

// H3: looser case: a line may go down TO its manufactured units: ORD-H1 3 x 1,000, 1 made (h_stk 2 of 6 used) -> 1: 200, the 4 unused
// bolts leave the reservation, nothing comes into stock; 1 -> 0 refused; restore 1 -> 3 passes with stock unchanged
const pH1 = (await act('oh1', 'register-manufacturing', { itemId: 'ih1', qty: 1 })).s;
const hA = sh(await part('oh1', 'h_stk')); const iHa = await inv('inH');
const r3a = await alter('oh1', 'ih1', 1);
const hB = sh(await part('oh1', 'h_stk')); const iHb = await inv('inH'); const lH = shl(await line('oh1', 'ih1'));
const r3b = await alter('oh1', 'ih1', 0);
const hC = sh(await part('oh1', 'h_stk')); const iHc = await inv('inH');
const r3c = await alter('oh1', 'ih1', 3); const iHd = await inv('inH'); const hD = sh(await part('oh1', 'h_stk'));
check('FB3782', 'H3 looser: ORD-H1 3 -> 1 with 1 made (h_stk 2 of 6 used): 200, h_stk 2 with 2 used, stock row inH 8 in stock, reserved 4 -> 0; then 1 -> 0 refused 400 (1 manufactured unit), nothing changed; restore 1 -> 3 200, inH still 8 in stock',
  pH1 === 200 && same(hA, ['STOCK', 'RESERVED', 6, 0, 2, 0, null]) && same(iHa, [8, 4]) && r3a.s === 200 && hB && hB[2] === 2 && hB[4] === 2 && same(iHb, [8, 0]) && same(lH, [3, 1, 1]) &&
  refused(r3b, `1 ${MADE}`) && same(hB, hC) && same(iHb, iHc) && r3c.s === 200 && iHd && iHd[0] === 8 && hD && hD[4] === 2,
  { pH1, hA, iHa, r3a: brief(r3a), hB, iHb, lH, r3b: brief(r3b), hC, iHc, r3c: brief(r3c), iHd, hD });

// H4: stricter case: used by hand, nothing made yet: ORD-H2 2 x 500, h2_stk 3 of 4 used by hand; 2 -> 1 would take the part to 2 < 3 used:
// refused (names the 3 used units); nothing changed, stock row inH2 unchanged
const pH2 = (await act('oh2', 'consume-factory-component', { itemId: 'ih2', compId: 'h2_stk', qty: 3 })).s;
const h2a = sh(await part('oh2', 'h2_stk')); const iH2a = await inv('inH2');
const r4 = await alter('oh2', 'ih2', 1);
const h2b = sh(await part('oh2', 'h2_stk')); const iH2b = await inv('inH2'); const lH2 = shl(await line('oh2', 'ih2'));
check('FB3783', 'H4 stricter: ORD-H2 2 -> 1 with nothing made but h2_stk 3 of 4 used by hand: refused 400 (part stock nut has 3 units already used by production, Arabic text); h2_stk unchanged (4, 3 used), line not altered, stock row inH2 7 in stock unchanged',
  pH2 === 200 && refused(r4, `3 units ${USED}`) && same(h2a, h2b) && h2b && h2b[2] === 4 && h2b[4] === 3 && same(iH2a, iH2b) && iH2b[0] === 7 && same(lH2, [2, 'none', 0]),
  { pH2, r4: brief(r4), h2a, h2b, iH2a, iH2b, lH2 });

// H5: role variant: mgr1 (management), fin1 (finance), sales1 (sales) send ORD-B1 ib1 2 -> 0: none answers 200; nothing moves
const r5 = {}; for (const u of ['mgr1', 'fin1', 'sales1']) r5[u] = await alter('ob1', 'ib1', 0, u);
const b1c = sh(await part('ob1', 'b1')); const iB1c = await inv('inB1'); const ap5 = await ap();
check('FB3784', 'H5 role variant: ORD-B1 ib1 2 -> 0 as mgr1, fin1 and sales1: none answers 200 (400 refused or 403 by role), mgr1 400 refused (2 manufactured units); b1 unchanged, inB1 2 / 0, Alpha Parts 1,482',
  Object.values(r5).every(r => r.s === 400 || r.s === 403) && refused(r5.mgr1, `2 ${MADE}`) && same(b1a, b1c) && same(iB1c, [2, 0]) && ap5.A === 1482,
  { r5: Object.fromEntries(Object.entries(r5).map(([k, r]) => [k, brief(r)])), b1c, iB1c, ap5 });

// H6: sibling routes on the same line: line edit quantity 1, alteredQty 0, part b1 quantity 0; update-component b1 quantity 1: all refused
const r6a = await putLine('ob1', 'ib1', { quantity: 1 });
const r6b = await putLine('ob1', 'ib1', { alteredQty: 0 });
const l6 = await line('ob1', 'ib1');
const r6c = await putLine('ob1', 'ib1', { components: l6.components.map(c => (c && c.id === 'b1' ? { ...c, quantity: 0 } : c)) });
const r6d = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { quantity: 1 } });
const b1d = sh(await part('ob1', 'b1')); const l1d = shl(await line('ob1', 'ib1')); const iB1d = await inv('inB1'); const ap6 = await ap(); const lb1d = await slc('supa', 'b1');
check('FB3785', 'H6 siblings: line edit ORD-B1 ib1 quantity 1 and alteredQty 0 refused 400 (2 manufactured units); line edit with b1 quantity 0 and update-component b1 quantity 1 refused 400 (2 units already used by production); b1 and the line unchanged, inB1 2 / 0, Alpha Parts 1,482, ledger b1 1,140',
  refused(r6a, `2 ${MADE}`) && refused(r6b, `2 ${MADE}`) && refused(r6c, `2 units ${USED}`) && refused(r6d, `2 units ${USED}`) && same(b1a, b1d) && same(l1d, [2, 'none', 2]) && same(iB1d, [2, 0]) && ap6.A === 1482 && lb1d === 1140,
  { r6a: brief(r6a), r6b: brief(r6b), r6c: brief(r6c), r6d: brief(r6d), b1d, l1d, iB1d, ap6, lb1d });

// H7: server-owned figures: an order save sending manufacturedQty 0 and b1 consumedQty 0 is accepted but keeps 2 and 2; an order save
// with the line at 1 is refused; update-component consumedQty 0 keeps 2; afterwards alter 2 -> 0 is still refused
const r7a = await save('ob1', o => { o.items[0].manufacturedQty = 0; o.items[0].components.forEach(c => { if (c && c.id === 'b1') c.consumedQty = 0; }); });
const l7a = shl(await line('ob1', 'ib1')); const b17a = sh(await part('ob1', 'b1'));
const r7b = await save('ob1', o => { o.items[0].quantity = 1; });
const r7c = await act('ob1', 'update-component', { itemId: 'ib1', compId: 'b1', updates: { consumedQty: 0 } });
const r7d = await alter('ob1', 'ib1', 0);
const b17 = sh(await part('ob1', 'b1')); const l7 = shl(await line('ob1', 'ib1')); const iB17 = await inv('inB1');
check('FB3786', 'H7 server-owned: order save ORD-B1 sending manufacturedQty 0 and b1 consumedQty 0: 200 but the line keeps 2 made and b1 2 used; order save with the line at 1 refused 400 (2 manufactured units); update-component b1 consumedQty 0 keeps 2 used; alter 2 -> 0 afterwards still refused; inB1 2 / 0',
  r7a.s === 200 && same(l7a, [2, 'none', 2]) && same(b17a, b1a) && refused(r7b, `2 ${MADE}`) && r7c.s === 200 && refused(r7d, `2 ${MADE}`) && same(b17, b1a) && same(l7, [2, 'none', 2]) && same(iB17, [2, 0]),
  { r7a: brief(r7a), l7a, b17a, r7b: brief(r7b), r7c: brief(r7c), r7d: brief(r7d), b17, l7, iB17 });

// H8: removal: a line with manufactured units cannot be removed (line delete, order save without it); a line with nothing made can still be
// removed as before (ORD-H2, own-stock part used by hand: the old rule)
const r8a = await req('DELETE', '/api/v1/orders/ob4/items/ib4');
const r8b = await save('ob4', o => { o.items = []; });
const o8 = await order('ob4'); const iB48 = await inv('inB4');
const r8c = await req('DELETE', '/api/v1/orders/oh2/items/ih2');
const oH2 = await order('oh2'); const iH28 = await inv('inH2');
check('FB3787', 'H8 removal: line delete of ORD-B4 ib4 (1 made) and an order save of ORD-B4 without lines: both refused 400 (cannot be removed: 1 units of it are already manufactured, Arabic text), line kept, inB4 6 in stock; neighbour: line delete of ORD-H2 ih2 (nothing made) 200 as before, inH2 stays 7 in stock',
  refused(r8a, 'cannot be removed') && refused(r8b, 'cannot be removed') && o8 && o8.items.length === 1 && o8.items[0].id === 'ib4' && iB48 && iB48[0] === 6 &&
  r8c.s === 200 && oH2 && !oH2.items.some(i => i && i.id === 'ih2') && iH28 && iH28[0] === 7,
  { r8a: brief(r8a), r8b: brief(r8b), n8: o8 && o8.items.length, iB48, r8c: brief(r8c), oH2: oH2 && oH2.items.length, iH28 });

// H9: older data already below the limit (ORD-H3: line 1 although 2 made) may be sent back unchanged: line edit of the description and an
// order save of the notes pass; nothing moves in stock; a further lowering is still refused
const iH3a = await inv('inH3');
const r9a = await putLine('oh3', 'ih3', { description: 'line H3 renamed' });
const r9b = await save('oh3', o => { o.notes = 'made-up note'; });
const r9c = await alter('oh3', 'ih3', 0);
const l9 = await line('oh3', 'ih3'); const h3 = sh(await part('oh3', 'h3_stk')); const iH3 = await inv('inH3');
check('FB3788', 'H9 older data: ORD-H3 (line 1, 2 made, h3_stk 2 used) line edit of the description 200 and order save 200 (sent back unchanged); alter 1 -> 0 refused 400 (2 manufactured units); h3_stk 2 used, line quantity 1 and 2 made kept, stock row inH3 unchanged (5 / 0)',
  r9a.s === 200 && r9b.s === 200 && refused(r9c, `2 ${MADE}`) && l9 && l9.description === 'line H3 renamed' && l9.quantity === 1 && l9.manufacturedQty === 2 && h3 && h3[4] === 2 && same(iH3a, iH3) && same(iH3, [5, 0]),
  { r9a: brief(r9a), r9b: brief(r9b), r9c: brief(r9c), l9: shl(l9), h3, iH3a, iH3 });

const ok = results.filter(Boolean).length;
console.log(`API H ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
