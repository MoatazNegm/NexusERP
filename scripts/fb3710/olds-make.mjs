// FB3710 section S2 fixture maker (round 1342), own code, made-up data. Run ONCE against the BASE code (v1.0001341, NexusVSC 09f2056) on
// seed variant s (a private server; the db is copied out after the run); the result is olds-db.json (seed variant 'sold'). Through that
// version's own routes it cancels stock orders whose part had all or some of its allocated units used by an order that was cancelled first
// (the used units are recorded on that order: allocUsedKept). That version's cap (quantity + allocatedQty) read the kept PO as worth
// quantity only, so the cancel cleared the paid money off it. Supplier Beta Metals (supb), each PO 5 x 40 + 14 % = 228.
//  a) PO-Z9-1 paid 228 first; ORD-Y9 takes all 5 of z9 and uses them; ORD-Y9 cancelled; ORD-Z9 cancelled (the base puts 0 back on the
//     kept PO: 228 in the supplier general wallet, the PO reads 228 owed)
//  b) PO-Z10-1 paid 100 first; ORD-Y10 takes all 5 of z10 and uses 3; ORD-Y10 cancelled (2 units back to z10); ORD-Z10 cancelled (the
//     base puts back only 2 x 45.60 = 91.20: 8.80 in the wallet)
// Prints one line per step (status codes) and the money left in the wallet.
const B = process.env.BASE;
const req = async (m, p, body, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'x-user': u, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = null; } return { s: r.status, j }; };
const act = (id, action, payload) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload });
const entry = async (oid, from) => { const o = ((await req('GET', '/api/v1/orders')).j || []).find(x => x.id === oid); for (const it of o.items || []) for (const c of it.components || []) if (c && c.allocatedFromStockOrderId === from) return c; return null; };
const out = [];
for (const [k, amount, used] of [[9, 228, 5], [10, 100, 3]]) {
  const p = await req('POST', '/api/v1/supplierPayments', { supplierId: 'supb', amount, moneyAccount: 'ma_bank', date: '2026-12-13', poNumber: `PO-Z${k}-1` }, 'fin1');
  const a = await act('oy' + k, 'allocate-stock-component', { itemId: 'iy' + k, stockOrderId: 'oz' + k, stockCompId: 'z' + k, allocateQty: 5 });
  const e = await entry('oy' + k, 'oz' + k);
  const c = await act('oy' + k, 'consume-factory-component', { itemId: 'iy' + k, compId: e && e.id, qty: used });
  const r1 = await act('oy' + k, 'reject-order', { reason: 'made-up cancel' });
  const r2 = await act('oz' + k, 'reject-order', { reason: 'made-up cancel' });
  out.push(`Z${k}: ${[p.s, a.s, c.s, r1.s, r2.s].join(' ')}`);
}
const sps = ((await req('GET', '/api/v1/supplierPayments', undefined, 'fin1')).j || []).filter(x => /PO-Z(9|10)-1/.test(x.poNumber || ''));
console.log(out.join('; '), '| wallet', sps.map(x => `${x.poNumber}:${x.unallocatedAdvance}`).join(' '));
