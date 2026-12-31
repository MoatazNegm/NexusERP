// t157: the coder's own tests of shared/outsourceOwed.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { planNoNewOutsourcingDebt } from '../shared/outsourceOwed.js';

const t = (more = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'ORDERED', supplierId: 'o1', unitCost: 50, quantity: 2, ...more });
const loose = (more) => { const part = t(more); delete part.id; return part; };
const order = (...components) => ({ id: 'c', items: [{ id: 'r', productionType: 'OUTSOURCING', components }] });
// Runs the three steps of the caller; marks the components that gave up their supplier, in the order in which they stand.
const gone = (stored, sent, pass = () => {}) => {
  const settle = planNoNewOutsourcingDebt(stored, sent);
  pass(sent);
  settle();
  return sent.items[0].components.map((p) => (p.isOutsourcingRequest === true ? 1 : 0)).join('');
};

test('between equals: a copy put in front stands before the sent part', () => {
  assert.equal(gone(order(t()), order(t()), (c) => { c.items[0].components.unshift(t()); }), '01');
});

test('between equals: a copy put behind stands after the sent part', () => {
  assert.equal(gone(order(t()), order(t()), (c) => { c.items[0].components.push(t()); }), '01');
});

test('between equals: sent components turned round are taken as they stand after the pass', () => {
  assert.equal(gone(order(t()), order(t(), t()), (c) => { c.items[0].components.reverse(); }), '01');
});

test('as many differences: a stored part with an supplierOwed due goes before one with nothing due', () => {
  // The first stored part has nothing due. Both stored components are as far from each sent part.
  const stored = () => order(loose({ status: 'CANCELLED' }), loose());
  const sent = () => order(loose({ status: 'RESERVED' }), loose({ status: 'RESERVED', description: 'y' }));
  assert.equal(gone(stored(), sent()), '01', 'on the same line');
  const moved = sent();
  moved.items[0].id = 'other';
  assert.equal(gone(stored(), moved), '01', 'both not on the same line');
});

test('the source is one of the points', () => {
  // The part with nothing due differs only in the source, the one that owes only in the description.
  assert.equal(gone(order(loose({ description: 'd' }), loose({ source: 'MANUFACTURING' })), order(loose())), '0');
});

test('a negative supplierOwed is not due: stored part', () => {
  assert.equal(gone(order(t({ unitCost: -5 })), order(t())), '1');
});

test('a negative supplierOwed is not due: sent part', () => {
  assert.equal(gone(undefined, order(t({ unitCost: -5 }))), '0');
  // the stored part that owes pairs with the sent part that owes, not with the closer one below zero
  assert.equal(gone(order(loose()), order(loose({ unitCost: -5 }), loose({ description: 'x', status: 'RESERVED' }))), '00');
});
