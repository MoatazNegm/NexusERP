import test from 'node:test';
import assert from 'node:assert';
import { supplierAllocViewAP } from '../shared/arap.js';

const part = (extra = {}) => ({ id: 'c1', supplierId: 's1', source: 'PROCUREMENT', status: 'ORDERED', quantity: 2, unitCost: 100, taxPercent: 14, ...extra });
const order = (id, parts, extra = {}) => ({ id, items: [{ components: parts }], ...extra });
const pay = (id, amount, extra = {}) => ({ id, supplierId: 's1', allocations: [{ componentId: 'c1', orderId: 'o1', amount, ...extra }] });

test('money paid on a PO is read on the part of that PO; a row without a PO number reads as before', () => {
  const a = part({ poNumber: 'PO-1' }), b = part({ poNumber: 'PO-2' });
  const named = supplierAllocViewAP([order('o1', [a, b])], [pay('p', 228, { poNumber: 'PO-2' })]);
  assert.deepStrictEqual([named.paidOf(a), named.paidOf(b)], [0, 228]);
  assert.deepStrictEqual([...named.paidByPaymentOf(b)], [['p', 228]]);
  const old = supplierAllocViewAP([order('o1', [a, b])], [pay('p', 228)]);
  assert.deepStrictEqual([old.paidOf(a), old.paidOf(b)], [228, 0]);
});

test('one amount on two rejected parts with one id is read once', () => {
  const a = part(), b = part();
  const view = supplierAllocViewAP([order('o1', [a], { status: 'REJECTED' }), order('o2', [b], { status: 'REJECTED' })], [pay('p', 114)]);
  assert.deepStrictEqual([view.paidOf(a), view.paidOf(b)], [114, 0]);
  assert.deepStrictEqual([...view.paidByPaymentOf(b)], []);
});
