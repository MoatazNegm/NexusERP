// FB3710 section F (round 4, ERP-CNEW2-CONSUMED-PO-EDIT, money): a part bought on a supplier PO that production CONSUMED keeps the
// terms that make it owed (PO number, PO group, status, source, unit cost, quantity, supplier) on every edit route: update-component,
// order save, line edit, a switch of its line to TRADING, and revert-po. Before: each answered 200 and the payable fell (Alpha Parts
// 1,482 -> 342 / 1,254, Beta Metals 855 -> 171 / 513 or grew to 1,881 / 2,565). Edits that leave what is owed alone (description, notes,
// moving units between used and released inside the PO lot) still pass; own-stock and never-bought parts stay editable; an issued PO
// part that is not consumed keeps its old rules (revert-po still works on it).
// Started by launch.sh (BASE) on ONE private test server (made-up data seed.mjs). Prints PASS/FAIL lines only.
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info) => { results.push(!!cond); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1200))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const ap = async () => { const r = await req('GET', '/api/v1/ap', undefined, 'fin1'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = Math.round(Number(x.payable) * 100) / 100; }); return { total: r.j && Math.round(Number(r.j.total) * 100) / 100, by }; };
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const part = async (oid, cid) => { const o = await order(oid); for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === cid) return c; return null; };
const slc = async (sid, cid) => { const r = await req('GET', '/api/v1/supplier-ledger/' + sid, undefined, 'fin1'); return ((r.j && r.j.components) || []).find(c => c.componentId === cid) || null; };
const ar = (s) => /[؀-ۿ]/.test(String(s || ''));
const bad = (r, po) => r.s === 400 && String(r.j && r.j.error).includes(po) && /^Refused/.test(String(r.j && r.j.error)) && ar(r.j && r.j.errorAr);
const brief = (r) => [r.s, String((r.j && r.j.error) || '').slice(0, 140)];
// what makes the part owed, as stored
const sh = (c) => c && [c.source, c.status, c.quantity, c.poReleasedQty || 0, c.poNumber || null, c.unitCost, c.supplierId || null, c.receivedQty || 0, c.taxPercent];
const uc = (oid, iid, cid, updates, u = 'adm1') => act(oid, 'update-component', { itemId: iid, compId: cid, updates }, u);
const saveWith = async (oid, cid, ch, lineCh = {}) => { const o = JSON.parse(JSON.stringify((await order(oid)) || { items: [] })); o.items.forEach(it => { Object.assign(it, lineCh); (it.components || []).forEach(c => { if (c && c.id === cid) Object.assign(c, ch); }); }); return req('PUT', `/api/v1/orders/${oid}`, o); };
const lineWith = async (oid, iid, cid, ch, lineCh = {}) => { const o = await order(oid); const it = o && (o.items || []).find(i => i.id === iid); if (!it) return { s: 0, j: { error: 'line not found' } }; const l = JSON.parse(JSON.stringify(it)); Object.assign(l, lineCh); (l.components || []).forEach(c => { if (c && c.id === cid) Object.assign(c, ch); }); return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, l); };

// production: ORD-B1 b1 2 used + 2 released (PO-B1-1 4 x 250 unpaid, Alpha Parts), ORD-B2 b2 used whole (PO-B2-1 2 x 300, Beta Metals),
// ORD-B3 b3 1 used + 2 released (PO-B3-1 paid 342, Gamma Tools), ORD-B4 b4 own stock used (no PO), ORD-A1 a_buy consumed, still RECEIVED
const prep = [
  (await act('ob1', 'consume-factory-component', { itemId: 'ib1', compId: 'b1', qty: 2 })).s, (await act('ob1', 'register-manufacturing', { itemId: 'ib1', qty: 2, confirmRelease: true })).s,
  (await act('ob2', 'consume-factory-component', { itemId: 'ib2', compId: 'b2', qty: 2 })).s, (await act('ob2', 'register-manufacturing', { itemId: 'ib2', qty: 1, confirmRelease: true })).s,
  (await act('ob3', 'consume-factory-component', { itemId: 'ib3', compId: 'b3', qty: 1 })).s, (await act('ob3', 'register-manufacturing', { itemId: 'ib3', qty: 1, confirmRelease: true })).s,
  (await act('ob4', 'consume-factory-component', { itemId: 'ib4', compId: 'b4', qty: 4 })).s,
  (await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'a_buy', qty: 2 })).s];
