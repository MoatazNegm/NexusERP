import test from 'node:test';
import assert from 'node:assert/strict';
import { switchLine } from '../shared/switchLine.js';

const GONE = 'Switching to Outsourcing will remove the automatically generated mirror component. Continue?';
const REFUSED = 'Switching to Outsourcing is expected to be refused, because a part of this line is already ordered or money is owed on it. Try anyway?';
const free = { id: 'a', source: 'PROCUREMENT', quantity: 1, unitCost: 5, status: 'NEW' };
const held = { id: 'a', source: 'PROCUREMENT', supplierId: 's', quantity: 2, unitCost: 57, status: 'ORDERED', poNumber: 'PO-1' };
const press = async (part, type, { yes = true, send = async () => 'changed order', show = () => {} } = {}) => {
  const line = { id: 'l1', productionType: 'TRADING', components: [part] }, order = { id: 'o1', status: 'WAITING_SUPPLIERS', items: [line] }, seen = [];
  await switchLine(order, line, type, [order], {
    ask: (t) => { seen.push(['ask', t]); return yes; }, send: (...a) => { seen.push(['send', ...a]); return send(); },
    show: (o) => { seen.push(['show', o]); show(); }, tell: (t) => seen.push(['tell', t])
  });
  return seen;
};
const SENT = ['send', 'o1', 'l1', 'OUTSOURCING'];

test('a yes sends the change and shows the order, a no does nothing, no question sends at once', async () => {
  assert.deepEqual(await press(free, 'OUTSOURCING'), [['ask', GONE], SENT, ['show', 'changed order']]);
  assert.deepEqual(await press(free, 'OUTSOURCING', { yes: false }), [['ask', GONE]]);
  assert.deepEqual(await press(held, 'OUTSOURCING', { yes: false }), [['ask', REFUSED]]);
  assert.deepEqual(await press(free, 'TRADING'), [['send', 'o1', 'l1', 'TRADING'], ['show', 'changed order']]);
});

test('a refusal is told once and nothing is shown', async () => {
  assert.deepEqual(await press(held, 'OUTSOURCING', { send: async () => { throw new Error('Refused: PO-1'); } }), [['ask', REFUSED], SENT, ['tell', 'Refused: PO-1']]);
  assert.deepEqual(await press(free, 'OUTSOURCING', { send: () => { throw new Error('at once'); } }), [['ask', GONE], SENT, ['tell', 'at once']]);
  for (const e of [new Error(''), {}, null, undefined])
    assert.deepEqual(await press(free, 'OUTSOURCING', { send: async () => { throw e; } }), [['ask', GONE], SENT, ['tell', 'The type of this line could not be changed.']]);
});

test('an error of the screen is not told as a refusal', async () => {
  await assert.rejects(press(free, 'OUTSOURCING', { show: () => { throw new Error('screen'); } }), /screen/);
});
