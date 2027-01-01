// t260: a PO line is known by the id of its part. A receipt or a rename that changes only a name is no change of the PO; fewer units, another price are.
import test from 'node:test'; import assert from 'node:assert/strict';
import { supplierPurchases } from '../shared/supplierPos.js'; import { recordInvoice, purchaseChangeRefusal } from '../shared/supplierInvoices.js';
const comp = (id, quantity, m) => ({ id, description: 'piece', quantity, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's', poNumber: 'P', receivedQty: 0, ...m });
const order = (id, c, m) => ({ id, status: 'WAITING_SUPPLIERS', internalOrderNumber: id, items: [{ id: `i${id}`, components: [c] }], ...m });
// 10 ordered for stock, 4 of them taken by another order on the way
const orders = (takerFirst) => { const l = [order('ST', comp('sp', 6, { originalQuantity: 10, allocatedQty: 4 }), { isStockOrder: true }),
  order('T', comp('tp', 4, { allocatedFromStockOrderId: 'ST', allocatedFromStockOrderRef: 'ST', allocatedFromStockCompId: 'sp', allocatedFromStockItemId: 'iST' }))]; return takerFirst ? l.reverse() : l; };
for (const takerFirst of [false, true]) {
  const ask = (f) => { const before = supplierPurchases(orders(takerFirst)), r = recordInvoice(before[0], [], { number: 'n' }, { id: 'x', today: '2027-01-01', now: 'n', user: 'u' }); assert.ok(r.ok); const after = orders(takerFirst); f((id) => after.find(o => o.id === id).items[0].components[0], after);
    return { lines: supplierPurchases(after)[0].lines, no: purchaseChangeRefusal(before, supplierPurchases(after), [r.record]) }; };
  const at = takerFirst ? 'the taking order listed first' : 'the stock order listed first';
  test(`names may change on an invoiced PO, ${at}`, () => { for (const f of [(p) => { p('ST').description = 'goods'; p('ST').receivedQty = 3; }, (p) => { p('T').description = 'goods'; }, (p) => { p('ST').description = 'a'; p('T').description = 'b'; }, (p, l) => { l.reverse(); p('ST').description = 'goods'; }]) { const r = ask(f); assert.equal(r.no, null); assert.equal(r.lines.length, 1); assert.equal(r.lines[0].qty, 10); } });
  test(`units and price may not, ${at}`, () => { for (const f of [(p) => { p('ST').quantity = 5; }, (p) => { p('ST').unitCost = 90; }, (p) => { p('T').unitCost = 90; }]) assert.match(ask(f).no?.error || '', /^Refused/); });
}
test('two parts of one order with the same id stay two lines', () => { const o = order('A', comp('c', 5)); o.items[0].components.push(comp('c', 3, { description: 'other' })); assert.deepEqual(supplierPurchases([o])[0].lines.map(l => l.qty), [5, 3]); });