const ap0 = await ap();
const b2s = sh(await part('ob2', 'b2')); const l2s = await slc('supb', 'b2');
const prepOk = prep.every(s => s === 200) && ap0.by['Alpha Parts'] === 1482 && ap0.by['Beta Metals'] === 855 && b2s && b2s[0] === 'CONSUMED' && b2s[4] === 'PO-B2-1';

// F1: update-component on a PO part consumed whole: every change that would move what is owed is refused
const f1 = [['po-empty', { poNumber: '' }], ['cancelled', { status: 'CANCELLED' }], ['new', { status: 'NEW' }], ['stock', { source: 'STOCK' }],
  ['cost0', { unitCost: 0 }], ['qty1', { quantity: 1 }], ['qty3', { quantity: 3 }], ['supplier', { supplierId: 'supa' }], ['tax0', { taxPercent: 0 }]];
const r1 = {}; for (const [k, u] of f1) r1[k] = await uc('ob2', 'ib2', 'b2', u);
const ap1 = await ap(); const b21 = sh(await part('ob2', 'b2')); const l21 = await slc('supb', 'b2');
check('FB3761', 'F1 update-component on a PO part consumed whole (ORD-B2 b2, PO-B2-1 2 x 300, Beta Metals): PO number empty, status CANCELLED, status NEW, source STOCK, unit cost 0, quantity 1, quantity 3, supplier Alpha Parts, tax 0 are each refused 400 in English (starts Refused, names PO-B2-1) and Arabic; the part stays as stored; Beta Metals payable stays 855, AP total unchanged, supplier ledger row of b2 unchanged',
  prepOk && Object.values(r1).every(r => bad(r, 'PO-B2-1')) && b21.join() === b2s.join() && ap1.by['Beta Metals'] === 855 && ap1.total === ap0.total && l21 && l2s && l21.totalCost === l2s.totalCost,
  { prep, ap0, r1: Object.fromEntries(Object.entries(r1).map(([k, r]) => [k, brief(r)])), b2s, b21, ap1, l2s: l2s && l2s.totalCost, l21: l21 && l21.totalCost });

// F2: order save and line edit with the same changes
const r2 = {
  saveNoPo: await saveWith('ob2', 'b2', { poNumber: '' }), saveCancel: await saveWith('ob2', 'b2', { status: 'CANCELLED' }),
  saveStockCost0: await saveWith('ob2', 'b2', { source: 'STOCK', unitCost: 0 }), lineQty1: await lineWith('ob2', 'ib2', 'b2', { quantity: 1 }),
  lineSupplier: await lineWith('ob2', 'ib2', 'b2', { supplierId: 'supa' }), lineNew: await lineWith('ob2', 'ib2', 'b2', { status: 'NEW', poNumber: '' })
};
const ap2 = await ap(); const b22 = sh(await part('ob2', 'b2')); const l22 = await slc('supb', 'b2');
check('FB3762', 'F2 order save PUT /api/v1/orders/ob2 (b2 with PO number empty; status CANCELLED; source STOCK and cost 0) and line edit PUT /api/v1/orders/ob2/items/ib2 (b2 quantity 1; supplier Alpha Parts; status NEW without PO): each refused 400 English and Arabic naming PO-B2-1; b2 as stored; Beta Metals 855, AP total and supplier ledger row unchanged',
  Object.values(r2).every(r => bad(r, 'PO-B2-1')) && b22.join() === b2s.join() && ap2.by['Beta Metals'] === 855 && ap2.total === ap0.total && l22 && l22.totalCost === l2s.totalCost,
  { r2: Object.fromEntries(Object.entries(r2).map(([k, r]) => [k, brief(r)])), b22, ap2, l22: l22 && l22.totalCost });

// F3: the line switched to TRADING (its quantity would be mirrored into the part) on line edit and order save, and a TRADING line quantity
const r3 = { lineTrading: await lineWith('ob2', 'ib2', 'b2', {}, { productionType: 'TRADING' }), saveTrading7: await saveWith('ob2', 'b2', {}, { productionType: 'TRADING', quantity: 7 }),
  lineTrading5: await lineWith('ob2', 'ib2', 'b2', {}, { productionType: 'TRADING', quantity: 5 }) };
