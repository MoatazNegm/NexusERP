import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnOutsourcing as drop } from '../shared/outsourceSupplier.js';

const part = (x = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'NEW', poNumber: 'PO-1', supplierId: 's1', supplierName: 'One', quantity: 2, unitCost: 50, ...x });
const line = (productionType, ...components) => ({ id: 'l1', productionType, components });
const change = (stored, sent = structuredClone(stored)) => {
  const next = line('OUTSOURCING', ...sent);
  return [drop(line('TRADING', ...stored), next), next.components];
};
const freed = { id: 'a', source: 'PROCUREMENT', status: 'NEW', releasedPoNumber: 'PO-1', quantity: 2, unitCost: 50 };

test('a NEW part with an order number loses the supplier and the number', () => {
  assert.deepEqual(change([part()]), [1, [freed]]);
});

test('PENDING_OFFER is treated the same', () => {
  assert.deepEqual(change([part({ status: 'PENDING_OFFER' })]), [1, [{ ...freed, status: 'PENDING_OFFER' }]]);
});

test('without a supplier the number goes all the same, and the part is counted', () => {
  const p = part(); delete p.supplierId; delete p.supplierName;
  assert.deepEqual(change([p]), [1, [freed]]);
});

test('a number typed in together with the change goes too', () => {
  const p = part(); delete p.poNumber;
  assert.deepEqual(change([p], [part()]), [1, [freed]]);
});

test('a part without a status keeps both, also beside a NEW one', () => {
  const due = part({ id: 'b', status: undefined });
  assert.deepEqual(change([due, part()]), [1, [due, freed]]);
});
