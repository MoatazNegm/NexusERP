// FB3710 section Q1 fixture maker (round 1341 round 2). Run ONCE against the BASE code (v1.0001340, NexusVSC 804626f) on seed variant j
// (launch.sh <base tree> <port> oldq-make.mjs, then copy the server's db.json to oldq-db.json): it writes the older stored shape that
// version left, through its own routes, with payments made through its own supplier payment PO list. Made-up data only.
//  a) ORD-V3 takes 4 of received ORD-S1 s1 (5 x 40, PO-S1-1 gross 228) and uses them; 228 paid naming PO-S1-1 (old split 45.60 / 182.40)
//  b) 228 paid naming PO-SJ-1 (sj, in transit); 3 of sj allocated to ORD-V1; the old list asked for them again: 136.80 paid naming ORD-V1
//  c) ORD-V5 takes 2 of received ORD-S2 s2 and uses them; 200 paid naming PO-S2-1 (partly paid)
//  d) ORD-V8 takes 2 of received ORD-S4 s4 and uses them; nothing paid
//  e) ORD-V11 takes 2 of received ORD-S5 s5 and uses them; 91.20 paid naming ORD-V11 (onto the used entry), then 228 naming PO-S5-1
//  f) ORD-V12 takes 2 of received ORD-S3 s3 and uses them; 228 paid naming PO-S3-1 (old split 136.80 / 91.20)
const B = process.env.BASE;
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; } return { s: r.status, j }; };
const act = (id, action, payload) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload });
const entryOf = async (oid, so) => { const o = ((await req('GET', '/api/v1/orders')).j || []).find(x => x.id === oid); for (const it of o.items) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === so) return c; return null; };
const pay = async (amount, k, v, date) => { const r = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date, [k]: v }, 'fin1'); console.log('pay', amount, v, r.s, JSON.stringify(((r.j.payment || r.j).allocations || []).map(a => [a.orderNumber, a.amount]))); };
const useAll = async (oid, iid, so, comp, q) => { await act(oid, 'allocate-stock-component', { itemId: iid, stockOrderId: so, stockCompId: comp, allocateQty: q }); const e = await entryOf(oid, so); const r = await act(oid, 'consume-factory-component', { itemId: iid, compId: e.id, qty: q }); console.log('used', oid, q, r.s); };
await useAll('ov3', 'iv3', 'os1', 's1', 4); await pay(228, 'poNumber', 'PO-S1-1', '2026-12-10');
await pay(228, 'poNumber', 'PO-SJ-1', '2026-12-10'); await act('ov1', 'allocate-stock-component', { itemId: 'iv1', stockOrderId: 'osj', stockCompId: 'sj', allocateQty: 3 }); await pay(136.8, 'orderId', 'ov1', '2026-12-11');
await useAll('ov5', 'iv5', 'os2', 's2', 2); await pay(200, 'poNumber', 'PO-S2-1', '2026-12-11');
await useAll('ov8', 'iv8', 'os4', 's4', 2);
await useAll('ov11', 'iv11', 'os5', 's5', 2); await pay(91.2, 'orderId', 'ov11', '2026-12-11'); await pay(228, 'poNumber', 'PO-S5-1', '2026-12-12');
await useAll('ov12', 'iv12', 'os3', 's3', 2); await pay(228, 'poNumber', 'PO-S3-1', '2026-12-12');