const ap3 = await ap(); const b23 = sh(await part('ob2', 'b2')); const o3 = await order('ob2');
check('FB3763', 'F3 the line of the consumed PO part switched to TRADING (line edit; order save with line quantity 7; line edit with quantity 5): each refused 400 English and Arabic naming PO-B2-1 (the line quantity would be copied into the part); line stays MANUFACTURING, b2 quantity stays 2, Beta Metals stays 855 (before: 513 / 2,565 / 1,881)',
  Object.values(r3).every(r => bad(r, 'PO-B2-1')) && o3 && o3.items[0].productionType === 'MANUFACTURING' && b23.join() === b2s.join() && ap3.by['Beta Metals'] === 855 && ap3.total === ap0.total,
  { r3: Object.fromEntries(Object.entries(r3).map(([k, r]) => [k, brief(r)])), type: o3 && o3.items[0].productionType, b23, ap3 });

// F4: revert-po on a consumed part still RECEIVED (ORD-A1 a_buy, PO-A1-1 2 x 100, Alpha Parts) and on consumed 'Manufactured' parts
const ab0 = sh(await part('oa1', 'a_buy'));
const r4 = { abuy: await act('oa1', 'revert-po', { itemId: 'ia1', componentId: 'a_buy', reason: 'made-up revert' }) };
const r4b = await act('ob3', 'revert-po', { itemId: 'ib3', componentId: 'b3', reason: 'made-up revert' });
const ap4 = await ap(); const ab4 = sh(await part('oa1', 'a_buy')); const la4 = await slc('supa', 'a_buy');
check('FB3764', 'F4 revert-po on a consumed part still RECEIVED (ORD-A1 a_buy, PO-A1-1 2 x 100, consumed by production): 400 English (Refused, names PO-A1-1, says production consumed it) and Arabic; a_buy keeps PO-A1-1, RECEIVED, 2 received; Alpha Parts stays 1,482 (before: 200 and 1,254), supplier ledger row 228; revert-po on the paid consumed part b3 (Manufactured) refused 400 as well',
  ab0 && ab0[0] === 'CONSUMED' && ab0[4] === 'PO-A1-1' && bad(r4.abuy, 'PO-A1-1') && /consumed/.test(String(r4.abuy.j && r4.abuy.j.error)) && ab4.join() === ab0.join() && ap4.by['Alpha Parts'] === 1482 && ap4.total === ap0.total && la4 && Math.abs(la4.totalCost - 228) < 0.01 && r4b.s === 400,
  { ab0, r4: brief(r4.abuy), r4b: brief(r4b), ab4, ap4, la4: la4 && la4.totalCost });

// F5: edits that leave what is owed alone still pass on consumed PO parts (not stricter than needed)
const b1s = sh(await part('ob1', 'b1'));
const r5 = { desc: await uc('ob2', 'ib2', 'b2', { description: 'bought shaft (renamed)' }), notes: await uc('ob2', 'ib2', 'b2', { notes: 'made-up note' }),
  same: await uc('ob2', 'ib2', 'b2', { status: 'Manufactured', poNumber: 'PO-B2-1', unitCost: 300 }), lineDesc: await lineWith('ob2', 'ib2', 'b2', {}, { description: 'line B2 renamed' }),
  lot3: await uc('ob1', 'ib1', 'b1', { quantity: 3 }) };
const b25 = await part('ob2', 'b2'); const b15 = await part('ob1', 'b1'); const ap5 = await ap();
check('FB3765', 'F5 edits that keep what is owed still pass on consumed PO parts: update-component description, notes, and the stored status / PO number / cost sent back unchanged (b2), line description (ib2), and b1 quantity 2 -> 3 inside its PO lot (2 used + 2 released -> 3 + 1): all 200; b2 renamed with its terms unchanged; b1 quantity 3 + 1 released = lot 4; Alpha Parts 1,482 and Beta Metals 855 unchanged',
  Object.values(r5).every(r => r.s === 200) && b25 && b25.description === 'bought shaft (renamed)' && sh(b25).join() === b2s.join() && b15 && b15.quantity === 3 && (b15.poReleasedQty || 0) === 1 && b15.poNumber === 'PO-B1-1' && b1s[2] === 2 && b1s[3] === 2 && ap5.by['Alpha Parts'] === 1482 && ap5.by['Beta Metals'] === 855 && ap5.total === ap0.total,
  { r5: Object.fromEntries(Object.entries(r5).map(([k, r]) => [k, brief(r)])), b25: b25 && [b25.description, ...sh(b25)], b1s, b15: sh(b15), ap5 });

