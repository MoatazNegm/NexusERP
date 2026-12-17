// FB5300 checks (critical C8: ERP-RECV-STOCK-DELETE, judge J-N9: a receipt deleted warehouse rows), identity gate ON.
// Env: BASE, DBFILE, SECTION (A..I), PHASE (1 or 2; section I only). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A', PHASE = process.env.PHASE || '1';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const det = (s) => console.log('  ' + s);
const res = (id, title, ok, why) => console.log(ok ? `PASS ${id} ${title}` : `FAIL ${id} ${title}: ${why}`);
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5300made-' + u, environment: 'live' }) });
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]);
  det(`login ${u} -> ${r.status} cookie=${sc.length ? 'yes' : 'no'}`);
  cookies[u] = sc.join('; ');
  return cookies[u];
}
async function call(u, method, path, body) {
  const ck = await login(u);
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let t = ''; try { t = await r.text(); } catch {}
  let j = null; try { j = JSON.parse(t); } catch {}
  det(`${u} ${method} ${path} ${body && body.action ? body.action + ' ' : ''}-> ${r.status} ${t.slice(0, 160).replace(/\s+/g, ' ')}`);
  return { s: r.status, t, j };
}
const act = (u, oid, action, payload) => call(u, 'POST', `/api/v1/orders/${oid}/dispatch-action`, { action, payload });
const rcv = (u, oid, itemId, compId, qty) => act(u, oid, 'receive-component', { itemId, compId, ...(qty === undefined ? {} : { qty }) });
let ridN = 0;
const krd = (u, oid, itemId, compId, qty) => act(u, oid, 'keeper-receive-deliver', { requestId: `fb5300-${process.pid}-${++ridN}`, itemId, compId, qty });
const invRows = () => (db().inventory || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
const invSnap = () => JSON.stringify(invRows());
const row = (id) => (db().inventory || []).find(r => r && r.id === id) || null;
const ord = (id) => (db().orders || []).find(o => o && o.id === id) || null;
const comp = (oid, cid) => { const o = ord(oid); for (const it of (o ? o.items : [])) for (const c of (it.components || [])) if (c && c.id === cid) return c; return null; };
const item = (oid, iid) => { const o = ord(oid); return o ? (o.items || []).find(i => i && i.id === iid) || null : null; };
const sums = () => invRows().reduce((a, r) => ({ n: a.n + 1, q: a.q + (Number(r.quantityInStock) || 0), r: a.r + (Number(r.quantityReserved) || 0) }), { n: 0, q: 0, r: 0 });
const SEED_SUMS = { n: 7, q: 170, r: 30 };
const eqSums = (a, b) => a.n === b.n && a.q === b.q && a.r === b.r;
const arOk = (r) => !!(r.j && typeof r.j.errorAr === 'string' && /[؀-ۿ]/.test(r.j.errorAr));
// a refusal: 400 with an English and an Arabic text, the warehouse rows and the order byte-for-byte unchanged
const refusedClean = (r, invB, ordB, oid) => {
  const why = [];
  if (r.s !== 400) why.push(`http ${r.s}`);
  if (r.s === 400 && !arOk(r)) why.push('no Arabic text');
  if (invSnap() !== invB) why.push(`warehouse rows changed (${JSON.stringify(sums())})`);
  if (ordB !== undefined && JSON.stringify(ord(oid)) !== ordB) why.push('order changed');
  return why;
};
const snapO = (oid) => JSON.stringify(ord(oid));
const T = async (id, title, fn) => { try { const why = await fn(); res(id, title, !why.length, why.join('; ')); } catch (e) { res(id, title, false, 'error ' + String(e && e.message || e).slice(0, 160)); } };

async function A() {
  await T('FB5300', 'keeper receipt of a STOCK trading part is refused, rows unchanged', async () => {
    const i0 = invSnap(), o0 = snapO('o1'); const r = await rcv('inv1', 'o1', 'it1', 'cs1', 5); return refusedClean(r, i0, o0, 'o1');
  });
  await T('FB5301', 'same part without a quantity is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o1'); const r = await rcv('inv1', 'o1', 'it1', 'cs1'); return refusedClean(r, i0, o0, 'o1');
  });
  await T('FB5302', 'STOCK part of a manufacturing line is refused (no stock added twice)', async () => {
    const i0 = invSnap(), o0 = snapO('o5'); const r = await rcv('inv1', 'o5', 'it5', 'cm5', 2); return refusedClean(r, i0, o0, 'o5');
  });
  await T('FB5303', 'part already consumed from stock (CONSUMED) is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o5'); const r = await rcv('inv1', 'o5', 'it5', 'cc5', 1); return refusedClean(r, i0, o0, 'o5');
  });
  await T('FB5304', 'older STOCK part already in ORDERED is refused, its row and the stamped row stay', async () => {
    const i0 = invSnap(), o0 = snapO('o11'); const r = await rcv('inv1', 'o11', 'it11', 'cso11', 4); return refusedClean(r, i0, o0, 'o11');
  });
  await T('FB5305', 'STOCK part marked for stock (ORDERED_FOR_STOCK) is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o11'); const r = await rcv('inv1', 'o11', 'it11b', 'csf11', 3); return refusedClean(r, i0, o0, 'o11');
  });
}
async function B() {
  await T('FB5310', 'other order keeps its reservation on the same row', async () => {
    const r = await rcv('inv1', 'o1', 'it1', 'cs1', 5); const why = r.s === 400 ? [] : [`http ${r.s}`];
    const a = row('inv_A'), c2 = comp('o2', 'cs2');
    if (!a) why.push('row inv_A deleted'); else if (a.quantityInStock !== 100 || a.quantityReserved !== 30) why.push(`inv_A ${a.quantityInStock}/${a.quantityReserved}`);
    if (!c2 || c2.inventoryItemId !== 'inv_A' || c2.status !== 'RESERVED') why.push('ORD-T2 part changed');
    return why;
  });
  await T('FB5311', 'unrelated row stamped with the order number stays', async () => {
    const r = await rcv('inv1', 'o1', 'it1', 'cs1', 5); const why = r.s === 400 ? [] : [`http ${r.s}`];
    const b = row('inv_B'); if (!b) why.push('row inv_B deleted'); else if (b.quantityInStock !== 40 || b.orderRef !== 'ORD-T1') why.push(`inv_B ${b.quantityInStock} ${b.orderRef}`);
    return why;
  });
  await T('FB5312', 'row stamped by a receipt of the same order stays when its stock part is received', async () => {
    const r1 = await rcv('inv1', 'o4', 'it4', 'cp4', 5); const why = r1.s === 200 ? [] : [`procurement receipt http ${r1.s}`];
    const c = row('inv_C'); if (!c || c.orderRef !== 'ORD-T4') why.push('inv_C not stamped by the receipt');
    const i0 = invSnap(); const r2 = await rcv('inv1', 'o4', 'it4', 'cs4', 5);
    why.push(...refusedClean(r2, i0, undefined, 'o4'));
    const c2 = row('inv_C'); if (!c2) why.push('row inv_C deleted'); else if (c2.quantityInStock !== 12) why.push(`inv_C ${c2.quantityInStock} (12 expected)`);
    return why;
  });
  await T('FB5313', 'warehouse keeper on the other order\'s stock part is refused too', async () => {
    const i0 = invSnap(), o0 = snapO('o2'); const r = await rcv('wh1', 'o2', 'it2', 'cs2', 25); return refusedClean(r, i0, o0, 'o2');
  });
  await T('FB5314', 'after attempts by all four keeper roles no row, unit or reservation is lost', async () => {
    const before = sums(); const why = [];
    for (const u of ['inv1', 'wh1', 'src1', 'log1']) for (const [o, i, c, q] of [['o1', 'it1', 'cs1', 5], ['o2', 'it2', 'cs2', 25]]) { const r = await rcv(u, o, i, c, q); if (r.s !== 400) why.push(`${u} ${c} http ${r.s}`); }
    const after = sums(); if (!eqSums(before, after)) why.push(`rows ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    return why;
  });
}
async function C() {
  await T('FB5320', 'procurement trading receipt (part of the PO) unchanged', async () => {
    const r = await rcv('inv1', 'o3', 'it3', 'cp3', 3); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o3', 'cp3'), p = row('inv_P');
    if (!c || c.receivedQty !== 3 || c.status !== 'ORDERED' || c.inventoryItemId !== 'inv_P') why.push(`part ${c && c.receivedQty}/${c && c.status}/${c && c.inventoryItemId}`);
    if (!p || p.quantityInStock !== 5) why.push(`inv_P ${p && p.quantityInStock}`);
    if (sums().n !== 7) why.push('row count changed');
    return why;
  });
  await T('FB5321', 'rest of the procurement part: reserved for the order, order moves to the hub', async () => {
    const r = await rcv('inv1', 'o3', 'it3', 'cp3'); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o3', 'cp3'), p = row('inv_P'), o = ord('o3');
    if (!c || c.receivedQty !== 10 || c.status !== 'RESERVED' || c.viaWarehouse !== true) why.push(`part ${c && c.receivedQty}/${c && c.status}/${c && c.viaWarehouse}`);
    if (!p || p.quantityInStock !== 12) why.push(`inv_P ${p && p.quantityInStock}`);
    if (!o || o.status !== 'IN_PRODUCT_HUB') why.push(`order ${o && o.status}`);
    return why;
  });
  await T('FB5322', 'receiving more than ordered keeps its old refusal text', async () => {
    const i0 = invSnap(); const r = await rcv('inv1', 'o3', 'it3', 'cp3', 1);
    const why = r.s === 400 ? [] : [`http ${r.s}`]; if (!/Cannot receive more than ordered/.test(r.t)) why.push('text changed');
    if (invSnap() !== i0) why.push('rows changed'); return why;
  });
  await T('FB5323', 'procured part of a manufacturing line unchanged', async () => {
    const r = await rcv('inv1', 'o5', 'it5', 'cp5', 4); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o5', 'cp5'), m = row('inv_M');
    if (!c || c.receivedQty !== 4 || c.status !== 'RESERVED') why.push(`part ${c && c.receivedQty}/${c && c.status}`);
    if (!m || m.quantityInStock !== 5) why.push(`inv_M ${m && m.quantityInStock}`);
    return why;
  });
  await T('FB5324', 'internal stock order receipt unchanged (STOCKED)', async () => {
    const r = await rcv('wh1', 'o7', 'it7', 'cp7', 6); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o7', 'cp7'), d = row('inv_D');
    if (!c || c.receivedQty !== 6 || c.status !== 'STOCKED') why.push(`part ${c && c.receivedQty}/${c && c.status}`);
    if (!d || d.quantityInStock !== 26) why.push(`inv_D ${d && d.quantityInStock}`);
    return why;
  });
  await T('FB5325', 'part of a customer line ordered for stock unchanged (STOCKED, into the warehouse)', async () => {
    const r = await rcv('inv1', 'o8', 'it8', 'cf8', 6); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o8', 'cf8'), f = row('inv_F');
    if (!c || c.receivedQty !== 6 || c.status !== 'STOCKED') why.push(`part ${c && c.receivedQty}/${c && c.status}`);
    if (!f || f.quantityInStock !== 6) why.push(`inv_F ${f && f.quantityInStock}`);
    return why;
  });
  await T('FB5326', 'outsourcing service month received as before, no stock movement', async () => {
    const i0 = invSnap(); const r = await rcv('inv1', 'o9', 'it9', 'sv9', 1); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o9', 'sv9'); if (!c || c.receivedQty !== 1 || c.receivedValueNet !== 1000) why.push(`part ${c && c.receivedQty}/${c && c.receivedValueNet}`);
    if (invSnap() !== i0) why.push('rows changed'); return why;
  });
}
async function D() {
  await T('FB5330', 'mixed line: the stock half is refused, rows unchanged', async () => {
    const i0 = invSnap(), o0 = snapO('o4'); const r = await rcv('inv1', 'o4', 'it4', 'cs4', 5); return refusedClean(r, i0, o0, 'o4');
  });
  await T('FB5331', 'mixed line: the bought half is received into its row', async () => {
    const r = await rcv('inv1', 'o4', 'it4', 'cp4', 5); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o4', 'cp4'), t = row('inv_C');
    if (!c || c.receivedQty !== 5 || c.status !== 'RESERVED') why.push(`part ${c && c.receivedQty}/${c && c.status}`);
    if (!t || t.quantityInStock !== 12) why.push(`inv_C ${t && t.quantityInStock}`);
    return why;
  });
  await T('FB5332', 'mixed line: stock half again after the receipt stamped the row: refused, row stays', async () => {
    const i0 = invSnap(), o0 = snapO('o4'); const r = await rcv('log1', 'o4', 'it4', 'cs4', 5); const why = refusedClean(r, i0, o0, 'o4');
    if (sums().n !== 7) why.push('row count changed'); return why;
  });
  await T('FB5333', 'mixed line: the stock half keeps its link and reservation', async () => {
    const c = comp('o4', 'cs4'); const why = [];
    if (!c || c.source !== 'STOCK' || c.status !== 'RESERVED' || c.inventoryItemId !== 'inv_C' || c.receivedQty !== undefined) why.push(`part ${JSON.stringify(c).slice(0, 160)}`);
    return why;
  });
  await T('FB5334', 'mixed line: the order moves to the hub as before (stock half counts as ready)', async () => {
    const o = ord('o4'), it = item('o4', 'it4'); const why = [];
    if (!o || o.status !== 'IN_PRODUCT_HUB') why.push(`order ${o && o.status}`);
    if (!it || !(Number(it.hubReceivedQty) > 0)) why.push(`hub ${it && it.hubReceivedQty}`);
    return why;
  });
}
async function E() {
  await T('FB5340', 'older trading part with no source (ORDERED) is refused; its row and the stamped row stay', async () => {
    const i0 = invSnap(), o0 = snapO('o6'); const r = await rcv('inv1', 'o6', 'it6', 'cn6', 3); return refusedClean(r, i0, o0, 'o6');
  });
  await T('FB5341', 'older trading part with no source (RESERVED) is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o6'); const r = await rcv('inv1', 'o6', 'it6b', 'cr6', 2); return refusedClean(r, i0, o0, 'o6');
  });
  await T('FB5342', 'trading part with a non-procurement source (COMPANY_COST) is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o6'); const r = await rcv('inv1', 'o6', 'it6c', 'cq6', 2); return refusedClean(r, i0, o0, 'o6');
  });
  await T('FB5343', 'older manufacturing part with no source on a PO is still received', async () => {
    const r = await rcv('inv1', 'o6', 'it6d', 'cl6', 1); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o6', 'cl6'), m = row('inv_M'); if (!c || c.receivedQty !== 1) why.push(`part ${c && c.receivedQty}`); if (!m || m.quantityInStock !== 2) why.push(`inv_M ${m && m.quantityInStock}`);
    return why;
  });
  await T('FB5344', 'part not ordered yet (PENDING_OFFER) is refused (no stock from nothing)', async () => {
    const i0 = invSnap(), o0 = snapO('o10'); const r = await rcv('inv1', 'o10', 'it10', 'cp10', 4); return refusedClean(r, i0, o0, 'o10');
  });
  await T('FB5345', 'after the older-part attempts every seeded row is still there', async () => {
    const why = []; for (const id of ['inv_A', 'inv_B', 'inv_C', 'inv_D', 'inv_P', 'inv_F']) if (!row(id)) why.push(`${id} deleted`);
    const b = row('inv_B'), d = row('inv_D'); if (b && b.quantityInStock !== 40) why.push(`inv_B ${b.quantityInStock}`); if (d && d.quantityInStock !== 20) why.push(`inv_D ${d.quantityInStock}`);
    return why;
  });
}
const uc = (u, oid, itemId, compId, updates) => act(u, oid, 'update-component', { itemId, compId, updates });
async function F() {
  await T('FB5350', 'admin cannot set a STOCK part to ORDERED (update-component)', async () => {
    const i0 = invSnap(), o0 = snapO('o1'); const r = await uc('adm1', 'o1', 'it1', 'cs1', { status: 'ORDERED' }); return refusedClean(r, i0, o0, 'o1');
  });
  await T('FB5351', 'admin cannot set a STOCK part to ORDERED_FOR_STOCK', async () => {
    const i0 = invSnap(), o0 = snapO('o2'); const r = await uc('adm1', 'o2', 'it2', 'cs2', { status: 'ORDERED_FOR_STOCK' }); return refusedClean(r, i0, o0, 'o2');
  });
  await T('FB5352', 'other spelling (ordered, lower case) is refused too', async () => {
    const i0 = invSnap(), o0 = snapO('o5'); const r = await uc('adm1', 'o5', 'it5', 'cm5', { status: ' ordered ' }); return refusedClean(r, i0, o0, 'o5');
  });
  await T('FB5353', 'making a part own stock and ORDERED in one update is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o10'); const r = await uc('adm1', 'o10', 'it10', 'cp10', { source: 'STOCK', status: 'ORDERED', inventoryItemId: 'inv_P' }); return refusedClean(r, i0, o0, 'o10');
  });
  await T('FB5354', 'a normal update of a STOCK part still saves', async () => {
    const r = await uc('adm1', 'o1', 'it1', 'cs1', { notes: 'FB5300 note' }); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o1', 'cs1'); if (!c || c.notes !== 'FB5300 note' || c.source !== 'STOCK' || c.inventoryItemId !== 'inv_A') why.push(`part ${c && c.notes}/${c && c.source}/${c && c.inventoryItemId}`);
    if (!row('inv_A')) why.push('row inv_A deleted');
    return why;
  });
  await T('FB5355', 'line edit cannot set a STOCK part to ORDERED', async () => {
    const i0 = invSnap(), o0 = snapO('o2'); const it = item('o2', 'it2');
    const r = await call('adm1', 'PUT', '/api/v1/orders/o2/items/it2', { ...it, components: it.components.map(c => (c.id === 'cs2' ? { ...c, status: 'ORDERED' } : c)) });
    return refusedClean(r, i0, o0, 'o2');
  });
  await T('FB5357', 'order save cannot set a STOCK part to ORDERED', async () => {
    const i0 = invSnap(), o0 = snapO('o2'); const o = ord('o2');
    const r = await call('adm1', 'PUT', '/api/v1/orders/o2', { ...o, items: o.items.map(it => ({ ...it, components: it.components.map(c => (c.id === 'cs2' ? { ...c, status: 'ORDERED' } : c)) })) });
    return refusedClean(r, i0, o0, 'o2');
  });
  await T('FB5358', 'order save cannot add a new STOCK part already ORDERED', async () => {
    const i0 = invSnap(), o0 = snapO('o5'); const o = ord('o5');
    const nc = { id: 'cnew5', componentNumber: 'T-C', description: 'Thing C', quantity: 1, unit: 'pcs', unitCost: 10, source: 'STOCK', status: 'ORDERED', inventoryItemId: 'inv_C' };
    const r = await call('adm1', 'PUT', '/api/v1/orders/o5', { ...o, items: o.items.map(it => (it.id === 'it5' ? { ...it, components: [...it.components, nc] } : it)) });
    return refusedClean(r, i0, o0, 'o5');
  });
  await T('FB5359', 'order save sending older data back unchanged still saves', async () => {
    const o = ord('o11'); const r = await call('adm1', 'PUT', '/api/v1/orders/o11', { ...o, notes: 'FB5300 save' }); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const k = comp('o11', 'cso11'); if (!k || k.status !== 'ORDERED' || k.source !== 'STOCK') why.push(`cso11 ${k && k.status}`);
    if (!row('inv_B')) why.push('row inv_B deleted'); return why;
  });
  await T('FB5356', 'no STOCK part of the seeded orders ends up on the reception list', async () => {
    const why = []; for (const [o, c] of [['o1', 'cs1'], ['o2', 'cs2'], ['o4', 'cs4'], ['o5', 'cm5']]) { const k = comp(o, c); if (!k || ['ORDERED', 'ORDERED_FOR_STOCK'].includes(k.status)) why.push(`${c} ${k && k.status}`); }
    return why;
  });
}
async function G() {
  await T('FB5360', 'keeper receive-and-deliver of a STOCK part stays refused, rows unchanged', async () => {
    const i0 = invSnap(), o0 = snapO('o1'); const r = await krd('inv1', 'o1', 'it1', 'cs1', 5); return refusedClean(r, i0, o0, 'o1');
  });
  await T('FB5361', 'keeper receive-and-deliver of an older no-source trading part is refused, rows stay', async () => {
    const i0 = invSnap(), o0 = snapO('o6'); const r = await krd('inv1', 'o6', 'it6', 'cn6', 3); return refusedClean(r, i0, o0, 'o6');
  });
  await T('FB5362', 'keeper receive-and-deliver of a part not ordered yet is refused', async () => {
    const i0 = invSnap(), o0 = snapO('o10'); const r = await krd('inv1', 'o10', 'it10', 'cp10', 4); return refusedClean(r, i0, o0, 'o10');
  });
  await T('FB5363', 'keeper receive-and-deliver of a part on a PO still works', async () => {
    const r = await krd('inv1', 'o3', 'it3', 'cp3', 2); const why = r.s === 200 ? [] : [`http ${r.s}`];
    const c = comp('o3', 'cp3'), o = ord('o3'); if (!c || c.receivedQty !== 2) why.push(`part ${c && c.receivedQty}`);
    if (!o || !(o.deliveries || []).some(d => d && d.delegated)) why.push('no delegated delivery'); return why;
  });
  await T('FB5364', 'after the keeper attempts no row is lost', async () => {
    const why = []; for (const id of ['inv_A', 'inv_B', 'inv_C', 'inv_D', 'inv_M', 'inv_F']) if (!row(id)) why.push(`${id} deleted`);
    const a = row('inv_A'), b = row('inv_B'), d = row('inv_D');
    if (a && (a.quantityInStock !== 100 || a.quantityReserved !== 30)) why.push(`inv_A ${a.quantityInStock}/${a.quantityReserved}`);
    if (b && b.quantityInStock !== 40) why.push(`inv_B ${b.quantityInStock}`); if (d && d.quantityInStock !== 20) why.push(`inv_D ${d.quantityInStock}`);
    return why;
  });
}
async function H() {
  // role matrix on the STOCK part cs1: the receive roles and admin / management get the 400 refusal; others the role gate (403)
  for (const [id, u, exp] of [['FB5370', 'inv1', 400], ['FB5371', 'wh1', 400], ['FB5372', 'src1', 400], ['FB5373', 'log1', 400], ['FB5374', 'adm1', 400], ['FB5375', 'mgr1', 400], ['FB5376', 'sales1', 403], ['FB5377', 'fin1', 403]]) {
    await T(id, `${u}: receipt of a STOCK part answers ${exp}, nothing changed`, async () => {
      const i0 = invSnap(), o0 = snapO('o1'); const r = await rcv(u, 'o1', 'it1', 'cs1', 5);
      const why = []; if (r.s !== exp) why.push(`http ${r.s}`); if (invSnap() !== i0) why.push('rows changed'); if (snapO('o1') !== o0) why.push('order changed');
      if (exp === 400 && !arOk(r)) why.push('no Arabic text'); return why;
    });
  }
  await T('FB5378', 'admin and management still receive a part on a PO', async () => {
    const r1 = await rcv('adm1', 'o3', 'it3', 'cp3', 1), r2 = await rcv('mgr1', 'o3', 'it3', 'cp3', 1); const why = [];
    if (r1.s !== 200 || r2.s !== 200) why.push(`http ${r1.s}/${r2.s}`); const c = comp('o3', 'cp3'); if (!c || c.receivedQty !== 2) why.push(`part ${c && c.receivedQty}`);
    const p = row('inv_P'); if (!p || p.quantityInStock !== 4) why.push(`inv_P ${p && p.quantityInStock}`); return why;
  });
}
async function I() {
  if (PHASE === '1') {
    await T('FB5380', 'before restart: STOCK receipt refused, PO receipt stored, ORDERED update refused', async () => {
      const why = []; const i0 = invSnap();
      const r1 = await rcv('inv1', 'o1', 'it1', 'cs1', 5); if (r1.s !== 400) why.push(`stock http ${r1.s}`); if (invSnap() !== i0) why.push('rows changed');
      const r2 = await rcv('inv1', 'o3', 'it3', 'cp3', 4); if (r2.s !== 200) why.push(`po http ${r2.s}`);
      const r3 = await uc('adm1', 'o2', 'it2', 'cs2', { status: 'ORDERED' }); if (r3.s !== 400) why.push(`update http ${r3.s}`);
      return why;
    });
    return;
  }
  await T('FB5381', 'after restart: every seeded row is there with its units and reservations', async () => {
    const why = []; const a = row('inv_A'), b = row('inv_B'), c = row('inv_C'), d = row('inv_D');
    if (!a || a.quantityInStock !== 100 || a.quantityReserved !== 30) why.push(`inv_A ${a && a.quantityInStock}/${a && a.quantityReserved}`);
    if (!b || b.quantityInStock !== 40 || b.orderRef !== 'ORD-T1') why.push('inv_B'); if (!c || c.quantityInStock !== 7) why.push('inv_C'); if (!d || d.quantityInStock !== 20) why.push('inv_D');
    if (sums().n !== 7) why.push(`row count ${sums().n}`); return why;
  });
  await T('FB5382', 'after restart: the PO receipt is kept', async () => {
    const c = comp('o3', 'cp3'), p = row('inv_P'); const why = [];
    if (!c || c.receivedQty !== 4 || c.inventoryItemId !== 'inv_P') why.push(`part ${c && c.receivedQty}`); if (!p || p.quantityInStock !== 6) why.push(`inv_P ${p && p.quantityInStock}`); return why;
  });
  await T('FB5383', 'after restart: the refused parts keep their stored state', async () => {
    const why = []; for (const [o, k] of [['o1', 'cs1'], ['o2', 'cs2']]) { const c = comp(o, k); if (!c || c.status !== 'RESERVED' || c.inventoryItemId !== 'inv_A' || c.receivedQty !== undefined) why.push(`${k} ${c && c.status}`); }
    return why;
  });
  await T('FB5384', 'after restart: the STOCK receipt is still refused', async () => {
    const i0 = invSnap(), o0 = snapO('o2'); const r = await rcv('inv1', 'o2', 'it2', 'cs2', 25); return refusedClean(r, i0, o0, 'o2');
  });
  await T('FB5385', 'after restart: the ORDERED update is still refused and the order is readable', async () => {
    const i0 = invSnap(), o0 = snapO('o1'); const r = await uc('adm1', 'o1', 'it1', 'cs1', { status: 'ORDERED' }); const why = refusedClean(r, i0, o0, 'o1');
    const g = await call('inv1', 'GET', '/api/v1/orders/o1'); if (g.s !== 200) why.push(`read http ${g.s}`); return why;
  });
}
const SECS = { A, B, C, D, E, F, G, H, I };
if (!SECS[SEC]) { console.log('unknown section ' + SEC); process.exit(2); }
await SECS[SEC]();
