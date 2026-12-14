// FB3710 section R fixture maker (round 1341 round 3), own code, made-up data. Run ONCE against the BASE code (v1.0001340, NexusVSC
// 804626f) on seed variant q (launch.sh <base tree> <port> oldr-make.mjs, db copied out after), then ONCE with --post <db.json> (no
// server) to set the one labeled field below; the result is oldr-db.json. Through that version's own routes it writes stock parts whose
// allocated units were all used and whose using order was then rolled back or lost the used entry: the base code left them PENDING_OFFER
// with quantity 0 and the used units recorded on the order that took them (allocUsedKept). Supplier Beta Metals (supb), each PO 5 x 40 + 14% = 228.
//  a) PO-RQ1-1 paid 228 first; ORD-W1 takes all 5 of rq1 and uses them; ORD-W1 rolled back
//  b) PO-RQ2-1 paid 228 first; ORD-W2 takes all 5 of rq2 and uses them; the used entry removed from ORD-W2
//  c) ORD-W3 takes all 5 of rq3 and uses them; PO-RQ3-1 paid 228 after (the base puts it on the used entry); ORD-W3 rolled back (the
//     base releases the 228 to the supplier general wallet)
//  d) PO-RQ4-1 paid 100 first (partly); ORD-W4 takes all 5 of rq4 and uses them; ORD-W4 rolled back
//  e) ORD-W5 takes all 5 of rq5 and uses them; the used entry removed; nothing paid
//  f) PO-S1-1 paid 228 first and 72 paid naming no PO (supplier general wallet); ORD-V1 takes all 5 of s1 and uses them; ORD-V1 rolled back
//  g) PO-Q1-1 (in transit) paid 228 first; ORD-W6 takes all 5 of q1 in transit, receives and uses them; ORD-W6 rolled back
//  h) PO-S2-1 paid 228 first; ORD-V2 takes 3 of s2 and uses them, ORD-V3 takes 2 (not used); ORD-V2 rolled back
//  i) PO-S3-1 paid 228 first; ORD-V4 takes all 5 of s3 and uses them; ORD-V4 cancelled; the stock order ORD-S3 saved as it is (stock sync)
//  j) PO-S4-1 paid 228 first; ORD-V5 takes all 5 of s4 and uses them; ORD-V5 cancelled (the base leaves s4 DEPLETED: no damage, a control)
//  k) PO-S5-1 unpaid; ORD-V6 takes all 5 of s5 and uses them; ORD-V6 rolled back; ORD-V6 hard deleted (the base gives the 5 units back
//     to the part, which stays PENDING_OFFER, now holding 5 with no used units recorded: outside this rule, read as stored, see notes)
//  n) PO-Q2-1 (in transit) paid 228 first; ORD-W7 takes all 5 of q2 in transit, receives and uses them; ORD-W7 rolled back; then --post
//     sets that part's status PENDING_OFFER -> NEW (LABELED HAND EDIT: the base writes NEW instead of PENDING_OFFER when the stock order
//     is not approved at its stock sync; this one field stands for that variant)
import fs from 'fs';
if (process.argv[2] === '--post') {
  const f = process.argv[3]; const db = JSON.parse(fs.readFileSync(f, 'utf8'));
  const o = db.orders.find(x => x.id === 'oq2'); const c = o.items[0].components[0];
  if (c.status !== 'PENDING_OFFER' || Number(c.quantity) !== 0) { console.log('post: unexpected q2', c.status, c.quantity); process.exit(2); }
  c.status = 'NEW'; fs.writeFileSync(f, JSON.stringify(db, null, 2)); console.log('post: q2 status NEW'); process.exit(0);
}
const B = process.env.BASE;
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t.slice(0, 200); } return { s: r.status, j }; };
const act = (id, action, payload) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload });
const orders = async () => (await req('GET', '/api/v1/orders')).j || [];
const entryOf = async (oid, so) => { const o = (await orders()).find(x => x.id === oid); for (const it of o.items) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === so) return c; return null; };
const partOf = async (so) => { const o = (await orders()).find(x => x.id === so); const c = o.items[0].components[0]; return `${so} ${o.status} part ${c.status} q${c.quantity} a${c.allocatedQty || 0} oq${c.originalQuantity}`; };
const pay = async (amount, k, v) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date: '2026-12-10', ...(k ? { [k]: v } : {}) }, 'fin1'); const p = r.j.payment || r.j; console.log('pay', amount, v || 'no PO', r.s, JSON.stringify((p.allocations || []).map(a => [a.orderNumber, a.amount])), 'adv', p.unallocatedAdvance); };
const use = async (oid, so, comp, q, transit) => {
  const iid = 'i' + oid.slice(1);
  const a = await act(oid, 'allocate-stock-component', { itemId: iid, stockOrderId: so, stockCompId: comp, allocateQty: q }); const e = await entryOf(oid, so);
  if (transit) { const rc = await act(oid, 'receive-component', { itemId: iid, compId: e.id, qty: q }); console.log('receive', oid, rc.s); }
  const c = await act(oid, 'consume-factory-component', { itemId: iid, compId: e.id, qty: q }); console.log('use', oid, so, q, a.s, c.s); return e;
};
const take = async (oid, so, comp, q) => { const a = await act(oid, 'allocate-stock-component', { itemId: 'i' + oid.slice(1), stockOrderId: so, stockCompId: comp, allocateQty: q }); console.log('take', oid, so, q, a.s); };
const said = (r) => `${r.s} ${String(r.j && r.j.error || '').slice(0, 80)}`;
const rb = async (oid, tag) => console.log(tag, 'rollback', oid, said(await act(oid, 'rollback-to-logged', { reason: 'made-up older data' })));
const rm = async (oid, so, tag) => { const e = await entryOf(oid, so); console.log(tag, 'remove', oid, said(await act(oid, 'remove-component', { itemId: 'i' + oid.slice(1), compId: e.id }))); };
const rj = async (oid, tag) => console.log(tag, 'cancel', oid, said(await act(oid, 'reject-order', { reason: 'made-up older data' })));
await pay(228, 'poNumber', 'PO-RQ1-1'); await use('ow1', 'orq1', 'rq1', 5); await rb('ow1', 'a'); console.log('a', await partOf('orq1'));
await pay(228, 'poNumber', 'PO-RQ2-1'); await use('ow2', 'orq2', 'rq2', 5); await rm('ow2', 'orq2', 'b'); console.log('b', await partOf('orq2'));
await use('ow3', 'orq3', 'rq3', 5); await pay(228, 'poNumber', 'PO-RQ3-1'); await rb('ow3', 'c'); console.log('c', await partOf('orq3'));
await pay(100, 'poNumber', 'PO-RQ4-1'); await use('ow4', 'orq4', 'rq4', 5); await rb('ow4', 'd'); console.log('d', await partOf('orq4'));
await use('ow5', 'orq5', 'rq5', 5); await rm('ow5', 'orq5', 'e'); console.log('e', await partOf('orq5'));
await pay(228, 'poNumber', 'PO-S1-1'); await pay(72); await use('ov1', 'os1', 's1', 5); await rb('ov1', 'f'); console.log('f', await partOf('os1'));
await pay(228, 'poNumber', 'PO-Q1-1'); await use('ow6', 'oq1', 'q1', 5, true); await rb('ow6', 'g'); console.log('g', await partOf('oq1'));
await pay(228, 'poNumber', 'PO-S2-1'); await use('ov2', 'os2', 's2', 3); await take('ov3', 'os2', 's2', 2); await rb('ov2', 'h'); console.log('h', await partOf('os2'));
await pay(228, 'poNumber', 'PO-S3-1'); await use('ov4', 'os3', 's3', 5); await rj('ov4', 'i'); { const o = (await orders()).find(x => x.id === 'os3'); console.log('i stock order save', said(await req('PUT', '/api/v1/orders/os3', o))); } console.log('i', await partOf('os3'));
await pay(228, 'poNumber', 'PO-S4-1'); await use('ov5', 'os4', 's4', 5); await rj('ov5', 'j'); console.log('j', await partOf('os4'));
await use('ov6', 'os5', 's5', 5); await rb('ov6', 'k'); console.log('k hard delete', said(await act('ov6', 'hard-delete-order', { confirm: true }))); console.log('k', await partOf('os5'));
await pay(228, 'poNumber', 'PO-Q2-1'); await use('ow7', 'oq2', 'q2', 5, true); await rb('ow7', 'n'); console.log('n', await partOf('oq2'));
