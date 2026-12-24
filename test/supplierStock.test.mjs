import assert from 'node:assert/strict';
import {
  lotsOf, receiveLot, takeLots, returnLots, syncLots, lotQuantity, supplierRef, supplierRefusal,
} from '../shared/supplierStock.js';

let count = 0;
function scenario(name, run) {
  run();
  count += 1;
  console.log(`ok - ${name}`);
}
const A = { id: 'a', name: 'Alpha' };
const B = { id: 'b', name: 'Beta' };
const lot = (s, quantity, reserved = 0) => ({
  supplierId: s ? s.id : null, supplierName: s ? s.name : '', quantity, reserved,
});
const part = (s, quantity) => ({
  supplierId: s ? s.id : null, supplierName: s ? s.name : '', quantity,
});
const rec = (stock, extra = {}) => ({ quantityInStock: stock, ...extra });

scenario('normal receive and take', () => {
  const item = rec(0);
  receiveLot(item, A, 5);
  assert.deepEqual(item.supplierLots, [lot(A, 5)]);
  assert.deepEqual(takeLots(item, 2), [part(A, 2)]);
  assert.equal(item.quantityInStock, 3);
  receiveLot(item, A, 0);
  receiveLot(item, A, -1);
  assert.deepEqual(takeLots(item, 0), []);
  assert.deepEqual(takeLots(item), []);
  assert.equal(item.quantityInStock, 3);
  assert.deepEqual(takeLots(item, 10), [part(A, 3)]);
  assert.deepEqual(item.supplierLots, []);
  assert.deepEqual(takeLots(item, 1), []);
});

scenario('two suppliers of one part, reserved units leave first, result in lot order', () => {
  const item = rec(10, { quantityReserved: 3, supplierLots: [lot(A, 6), lot(B, 4, 3)] });
  assert.deepEqual(takeLots(item, 5), [part(A, 2), part(B, 3)]);
  assert.equal(item.quantityInStock, 5);
  assert.deepEqual(item.supplierLots, [lot(A, 4, 3), lot(B, 1)]);
  assert.equal(lotQuantity(item, 'b'), 1);
  assert.equal(lotQuantity(item, null), 0);
});

scenario('take and return, last taken first', () => {
  const item = rec(0);
  receiveLot(item, A, 3);
  receiveLot(item, B, 2);
  const taken = takeLots(item, 4);
  assert.equal(returnLots(item, taken, 2), 2);
  assert.deepEqual(taken, [part(A, 2)]);
  assert.equal(lotQuantity(item, 'b'), 2);
  assert.equal(returnLots(item, taken, 99), 2);
  assert.deepEqual(taken, []);
  assert.equal(item.quantityInStock, 5);
  assert.equal(returnLots(item, taken), 0);
  const before = structuredClone(item);
  assert.equal(returnLots(item, null), 0);
  assert.equal(returnLots(item, 'x', 1), 0);
  assert.deepEqual(item, before);
});

scenario('refusals change nothing', () => {
  const item = rec(5, { supplierLots: [lot(A, 2), lot(B, 3)] });
  const before = structuredClone(item);
  for (const id of ['a', 'zz', null]) {
    assert.throws(() => takeLots(item, 3, id), (e) => e.message.length > 0 && /[\u0600-\u06ff]/.test(e.errorAr));
  }
  assert.deepEqual(item, before);
  assert.deepEqual(takeLots(item, 3, 'b'), [part(B, 3)]);
  const list = [{ id: 7, name: 'Seven' }];
  assert.deepEqual(supplierRef(list, '7'), { id: 7, name: 'Seven' });
  assert.equal(supplierRef(list, ''), null);
  assert.equal(supplierRef(undefined, 7), null);
  assert.equal(supplierRefusal(list, 7), null);
  const missing = supplierRefusal(list, '');
  const unknown = supplierRefusal(list, 8);
  assert.notEqual(missing.error, unknown.error);
  assert.notEqual(missing.errorAr, unknown.errorAr);
});

scenario('old stock without lots', () => {
  const item = { quantity: 4, quantityReserved: 1 };
  assert.deepEqual(lotsOf(item), [lot(null, 4, 1)]);
  syncLots(item);
  syncLots(null);
  assert.deepEqual(item, { quantity: 4, quantityReserved: 1 });
  receiveLot(item, A, 2);
  assert.deepEqual(item, {
    quantityInStock: 6, quantityReserved: 1, supplierLots: [lot(null, 4, 1), lot(A, 2)],
  });
  assert.deepEqual(lotsOf({}), []);
  assert.equal(lotQuantity({ quantityInStock: 2 }, null), 2);
});

scenario('a stock figure below zero', () => {
  for (const [qty, after, lots] of [[4, 1, [lot(A, 1)]], [8, 5, [lot(A, 5)]], [3, 0, []], [2, -1, []]]) {
    const item = rec(-3);
    receiveLot(item, A, qty);
    assert.equal(item.quantityInStock, after);
    assert.deepEqual(item.supplierLots, lots);
  }
  const back = rec(-3);
  const taken = [part(A, 5)];
  assert.equal(returnLots(back, taken), 5);
  assert.equal(back.quantityInStock, 2);
  assert.deepEqual(back.supplierLots, [lot(A, 2)]);
  assert.deepEqual(taken, []);

  const item = rec(-3, { supplierLots: [] });
  assert.deepEqual(lotsOf(item), []);
  syncLots(item);
  assert.deepEqual(takeLots(item, 2), []);
  assert.throws(() => takeLots(item, 1, 'a'));
  assert.throws(() => takeLots(item, 1, null));
  assert.equal(item.quantityInStock, -3);
});

scenario('sync after a direct change', () => {
  const item = rec(5, { quantityReserved: 2, supplierLots: [lot(A, 2, 2), lot(B, 3)] });
  item.quantityInStock = 8;
  syncLots(item);
  assert.deepEqual(item.supplierLots, [lot(A, 2, 2), lot(B, 3), lot(null, 3)]);
  item.quantityInStock = 4;
  item.quantityReserved = 9;
  syncLots(item);
  assert.deepEqual(item.supplierLots, [lot(B, 1, 1), lot(null, 3, 3)]);
});

scenario('decimal quantities come out exactly', () => {
  const item = rec(0);
  receiveLot(item, A, 2.2);
  receiveLot(item, A, 1.1);
  assert.equal(item.quantityInStock, 3.3);
  assert.deepEqual(takeLots(item, 3.3, 'a'), [part(A, 3.3)]);
  assert.equal(item.quantityInStock, 0);
  receiveLot(item, A, 0.1);
  receiveLot(item, B, 0.7);
  assert.equal(item.quantityInStock, 0.8);
  const taken = takeLots(item, 0.1 + 0.7);
  assert.deepEqual(taken, [part(A, 0.1), part(B, 0.7)]);
  assert.equal(returnLots(item, taken), 0.8);
  item.quantityReserved = 0.1 + 0.2;
  syncLots(item);
  assert.equal(item.supplierLots.reduce((s, l) => s + l.reserved, 0), 0.3);
  const sum = rec(0.1 + 0.7, { supplierLots: [lot(A, 0.8)] });
  takeLots(sum, 0.8, 'a');
  assert.equal(sum.quantityInStock, 0);
});

console.log(`${count} scenarios passed`);
