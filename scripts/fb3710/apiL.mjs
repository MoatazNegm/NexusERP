// FB3710 section L (round 1338 critical batch, older faults found by the 1337 validator and coder; stock, permissions, ids):
// ERP-1338-OLDER (A+B, stored stock): an order cancel / rollback of a TRADING line whose hub units are own stock (an own-stock part moved
//   to the hub, status 'Manufactured') put those units into free stock a second time as a new 'line <x>' stock row (the units never left
//   their stock row), counted delivered units too, and kept the own-stock part's reservation (stock row 6 / 3 instead of 6 / 1);
//   sibling: revert-po of a part received through the warehouse, then the cancel, made the same phantom row.
// ERP-1338-LOCK (C, permissions): the order lock of the order save (an Order Management / Sales-only caller, order past Technical Review:
//   403) was not read by the line edit, the line delete and the part / line actions (add-component, update-component, remove-component,
//   alter-line-item-qty, set-production-type).
// ERP-1338-MINOR (D+E+F, stored stock): the line edit could rename a line to the id of another line of the order (D); an order save, a
//   line edit, add-line or the order create could hold a copy of an own-stock part with the same id (the stock row reserved twice, E);
//   the used-units refusal looked a line / part up by the first entry of its id (older data with one id twice, F).
// Seed variant 'l' (seed.mjs): the variant k data + user salfin (sales + finance) + the section L orders. ONE private test server
// (launch.sh). Prints PASS/FAIL lines only.
const B = process.env.BASE;
const check = (sid, name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 1800))); };
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const orders = async () => { const r = await req('GET', '/api/v1/orders'); return Array.isArray(r.j) ? r.j : []; };
const order = async (oid) => (await orders()).find(x => x.id === oid);
const parts = (o) => { const a = []; for (const it of (o && o.items) || []) for (const c of (it && it.components) || []) if (c) a.push(c); return a; };
const part = async (oid, pid) => parts(await order(oid)).find(c => c.id === pid) || null;
const invAll = async () => { const r = await req('GET', '/api/v1/inventory'); return Array.isArray(r.j) ? r.j : ((r.j && r.j.items) || []); };
const inv = async (id) => { const x = (await invAll()).find(i => i.id === id); return x ? [Number(x.quantityInStock) || 0, Number(x.quantityReserved) || 0] : null; };
const rowUnits = async (desc, sku) => (await invAll()).filter(i => String(i.description || '') === desc || (sku && String(i.sku || '') === sku)).reduce((s, i) => s + (Number(i.quantityInStock) || 0), 0);
const tot = async () => (await invAll()).reduce((s, i) => s + (Number(i.quantityInStock) || 0), 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (r) => [r.s, String((r.j && (r.j.error || r.j.message)) || '').slice(0, 170)];
const ps = (c) => c && [c.status, Number(c.quantity), c.inventoryItemId || null];
const COUNTS = ['manufacturedQty', 'hubReceivedQty', 'approvedForDispatchQty', 'dispatchedQty', 'shippedQty', 'deliveredQty'];
const cnt = (l) => l ? COUNTS.map(f => (Object.prototype.hasOwnProperty.call(l, f) ? l[f] : '-')) : null;
const clone = (x) => JSON.parse(JSON.stringify(x));
const saveWith = async (oid, f, u = 'adm1') => { const x = clone(await order(oid)); f(x); return req('PUT', '/api/v1/orders/' + oid, x, u); };
const lineOf = async (oid, iid) => clone(((await order(oid)).items || []).find(i => i && i.id === iid) || null);
const editLine = async (oid, iid, f, u = 'adm1') => { const l = (await lineOf(oid, iid)) || { description: 'missing line', quantity: 1, unit: 'pcs' }; f(l); return req('PUT', `/api/v1/orders/${oid}/items/${iid}`, l, u); };
const delLine = (oid, iid, u = 'adm1') => req('DELETE', `/api/v1/orders/${oid}/items/${iid}`, undefined, u);
const lc = async (oid) => ((await order(oid)) || { items: [] }).items.map(i => [i.id ?? '-', i.description, ...cnt(i).slice(0, 2)]);
const ar = (r) => !!(r.j && typeof r.j.errorAr === 'string' && r.j.errorAr.length > 10);
const LOCK = 'This order is locked: it has passed Technical Review and can no longer be edited.';
const isLock = (r) => r.s === 403 && r.j && r.j.error === LOCK && ar(r);
const isDup = (r, id) => r.s === 400 && ar(r) && String(r.j.error || '').includes('line id ' + id) && /Nothing was changed/.test(String(r.j.error || ''));
const isPartDup = (r, id) => r.s === 400 && ar(r) && String(r.j.error || '').includes('(id ' + id) && /own-stock part/.test(String(r.j.error || '')) && /Nothing was changed/.test(String(r.j.error || ''));
const nl = (desc, o = {}) => ({ description: desc, quantity: 1, unit: 'pcs', pricePerUnit: 10, ...o });
const stockPad = (o = {}) => ({ description: 'stock pad', quantity: 1, unit: 'pcs', unitCost: 20, source: 'STOCK', inventoryItemId: 'inLP', status: 'RESERVED', ...o });
// the dispatch flow of a line at the hub: finance receipt, release, ship (2 units), deliver 1 (signed note)
const flow = async (oid, iid) => [
  (await act(oid, 'approve-dispatch-receipt', { items: [{ itemId: iid, qty: 2 }] }, 'fin1')).s,
  (await act(oid, 'release-delivery', { items: [{ itemId: iid, qty: 2 }] })).s,
  (await act(oid, 'ship-items', { items: [{ itemId: iid, qty: 2 }] })).s,
  (await act(oid, 'confirm-delivery', { items: [{ itemId: iid, qty: 1 }], podFilePath: 'uploads/pod/pod-1700000000000-1.pdf' /* NC7: upload-route shape (ERP-NC7-1) */ })).s];

// ---------- A+B stock ----------
// L1 (reported, validator V6 without delivery): ORD-X1 own-stock trading line moved to the hub, cancelled, reopened
{
  const t0 = await tot();
  const s = await saveWith('ox1', x => { x.notes = 'made-up save'; }); const o = await order('ox1'); const p0 = ps(await part('ox1', 'x1_stk')); const i0 = await inv('inX');
  const c = await act('ox1', 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const i1 = await inv('inX'); const t1 = await tot(); const ph = await rowUnits('line X1', 'SKU-X1');
  const r = await act('ox1', 'rollback-to-logged', { reason: 'made-up reopen' }, 'sales1'); const i2 = await inv('inX'); const t2 = await tot();
  const p2 = ps(await part('ox2', 'x2_stk'));
  check('FB3840', "L1 (reported case) ORD-X1: order save moves the own-stock trading line to the hub (IN_PRODUCT_HUB, hub 2, part 'Manufactured', stock gear inX 6 / 3); cancel by sales1 200: inX 6 / 1 (the 2 units held for ORD-X1 are free again), total stock unchanged, no 'line X1' stock row with units; reopen by sales1 200: inX 6 / 1, total unchanged; ORD-X2 still holds 1 (RESERVED on inX)",
    s.s === 200 && o.status === 'IN_PRODUCT_HUB' && cnt(o.items[0])[1] === 2 && same(p0, ['Manufactured', 2, 'inX']) && same(i0, [6, 3]) && c.s === 200 && same(i1, [6, 1]) && t1 === t0 && ph === 0 && r.s === 200 && same(i2, [6, 1]) && t2 === t0 && same(p2, ['RESERVED', 1, 'inX']),
    { s: brief(s), st: o && o.status, cnt: o && cnt(o.items[0]), p0, i0, c: brief(c), i1, t0, t1, ph, r: brief(r), i2, t2, p2 });
}
// L2 (validator V6 with a delivery): ORD-Y1 at the hub, 2 shipped, 1 delivered, cancel by adm1
{
  const s = await saveWith('oy1', x => { x.notes = 'made-up save'; }); const f = await flow('oy1', 'iy1');
  const l = await lineOf('oy1', 'iy1'); const p = await part('oy1', 'y1_stk'); const i0 = await inv('inY');
  const t0 = await tot(); const c = await act('oy1', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const i1 = await inv('inY'); const t1 = await tot(); const ph = await rowUnits('line Y1', 'SKU-Y1');
  const p2 = ps(await part('oy2', 'y2_stk'));
  check('FB3841', "L2 ORD-Y1 own-stock trading line at the hub: finance receipt, release and ship 2, deliver 1 (all 200; the delivery takes 1 off stock cam inY: 5 / 2, part used 1); cancel by adm1 200: inY 5 / 1 (the shipped, not delivered unit is free again, as on a line received through the warehouse), total stock unchanged by the cancel, no 'line Y1' row with units (before: +2 phantom units); ORD-Y2 still holds 1",
    s.s === 200 && same(f, [200, 200, 200, 200]) && same(cnt(l).slice(1), [2, 2, 2, 2, 1]) && p && Number(p.consumedQty) === 1 && same(i0, [5, 2]) && c.s === 200 && same(i1, [5, 1]) && t1 === t0 && ph === 0 && same(p2, ['RESERVED', 1, 'inY']),
    { s: brief(s), f, cnt: cnt(l), used: p && p.consumedQty, i0, c: brief(c), i1, t0, t1, ph, p2 });
}
// L3 (validator V6 rollback): ORD-Q1 the same flow, then rollback-to-logged instead of the cancel
{
  const s = await saveWith('oq1', x => { x.notes = 'made-up save'; }); const f = await flow('oq1', 'iq1'); const i0 = await inv('inQ');
  const t0 = await tot(); const r = await act('oq1', 'rollback-to-logged', { reason: 'made-up rollback' }, 'adm1'); const o = await order('oq1');
  const i1 = await inv('inQ'); const t1 = await tot(); const ph = await rowUnits('line Q1', 'SKU-Q1'); const p2 = ps(await part('oq2', 'q2_stk'));
  check('FB3842', "L3 ORD-Q1 own-stock trading line at the hub, 2 shipped and 1 delivered (stock lens inQ 5 / 2), then rollback-to-logged by adm1: 200, order LOGGED, inQ 5 / 1, total stock unchanged, no 'line Q1' row with units (before: +2 phantom units); ORD-Q2 still holds 1",
    s.s === 200 && same(f, [200, 200, 200, 200]) && same(i0, [5, 2]) && r.s === 200 && o.status === 'LOGGED' && same(i1, [5, 1]) && t1 === t0 && ph === 0 && same(p2, ['RESERVED', 1, 'inQ']),
    { s: brief(s), f, i0, r: brief(r), st: o && o.status, i1, t0, t1, ph, p2 });
}
// L4 (stricter, older data shape): ORD-D5 trading line without parts, 2 units at the hub; 2 shipped, 1 delivered; cancel
{
  const f = await flow('od5', 'id5'); const l = await lineOf('od5', 'id5');
  const t0 = await tot(); const u0 = await rowUnits('line D5', 'SKU-D5'); const c = await act('od5', 'reject-order', { reason: 'made-up cancel' }, 'adm1');
  const t1 = await tot(); const u1 = await rowUnits('line D5', 'SKU-D5');
  check('FB3843', "L4 older data ORD-D5 (trading line without parts, 2 units at the hub): finance receipt, release and ship 2, deliver 1 (200); cancel 200: 1 unit of 'line D5' goes to free stock (the shipped, not delivered unit; the delivered unit is with the customer), total +1 (before: +2)",
    same(f, [200, 200, 200, 200]) && same(cnt(l).slice(1), [2, 2, 2, 2, 1]) && c.s === 200 && u0 === 0 && u1 === 1 && t1 === t0 + 1,
    { f, cnt: cnt(l), c: brief(c), t0, t1, u0, u1 });
}
// L5 (neighbours and roles): ORD-W1 cancelled before the hub move; ORD-J1 received through the warehouse; ORD-H2 production line
{
  const w0 = await inv('inW'); const cw = await act('ow1', 'reject-order', { reason: 'made-up' }, 'wh1'); const w1 = await inv('inW');
  const cm = await act('ow1', 'reject-order', { reason: 'made-up cancel' }, 'mgr1'); const w2 = await inv('inW'); const pw = ps(await part('ow2', 'w2_stk'));
  const sj = await saveWith('oj1', x => { x.notes = 'made-up save'; }); const stj = (await order('oj1')).status; const fj = await flow('oj1', 'ij1'); const j0 = await inv('inJ');
  const tj0 = await tot(); const cj = await act('oj1', 'reject-order', { reason: 'made-up cancel' }, 'sales1'); const j1 = await inv('inJ'); const tj1 = await tot(); const phj = await rowUnits('line J1');
  const g = await act('oh2', 'register-manufacturing', { itemId: 'ih2', qty: 2 }); const th0 = await tot(); const ch = await act('oh2', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const th1 = await tot(); const fh = await rowUnits('line H2');
  check('FB3844', "L5 neighbours: ORD-W1 (own-stock trading line, not at the hub, stock knob inW 6 / 3): cancel by wh1 403, inW unchanged; by mgr1 200, inW 6 / 1, ORD-W2 still holds 1. ORD-J1 (lamp received through the warehouse): save moves it to the hub, receipt / release / ship 2 / deliver 1 (inJ 4 / 3), cancel by sales1 200: inJ 4 / 3 (ORD-J2's 3 stay reserved), total unchanged, no 'line J1' row. ORD-H2 production line: 2 made, cancel: 2 finished units of 'line H2' to free stock (total +2), as before",
    same(w0, [6, 3]) && cw.s === 403 && same(w1, w0) && cm.s === 200 && same(w2, [6, 1]) && same(pw, ['RESERVED', 1, 'inW'])
    && sj.s === 200 && stj === 'IN_PRODUCT_HUB' && same(fj, [200, 200, 200, 200]) && same(j0, [4, 3]) && cj.s === 200 && same(j1, [4, 3]) && tj1 === tj0 && phj === 0
    && g.s === 200 && ch.s === 200 && fh === 2 && th1 === th0 + 2,
    { w0, cw: brief(cw), w1, cm: brief(cm), w2, pw, sj: brief(sj), stj, fj, j0, cj: brief(cj), j1, tj0, tj1, phj, g: brief(g), ch: brief(ch), th0, th1, fh });
}
// L6 (sibling route): revert-po of a part received through the warehouse on a trading line at the hub, then the cancel
{
  const t0 = await tot(); const rc = await act('ol2', 'receive-component', { itemId: 'il2', compId: 'l2', qty: 2 }); const t1 = await tot(); const st = (await order('ol2')).status;
  const rv = await act('ol2', 'revert-po', { itemId: 'il2', componentId: 'l2', reason: 'made-up revert' }); const t2 = await tot();
  const c = await act('ol2', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const t3 = await tot(); const ph = await rowUnits('line L2', 'SKU-L2');
  check('FB3845', "L6 sibling: ORD-L2 receive-component 2 trading bulbs (200, +2 in stock, IN_PRODUCT_HUB); revert-po of l2 (200: the 2 bulbs become free stock, total unchanged); cancel 200: total stock unchanged, no 'line L2' row with units (before: +2 phantom units)",
    rc.s === 200 && t1 === t0 + 2 && st === 'IN_PRODUCT_HUB' && rv.s === 200 && t2 === t1 && c.s === 200 && t3 === t1 && ph === 0,
    { rc: brief(rc), t0, t1, st, rv: brief(rv), t2, c: brief(c), t3, ph });
}

// ---------- C lock ----------
// L7 line edit (PUT /orders/:id/items/:itemId) on ORD-LM (MANUFACTURING, past Technical Review)
{
  const res = [];
  for (const u of ['sales1', 'om1', 'fin1', 'mgr1', 'adm1', 'salfin']) res.push([u, await editLine('olm', 'ilm2', l => { l.description = 'LM2 edited by ' + u; }, u)]);
  const l = await lineOf('olm', 'ilm2');
  check('FB3850', "L7 line edit of ilm2 on ORD-LM (MANUFACTURING): sales1 and om1 403 with the order lock text in English and Arabic (as the order save); fin1, mgr1, adm1 and salfin (sales + finance) 200; the line reads the last edit 'LM2 edited by salfin'",
    isLock(res[0][1]) && isLock(res[1][1]) && res.slice(2).every(([, x]) => x.s === 200) && l && l.description === 'LM2 edited by salfin',
    { res: res.map(([u, x]) => [u, ...brief(x), ar(x)]), d: l && l.description });
}
// L8 line delete on ORD-LM
{
  const a = await delLine('olm', 'ilm2', 'sales1'); const b = await delLine('olm', 'ilm2', 'om1'); const n1 = (await order('olm')).items.length;
  const c = await delLine('olm', 'ilm2', 'mgr1'); const n2 = (await order('olm')).items.length;
  check('FB3851', 'L8 line delete of ilm2 on ORD-LM (MANUFACTURING): sales1 and om1 403 order lock in English and Arabic, still 2 lines; mgr1 200, 1 line left',
    isLock(a) && isLock(b) && n1 === 2 && c.s === 200 && n2 === 1, { a: brief(a), b: brief(b), n1, c: brief(c), n2 });
}
// L9 part and line actions on ORD-LM: add-component, update-component, remove-component, alter-line-item-qty, set-production-type
{
  const i0 = await inv('inLP'); const p0 = ps(await part('olm', 'lm_stk')); const res = [];
  for (const u of ['sales1', 'om1']) {
    res.push([u, 'add', await act('olm', 'add-component', { itemId: 'ilm1', component: stockPad() }, u)]);
    res.push([u, 'update', await act('olm', 'update-component', { itemId: 'ilm1', compId: 'lm_stk', updates: { quantity: 2 } }, u)]);
    res.push([u, 'remove', await act('olm', 'remove-component', { itemId: 'ilm1', compId: 'lm_stk' }, u)]);
    res.push([u, 'alter', await act('olm', 'alter-line-item-qty', { itemId: 'ilm1', newQty: 2, reason: 'made-up' }, u)]);
    res.push([u, 'type', await act('olm', 'set-production-type', { itemId: 'ilm1', type: 'TRADING' }, u)]);
  }
  const i1 = await inv('inLP'); const p1 = ps(await part('olm', 'lm_stk')); const n1 = parts(await order('olm')).length;
  const a = await act('olm', 'add-component', { itemId: 'ilm1', component: stockPad({ description: 'stock pad extra' }) }, 'fin1'); const i2 = await inv('inLP');
  const up = await act('olm', 'update-component', { itemId: 'ilm1', compId: 'lm_stk', updates: { quantity: 2 } }, 'fin1'); const i3 = await inv('inLP');
  const rm = await act('olm', 'remove-component', { itemId: 'ilm1', compId: 'lm_stk' }, 'mgr1'); const i4 = await inv('inLP');
  check('FB3852', 'L9 on ORD-LM line ilm1: add-component, update-component, remove-component, alter-line-item-qty and set-production-type by sales1 and by om1: each 403 order lock in English and Arabic, nothing changed (part lm_stk RESERVED 1, stock pad inLP 20 / 4); fin1 add-component 200 (20 / 5), fin1 update-component lm_stk to 2 200 (20 / 6), mgr1 remove-component lm_stk 200 (20 / 4)',
    res.every(([, , x]) => isLock(x)) && same(i0, [20, 4]) && same(i1, i0) && same(p1, p0) && same(p0, ['RESERVED', 1, 'inLP']) && n1 === 1 && a.s === 200 && same(i2, [20, 5]) && up.s === 200 && same(i3, [20, 6]) && rm.s === 200 && same(i4, [20, 4]),
    { res: res.map(([u, k, x]) => [u, k, ...brief(x), ar(x)]), i0, i1, p0, p1, n1, a: brief(a), i2, up: brief(up), i3, rm: brief(rm), i4 });
}
// L10 (looser) editable statuses: ORD-LG (LOGGED) and ORD-LH (IN_HOLD)
{
  const e1 = await editLine('olg', 'ilg2', l => { l.description = 'LG2 by sales1'; }, 'sales1'); const g1 = await order('olg');
  const a1 = await act('olg', 'add-component', { itemId: 'ilg2', component: stockPad() }, 'sales1'); const s1 = await saveWith('olg', x => { x.notes = 'by sales1'; }, 'sales1');
  const e2 = await editLine('olh', 'ilh2', l => { l.description = 'LH2 by om1'; }, 'om1'); const lh = await lineOf('olh', 'ilh2');
  const a2 = await act('olh', 'add-component', { itemId: 'ilh2', component: stockPad() }, 'sales1'); const np = parts(await order('olh')).length;
  const d2 = await delLine('olh', 'ilh1', 'om1'); const h = await order('olh');
  check('FB3853', "L10 looser: ORD-LG (LOGGED) sales1 line edit 200 (stored; the workflow then moves the order to TECHNICAL_REVIEW as after any change, so sales1's next add-component and order save both answer the same 403 order lock); ORD-LH (IN_HOLD, held from LOGGED) om1 line edit 200 (stored), sales1 add-component 200 (2 parts), om1 line delete of ilh1 200 (1 line left, order still IN_HOLD)",
    e1.s === 200 && g1.items[1].description === 'LG2 by sales1' && g1.status === 'TECHNICAL_REVIEW' && isLock(a1) && isLock(s1) && e2.s === 200 && lh && lh.description === 'LH2 by om1' && a2.s === 200 && np === 2 && d2.s === 200 && h.items.length === 1 && h.status === 'IN_HOLD',
    { e1: brief(e1), d: g1 && g1.items[1].description, st: g1 && g1.status, a1: brief(a1), s1: brief(s1), e2: brief(e2), lh: lh && lh.description, a2: brief(a2), np, d2: brief(d2), n: h && h.items.length, hs: h && h.status });
}
// L11 TECHNICAL_REVIEW (past LOGGED, not editable for Order Management / Sales, as the order save): ORD-LT
{
  const e = await editLine('olt', 'ilt2', l => { l.description = 'LT2 by sales1'; }, 'sales1');
  const a = await act('olt', 'add-component', { itemId: 'ilt2', component: stockPad() }, 'om1');
  const d = await delLine('olt', 'ilt2', 'sales1');
  const s = await saveWith('olt', x => { x.notes = 'by sales1'; }, 'sales1');
  const ef = await editLine('olt', 'ilt2', l => { l.description = 'LT2 by salfin'; }, 'salfin');
  const am = await act('olt', 'add-component', { itemId: 'ilt2', component: stockPad() }, 'mgr1'); const n = parts(await order('olt')).length;
  check('FB3854', 'L11 ORD-LT (TECHNICAL_REVIEW): sales1 line edit, om1 add-component, sales1 line delete and sales1 order save: each 403 order lock in English and Arabic; salfin (sales + finance) line edit 200; mgr1 add-component 200 (2 parts)',
    isLock(e) && isLock(a) && isLock(d) && isLock(s) && ef.s === 200 && am.s === 200 && n === 2,
    { e: brief(e), a: brief(a), d: brief(d), s: brief(s), ef: brief(ef), am: brief(am), n });
}
// L12 (stricter) the lock answers first: before a data refusal or a missing line
{
  const f = await editLine('olm', 'ilm1', l => { l.quantity = 1.5; }, 'sales1');
  const m = await delLine('olm', 'nope', 'om1');
  const r = await editLine('on1', 'in1b', l => { l.id = 'in1'; }, 'sales1');
  const a = await act('olm', 'add-component', { itemId: 'nope', component: stockPad() }, 'sales1');
  const f2 = await editLine('olm', 'ilm1', l => { l.quantity = 1.5; }, 'adm1');
  check('FB3855', 'L12 the lock answers first for an Order Management / Sales-only caller on a locked order: sales1 line edit with quantity 1.5, om1 delete of a missing line, sales1 rename of in1b to in1 on ORD-N1, sales1 add-component on a missing line: each 403 order lock; adm1 the same fraction edit: 400 (the data refusal, not the lock)',
    isLock(f) && isLock(m) && isLock(r) && isLock(a) && f2.s === 400,
    { f: brief(f), m: brief(m), r: brief(r), a: brief(a), f2: brief(f2) });
}

// ---------- D+E+F ids ----------
// L13 (reported W7): line edit renaming a line to another line's id
{
  const l0 = await lc('on1');
  const r1 = await req('PUT', '/api/v1/orders/on1/items/in1b', { id: 'in1', description: 'renamed', quantity: 1, unit: 'pcs', pricePerUnit: 10 }, 'adm1');
  const r2 = await editLine('on1', 'in1b', l => { l.id = 'in1'; }, 'fin1');
  const l1 = await lc('on1'); const s = await saveWith('on1', x => { x.notes = 'echo'; }); const l2 = await lc('on1');
  const t0 = await tot(); const c = await act('on1', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const t1 = await tot();
  check('FB3860', 'L13 (reported case) ORD-N1 (line in1 with 2 made, line in1b): line edit of in1b with the id in1 by adm1 and by fin1: 400 in English and Arabic naming the id, nothing changed (two lines in1 / in1b, 2 made on in1); unchanged save 200, same lines; the cancel puts 2 finished units into free stock (not 4)',
    same(l0, [['in1', 'line N1', 2, '-'], ['in1b', 'line N1b', 0, '-']]) && isDup(r1, 'in1') && isDup(r2, 'in1') && same(l1, l0) && s.s === 200 && same(l2, l0) && c.s === 200 && t1 - t0 === 2,
    { l0, r1: brief(r1), r2: brief(r2), l1, s: brief(s), l2, c: brief(c), t0, t1 });
}
// L14 (looser): rename to a free id, an edit without an id, an edit sending its own id
{
  await act('ov5', 'register-manufacturing', { itemId: 'iv5', qty: 1 });
  const a = await req('POST', '/api/v1/orders/ov5/items', nl('line V5b', { id: 'iv5b' }), 'adm1');
  const r1 = await editLine('ov5', 'iv5b', l => { l.id = 'iv5c'; }, 'fin1');
  const r2 = await req('PUT', '/api/v1/orders/ov5/items/iv5', { description: 'line V5 renamed' }, 'fin1');
  const r3 = await editLine('ov5', 'iv5', l => { l.description = 'line V5 again'; }, 'mgr1');
  const r4 = await editLine('ov5', 'iv5c', l => { l.id = 'iv5b'; }, 'adm1');
  const l = await lc('ov5');
  check('FB3861', 'L14 looser on ORD-V5 (line iv5 with 1 made, line iv5b added): fin1 renames iv5b to the free id iv5c 200; fin1 edits iv5 without an id field 200; mgr1 edits iv5 sending its own id 200; adm1 renames iv5c back to iv5b 200; lines iv5 (1 made, "line V5 again") and iv5b',
    a.s === 201 && r1.s === 200 && r2.s === 200 && r3.s === 200 && r4.s === 200 && same(l, [['iv5', 'line V5 again', 1, '-'], ['iv5b', 'line V5b', '-', '-']]),
    { a: brief(a), r1: brief(r1), r2: brief(r2), r3: brief(r3), r4: brief(r4), l });
}
// L15 older data ORD-K3 (line id ik3 twice: 2 made and 1 made): line edits keep working; a rename back into the duplicate is refused
{
  const l0 = await lc('ok3');
  const e1 = await editLine('ok3', 'ik3', l => { l.description = 'line K3 edited'; }, 'fin1');
  const e2 = await editLine('ok3', 'ik3', l => { l.id = 'ik3x'; }, 'adm1'); const l1 = await lc('ok3');
  const e3 = await editLine('ok3', 'ik3x', l => { l.id = 'ik3'; }, 'adm1'); const l2 = await lc('ok3');
  check('FB3862', 'L15 older data ORD-K3 (ik3 twice, 2 / 1 made): fin1 line edit of ik3 200 (the first line renamed, counts 2 / 1 kept); adm1 gives the first line the free id ik3x 200; giving it ik3 again: 400 in English and Arabic (ik3 is on the other line now), nothing changed',
    same(l0, [['ik3', 'line K3', 2, '-'], ['ik3', 'older copy K3', 1, '-']]) && e1.s === 200 && e2.s === 200 && same(l1, [['ik3x', 'line K3 edited', 2, '-'], ['ik3', 'older copy K3', 1, '-']]) && isDup(e3, 'ik3') && same(l2, l1),
    { l0, e1: brief(e1), e2: brief(e2), l1, e3: brief(e3), l2 });
}
// L16 (reported W9): copies of an own-stock part with the same id
{
  const i0 = await inv('inNP'); const pc0 = parts(await order('on3')).length;
  const a = await saveWith('on3', x => { x.items[1].components = [clone(x.items[0].components[0])]; });
  const b = await saveWith('on3', x => { x.items[0].components.push({ ...clone(x.items[0].components[0]), description: 'stock plug copy' }); }, 'fin1');
  const sp = clone((await order('on3')).items[0].components[0]);
  const c = await editLine('on3', 'in3b', l => { l.components = [clone(sp)]; }, 'fin1');
  const d = await req('POST', '/api/v1/orders/on3/items', nl('line N3c', { components: [clone(sp)] }), 'adm1');
  const n0 = (await orders()).length;
  const e = await req('POST', '/api/v1/orders', { internalOrderNumber: 'ORD-NC', customerReferenceNumber: 'REF-ORD-NC', customerName: 'Gamma Co', orderDate: '2026-12-05T09:00:00.000Z', status: 'LOGGED', payments: [], logs: [],
    items: [{ id: 'nc1', description: 'NC line', quantity: 1, unit: 'pcs', pricePerUnit: 100, productionType: 'MANUFACTURING', components: [{ ...clone(sp), id: 'zz' }, { ...clone(sp), id: 'zz' }] }] }, 'adm1');
  const n1 = (await orders()).length; const i1 = await inv('inNP'); const pc1 = parts(await order('on3')).length;
  check('FB3863', 'L16 (reported case) ORD-N3 own-stock part n3_stk (4 on stock plug inNP 10 / 4): a copy with the same id on line in3b by order save (adm1), on its own line (fin1), by line edit of in3b (fin1), by add-line (adm1), and an order create with two own-stock parts of one id: each 400 in English and Arabic naming the part, nothing changed (one part, inNP 10 / 4, no order stored)',
    isPartDup(a, 'n3_stk') && isPartDup(b, 'n3_stk') && isPartDup(c, 'n3_stk') && isPartDup(d, 'n3_stk') && isPartDup(e, 'zz') && n1 === n0 && same(i0, [10, 4]) && same(i1, i0) && pc0 === 1 && pc1 === 1,
    { a: brief(a), b: brief(b), c: brief(c), d: brief(d), e: brief(e), n0, n1, i0, i1, pc0, pc1 });
}
// L17 (looser): a new own-stock part with its own id, add-component of a copied part, older duplicate part data, a bought part copy
{
  const a = await saveWith('on3', x => { x.items[1].components = [{ ...clone(x.items[0].components[0]), id: 'n3_new', quantity: 2 }]; }); const i1 = await inv('inNP');
  const b = await act('on3', 'add-component', { itemId: 'in3b', component: { ...clone((await order('on3')).items[0].components[0]), quantity: 1 } }); const i2 = await inv('inNP');
  const ids = parts(await order('on3')).map(c => c.id);
  const k = await saveWith('ok4', x => { x.notes = 'unchanged'; }, 'fin1'); const kd = await inv('inKD');
  const k0 = await inv('inK'); const j = await saveWith('oj3', x => { x.items[0].components.push({ ...clone(x.items[0].components[0]), description: 'hinge copy' }); }); const k1 = await inv('inK');
  check('FB3864', 'L17 looser: ORD-N3 order save adding an own-stock part with its own id n3_new (2) 200, inNP 10 / 6; add-component sending a copy of n3_stk 200 with a new part id (3 parts, ids distinct), inNP 10 / 7; older ORD-K4 (part id kp twice) unchanged save by fin1 200, inKD 5 / 1; ORD-J3 save with a copy of the bought part j3_buy (same id) 200 as before, inK unchanged',
    a.s === 200 && same(i1, [10, 6]) && b.s === 200 && same(i2, [10, 7]) && ids.length === 3 && new Set(ids).size === 3 && k.s === 200 && same(kd, [5, 1]) && j.s === 200 && same(k1, k0),
    { a: brief(a), i1, b: brief(b), i2, ids, k: brief(k), kd, j: brief(j), k0, k1 });
}
// L18 (F, lines): older ORD-N4 with the line id iu twice ('line U A' nothing made, 'older copy U B' 2 made)
{
  const a = await saveWith('on4', x => { x.items[1].quantity = 1; }); const l1 = await lc('on4'); const q1 = (await order('on4')).items.map(i => i.quantity);
  const b = await saveWith('on4', x => { x.items[0].quantity = 1; }, 'mgr1'); const q2 = (await order('on4')).items.map(i => i.quantity);
  const c = await delLine('on4', 'iu', 'adm1'); const l3 = await lc('on4');
  const e = await editLine('on4', 'iu', l => { l.quantity = 1; }, 'fin1');
  const d = await delLine('on4', 'iu', 'adm1'); const l4 = await lc('on4');
  check('FB3865', "L18 older data ORD-N4 (line id iu twice: 'line U A' 3 nothing made, 'older copy U B' 2 with 2 made): an order save lowering 'older copy U B' to 1: 400 (not below the 2 made units), quantities 3 / 2 kept; lowering 'line U A' to 1 (mgr1): 200; line delete of iu (the first, nothing made): 200; then a line edit lowering the remaining line to 1: 400; its delete: 400; the line with 2 made stays",
    a.s === 400 && same(q1, [3, 2]) && b.s === 200 && same(q2, [1, 2]) && c.s === 200 && same(l3, [['iu', 'older copy U B', 2, '-']]) && e.s === 400 && d.s === 400 && same(l4, l3),
    { a: brief(a), l1, q1, b: brief(b), q2, c: brief(c), l3, e: brief(e), d: brief(d), l4 });
}
// L19 (F, parts): older ORD-N5 with the part id pu twice ('stock clip' 3 nothing used, 'stock clip older copy' 3 with 2 used)
{
  const pq = async () => parts(await order('on5')).map(c => [c.description, Number(c.quantity), Number(c.consumedQty) || 0]);
  const p0 = await pq(); const i0 = await inv('inNU');
  const a = await saveWith('on5', x => { x.items[0].components[1].quantity = 1; }); const p1 = await pq();
  const b = await saveWith('on5', x => { x.items[0].components[0].quantity = 2; }, 'mgr1'); const p2 = await pq(); const i2 = await inv('inNU');
  const c = await saveWith('on5', x => { x.notes = 'unchanged'; }, 'fin1'); const p3 = await pq();
  check('FB3866', "L19 older data ORD-N5 (part id pu twice on stock clip inNU 8 / 4: 3 nothing used, older copy 3 with 2 used): an order save lowering the older copy to 1: 400 (not below its 2 used units), nothing changed; lowering the first pu to 2 (mgr1): 200, inNU 8 / 3; an unchanged save (fin1) 200, used units 0 / 2 kept",
    same(p0, [['stock clip', 3, 0], ['stock clip older copy', 3, 2]]) && same(i0, [8, 4]) && a.s === 400 && same(p1, p0) && b.s === 200 && same(p2, [['stock clip', 2, 0], ['stock clip older copy', 3, 2]]) && same(i2, [8, 3]) && c.s === 200 && same(p3, p2),
    { p0, i0, a: brief(a), p1, b: brief(b), p2, i2, c: brief(c), p3 });
}
// L20 (F, the pairing behind the stored counts): older ORD-N6 (line id iw twice: 'line W A' nothing made, 'older copy W B' 2 made); an order
// save that drops 'line W A'
{
  const l0 = await lc('on6');
  const a = await saveWith('on6', x => { x.items = [x.items[1]]; }, 'mgr1'); const l1 = await lc('on6');
  const s = await saveWith('on6', x => { x.notes = 'unchanged'; }); const l2 = await lc('on6');
  const t0 = await tot(); const c = await act('on6', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); const t1 = await tot();
  check('FB3867', "L20 older data ORD-N6 (line id iw twice: 'line W A' nothing made, 'older copy W B' 2 made): an order save by mgr1 that drops 'line W A' 200 and the remaining line keeps its 2 made units (before: it took the dropped line's counts, 2 made units lost); an unchanged save 200, still 2; the cancel puts 2 finished units into free stock",
    same(l0, [['iw', 'line W A', 0, '-'], ['iw', 'older copy W B', 2, '-']]) && a.s === 200 && same(l1, [['iw', 'older copy W B', 2, '-']]) && s.s === 200 && same(l2, l1) && c.s === 200 && t1 - t0 === 2,
    { l0, a: brief(a), l1, s: brief(s), l2, c: brief(c), t0, t1 });
}
