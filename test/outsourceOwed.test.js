import test from 'node:test';
import assert from 'node:assert/strict';
import { planNoNewOutsourcingDebt } from '../shared/outsourceOwed.js';

const part = (more = {}) => ({ id: 'a', description: 'thing', source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's1', supplierName: 'Alpha', unitCost: 50, quantity: 2, taxPercent: 14, ...more });
const orderOf = (productionType, ...components) => ({ id: 'o', items: [{ id: 'L', productionType, components }] });
const settle = (stored, sent, pass = () => {}) => { const done = planNoNewOutsourcingDebt(stored, sent); pass(sent); return done(); };
const holders = (order) => order.items[0].components.map((c) => c.supplierId);

test('a new part of an outsourcing line gives up its supplier', () => {
  for (const stored of [null, orderOf('OUTSOURCING'), orderOf('MANUFACTURING', part({ status: 'NEW' }))]) {
    const sent = orderOf('OUTSOURCING', part({ status: 'NEW' }));
    assert.deepEqual(settle(stored, sent, (o) => { o.items[0].components[0].status = 'RUNNING_OUTSOURCING_CONTRACT'; }), [{ at: 0, components: 1 }]);
    assert.deepEqual(holders(sent), [undefined]);
  }
});

test('an older debt stays; a part or copy beside it starts none', () => {
  for (const beside of [part({ id: 'b' }), part()]) {
    const sent = orderOf('OUTSOURCING', part(), beside);
    settle(orderOf('OUTSOURCING', part()), sent);
    assert.deepEqual(holders(sent), ['s1', undefined]);
  }
});

test('other lines and parts with a stock link are left alone', () => {
  for (const sent of [orderOf('MANUFACTURING', part()), orderOf('OUTSOURCING', part({ allocatedFromStockOrderId: 'so' }))]) {
    assert.deepEqual(settle(null, sent), []);
    assert.deepEqual(holders(sent), ['s1']);
  }
});

test('parts without an id: the closest one keeps the debt', () => {
  const owed = part({ id: undefined, description: 'p' }), fresh = part({ id: undefined, description: 'q', status: 'NEW' });
  const sent = orderOf('OUTSOURCING', structuredClone(fresh), structuredClone(owed));
  settle(orderOf('OUTSOURCING', owed, fresh), sent, (o) => { o.items[0].components[0].status = 'ORDERED'; });
  assert.deepEqual(holders(sent), [undefined, 's1']);
});
