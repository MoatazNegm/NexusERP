// Scenarios for utils/openingFigures.ts, made-up data only. Run: node test/openingFigures.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import './register-ts.mjs';

const { supplierChoices, shownStock, openingTotals, onHandAfter } = await import('../utils/openingFigures.ts');

test('a supplier without an id is left out; one without a name shows its id', () => {
  assert.deepEqual(supplierChoices([{ id: 's1', name: 'Alpha', extra: 1 }, { name: 'No id' }, { id: '', name: 'Empty' }, null, { id: 's2' }]),
    [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 's2' }]);
});

test('anything that is not a list gives an empty list', () => {
  for (const v of [undefined, null, 'abc', 5, { id: 's1' }]) assert.deepEqual(supplierChoices(v), []);
});

test('decimal quantities are rounded to 3 decimals', () => {
  assert.equal(onHandAfter(2.2, '1.1'), 3.3);
  assert.equal(onHandAfter(0.1, '0.7'), 0.8);
  assert.equal(onHandAfter(0.1, '0.2'), 0.3);
  assert.equal(openingTotals([{ quantity: 0.1, cost: 1 }, { quantity: 0.2, cost: 1 }]).quantity, 0.3);
});

test('without a filter the line keeps its own figures, rounded', () => {
  assert.deepEqual(shownStock({ onHand: 0.1 + 0.2, reserved: -0.0001 }, [], ''), { onHand: 0.3, reserved: 0 });
  assert.deepEqual(shownStock({ onHand: null, reserved: null }, [], ''), { onHand: null, reserved: null });
});

test('with a filter the figures are that supplier\'s stock of the line\'s record', () => {
  const stock = [{ id: 'i1', quantityInStock: 9, supplierLots: [
    { supplierId: 's1', supplierName: 'Alpha', quantity: 2.2, reserved: 0.1 },
    { supplierId: 's1', supplierName: 'Alpha', quantity: 1.1, reserved: 0.2 },
    { supplierId: null, supplierName: '', quantity: 5.7, reserved: 0 }] }];
  const line = { inventoryItemId: 'i1', onHand: 9, reserved: 0.3 };
  assert.deepEqual(shownStock(line, stock, 's1'), { onHand: 3.3, reserved: 0.3 });
  assert.deepEqual(shownStock(line, stock, '__none__'), { onHand: 5.7, reserved: 0 });
  assert.deepEqual(shownStock(line, stock, 's2'), { onHand: 0, reserved: 0 });
});

test('with a filter and no stock record both figures are unknown', () => {
  const unknown = { onHand: null, reserved: null };
  assert.deepEqual(shownStock({ inventoryItemId: 'gone', onHand: 9, reserved: 1 }, [{ id: 'i1' }], 's1'), unknown);
  assert.deepEqual(shownStock({ onHand: 9, reserved: 1 }, [{ quantityInStock: 4 }], '__none__'), unknown);
});

test('totals of the shown lines', () => {
  assert.deepEqual(openingTotals([{ quantity: 2.2, cost: 10 }, { quantity: '1.1', cost: '0.5' }]), { lines: 2, quantity: 3.3, cost: 22.55 });
  assert.deepEqual(openingTotals([]), { lines: 0, quantity: 0, cost: 0 });
});

test('a text that is no number counts 0', () => {
  for (const q of ['', 'abc', '1,5', undefined, 'Infinity']) assert.equal(onHandAfter(4.5, q), 4.5);
});
