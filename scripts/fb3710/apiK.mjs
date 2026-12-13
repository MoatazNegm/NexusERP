// FB3710 section K (round 1337 round 2, stored stock + lock): ERP-1337-DUPLINE and ERP-1337-ADDLINE-LOCK (validator 1337 V9-V11).
// DUPLINE: add-line (POST /orders/:id/items) with the id of a line already on the order answered 201, and an order save holding a copy of
// a stored line (same id) answered 200; the next unchanged save gave the copy the first line's counts (made / hub-received) and the cancel
// put those units into free stock a second time (ORD-H1: 4 finished units instead of 2). Now add-line, the order save and the order create
// refuse a line id already on the order or twice in the request (400, English and Arabic, nothing changed), and each stored line / part
// gives its counts to ONE sent entry only (older data holding one id twice keeps each line's own counts). ADDLINE-LOCK: add-line obeys the
// order lock of the save (an Order Management / Sales-only caller, order past Technical Review: 403, same text).
// Seed variant 'k' (seed.mjs): variant j data + user om1 (order_management) + ORD-K1 / ORD-K3 (one line id twice, older data), ORD-K4
// (one part id twice, older data), ORD-K5 (LOGGED). ONE private test server (launch.sh). Prints PASS/FAIL lines only.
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
const clone = (x) => JSON.parse(JSON.stringify(x));
const lc = async (oid) => ((await order(oid)) || { items: [] }).items.map(i => [i.id ?? '-', i.description, ...cnt(i).slice(0, 2)]);
const ar = (r) => !!(r.j && typeof r.j.errorAr === 'string' && r.j.errorAr.length > 10);
const LOCK = 'This order is locked: it has passed Technical Review and can no longer be edited.';
const isDup = (r, id) => r.s === 400 && ar(r) && String(r.j.error || '').includes('line id ' + id) && /Nothing was changed/.test(String(r.j.error || ''));
const isLock = (r) => r.s === 403 && r.j && r.j.error === LOCK && ar(r);
const nl = (desc, o = {}) => ({ description: desc, quantity: 1, unit: 'pcs', pricePerUnit: 10, ...o });
const echo = (oid, u, note) => saveWith(oid, x => { x.notes = note || ('echo ' + u); }, u);

