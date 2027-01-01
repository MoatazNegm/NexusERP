// Which parts the roll-back dialog lists (shared/partsToSettle.js), with the app's own money rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partsToSettle } from '../shared/partsToSettle.js';

const line = (id, components) => ({ id, productionType: 'OUTSOURCING', quantity: 2, components });
const part = (id, extra = {}) => ({ id, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', quantity: 2, unitCost: 50, taxPercent: 14, ...extra });
const order = (items, status = 'WAITING_SUPPLIERS') => ({ id: 'o1', internalOrderNumber: 'INT-1', customerName: 'Customer One', status, items });
const RUNNING = { status: 'RUNNING_OUTSOURCING_CONTRACT' };
const ids = (list) => list.map(({ item, part: p }) => item.id + p.id);

test('a running part and a part without a status are listed when money is owed', () => {
  const o = order([line('l0', [part('a', RUNNING), part('b', { status: null }), part('c', { status: '' }), part('d')])]);
  assert.deepEqual(ids(partsToSettle(o, [o], ['ORDERED'])), ['l0a', 'l0b', 'l0c', 'l0d']);
});

test('a part with money owed whose status is asked for too is listed once', () => {
  const o = order([line('l0', [part('a', RUNNING), part('b', { status: 'ORDERED', poNumber: 'PO-1' })])]);
  const got = partsToSettle(o, [o], ['RUNNING_OUTSOURCING_CONTRACT', 'ORDERED']);
  assert.deepEqual(ids(got), ['l0a', 'l0b']);
  assert.equal(got[0].part, o.items[0].components[0]);
  assert.equal(got[0].item, o.items[0]);
});

test('delivered parts first, then owed ones, then the rest; the order of the parts is kept inside each group', () => {
  const o = order([
    line('l0', [part('plain', { status: 'AWARDED', unitCost: 0 }), part('owed', RUNNING), part('came', { ...RUNNING, receivedQty: 2 })]),
    line('l1', [part('came2', { receivedQty: 1 }), part('owed2', { status: '' }), part('plain2', { status: 'ORDERED', poNumber: 'PO-2', receivedQty: 1 })]),
  ]);
  assert.deepEqual(ids(partsToSettle(o, [o], ['ORDERED', 'AWARDED'])), ['l0came', 'l1came2', 'l0owed', 'l1owed2', 'l0plain', 'l1plain2']);
});

test('a rejected order lists only by status', () => {
  const o = order([line('l0', [part('a', { ...RUNNING, receivedQty: 1 }), part('b', { status: 'ORDERED', poNumber: 'PO-1' })])], 'REJECTED');
  assert.deepEqual(ids(partsToSettle(o, [o], ['ORDERED'])), ['l0b']);
});

test('a part that owes nothing is not listed', () => {
  const o = order([line('l0', [part('a', { status: 'NEW' }), part('b', { ...RUNNING, unitCost: 0 }), part('c', { ...RUNNING, supplierId: undefined, supplierName: undefined })])]);
  assert.deepEqual(partsToSettle(o, [o], ['ORDERED']), []);
});

test('empty entries and missing lists are skipped and nothing is changed', () => {
  const o = order([null, 5, 'x', [], line('l0', [null, 7, 'y', [], part('a', { status: 'ORDERED', poNumber: 'PO-1' })]), { id: 'l1' }]), before = JSON.stringify(o);
  assert.deepEqual(ids(partsToSettle(o, [o], ['ORDERED'])), ['l0a']);
  assert.equal(JSON.stringify(o), before);
  for (const items of [undefined, null, 'nope', [], [line('l0', 'nope')]]) assert.deepEqual(partsToSettle(order(items), [], ['ORDERED']), []);
});
