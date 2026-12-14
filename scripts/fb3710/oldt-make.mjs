// FB3710 section T2 fixture maker (round 1343), own code, made-up data. Run ONCE against the BASE code (v1.0001342, fix-1342 09f121d) on
// seed variant t (a private server; the db is copied out after the run); the result is oldt-db.json (seed variant 'told'). Through that
// version's own routes it cancels stock orders whose part had 3 of its 5 units allocated in transit to another order and delivered there
// (the in-transit entry is that order's own PO row). That version released ALL the money paid on the stock PO to the supplier general
// wallet, so the delivered entry read 136.80 due with 0 paid (payable twice). Supplier Beta Metals (supb), each PO 5 x 40 + 14 % = 228.
//  a) PO-K14-1 paid 228 first; ORD-E14 takes 3 of k14 in transit and receives them; ORD-K14 cancelled (ORD-E14 stays live)
//  b) PO-K15-1 paid 228 first; ORD-E15 takes 3 of k15 in transit and receives them; ORD-E15 cancelled first; then ORD-K15 cancelled
// Prints one line per case (status codes) and the money left in the wallet.
const B = process.env.BASE;
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; } return { s: r.status, j }; };
const act = (id, action, payload) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload });
const entry = async (oid, from) => { const o = ((await req('GET', '/api/v1/orders')).j || []).find(x => x.id === oid); for (const it of o.items || []) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === from) return c; return null; };
const out = [];
for (const [k, holderFirst] of [[14, false], [15, true]]) {
  const p = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount: 228, moneyAccount: 'ma_bank', date: '2026-12-13', poNumber: `PO-K${k}-1` }, 'fin1');
  const a = await act('oe' + k, 'allocate-stock-component', { itemId: 'ie' + k, stockOrderId: 'ok' + k, stockCompId: 'k' + k, allocateQty: 3 });
  const e = await entry('oe' + k, 'ok' + k);
  const r = await act('oe' + k, 'receive-component', { itemId: 'ie' + k, compId: e && e.id, qty: 3 });
  const r1 = holderFirst ? await act('oe' + k, 'reject-order', { reason: 'made-up cancel' }) : { s: '-' };
  const r2 = await act('ok' + k, 'reject-order', { reason: 'made-up cancel' });
  out.push(`K${k}: ${[p.s, a.s, r.s, r1.s, r2.s].join(' ')}`);
}
const sps = ((await req('GET', '/api/v1/supplierPayments', undefined, 'fin1')).j || []).filter(x => /PO-K1[45]-1/.test(x.poNumber || ''));
console.log(out.join('; '), '| wallet', sps.map(x => `${x.poNumber}:${x.unallocatedAdvance}`).join(' '));