// K1 (reported case V9): ORD-H1 2 made; add-line with the id ih1 by fin1; admin echo save; cancel
{
  const g = await act('oh1', 'register-manufacturing', { itemId: 'ih1', qty: 2 });
  const a = await req('POST', '/api/v1/orders/oh1/items', nl('dup line', { id: 'ih1' }), 'fin1'); const l1 = await lc('oh1');
  const a2 = await req('POST', '/api/v1/orders/oh1/items', nl('dup line', { id: 'ih1' }), 'adm1');
  const s = await echo('oh1', 'adm1'); const l2 = await lc('oh1');
  const t0 = await tot(); const c = await act('oh1', 'reject-order', { reason: 'made-up' }, 'sales1'); const t1 = await tot();
  check('FB3830', 'K1 (reported case) ORD-H1 with 2 made: add-line with the stored line id ih1 by fin1 and by adm1: 400 in English and Arabic naming the id, nothing changed (one line, 2 made); admin unchanged save 200, still one line with 2 made; the cancel puts 2 finished units into free stock (not 4)',
    g.s === 200 && isDup(a, 'ih1') && isDup(a2, 'ih1') && same(l1, [['ih1', 'line H1', 2, '-']]) && s.s === 200 && same(l2, l1) && c.s === 200 && t1 - t0 === 2,
    { g: brief(g), a: brief(a), a2: brief(a2), l1, s: brief(s), l2, c: brief(c), t0, t1 });
}
// K2 (V10 path): ORD-L2 trading line at the hub (2 received); add-line by every role; echo saves; cancel
{
  const r = await act('ol2', 'receive-component', { itemId: 'il2', compId: 'l2', qty: 2 }); const st = (await order('ol2')).status;
  const res = [];
  for (const u of ['sales1', 'om1']) { res.push([u, 'dup', await req('POST', '/api/v1/orders/ol2/items', nl('dup L2', { id: 'il2', productionType: 'TRADING' }), u)]); res.push([u, 'new', await req('POST', '/api/v1/orders/ol2/items', nl('new L2'), u)]); }
  for (const u of ['fin1', 'mgr1', 'adm1']) res.push([u, 'dup', await req('POST', '/api/v1/orders/ol2/items', nl('dup L2', { id: 'il2', productionType: 'TRADING' }), u)]);
  const l1 = await lc('ol2');
  const e = []; for (const u of ['sales1', 'fin1', 'mgr1', 'adm1']) e.push([u, (await echo('ol2', u)).s]);
  const l2 = await lc('ol2');
  const t0 = await tot(); const c = await act('ol2', 'reject-order', { reason: 'made-up' }, 'sales1'); const t1 = await tot();
  const ok = res.every(([u, k, x]) => (['sales1', 'om1'].includes(u) ? isLock(x) : isDup(x, 'il2')));
  check('FB3831', 'K2 (V10 path) ORD-L2 trading line with 2 hub-received (IN_PRODUCT_HUB): add-line by sales1 and om1 (with the id il2 or a new line): 403 order lock in English and Arabic; with the id il2 by fin1, mgr1, adm1: 400 English and Arabic; still one line (hub 2); unchanged saves: sales1 403, fin1 / mgr1 / adm1 200, line still hub 2; the cancel puts no phantom units (free stock in total unchanged, as without the request)',
    r.s === 200 && st === 'IN_PRODUCT_HUB' && ok && same(l1, [['il2', 'line L2', 0, 2]]) && same(e, [['sales1', 403], ['fin1', 200], ['mgr1', 200], ['adm1', 200]]) && same(l2, l1) && c.s === 200 && t1 === t0,
    { r: brief(r), st, res: res.map(([u, k, x]) => [u, k, ...brief(x), ar(x)]), l1, e, l2, c: brief(c), t0, t1 });
}
// K3 (V11 path): an order save with a copy of the stored line (same id) by fin1 / mgr1 / adm1; a copy WITHOUT the id is a new line
{
  // ORD-J1: trading line ij1, lamp part received through the warehouse (RESERVED 2)
  const l0 = await lc('oj1');
  const res = [];
  for (const u of ['fin1', 'mgr1', 'adm1']) res.push([u, await saveWith('oj1', x => { x.items.push({ ...clone(x.items[0]), description: 'copy J1', components: [] }); }, u)]);
  const sp = await saveWith('oj1', x => { const cp = { ...clone(x.items[0]), description: 'copy J1 at the start', components: [] }; x.items.unshift(cp); }, 'fin1');
  const l1 = await lc('oj1');
  const n = await saveWith('oj1', x => { const cp = { ...clone(x.items[0]), description: 'new line J1b', components: [] }; delete cp.id; x.items.push(cp); }, 'fin1');
  const l2 = await lc('oj1'); const nw = ((await order('oj1')).items || [])[1] || null;
  const s2 = await echo('oj1', 'mgr1'); const l3 = await lc('oj1');
  check('FB3832', 'K3 (V11 path) ORD-J1: an order save with a copy of the stored line ij1 (same id, other description) by fin1, mgr1, adm1, and with the copy put first: 400 English and Arabic, nothing changed (one line); the same copy WITHOUT the id by fin1: 200, a new line with its own id and no counts; the next unchanged save keeps both lines and counts as they were',
    res.every(([, x]) => isDup(x, 'ij1')) && isDup(sp, 'ij1') && same(l1, l0) && l0.length === 1 && n.s === 200 && l2.length === 2 && nw && nw.id && nw.id !== 'ij1' && cnt(nw).every(zeroish) && same(l2[0], l0[0]) && s2.s === 200 && same(l3, l2),
    { l0, res: res.map(([u, x]) => [u, ...brief(x), ar(x)]), sp: brief(sp), l1, n: brief(n), l2, nw: cnt(nw), s2: brief(s2), l3 });
}
// K4: order create with one line id twice
{
  const n0 = (await orders()).length;
  const d1 = await req('POST', '/api/v1/orders', newOrder('ORD-KC1', [tl('q1', 'first'), tl('q1', 'second')]), 'adm1');
  const d2 = await req('POST', '/api/v1/orders', newOrder('ORD-KC2', [tl('q7', 'a'), tl('q8', 'b'), tl('q7', 'c')]), 'fin1');
  const d3 = await req('POST', '/api/v1/orders', newOrder('ORD-KC3', [tl(5, 'number id'), tl('5', 'text id')]), 'sales1');
  const n1 = (await orders()).length;
  const ok1 = await req('POST', '/api/v1/orders', newOrder('ORD-KC4', [tl('q1', 'first'), tl('q2', 'second')]), 'sales1'); const o1 = await created(ok1);
  const l3 = tl('x', 'no id a'); delete l3.id; const l4 = tl('x', 'no id b'); delete l4.id;
  const ok2 = await req('POST', '/api/v1/orders', newOrder('ORD-KC5', [l3, l4]), 'sales1'); const o2 = await created(ok2);
  check('FB3833', 'K4 order create: two lines with the id q1 (adm1), q7 twice among three (fin1), the id 5 as number and as text (sales1): 400 in English and Arabic, no order stored; lines q1 / q2: 201 with both lines; two lines without an id: 201 with both lines',
    isDup(d1, 'q1') && isDup(d2, 'q7') && isDup(d3, '5') && n1 === n0 && ok1.s === 201 && o1 && same(o1.items.map(i => i.id), ['q1', 'q2']) && ok2.s === 201 && o2 && o2.items.length === 2,
    { d1: brief(d1), d2: brief(d2), d3: brief(d3), n0, n1, ok1: brief(ok1), o1: o1 && o1.items.map(i => i.id), ok2: brief(ok2), o2: o2 && o2.items.length });
}
// K5 (older data): ORD-K1 already holds the line id ik1 twice (2 made on the first, 0 on the copy)
{
  const l0 = await lc('ok1');
  const s1 = await echo('ok1', 'fin1'); const l1 = await lc('ok1');
  const s2 = await echo('ok1', 'mgr1'); const l2 = await lc('ok1');
  const s3 = await saveWith('ok1', x => { x.items.push({ ...clone(x.items[1]), description: 'third copy K1' }); }, 'adm1');
  const a = await req('POST', '/api/v1/orders/ok1/items', nl('fourth copy K1', { id: 'ik1' }), 'adm1');
  const l3 = await lc('ok1');
  const t0 = await tot(); const c = await act('ok1', 'reject-order', { reason: 'made-up' }, 'adm1'); const t1 = await tot();
  check('FB3834', 'K5 older data ORD-K1 (line id ik1 twice: 2 made on line K1, none on the older copy): unchanged saves by fin1 and mgr1 200 and each line keeps its own counts (2 / none, not 2 / 2); a third line ik1 by order save and by add-line (adm1): 400 English and Arabic, nothing changed; the cancel puts 2 finished units into free stock (not 4)',
    same(l0, [['ik1', 'line K1', 2, '-'], ['ik1', 'older copy K1', 0, '-']]) && s1.s === 200 && s2.s === 200 && same(l1, l0) && same(l2, l0) && isDup(s3, 'ik1') && isDup(a, 'ik1') && same(l3, l0) && c.s === 200 && t1 - t0 === 2,
    { l0, s1: brief(s1), l1, s2: brief(s2), l2, s3: brief(s3), a: brief(a), l3, c: brief(c), t0, t1 });
}
// K6 (older data): ORD-K3 holds the line id ik3 twice with their own made units (2 and 1)
{
  const l0 = await lc('ok3');
  const s1 = await echo('ok3', 'mgr1'); const l1 = await lc('ok3');
  const e = await editLine('ok3', 'ik3', l => { l.description = 'line K3 renamed'; l.manufacturedQty = 5; }, 'fin1'); const l2 = await lc('ok3');
  const s2 = await saveWith('ok3', x => { x.items = [x.items[1], x.items[0]]; }, 'adm1'); const l3 = await lc('ok3');
  const t0 = await tot(); const c = await act('ok3', 'reject-order', { reason: 'made-up' }, 'adm1'); const t1 = await tot();
  check('FB3835', 'K6 older data ORD-K3 (line id ik3 twice: 2 made and 1 made): unchanged save by mgr1 200, counts stay 2 / 1 (not 2 / 2); a line edit of ik3 by fin1 (rename, client made 5) 200, the first line renamed with 2 made, the copy keeps 1; both lines in turned order by adm1: 200 and the made units stay 3 in total; the cancel puts 3 finished units into free stock (not 4)',
    same(l0, [['ik3', 'line K3', 2, '-'], ['ik3', 'older copy K3', 1, '-']]) && s1.s === 200 && same(l1, l0) && e.s === 200 && same(l2, [['ik3', 'line K3 renamed', 2, '-'], ['ik3', 'older copy K3', 1, '-']]) && s2.s === 200 && l3.length === 2 && l3.reduce((s, l) => s + Number(l[2] || 0), 0) === 3 && c.s === 200 && t1 - t0 === 3,
    { l0, s1: brief(s1), l1, e: brief(e), l2, s2: brief(s2), l3, c: brief(c), t0, t1 });
}
// K7 (older data, parts): ORD-K4 holds the part id kp twice (2 used on the first, none on the reserved copy)
{
  const pc = async () => parts(await order('ok4')).map(c => [c.id, c.status, Number(c.quantity), Object.prototype.hasOwnProperty.call(c, 'consumedQty') ? c.consumedQty : '-']);
  const p0 = await pc(); const i0 = await inv('inKD');
  const s1 = await echo('ok4', 'fin1'); const p1 = await pc();
  const s2 = await echo('ok4', 'adm1'); const p2 = await pc(); const i1 = await inv('inKD');
  check('FB3836', 'K7 older data ORD-K4 (part id kp twice: used whole 2 on the first, an own-stock copy RESERVED 1 without used units): unchanged saves by fin1 and adm1 200; each part keeps its own used units (2 / none, the copy does not get 2); stock row inKD unchanged 5 / 1',
    same(p0, [['kp', 'Manufactured', 2, 2], ['kp', 'RESERVED', 1, '-']]) && s1.s === 200 && same(p1, p0) && s2.s === 200 && same(p2, p0) && same(i0, [5, 1]) && same(i1, i0),
    { p0, s1: brief(s1), p1, s2: brief(s2), p2, i0, i1 });
}
// K8 (normal flows on an editable order): ORD-K5 LOGGED by sales1
{
  const a1 = await req('POST', '/api/v1/orders/ok5/items', nl('new K5a'), 'sales1');
  const a2 = await req('POST', '/api/v1/orders/ok5/items', nl('new K5b', { id: 'ik5b' }), 'sales1');
  const a3 = await req('POST', '/api/v1/orders/ok5/items', nl('again K5b', { id: 'ik5b' }), 'sales1');
  const l1 = await lc('ok5');
  const s1 = await echo('ok5', 'sales1');
  const s2 = await saveWith('ok5', x => { x.items.push({ description: 'new K5c', quantity: 1, unit: 'pcs', pricePerUnit: 5, productionType: 'TRADING', components: [] }); }, 'sales1'); const l2 = await lc('ok5');
  const s3 = await saveWith('ok5', x => { x.items = x.items.filter(i => i.id !== 'ik5b'); }, 'sales1'); const l3 = await lc('ok5');
  const ids = l1.map(l => l[0]);
  check('FB3837', 'K8 normal flows on ORD-K5 (LOGGED) by sales1: add-line without an id 201 (a new id), with a new id ik5b 201, again ik5b 400 English and Arabic; unchanged save 200; a save adding a line without id 200 (4 lines); a save dropping line ik5b 200 (3 lines)',
    a1.s === 201 && a2.s === 201 && isDup(a3, 'ik5b') && l1.length === 3 && new Set(ids).size === 3 && ids.includes('ik5b') && s1.s === 200 && s2.s === 200 && l2.length === 4 && s3.s === 200 && l3.length === 3 && !l3.some(l => l[0] === 'ik5b'),
    { a1: brief(a1), a2: brief(a2), a3: brief(a3), l1, s1: brief(s1), s2: brief(s2), l2, s3: brief(s3), l3 });
}
// K9 (lock roles on add-line): ORD-V1 (MANUFACTURING, past Technical Review) and ORD-L1 (LOGGED)
{
  const res = []; for (const u of ['sales1', 'om1', 'fin1', 'mgr1', 'adm1']) res.push([u, await req('POST', '/api/v1/orders/ov1/items', nl('added by ' + u), u)]);
  const l1 = await lc('ov1');
  const g = await req('POST', '/api/v1/orders/ov1/items', { description: '' }, 'sales1');
  const lg = []; for (const u of ['sales1', 'om1']) lg.push([u, (await req('POST', '/api/v1/orders/ol1/items', nl('logged by ' + u), u)).s]);
  check('FB3838', 'K9 add-line lock: on ORD-V1 (MANUFACTURING) sales1 and om1 403 with the order lock text in English and Arabic (also before a data refusal: an empty line 403), fin1 / mgr1 / adm1 201 (4 lines); on ORD-L1 (LOGGED) sales1 and om1 201',
    isLock(res[0][1]) && isLock(res[1][1]) && res.slice(2).every(([, x]) => x.s === 201) && l1.length === 4 && isLock(g) && same(lg, [['sales1', 201], ['om1', 201]]),
    { res: res.map(([u, x]) => [u, ...brief(x), ar(x)]), l1, g: brief(g), lg });
}
// K10 (neighbours): partial production then unchanged save; a line id of ANOTHER order; line edit and order save lock unchanged
{
  const g = await act('ov2', 'register-manufacturing', { itemId: 'iv2', qty: 1 }); const s1 = await echo('ov2', 'mgr1'); const l1 = await lc('ov2');
  const a = await req('POST', '/api/v1/orders/ov3/items', nl('same id as ORD-V2 line', { id: 'iv2' }), 'fin1'); const l2 = await lc('ov3');
  const s2 = await echo('ov4', 'sales1');
  const e = await editLine('ov4', 'iv4', l => { l.description = 'line V4 renamed'; }, 'fin1'); const l3 = await lc('ov4');
  check('FB3839', 'K10 neighbours: ORD-V2 1 of 2 made then an unchanged save by mgr1: 200, one line with 1 made; add-line on ORD-V3 with the id of the ORD-V2 line (iv2, not on ORD-V3) by fin1: 201; an order save of ORD-V4 (MANUFACTURING) by sales1 still 403 order lock; a line edit by fin1 200 (one line, renamed)',
    g.s === 200 && s1.s === 200 && same(l1, [['iv2', 'line V2', 1, '-']]) && a.s === 201 && l2.length === 2 && l2[1][0] === 'iv2' && isLock(s2) && e.s === 200 && same(l3, [['iv4', 'line V4 renamed', 0, '-']]),
    { g: brief(g), s1: brief(s1), l1, a: brief(a), l2, s2: brief(s2), e: brief(e), l3 });
}
