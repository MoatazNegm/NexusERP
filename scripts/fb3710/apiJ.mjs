// FB3710 section J (round 1337, stored stock): ERP-1337-C4 and ERP-1337-C5.
// C4: a stock row reservation was released two or three times: rollback-to-logged (transferReceivedItemsToFreeStock, then a
// reconcileInventory inside the case, then the one after the switch), reject-order (the transfer, a direct RELEASE when the part names the
// row by description, then the reconcile), revert-po, set-production-type to TRADING and the trading move to the hub (direct release, then
// the reconcile). Another order's reserved units on the same row became free stock (ORD-A9 rollback: inA 3 / 3 -> 3 / 0 instead of 3 / 2).
// Now reconcileInventory releases each reservation once. C5: a stored line kept a client hubReceivedQty / deliveredQty (order save, line
// edit), so a cancel put phantom units into free stock or lost made units. Now every line progress count is server-owned on stored lines.
// Seed variant 'j' (seed.mjs): variant i data + ORD-J1..J4, ORD-SJ, the pairs ORD-M1/M2 (inM), ORD-R1/R2 (inR), ORD-T1/T2 (inT),
// ORD-U1/U2 (inU), ORD-L1 (id-less line), ORD-L2 (trading bulb ordered). ONE private test server (launch.sh). Prints PASS/FAIL lines only.
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1600))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const parts = (o) => { const a = []; for (const it of (o && o.items) || []) for (const c of (it && it.components) || []) if (c) a.push(c); return a; };
const part = async (oid, pid) => parts(await order(oid)).find(c => c.id === pid) || null;
const invAll = async () => { const r = await req('GET', '/api/v1/inventory'); return Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); };
const inv = async (id) => { const x = (await invAll()).find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const fg = async (desc) => (await invAll()).filter(i => String(i.description || '') === desc).map(i => [Number(i.quantityInStock) || 0, Number(i.quantityReserved) || 0]);
const tot = async () => (await invAll()).reduce((s, i) => s + (Number(i.quantityInStock) || 0), 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const ps = (c) => c && [c.status, Number(c.quantity), c.inventoryItemId || null];
const COUNTS = ['manufacturedQty', 'hubReceivedQty', 'approvedForDispatchQty', 'dispatchedQty', 'shippedQty', 'deliveredQty'];
const cnt = (l) => l ? COUNTS.map(f => (Object.prototype.hasOwnProperty.call(l, f) ? l[f] : '-')) : null;
const zeroish = (v) => v === '-' || v === null || v === 0 || v === undefined;
const newOrder = (ref, items, status = 'LOGGED') => ({ internalOrderNumber: ref, customerReferenceNumber: 'REF-' + ref, customerName: 'Gamma Co', orderDate: '2026-12-05T09:00:00.000Z', status, payments: [], logs: [], items });
const tl = (id, desc, o = {}) => ({ id, orderNumber: 'SKU-' + id, description: desc, quantity: 3, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', components: [], ...o });
const created = async (r) => { const id = r.j && (r.j.id || (r.j.order && r.j.order.id)); return id ? await order(id) : null; };
const saveWith = async (oid, f, u = 'adm1') => { const x = JSON.parse(JSON.stringify(await order(oid))); f(x); return req('PUT', '/api/v1/orders/' + oid, x, u); };
const editLine = async (oid, iid, f, u = 'adm1') => { const l = JSON.parse(JSON.stringify(((await order(oid)).items || []).find(i => i && i.id === iid))); f(l); return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, l, u); };

// ---------------- C4: a reservation is released once ----------------
// J1 (reported case): rollback-to-logged of ORD-A9 (1 own-stock bracket reserved on inA; ORD-A1 holds 2 received brackets reserved there)
{
  const i0 = await inv('inA'); const r = await act('oa9', 'rollback-to-logged', { reason: 'made-up rollback' }); const i1 = await inv('inA');
  const a1 = await part('oa1', 'a_buy'); const o9 = await order('oa9');
  const r2 = await act('oa9', 'rollback-to-logged', { reason: 'made-up again' }); const i2 = await inv('inA');
  check('FB3810', 'J1 rollback-to-logged of ORD-A9 (1 own-stock bracket reserved on inA, ORD-A1 holds 2 received brackets reserved on the same row): 200; inA 3 / 3 -> 3 / 2 (not 3 / 0); ORD-A1 bracket still RECEIVED 2 on inA; ORD-A9 LOGGED with no parts; a second rollback refused and inA stays 3 / 2',
    same(i0, [3, 3]) && r.s === 200 && same(i1, [3, 2]) && same(ps(a1), ['RECEIVED', 2, 'inA']) && o9.status === 'LOGGED' && parts(o9).length === 0 && r2.s >= 400 && same(i2, [3, 2]),
    { i0, r: brief(r), i1, a1: ps(a1), st: o9 && o9.status, n: parts(o9).length, r2: brief(r2), i2 });
}
// J2: reject-order of ORD-M1 (2 own-stock clamps reserved, ORD-M2 holds 1 on inM), then its reopen
{
  const i0 = await inv('inM'); const r = await act('om1', 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const i1 = await inv('inM');
  const r2 = await act('om1', 'rollback-to-logged', { reason: 'made-up reopen' }, 'sales1'); const i2 = await inv('inM'); const m2 = await part('om2', 'm2_stk');
  check('FB3811', 'J2 reject-order of ORD-M1 by sales1 (2 own-stock clamps reserved on inM, ORD-M2 holds 1 there): 200, inM 5 / 3 -> 5 / 1 (not 5 / 0); the reopen (rollback-to-logged of the cancelled order) 200 and inM stays 5 / 1; ORD-M2 clamp still RESERVED 1 on inM',
    same(i0, [5, 3]) && r.s === 200 && same(i1, [5, 1]) && r2.s === 200 && same(i2, [5, 1]) && same(ps(m2), ['RESERVED', 1, 'inM']),
    { i0, r: brief(r), i1, r2: brief(r2), i2, m2: ps(m2) });
}
// J3: reject-order of ORD-J3 whose received hinge part also names the row by description (the old third release), then of ORD-J4
{
  const i0 = await inv('inK'); const r = await act('oj3', 'reject-order', { reason: 'made-up cancel' }, 'fin1'); const i1 = await inv('inK'); const j4 = await part('oj4', 'j4_stk');
  const r2 = await act('oj4', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const i2 = await inv('inK');
  check('FB3812', 'J3 reject-order of ORD-J3 by fin1 (2 received hinges reserved on inK, part description = the stock row description; ORD-J4 holds 1 own-stock hinge there): 200, inK 3 / 3 -> 3 / 1 (not 3 / 0), in stock unchanged; ORD-J4 hinge still RESERVED; then reject-order of ORD-J4: inK 3 / 0 (its own unit released, once)',
    same(i0, [3, 3]) && r.s === 200 && same(i1, [3, 1]) && same(ps(j4), ['RESERVED', 1, 'inK']) && r2.s === 200 && same(i2, [3, 0]),
    { i0, r: brief(r), i1, j4: ps(j4), r2: brief(r2), i2 });
}
// J4: revert-po of the received pin part of ORD-R1 (2 reserved on inR; ORD-R2 holds 1 own-stock pin there)
{
  const i0 = await inv('inR'); const r = await act('or1', 'revert-po', { itemId: 'ir1', componentId: 'r1_buy', reason: 'made-up revert' }); const i1 = await inv('inR');
  const r1 = await part('or1', 'r1_buy'); const r2p = await part('or2', 'r2_stk');
  check('FB3813', 'J4 revert-po of ORD-R1 pin part (RECEIVED 2, reserved on inR; ORD-R2 holds 1 own-stock pin there): 200, part AWARDED; inR 3 / 3 -> 3 / 1 (not 3 / 0), in stock unchanged (the 2 delivered pins are free stock); ORD-R2 pin still RESERVED 1',
    same(i0, [3, 3]) && r.s === 200 && r1 && r1.status === 'AWARDED' && same(i1, [3, 1]) && same(ps(r2p), ['RESERVED', 1, 'inR']),
    { i0, r: brief(r), r1: ps(r1), i1, r2p: ps(r2p) });
}
// J5: set-production-type to TRADING of ORD-T1 (2 own-stock rings reserved on inT; ORD-T2 holds 2 there), then back to MANUFACTURING
{
  const i0 = await inv('inT'); const r = await act('ot1', 'set-production-type', { itemId: 'it1', type: 'TRADING' }); const i1 = await inv('inT');
  const r2 = await act('ot1', 'set-production-type', { itemId: 'it1', type: 'MANUFACTURING' }); const i2 = await inv('inT'); const t2 = await part('ot2', 't2_stk');
  check('FB3814', 'J5 set-production-type TRADING on ORD-T1 line (2 own-stock rings reserved on inT, ORD-T2 holds 2 there): 200, inT 6 / 4 -> 6 / 2 (not 6 / 0); back to MANUFACTURING 200 and inT stays 6 / 2; ORD-T2 rings still RESERVED 2',
    same(i0, [6, 4]) && r.s === 200 && same(i1, [6, 2]) && r2.s === 200 && same(i2, [6, 2]) && same(ps(t2), ['RESERVED', 2, 'inT']),
    { i0, r: brief(r), i1, r2: brief(r2), i2, t2: ps(t2) });
}
// J6: the trading move to the hub (an order save of ORD-J1 whose lamps are all received through the warehouse; ORD-J2 holds 3 on inJ)
{
  const i0 = await inv('inJ'); const r = await saveWith('oj1', x => { x.notes = 'made-up note'; }); const o1 = await order('oj1'); const i1 = await inv('inJ');
  const r2 = await saveWith('oj1', x => { x.notes = 'made-up note 2'; }); const i2 = await inv('inJ');
  const r3 = await act('oj2', 'reject-order', { reason: 'made-up cancel' }); const i3 = await inv('inJ');
  check('FB3815', 'J6 trading move to the hub (order save of ORD-J1, 2 lamps received through the warehouse, reserved on inJ; ORD-J2 holds 3 own-stock lamps there): 200, ORD-J1 IN_PRODUCT_HUB, lamp part Manufactured, inJ 5 / 5 -> 5 / 3 (not 5 / 1); a second save keeps 5 / 3; reject-order of ORD-J2 then 5 / 0',
    same(i0, [5, 5]) && r.s === 200 && o1.status === 'IN_PRODUCT_HUB' && same(parts(o1).map(c => c.status), ['Manufactured']) && same(i1, [5, 3]) && r2.s === 200 && same(i2, [5, 3]) && r3.s === 200 && same(i3, [5, 0]),
    { i0, r: brief(r), st: o1 && o1.status, ps: parts(o1).map(c => c.status), i1, r2: brief(r2), i2, r3: brief(r3), i3 });
}
// J7 (stricter): a bought part used in part: 1 of 3 cogs of ORD-U1 used by production, then the order cancel (ORD-U2 holds 1 on inU)
{
  const i0 = await inv('inU'); const u = await act('ou1', 'consume-factory-component', { itemId: 'iu1', compId: 'u1_buy', qty: 1 }); const i1 = await inv('inU');
  const r = await act('ou1', 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const i2 = await inv('inU'); const u2 = await part('ou2', 'u2_stk');
  check('FB3816', 'J7 stricter: ORD-U1 uses 1 of its 3 received cogs (inU 4 / 4 -> 3 / 3), then reject-order by sales1: 200, inU 3 / 1 (the 2 unused cogs free, the used one not released a second time, ORD-U2 keeps its 1; not 3 / 0); ORD-U2 cog still RESERVED 1',
    same(i0, [4, 4]) && u.s === 200 && same(i1, [3, 3]) && r.s === 200 && same(i2, [3, 1]) && same(ps(u2), ['RESERVED', 1, 'inU']),
    { i0, u: brief(u), i1, r: brief(r), i2, u2: ps(u2) });
}
// J8 roles: wh1 (warehouse) may neither cancel nor roll back (nothing changes); sales1 cancels ORD-R2 (its own pin released once)
{
  const iM0 = await inv('inM'); const w1 = await act('om2', 'reject-order', { reason: 'made-up' }, 'wh1'); const w2 = await act('or2', 'rollback-to-logged', { reason: 'made-up' }, 'wh1');
  const iM1 = await inv('inM'); const iR0 = await inv('inR'); const s = await act('or2', 'reject-order', { reason: 'made-up' }, 'sales1'); const iR1 = await inv('inR');
  const m = await act('om2', 'rollback-to-logged', { reason: 'made-up' }, 'mgr1'); const iM2 = await inv('inM');
  check('FB3817', 'J8 roles: wh1 reject-order of ORD-M2 and rollback of ORD-R2 refused (403), inM unchanged 5 / 1; sales1 reject-order of ORD-R2: 200, inR 3 / 1 -> 3 / 0 (released once); mgr1 rollback of ORD-M2: 200, inM 5 / 1 -> 5 / 0',
    w1.s === 403 && w2.s === 403 && same(iM0, [5, 1]) && same(iM1, [5, 1]) && same(iR0, [3, 1]) && s.s === 200 && same(iR1, [3, 0]) && m.s === 200 && same(iM2, [5, 0]),
    { w1: brief(w1), w2: brief(w2), iM0, iM1, iR0, s: brief(s), iR1, m: brief(m), iM2 });
}
// J9 neighbours unchanged: an order save that keeps its own-stock part keeps its reservation; repeated reads; admin hard delete (user
// ruling, its own direct release, once)
{
  const iT0 = await inv('inT'); const r = await saveWith('ot2', x => { x.notes = 'made-up echo'; }); await orders(); await orders(); const iT1 = await inv('inT');
  const h = await act('ot2', 'hard-delete-order', {}); const iT2 = await inv('inT'); const gone = !(await order('ot2'));
  check('FB3818', 'J9 neighbours: order save of ORD-T2 (2 own-stock rings, nothing removed) 200 and two reads: inT stays 6 / 2; admin hard delete of ORD-T2 (unchanged by user ruling): 200, order gone, inT 6 / 0 (released once, not below)',
    same(iT0, [6, 2]) && r.s === 200 && same(iT1, [6, 2]) && h.s === 200 && gone && same(iT2, [6, 0]),
    { iT0, r: brief(r), iT1, h: brief(h), gone, iT2 });
}
// J10 the round 1336 observation (stock row 2 in stock / 6 reserved after 4 allocated, 3 used): a stock order's receipt reserves nothing
// on its row, so the real figures are 2 / 1 (the made-up seed of section I gave the stock-order rows 5 reserved)
{
  const i0 = await inv('inSJ'); const r = await act('osj', 'receive-component', { itemId: 'isj', compId: 'sj', qty: 5 }); const i1 = await inv('inSJ');
  const a = await act('ov12', 'allocate-stock-component', { itemId: 'iv12', stockOrderId: 'osj', stockCompId: 'sj', allocateQty: 4 }); const i2 = await inv('inSJ');
  const c = parts(await order('ov12')).find(x => x.allocatedFromStockOrderId === 'osj');
  const u = await act('ov12', 'consume-factory-component', { itemId: 'iv12', compId: c && c.id, qty: 3 }); const i3 = await inv('inSJ');
  check('FB3819', 'J10 stock order ORD-SJ receives its 5 tubes (receive-component): 200, row inSJ 5 / 0 (a stock order reserves nothing); 4 allocated to ORD-V12: 5 / 4; 3 of them used by production: 2 / 1 (2 tubes in stock, the 1 unused allocated tube reserved; no unit counted twice)',
    same(i0, [0, 0]) && r.s === 200 && same(i1, [5, 0]) && a.s === 200 && same(i2, [5, 4]) && u.s === 200 && same(i3, [2, 1]),
    { i0, r: brief(r), i1, a: brief(a), i2, c: c && [c.status, c.source, c.quantity], u: brief(u), i3 });
}

// ---------------- C5: line progress counts are server-owned on stored lines ----------------
// K1 (reported case): sales1 order save raising hubReceivedQty on an existing TRADING line of a LOGGED order, then the cancel
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K1', [tl('k1', 'K1 trading line')]), 'sales1'); const o = await created(r); const t0 = await tot();
  const s = await saveWith(o.id, x => { x.items[0].hubReceivedQty = 3; }, 'sales1'); const l = (await order(o.id)).items[0];
  const c = await act(o.id, 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const t1 = await tot(); const f = await fg('K1 trading line');
  check('FB3820', 'K1 reported case: sales1 creates LOGGED ORD-K1 (TRADING line, nothing at the hub), order save with hubReceivedQty 3 on the stored line: 200 but the count is not stored; cancel 200: total free stock unchanged (no phantom lamps), no stock row with units for the line',
    r.s === 201 && s.s === 200 && zeroish(cnt(l)[1]) && c.s === 200 && t1 === t0 && f.every(x => x[0] === 0),
    { r: brief(r), s: brief(s), cnt: cnt(l), c: brief(c), t0, t1, f });
}
// K2: the same through the line edit route
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K2', [tl('k2', 'K2 trading line')]), 'sales1'); const o = await created(r); const t0 = await tot();
  const s = await editLine(o.id, 'k2', l => { l.hubReceivedQty = 3; }, 'sales1'); const l = (await order(o.id)).items[0];
  const c = await act(o.id, 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const t1 = await tot();
  check('FB3821', 'K2 line edit (PUT /orders/:id/items/:itemId) by sales1 with hubReceivedQty 3 on the stored TRADING line of LOGGED ORD-K2: 200 but not stored; cancel: total free stock unchanged',
    r.s === 201 && s.s === 200 && zeroish(cnt(l)[1]) && c.s === 200 && t1 === t0, { r: brief(r), s: brief(s), cnt: cnt(l), c: brief(c), t0, t1 });
}
// K3: delivery counts: ORD-H1 makes 2 units, then sales1 (line edit) and adm1 (order save) raise the dispatch / delivery counts; the cancel
// must still put the 2 made units into free stock
{
  const g = await act('oh1', 'register-manufacturing', { itemId: 'ih1', qty: 2 });
  // v1.0001338 (ERP-1338-LOCK): the line edit obeys the order lock, so sales1 (Sales only) now gets 403 on this MANUFACTURING order; the
  // count check runs as fin1 (a role the lock does not concern), and the sales1 request must change nothing
  const eS = await editLine('oh1', 'ih1', l => { l.deliveredQty = 2; l.dispatchedQty = 2; }, 'sales1');
  const e = await editLine('oh1', 'ih1', l => { l.deliveredQty = 2; l.dispatchedQty = 2; }, 'fin1');
  const s = await saveWith('oh1', x => { Object.assign(x.items[0], { deliveredQty: 2, shippedQty: 2, approvedForDispatchQty: 2, manufacturedQty: 0 }); }, 'adm1');
  const l = (await order('oh1')).items[0]; const c = await act('oh1', 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const f = await fg('line H1');
  check('FB3822', 'K3 ORD-H1 makes 2 units (register-manufacturing); sales1 line edit deliveredQty 2 / dispatchedQty 2: 403 order lock (v1.0001338); fin1 line edit deliveredQty 2 / dispatchedQty 2 and adm1 order save deliveredQty 2 / shippedQty 2 / approvedForDispatchQty 2 / manufacturedQty 0: both 200, made stays 2 and no dispatch / delivery count is stored; cancel: the 2 made units go to free stock (line H1 row 2 / 0), not lost',
    g.s === 200 && eS.s === 403 && e.s === 200 && s.s === 200 && cnt(l)[0] === 2 && cnt(l).slice(2).every(zeroish) && c.s === 200 && same(f, [[2, 0]]),
    { g: brief(g), eS: brief(eS), e: brief(e), s: brief(s), cnt: cnt(l), c: brief(c), f });
}
// K4 (stricter + looser): real receipt writes the hub count; client lowering / raising / leaving it out keeps the stored 2; cancel adds nothing
{
  const t0 = await tot(); const rc = await act('ol2', 'receive-component', { itemId: 'il2', compId: 'l2', qty: 2 }); const h1 = cnt((await order('ol2')).items[0])[1]; const t1 = await tot();
  const s1 = await saveWith('ol2', x => { x.items[0].hubReceivedQty = 0; }); const h2 = cnt((await order('ol2')).items[0])[1];
  // v1.0001338 (ERP-1338-LOCK): sales1 is now refused by the order lock (IN_PRODUCT_HUB); the count check runs as fin1
  const s2S = await editLine('ol2', 'il2', l => { l.hubReceivedQty = 5; }, 'sales1');
  const s2 = await editLine('ol2', 'il2', l => { l.hubReceivedQty = 5; }, 'fin1'); const h3 = cnt((await order('ol2')).items[0])[1];
  const s3 = await saveWith('ol2', x => { delete x.items[0].hubReceivedQty; }); const h4 = cnt((await order('ol2')).items[0])[1];
  const c = await act('ol2', 'reject-order', { reason: 'made-up cancel' }); const t2 = await tot();
  check('FB3823', 'K4 receive-component of ORD-L2 trading bulbs (2): 200, hub count 2 written by the server, +2 in stock; order save with hub 0, line edit (fin1) with 5, order save without the field: all 200, hub count stays 2 (the same line edit by sales1: 403 order lock, v1.0001338); cancel: total stock unchanged (the 2 received bulbs counted once, no phantom)',
    rc.s === 200 && h1 === 2 && t1 === t0 + 2 && s1.s === 200 && h2 === 2 && s2S.s === 403 && s2.s === 200 && h3 === 2 && s3.s === 200 && h4 === 2 && c.s === 200 && t2 === t1,
    { rc: brief(rc), h1, t0, t1, s1: brief(s1), h2, s2S: brief(s2S), s2: brief(s2), h3, s3: brief(s3), h4, c: brief(c), t2 });
}
// K5 (looser): other line edits still apply; the stored counts sent back unchanged pass
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K5', [tl('k5', 'K5 trading line')]), 'sales1'); const o = await created(r);
  const e = await editLine(o.id, 'k5', l => { l.description = 'K5 trading line renamed'; l.pricePerUnit = 120; }, 'sales1');
  const s = await saveWith(o.id, x => { x.notes = 'made-up K5'; }, 'sales1'); const o2 = await order(o.id); const l = o2.items[0];
  check('FB3824', 'K5 looser: line edit of ORD-K5 (description and price) and an order save echoing the stored line: both 200, the description / price / notes changes are stored, counts unchanged (none)',
    r.s === 201 && e.s === 200 && s.s === 200 && l.description === 'K5 trading line renamed' && Number(l.pricePerUnit) === 120 && o2.notes === 'made-up K5' && cnt(l).every(zeroish),
    { r: brief(r), e: brief(e), s: brief(s), d: l && l.description, p: l && l.pricePerUnit, n: o2 && o2.notes, cnt: cnt(l) });
}
// K6: a stored line WITHOUT an id (older data) sent back by an order save with counts: the stored (none) are kept; cancel adds nothing
{
  const t0 = await tot(); const s = await saveWith('ol1', x => { Object.assign(x.items[0], { hubReceivedQty: 3, dispatchedQty: 2, deliveredQty: 1 }); });
  const l = (await order('ol1')).items[0]; const c = await act('ol1', 'reject-order', { reason: 'made-up cancel' }); const t1 = await tot();
  check('FB3825', 'K6 ORD-L1 line stored WITHOUT an id: adm1 order save sends it (no id) with hubReceivedQty 3, dispatchedQty 2, deliveredQty 1: 200, none stored; cancel: total stock unchanged',
    s.s === 200 && cnt(l).every(zeroish) && c.s === 200 && t1 === t0, { s: brief(s), cnt: cnt(l), c: brief(c), t0, t1 });
}
// K7: order create with dispatch / delivery counts on a new line: none stored, one log line names them; the shared list
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K7', [tl('k7', 'K7 trading line', { approvedForDispatchQty: 2, dispatchedQty: 2, shippedQty: 1, deliveredQty: 1, hubReceivedQty: 0 })]), 'sales1');
  const o = await created(r); const l = o && o.items[0]; const lg = o && o.logs.filter(x => /Server-owned line counts/.test(String(x.message || ''))).map(x => String(x.message));
  let shared = null; try { const m = await import(process.env.APP_DIR + '/shared/orderPermissions.js'); shared = [m.LINE_PROGRESS_COUNTS && m.LINE_PROGRESS_COUNTS.join(','), m.NEW_LINE_SERVER_COUNTS === m.LINE_PROGRESS_COUNTS]; } catch (e) { shared = String(e).slice(0, 80); }
  check('FB3826', 'K7 sales1 creates ORD-K7 with a line carrying approved 2 / dispatched 2 / shipped 1 / delivered 1 / hub 0: 201, no count stored, one order log line "Server-owned line counts ... made / hub / dispatch / delivery count on 1 new line"; shared LINE_PROGRESS_COUNTS = the six counts and the release mark hubReceiptsSettled (t148), and is the new-line list',
    r.s === 201 && cnt(l).every(zeroish) && lg && lg.length === 1 && lg[0].includes('made / hub / dispatch / delivery count on 1 new line') && same(shared, [[...COUNTS, 'hubReceiptsSettled'].join(','), true]),
    { r: brief(r), cnt: cnt(l), lg, shared });
}
// K8: odd client values on a stored line (text, list, object, true, negative) through the line edit: stored counts unchanged, no 500
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K8', [tl('k8', 'K8 trading line')]), 'sales1'); const o = await created(r); const res = [];
  for (const v of ['3', [3], { a: 1 }, true, -1]) { const e = await editLine(o.id, 'k8', l => { l.hubReceivedQty = v; l.deliveredQty = v; }, 'sales1'); res.push([e.s, cnt((await order(o.id)).items[0])]); }
  check('FB3827', "K8 line edit of ORD-K8 with hubReceivedQty / deliveredQty sent as '3', [3], {a:1}, true, -1: every request 200 (no 500), no count stored",
    r.s === 201 && res.every(([s, c]) => s === 200 && c.every(zeroish)), { r: brief(r), res });
}
// K9 roles: adm1, mgr1, fin1 and sales1 sending a hub / delivery count on a stored line: no role stores it (refused or ignored)
{
  const r = await req('POST', '/api/v1/orders', newOrder('ORD-K9', [tl('k9', 'K9 trading line')]), 'sales1'); const o = await created(r); const res = [];
  for (const u of ['adm1', 'mgr1', 'fin1', 'sales1']) {
    const e = await editLine(o.id, 'k9', l => { l.hubReceivedQty = 4; l.deliveredQty = 4; }, u); const s = await saveWith(o.id, x => { x.items[0].hubReceivedQty = 4; x.items[0].dispatchedQty = 4; }, u);
    res.push([u, e.s, s.s, cnt((await order(o.id)).items[0])]);
  }
  check('FB3828', 'K9 roles: adm1, mgr1, fin1 and sales1 each send hubReceivedQty / deliveredQty (line edit) and hubReceivedQty / dispatchedQty (order save) on ORD-K9: each request 200 or refused (403), and no count is ever stored',
    r.s === 201 && res.every(([, e, s, c]) => [200, 403].includes(e) && [200, 403].includes(s) && c.every(zeroish)) && res.some(([, e]) => e === 200), { r: brief(r), res });
}
