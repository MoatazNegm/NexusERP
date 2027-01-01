import test from 'node:test';
import assert from 'node:assert/strict';
import { switchQuestion } from '../shared/switchQuestion.js';

const KEEPS = 'Switching to Outsourcing keeps the parts of this line, because money is still owed on them. Continue?';
const REMOVES = 'Switching to Outsourcing will remove the automatically generated mirror component. Continue?';
const REFUSED = (name) => `Switching to ${name} is expected to be refused, because a part of this line is already ordered or money is owed on it. Try anyway?`;
const MADE = 'Switching to Manufacturing will remove the automatically generated mirror component. Continue?';
const owed = (more = {}) => ({ id: 'a', source: 'PROCUREMENT', supplierId: 's', quantity: 2, unitCost: 57, ...more });
const free = { id: 'b', source: 'PROCUREMENT', quantity: 1, unitCost: 5, status: 'NEW' };

// Asks for the one line of an order and checks that nothing handed in was changed.
const ask = (components, type, { productionType = 'TRADING', ...more } = {}) => {
  const line = { id: 'l1', productionType, ...(components === undefined ? {} : { components }) };
  const order = { id: 'o1', status: 'WAITING_SUPPLIERS', items: [line], ...more };
  const all = [order], before = structuredClone(all);
  const text = switchQuestion(order, line, type, all);
  assert.deepEqual(all, before);
  return text;
};

test('a line that keeps its parts', () => {
  assert.equal(ask([owed()], 'OUTSOURCING'), KEEPS);
  assert.equal(ask([owed()], 'MANUFACTURING'), REFUSED('Manufacturing'));
});

test('a line that does not keep them', () => {
  for (const part of [owed({ status: 'NEW' }), owed({ unitCost: 0 })]) {
    assert.equal(ask([part], 'OUTSOURCING'), REMOVES);
    assert.equal(ask([part], 'MANUFACTURING'), MADE);
  }
});

test('a line whose switch will be refused', () => {
  for (const part of [owed({ status: 'ORDERED', poNumber: 'PO-1' }), owed({ status: 'ORDERED', poNumber: 'PO-1', unitCost: 0 })]) {
    assert.equal(ask([part], 'OUTSOURCING'), REFUSED('Outsourcing'));
    assert.equal(ask([free, part], 'MANUFACTURING'), REFUSED('Manufacturing'));
  }
});

test('several parts, money owed on one only; a null among them', () => {
  assert.equal(ask([free, owed()], 'OUTSOURCING'), KEEPS);
  assert.equal(ask([null, owed()], 'OUTSOURCING'), KEEPS);
  assert.equal(ask([null, free], 'OUTSOURCING'), REMOVES);
  assert.equal(ask([null], 'OUTSOURCING'), REMOVES);
  assert.equal(ask([null, owed()], 'MANUFACTURING'), REFUSED('Manufacturing'));
});

test('an older line without a stored type is asked as a TRADING line', () => {
  for (const older of [{}, { productionType: undefined }, { productionType: null }, { productionType: '' }]) {
    const say = (components, type, more = {}) => {
      const line = { id: 'l1', ...older, ...(components === undefined ? {} : { components }) };
      const order = { id: 'o1', status: 'WAITING_SUPPLIERS', items: [line], ...more };
      const all = [order], before = structuredClone(all);
      const text = switchQuestion(order, line, type, all);
      assert.deepEqual(all, before);
      return text;
    };
    assert.equal(say([owed()], 'OUTSOURCING'), KEEPS);
    assert.equal(say([free, owed()], 'OUTSOURCING'), KEEPS);
    assert.equal(say([free], 'OUTSOURCING'), REMOVES);
    assert.equal(say([owed({ status: 'ORDERED', poNumber: 'PO-1' })], 'OUTSOURCING'), REFUSED('Outsourcing'));
    assert.equal(say([owed()], 'MANUFACTURING'), REFUSED('Manufacturing'));
    assert.equal(say([free], 'MANUFACTURING'), MADE);
    for (const type of ['OUTSOURCING', 'MANUFACTURING']) {
      for (const parts of [[], undefined, null]) assert.equal(say(parts, type), null);
      assert.equal(say([owed()], type, { blanketOrder: true }), null);
    }
    assert.equal(say([owed()], 'TRADING'), null);
  }
});

test('nothing is asked', () => {
  for (const type of ['OUTSOURCING', 'MANUFACTURING']) {
    for (const parts of [[], undefined, null]) assert.equal(ask(parts, type), null);
    assert.equal(ask([owed()], type, { blanketOrder: true }), null);
    for (const productionType of ['MANUFACTURING', 'OUTSOURCING', 'trading', ' ']) assert.equal(ask([owed()], type, { productionType }), null);
  }
  for (const type of ['TRADING', undefined, 'OTHER']) assert.equal(ask([owed()], type), null);
});