// F6: role variant: management and sales on the consumed PO parts; the paid consumed part (b3, Gamma Tools paid 342)
const b3s = sh(await part('ob3', 'b3'));
const r6 = { mgrPo: await uc('ob2', 'ib2', 'b2', { poNumber: '' }, 'mgr1'), mgrCost: await uc('ob3', 'ib3', 'b3', { unitCost: 0 }, 'mgr1'),
  salesPo: await uc('ob2', 'ib2', 'b2', { poNumber: '' }, 'sales1'), salesCancel: await uc('ob3', 'ib3', 'b3', { status: 'CANCELLED' }, 'sales1'),
  adminSupplier: await uc('ob3', 'ib3', 'b3', { supplierId: 'supa' }) };
const ap6 = await ap(); const b26 = sh(await part('ob2', 'b2')); const b36 = sh(await part('ob3', 'b3'));
check('FB3766', 'F6 role variant: management (mgr1) PO number empty on b2 and unit cost 0 on the paid consumed part b3 (PO-B3-1, paid 342): 400 naming the PO; sales (sales1) PO number empty on b2 and status CANCELLED on b3: refused (400 or 403); admin supplier change on b3: 400; b2 and b3 as stored; Gamma Tools stays 0 (paid), Beta Metals 855, AP total unchanged',
  bad(r6.mgrPo, 'PO-B2-1') && bad(r6.mgrCost, 'PO-B3-1') && [400, 403].includes(r6.salesPo.s) && [400, 403].includes(r6.salesCancel.s) && bad(r6.adminSupplier, 'PO-B3-1') && b26.join() === b2s.join() && b36.join() === b3s.join() && ap6.by['Gamma Tools'] === 0 && ap6.by['Beta Metals'] === 855 && ap6.total === ap0.total,
  { r6: Object.fromEntries(Object.entries(r6).map(([k, r]) => [k, brief(r)])), b26, b36, ap6 });

// F7: own-stock consumed part (no supplier, no PO) and a part never bought stay editable; an issued PO part not consumed keeps its rules
const r7 = { b4notes: await uc('ob4', 'ib4', 'b4', { notes: 'own stock note', description: 'own stock part (renamed)' }),
  anewCost: await uc('oa1', 'ia1', 'a_new', { unitCost: 350, quantity: 2 }),
  a2buyCost0: await uc('oa2', 'ia2', 'a2_buy', { unitCost: 0 }) };
const b47 = await part('ob4', 'b4'); const an7 = await part('oa1', 'a_new'); const ap7a = await ap();
const r7b = await act('oa2', 'revert-po', { itemId: 'ia2', componentId: 'a2_buy', reason: 'made-up revert of an ORDERED part' });
const a27 = await part('oa2', 'a2_buy'); const ap7 = await ap();
check('FB3767', 'F7 neighbours keep their old rules: own-stock consumed part b4 (no PO) notes and description 200; never-bought a_new unit cost 350 and quantity 2: 200 and stored; the issued, not consumed PO part a2_buy (PO-A2-1 ORDERED 1 x 150, Beta Metals): unit cost 0 refused 400 as before, and revert-po on it still 200 (status AWARDED, PO number gone, Beta Metals 855 -> 684 as before); Alpha Parts 1,482 throughout',
  r7.b4notes.s === 200 && b47 && b47.description === 'own stock part (renamed)' && r7.anewCost.s === 200 && an7 && an7.unitCost === 350 && an7.quantity === 2 && r7.a2buyCost0.s === 400 && ap7a.by['Beta Metals'] === 855 && ap7a.by['Alpha Parts'] === 1482 &&
  r7b.s === 200 && a27 && a27.status === 'AWARDED' && !a27.poNumber && ap7.by['Beta Metals'] === 684 && ap7.by['Alpha Parts'] === 1482,
  { r7: Object.fromEntries(Object.entries(r7).map(([k, r]) => [k, brief(r)])), b47: b47 && [b47.description, b47.notes], an7: an7 && [an7.unitCost, an7.quantity], ap7a, r7b: brief(r7b), a27: a27 && [a27.status, a27.poNumber], ap7 });

const ok = results.filter(Boolean).length;
console.log(`API F ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
