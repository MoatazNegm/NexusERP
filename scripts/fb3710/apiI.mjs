// FB3710 section I (round 1336, stored stock): ERP-1336-C1 and ERP-1336-C2.
// C1: units of a stock-order allocation that production already used went back to the stock order on rollback-to-logged, reject-order,
// line delete and remove-component (4 rods of ORD-S1 allocated to ORD-V1 and all used: ORD-S1 1 -> 5), so another order could allocate
// rods that do not exist. Now only the unused units go back; the used ones stay used (also on an order save / line edit dropping the part);
// the admin hard delete keeps its full revert (unchanged).
// C2: POST /api/v1/orders kept a client manufacturedQty (sales1 LOGGED order 'made 3'; its cancel put 3 finished units into free stock).
// Now made / hub-received counts are server-owned on create and on new lines of an order save.
// Seed variant 'i' (seed.mjs): variant h data + stock orders ORD-S1..S5 (s<k> 5 rods each, rows inV<k> 5 in stock / 5 reserved) and
// ORD-V1..V12 (Gamma Co, MANUFACTURING, line iv<n> 2 x 1,000, no parts), user wh1 (warehouse only). Started by launch.sh (BASE) on ONE
// private test server. Prints PASS/FAIL lines only.
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1600))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const parts = (o) => { const a = []; for (const it of (o && o.items) || []) for (const c of (it && it.components) || []) if (c) a.push(c); return a; };
const line = async (oid, iid) => { const o = await order(oid); return ((o && o.items) || []).find(i => i && i.id === iid) || null; };
const invAll = async () => { const r = await req('GET', '/api/v1/inventory'); return Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); };
const inv = async (id) => { const x = (await invAll()).find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const fg = async (desc) => (await invAll()).filter(i => String(i.description || '') === desc).map(i => [Number(i.quantityInStock) || 0, Number(i.quantityReserved) || 0]);
// stock part s<k> of ORD-S<k>: [quantity, base (originalQuantity), status]
const sp = async (k) => { const c = parts(await order('os' + k)).find(c => c.id === 's' + k); return c ? [Number(c.quantity), c.originalQuantity === undefined ? null : Number(c.originalQuantity), c.status] : null; };
const allocPart = async (oid, k) => parts(await order(oid)).find(c => c.allocatedFromStockOrderId === 'os' + k) || null;
const sh = (c) => c && [c.source, c.status, c.quantity, c.consumedQty || 0];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const logHas = async (oid, txt) => ((await order(oid)) || { logs: [] }).logs.some(l => l && String(l.message || '').includes(txt));
// allocate q rods of ORD-S<k> to ORD-V<n>, use u of them, register m made units; returns the allocated part id
const allocUse = async (k, n, q, u, m) => {
  const st = [(await act('ov' + n, 'allocate-stock-component', { itemId: 'iv' + n, stockOrderId: 'os' + k, stockCompId: 's' + k, allocateQty: q })).s];
  const c = await allocPart('ov' + n, k);
  if (u) st.push((await act('ov' + n, 'consume-factory-component', { itemId: 'iv' + n, compId: c && c.id, qty: u })).s);
  if (m) st.push((await act('ov' + n, 'register-manufacturing', { itemId: 'iv' + n, qty: m })).s);
  return { id: c && c.id, st };
};
const USED = 'were already used by production';

// ---------------- C1 ----------------
// I1 (reported case): ORD-S1 5 rods; 4 allocated to ORD-V1, all 4 used, 2 made; rollback-to-logged: ORD-S1 stays 1 (not 5), stock row inV1
// unchanged, the stock order log names the 4 used rods; ORD-V2 then asks 4 and gets only the 1 rod that exists
{
  const a = await allocUse(1, 1, 4, 4, 2); const s0 = await sp(1); const i0 = await inv('inV1');
  const r = await act('ov1', 'rollback-to-logged', { reason: 'made-up rollback' });
  const s1 = await sp(1); const i1 = await inv('inV1'); const lg = await logHas("os1", `allocated to Order ORD-V1 ${USED}: they are not returned to this Stock Order (stock order quantity 5 -> 1)`);
  const r2 = await act('ov2', 'allocate-stock-component', { itemId: 'iv2', stockOrderId: 'os1', stockCompId: 's1', allocateQty: 4 });
  const c2 = await allocPart('ov2', 1); const s2 = await sp(1);
  check('FB3790', 'I1 rollback-to-logged of ORD-V1 (4 allocated rods of ORD-S1 all used, 2 made): 200; ORD-S1 rod stays 1 (base 5 -> 1, not back to 5); stock row inV1 unchanged; stock order log names the 4 used rods; ORD-V2 asking 4 rods gets the 1 that exists (ORD-S1 0)',
    a.st.every(s => s === 200) && same(s0.slice(0, 1), [1]) && r.s === 200 && s1[0] === 1 && s1[1] === 1 && same(i0, i1) && lg && r2.s === 200 && c2 && Number(c2.quantity) === 1 && s2[0] === 0,
    { a, s0, r: brief(r), s1, i0, i1, lg, r2: brief(r2), c2: sh(c2), s2 });
}
// I2: reject-order then reopen: ORD-S2 4 to ORD-V3, all used, 2 made; cancel keeps ORD-S2 at 1, the reopen too; ORD-V4 gets 1 of 4 asked
{
  const a = await allocUse(2, 3, 4, 4, 2);
  const r = await act('ov3', 'reject-order', { reason: 'made-up cancel' }); const s1 = await sp(2);
  const r2 = await act('ov3', 'rollback-to-logged', { reason: 'made-up reopen' }); const s2 = await sp(2);
  const r3 = await act('ov4', 'allocate-stock-component', { itemId: 'iv4', stockOrderId: 'os2', stockCompId: 's2', allocateQty: 4 });
  const c3 = await allocPart('ov4', 2); const s3 = await sp(2);
  check('FB3791', 'I2 reject-order of ORD-V3 (4 allocated rods of ORD-S2 all used, 2 made) then reopen: both 200; ORD-S2 rod stays 1 after the cancel and after the reopen (not 5); ORD-V4 asking 4 gets 1 (ORD-S2 0)',
    a.st.every(s => s === 200) && r.s === 200 && s1[0] === 1 && r2.s === 200 && s2[0] === 1 && r3.s === 200 && c3 && Number(c3.quantity) === 1 && s3[0] === 0,
    { a, r: brief(r), s1, r2: brief(r2), s2, r3: brief(r3), c3: sh(c3), s3 });
}
// I3: line delete with nothing made: ORD-S3 4 to ORD-V5, all used; DELETE the line: 200, ORD-S3 stays 1, inV3 unchanged
{
  const a = await allocUse(3, 5, 4, 4, 0); const i0 = await inv('inV3');
  const r = await req('DELETE', '/api/v1/orders/ov5/items/iv5'); const s1 = await sp(3); const i1 = await inv('inV3');
  const lg = await logHas('ov5', 'were already used by production: they stay used');
  check('FB3792', 'I3 line delete of ORD-V5 line 1 (nothing made, 4 allocated rods of ORD-S3 all used): 200; ORD-S3 rod stays 1 (not 5); stock row inV3 unchanged; the order log says the 4 used rods stay used',
    a.st.every(s => s === 200) && r.s === 200 && s1[0] === 1 && s1[1] === 1 && same(i0, i1) && lg, { a, r: brief(r), s1, i0, i1, lg });
}
// I4 (looser case): remove-component of a part used in part: ORD-S4 4 to ORD-V6, 1 used; remove: the 3 unused go back (ORD-S4 1 -> 4),
// their reservation on inV4 is freed (4 in stock / 8 reserved -> 4 / 5), the return log names 3 returned and 1 used
{
  const a = await allocUse(4, 6, 4, 1, 0); const s0 = await sp(4); const i0 = await inv('inV4');
  const r = await act('ov6', 'remove-component', { itemId: 'iv6', compId: a.id }); const s1 = await sp(4); const i1 = await inv('inV4');
  const lg = await logHas("os4", "back to Stock Order due to component removal in Order ORD-V6. Remaining in Stock Order: 4 (1 used by production stay used)") && await logHas('os4', '(1 used by production stay used)');
  check('FB3793', 'I4 remove-component of the ORD-V6 part (4 rods of ORD-S4, 1 used): 200; the 3 unused rods go back (ORD-S4 1 -> 4, base 5 -> 4), the used one does not; stock row inV4 reservation freed for 3 (4/8 -> 4/5); log: returned 3, 1 used stays used',
    a.st.every(s => s === 200) && s0[0] === 1 && same(i0, [4, 8]) && r.s === 200 && s1[0] === 4 && s1[1] === 4 && same(i1, [4, 5]) && lg, { a, s0, i0, r: brief(r), s1, i1, lg });
}
// I5 (neighbour, nothing used): ORD-S5 3 to ORD-V7 unused, remove: all 3 back (5); 2 to ORD-V7, rollback: both back (5), base stays 5
{
  const a = await allocUse(5, 7, 3, 0, 0); const s0 = await sp(5);
  const r = await act('ov7', 'remove-component', { itemId: 'iv7', compId: a.id }); const s1 = await sp(5); const i1 = await inv('inV5');
  const b = await allocUse(5, 7, 2, 0, 0); const s2 = await sp(5);
  const r2 = await act('ov7', 'rollback-to-logged', { reason: 'made-up' }); const s3 = await sp(5);
  const o7 = await order('ov7');
  check('FB3794', 'I5 nothing used (as before): ORD-S5 3 rods to ORD-V7 unused, remove-component: all 3 back (2 -> 5); 2 more allocated then rollback: both back (3 -> 5); stock row inV5 back to 5/5 after the remove; base stays 5; no used-units record on ORD-V7',
    a.st[0] === 200 && s0[0] === 2 && r.s === 200 && s1[0] === 5 && b.st[0] === 200 && s2[0] === 3 && r2.s === 200 && s3[0] === 5 && s3[1] === 5 && same(i1, [5, 5]) && !(o7 && Array.isArray(o7.allocUsedKept) && o7.allocUsedKept.length),
    { a, s0, r: brief(r), s1, i1, b, s2, r2: brief(r2), s3, kept: o7 && o7.allocUsedKept });
}
// I6 (sibling routes): an order save without the used part and a line edit without it: ORD-S4 (4) 2 to ORD-V9 both used, save V9 with no
// parts; then 1 to ORD-V10 used, line edit with no parts. Either refused (nothing changed) or stored with the used rods kept off ORD-S4.
{
  const a = await allocUse(4, 9, 2, 2, 0); const s0 = await sp(4);
  const o9 = JSON.parse(JSON.stringify(await order('ov9'))); o9.items[0].components = [];
  const r = await req('PUT', '/api/v1/orders/ov9', o9); const s1 = await sp(4); const p9 = await allocPart('ov9', 4);
  const okSave = (r.s === 200 && !p9) || (r.s === 400 && p9 && Number(p9.consumedQty) === 2);
  const b = await allocUse(4, 10, 1, 1, 0); const s2 = await sp(4);
  const l10 = await line('ov10', 'iv10'); const r2 = await req('PUT', '/api/v1/orders/ov10/items/iv10', { ...JSON.parse(JSON.stringify(l10)), components: [] });
  const s3 = await sp(4); const p10 = await allocPart('ov10', 4);
  const okEdit = (r2.s === 200 && !p10) || (r2.s === 400 && p10 && Number(p10.consumedQty) === 1);
  check('FB3795', 'I6 order save of ORD-V9 without its part (2 rods of ORD-S4, both used) and line edit of ORD-V10 without its part (1 rod, used): each refused with the part kept or stored without it; ORD-S4 never gets a used rod back (4 -> 2 -> 2 -> 1 -> 1)',
    a.st.every(s => s === 200) && s0[0] === 2 && okSave && s1[0] === 2 && b.st.every(s => s === 200) && s2[0] === 1 && okEdit && s3[0] === 1,
    { a, s0, r: brief(r), s1, p9: sh(p9), b, s2, r2: brief(r2), s3, p10: sh(p10) });
}
// I7: two orders on one stock part, repeated reads, the record is server-owned: ORD-S5 (5) 2 to ORD-V8 used, 1 made; 2 to ORD-V11 unused
// (ORD-S5 1); rollback ORD-V8: 1 (5 - 2 used - 2 held by V11); remove V11's part: 3; three reads later still 3; an order save of ORD-V8
// sending its used-units record changed (qty 99, and then left out) stores the record as it was and ORD-S5 stays 3
{
  const a = await allocUse(5, 8, 2, 2, 1); const b = await allocUse(5, 11, 2, 0, 0); const s0 = await sp(5);
  const r = await act('ov8', 'rollback-to-logged', { reason: 'made-up' }); const s1 = await sp(5);
  const r2 = await act('ov11', 'remove-component', { itemId: 'iv11', compId: b.id }); const s2 = await sp(5);
  await orders(); await orders(); const s3 = await sp(5);
  const k0 = JSON.stringify(((await order('ov8')) || {}).allocUsedKept || null);
  const o8 = JSON.parse(JSON.stringify(await order('ov8'))); o8.allocUsedKept = [{ stockOrderId: 'os5', stockItemId: 'is5', stockPartId: 's5', qty: 99 }]; o8.notes = 'made-up note';
  const r3 = await req('PUT', '/api/v1/orders/ov8', o8);
  const o8b = JSON.parse(JSON.stringify(await order('ov8'))); delete o8b.allocUsedKept; const r4 = await req('PUT', '/api/v1/orders/ov8', o8b);
  const k1 = JSON.stringify(((await order('ov8')) || {}).allocUsedKept || null); const s4 = await sp(5);
  check('FB3796', 'I7 two orders on ORD-S5: V8 2 used (1 made) + V11 2 unused -> 1; rollback V8 -> 1 (used kept off, V11 still holds 2); remove V11 part -> 3; repeated reads stay 3; order saves sending a changed or no used-units record keep the stored record (2 units) and ORD-S5 at 3',
    a.st.every(s => s === 200) && b.st[0] === 200 && s0[0] === 1 && r.s === 200 && s1[0] === 1 && r2.s === 200 && s2[0] === 3 && s3[0] === 3 && s3[1] === 3 &&
      r3.s === 200 && r4.s === 200 && k0 === k1 && /"qty":2/.test(k0) && s4[0] === 3,
    { a, b, s0, r: brief(r), s1, r2: brief(r2), s2, s3, r3: brief(r3), r4: brief(r4), k0, k1, s4 });
}
// I8 (roles): ORD-S3 (1 left after I3) 1 rod to ORD-V12, used; wh1 (warehouse) rollback / cancel: 403, nothing changed; fin1 (finance)
// cancel: 200, ORD-S3 stays 0; sales1 reopen: 200, ORD-S3 stays 0
{
  const a = await allocUse(3, 12, 1, 1, 0); const s0 = await sp(3); const p0 = sh(await allocPart('ov12', 3));
  const w1 = await act('ov12', 'rollback-to-logged', { reason: 'made-up' }, 'wh1'); const w2 = await act('ov12', 'reject-order', { reason: 'made-up' }, 'wh1');
  const s1 = await sp(3); const p1 = sh(await allocPart('ov12', 3)); const st1 = ((await order('ov12')) || {}).status;
  const r = await act('ov12', 'reject-order', { reason: 'made-up cancel' }, 'fin1'); const s2 = await sp(3);
  const r2 = await act('ov12', 'rollback-to-logged', { reason: 'made-up reopen' }, 'sales1'); const s3 = await sp(3);
  check('FB3797', 'I8 roles: ORD-V12 holds 1 used rod of ORD-S3 (ORD-S3 0): wh1 (warehouse) rollback and cancel refused 403, part and ORD-S3 unchanged; fin1 cancel 200 and sales1 reopen 200, ORD-S3 stays 0 (the used rod never comes back)',
    a.st.every(s => s === 200) && s0[0] === 0 && w1.s === 403 && w2.s === 403 && same(s0, s1) && same(p0, p1) && st1 === 'MANUFACTURING' && r.s === 200 && s2[0] === 0 && r2.s === 200 && s3[0] === 0,
    { a, s0, w1: brief(w1), w2: brief(w2), s1, p0, p1, st1, r: brief(r), s2, r2: brief(r2), s3 });
}
// I9 (C3, supervisor decision 2026-12-14 for v1.0001345 round 2): on the admin hard delete the units production used stay used:
// mgr1 hard delete of ORD-V5 refused 403; adm1 hard delete: the 4 used rods ORD-V5 kept off ORD-S3 (line delete in I3) stay off
// (ORD-S3 stays 0, DEPLETED; ORD-V12's used rod stays off too); stock row inV3 unchanged
{
  const s0 = await sp(3); const i0 = await inv('inV3');
  const m = await act('ov5', 'hard-delete-order', {}, 'mgr1'); const s1 = await sp(3);
  const r = await act('ov5', 'hard-delete-order', {}); const s2 = await sp(3); const i2 = await inv('inV3'); const gone = !(await order('ov5'));
  check('FB3798', 'I9 admin hard delete keeps used units used: mgr1 refused 403 (ORD-S3 unchanged); adm1 hard delete of ORD-V5: 200, order gone, its 4 used rods stay off ORD-S3 (stays 0, base 0, DEPLETED), ORD-V12 used rod stays off; stock row inV3 unchanged',
    s0[0] === 0 && m.s === 403 && same(s0, s1) && r.s === 200 && gone && same(s0, s2) && s2[0] === 0 && s2[1] === 0 && s2[2] === 'DEPLETED' && same(i0, i2), { s0, m: brief(m), s1, r: brief(r), gone, s2, i0, i2 });
}

// ---------------- C2 ----------------
const LINE_DROP = 'Server-owned line counts sent by the client were not stored';
const newOrder = (ref, status, items) => ({ internalOrderNumber: ref, customerReferenceNumber: 'REF-' + ref, customerName: 'Gamma Co', orderDate: '2026-12-05T09:00:00.000Z', status, payments: [], logs: [], items });
const nl = (id, desc, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: 3, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'MANUFACTURING', components: [], ...o });
const own = (o, f) => o && Object.prototype.hasOwnProperty.call(o, f);
const made = (l) => (l && own(l, 'manufacturedQty')) ? l.manufacturedQty : 'none';
const hub = (l) => (l && own(l, 'hubReceivedQty')) ? l.hubReceivedQty : 'none';
const madeZero = (l) => [0, 'none', null].includes(made(l));
const created = async (r) => { const id = r.j && (r.j.id || (r.j.order && r.j.order.id)); return id ? await order(id) : null; };
// J1 (reported case): sales1 creates a LOGGED order with manufacturedQty 3: 201, stored without it, log line; cancel puts no finished units into stock
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-N1', 'LOGGED', [nl('in1', 'line N1 made-up', { manufacturedQty: 3 })]), 'sales1');
  const o = await created(r); const l = o && o.items[0]; const lg = o && o.logs.some(x => String(x.message || '').startsWith(LINE_DROP) && String(x.message).includes('1 new line'));
  const c = o ? await act(o.id, 'reject-order', { reason: 'made-up cancel' }, 'sales1') : { s: 0 }; const f = await fg('line N1 made-up');
  check('FB3800', 'J1 sales1 POST /api/v1/orders LOGGED with manufacturedQty 3: 201, stored line has no made count, order log names the dropped count on 1 new line; cancel 200 puts no finished unit of the line into stock',
    r.s === 201 && madeZero(l) && lg && c.s === 200 && f.every(x => x[0] === 0), { r: brief(r), made: made(l), lg, c: brief(c), f });
}
// J2: adm1 creates a MANUFACTURING order: line made 3 with an own-stock part consumedQty 3 (inH3), TRADING line hubReceivedQty 2: none stored;
// the part reserves 3 on inH3 as normal; cancel frees it; no finished / hub units into stock; inH3 in-stock unchanged
{
  const i0 = await inv('inH3');
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-N2', 'MANUFACTURING', [
    nl('in2a', 'line N2a made-up', { manufacturedQty: 3, components: [{ id: 'n2p', description: 'stock pin', quantity: 3, unit: 'pcs', unitCost: 50, source: 'STOCK', inventoryItemId: 'inH3', status: 'RESERVED', consumedQty: 3 }] }),
    nl('in2b', 'line N2b made-up', { productionType: 'TRADING', quantity: 2, hubReceivedQty: 2 })]));
  const o = await created(r); const la = o && o.items.find(x => x.id === 'in2a'); const lb = o && o.items.find(x => x.id === 'in2b');
  const pa = la && (la.components || []).find(c => c && c.id === 'n2p'); const i1 = await inv('inH3');
  const c = o ? await act(o.id, 'reject-order', { reason: 'made-up' }) : { s: 0 }; const i2 = await inv('inH3');
  const f = [...await fg('line N2a made-up'), ...await fg('line N2b made-up')];
  check('FB3801', 'J2 adm1 create MANUFACTURING: line made 3 + own-stock part consumedQty 3, TRADING line hubReceivedQty 2: 201, no made / hub / used count stored; inH3 reserved +3 then freed by the cancel, in stock unchanged (5); no finished or hub unit into stock',
    r.s === 201 && madeZero(la) && [0, 'none', null].includes(hub(lb)) && pa && !Number(pa.consumedQty) && i1 && i1[0] === i0[0] && i1[1] === i0[1] + 3 && c.s === 200 && same(i2, i0) && f.every(x => x[0] === 0),
    { r: brief(r), la: made(la), lb: hub(lb), pa: sh(pa), i0, i1, c: brief(c), i2, f });
}
// J3 (looser case): create with manufacturedQty 0, null and absent on three lines: 201, no dropped-count log line
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-N3', 'LOGGED', [nl('in3a', 'line N3a', { manufacturedQty: 0 }), nl('in3b', 'line N3b', { manufacturedQty: null }), nl('in3c', 'line N3c')]), 'sales1');
  const o = await created(r); const lg = o && o.logs.some(x => String(x.message || '').startsWith(LINE_DROP));
  check('FB3802', 'J3 create with manufacturedQty 0, null and none on three lines: 201, all three lines stored with no made units, no dropped-count log line (nothing was taken away)',
    r.s === 201 && o && o.items.length === 3 && o.items.every(madeZero) && !lg, { r: brief(r), lines: o && o.items.map(made), lg });
}
// J4: order save of ORD-H2 (stored line ih2, nothing made) adding a NEW line with manufacturedQty 2 and hubReceivedQty 2 and sending ih2 with
// manufacturedQty 5: the new line stores none, ih2 keeps its stored 0; log line names 1 new line
{
  const o = JSON.parse(JSON.stringify(await order('oh2')));
  o.items[0].manufacturedQty = 5; o.items.push(nl('ih2new', 'line H2 new made-up', { quantity: 1, manufacturedQty: 2, hubReceivedQty: 2 }));
  const r = await req('PUT', '/api/v1/orders/oh2', o);
  const o2 = await order('oh2'); const l0 = o2 && o2.items.find(x => x.id === 'ih2'); const l1 = o2 && o2.items.find(x => x.id === 'ih2new');
  const lg = o2 && o2.logs.some(x => String(x.message || '').startsWith(LINE_DROP) && String(x.message).includes('1 new line'));
  check('FB3803', 'J4 order save of ORD-H2 adding a new line with manufacturedQty 2 / hubReceivedQty 2 and sending the stored line with manufacturedQty 5: 200; new line stores no made / hub count; stored line keeps 0; log names 1 new line',
    r.s === 200 && l1 && madeZero(l1) && [0, 'none', null].includes(hub(l1)) && madeZero(l0) && lg, { r: brief(r), l0: made(l0), l1: l1 && [made(l1), hub(l1)], lg });
}
// J5 (neighbour): made units still come from production only: a created MANUFACTURING order (own-stock part 2 on inH3, made 9 sent)
// registers 1 made unit (200, made 1); an order save sending manufacturedQty 0 keeps 1; a cancel then puts 1 finished unit into stock
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-N5', 'MANUFACTURING', [nl('in5', 'line N5 made-up', { quantity: 2, manufacturedQty: 9,
    components: [{ id: 'n5p', description: 'stock pin', quantity: 2, unit: 'pcs', unitCost: 50, source: 'STOCK', inventoryItemId: 'inH3', status: 'RESERVED' }] })]));
  const o = await created(r); const m0 = o && made(o.items[0]);
  const g = o ? await act(o.id, 'register-manufacturing', { itemId: 'in5', qty: 1 }) : { s: 0 }; const m1 = o && made(await line(o.id, 'in5'));
  const ox = o && JSON.parse(JSON.stringify(await order(o.id))); if (ox) ox.items[0].manufacturedQty = 0;
  const s = ox ? await req('PUT', '/api/v1/orders/' + o.id, ox) : { s: 0 }; const m2 = o && made(await line(o.id, 'in5'));
  check('FB3804', 'J5 made units only from production: create with manufacturedQty 9 stores none; register-manufacturing 1 -> 200, made 1; an order save sending 0 keeps 1',
    r.s === 201 && [0, 'none', null].includes(m0) && g.s === 200 && m1 === 1 && s.s === 200 && m2 === 1, { r: brief(r), m0, g: brief(g), m1, s: brief(s), m2 });
}
// J6 (stricter values, role variant): mgr1 creates with manufacturedQty "3", -1, {n:3}, true and hubReceivedQty "2": 201, none stored, log
// names 4 new lines; a copy of a stored line id in an ORD-H1 save with manufacturedQty 4: refused, or stored without a made count on the copy
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-N6', 'LOGGED', [nl('in6a', 'line N6a', { manufacturedQty: '3' }), nl('in6b', 'line N6b', { manufacturedQty: -1 }),
    nl('in6c', 'line N6c', { manufacturedQty: { n: 3 } }), nl('in6d', 'line N6d', { manufacturedQty: true, productionType: 'TRADING', hubReceivedQty: '2' })]), 'mgr1');
  const o = await created(r); const lg = o && o.logs.some(x => String(x.message || '').startsWith(LINE_DROP) && String(x.message).includes('4 new lines'));
  const okC = r.s === 201 && o && o.items.length === 4 && o.items.every(madeZero) && o.items.every(l => [0, 'none', null].includes(hub(l))) && lg;
  const h1 = JSON.parse(JSON.stringify(await order('oh1'))); const cp = JSON.parse(JSON.stringify(h1.items[0])); cp.manufacturedQty = 4; cp.components = []; h1.items.push(cp);
  const r2 = await req('PUT', '/api/v1/orders/oh1', h1); const h1b = await order('oh1'); const ls = (h1b && h1b.items.filter(x => x.id === 'ih1')) || [];
  const okCopy = (r2.s === 400 && ls.length === 1) || (r2.s === 200 && ls.length === 2 && ls.filter(l => !madeZero(l)).length <= 1);
  check('FB3805', 'J6 mgr1 create with manufacturedQty "3" / -1 / object / true and hubReceivedQty "2": 201, no line stores a made or hub count, log names 4 new lines; an ORD-H1 save with a copy of line ih1 carrying manufacturedQty 4: refused or the copy stores no made count',
    okC && okCopy, { r: brief(r), lines: o && o.items.map(l => [made(l), hub(l)]), lg, r2: brief(r2), ls: ls.map(made) });
}
