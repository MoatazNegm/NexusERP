// t158: a line without a number gets one that no other line of the order has (shared/lineNumbers.js, also used by shared/orderLines.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { numberLines } from '../shared/lineNumbers.js';
import { dropNonLines } from '../shared/orderLines.js';

const numbers = (order) => order.items.map((l) => l.orderNumber);
const of = (list, internalOrderNumber = 'K-7') => ({ internalOrderNumber, items: list.map((n) => (n === null ? { description: 'new' } : { orderNumber: n })) });
const run = (list, code) => { const o = of(list, code); const given = numberLines(o); return [given, numbers(o)]; };

test('a new order is numbered by place', () => {
  assert.deepEqual(run([null, null, null]), [true, ['K-7-1', 'K-7-2', 'K-7-3']]);
});

test('first, middle or last line removed, then one added: no number twice', () => {
  assert.deepEqual(run(['K-7-2', 'K-7-3', null]), [true, ['K-7-2', 'K-7-3', 'K-7-4']]);
  assert.deepEqual(run(['K-7-1', 'K-7-3', null]), [true, ['K-7-1', 'K-7-3', 'K-7-4']]);
  assert.deepEqual(run(['K-7-1', 'K-7-2', null]), [true, ['K-7-1', 'K-7-2', 'K-7-3']]);
});

test('two lines added at once, and a new line before the others', () => {
  assert.deepEqual(run(['K-7-2', 'K-7-3', null, null]), [true, ['K-7-2', 'K-7-3', 'K-7-4', 'K-7-5']]);
  assert.deepEqual(run([null, 'K-7-1', 'K-7-2']), [true, ['K-7-3', 'K-7-1', 'K-7-2']]);
  assert.deepEqual(run([null, null, 'K-7-2']), [true, ['K-7-1', 'K-7-3', 'K-7-2']]);
});

test('numbers are compared as text without spaces; numbers count; objects do not fail', () => {
  assert.deepEqual(run([null, ' K-1 ', { a: 1 }, 5, null], 'K'), [true, ['K-2', ' K-1 ', { a: 1 }, 5, 'K-5']]);
});

test('the place counts entries that are no line; only objects get a number', () => {
  const o = { internalOrderNumber: 'K', items: [null, 3, [], {}, 'x'] };
  assert.equal(numberLines(o), true);
  assert.equal(o.items[3].orderNumber, 'K-4');
  assert.equal(o.items[2].orderNumber, undefined);
  assert.equal(o.items[0], null);
});

test('lines that have a number keep it, also when two share one; a second run gives nothing', () => {
  const o = of(['K-7-1', 'K-7-1', 'X9', null]);
  assert.equal(numberLines(o), true);
  assert.deepEqual(numbers(o), ['K-7-1', 'K-7-1', 'X9', 'K-7-4']);
  assert.equal(numberLines(o), false);
});

test('an order without a number, or with lines that are no list, is not changed', () => {
  const a = { items: [{}] };
  assert.equal(numberLines(a), false);
  assert.deepEqual(a, { items: [{}] });
  for (const o of [{ internalOrderNumber: 'K', items: 'x' }, { internalOrderNumber: 'K' }, null, []]) assert.equal(numberLines(o), false);
});

test('an odd entry taken out before lines without a number: numbers come from the stored places', () => {
  const db = { orders: [{ internalOrderNumber: 'K-3', items: [null, {}, 5, { orderNumber: 'K-3-2' }, {}] }, { internalOrderNumber: 'K-4', items: [{}] }] };
  assert.equal(dropNonLines(db, 'T'), true);
  assert.deepEqual(numbers(db.orders[0]), ['K-3-3', 'K-3-2', 'K-3-5']);
  assert.equal(db.orders[0].logs.length, 2);
  assert.equal(db.orders[1].items[0].orderNumber, undefined);
  assert.equal(dropNonLines(db, 'T'), false);
});
