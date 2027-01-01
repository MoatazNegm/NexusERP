import test from 'node:test';
import assert from 'node:assert/strict';
import { keepReleasedNumber as keep } from '../shared/releasedNumber.js';
import { poFieldsKeepStored } from '../shared/orderPermissions.js';

const part = (more = {}) => ({ id: 'a', status: 'NEW', quantity: 2, unitCost: 50, ...more });

test('a part sent without the released number gets it back', () => {
  const sent = part();
  assert.equal(keep(part({ releasedPoNumber: 'PO-1' }), sent), true);
  assert.deepEqual(sent, part({ releasedPoNumber: 'PO-1' }));
});

test('null and blank text name no number', () => {
  for (const blank of [null, '', '  ']) {
    const sent = part({ releasedPoNumber: blank });
    assert.equal(keep(part({ releasedPoNumber: 'PO-1' }), sent), true);
    assert.equal(sent.releasedPoNumber, 'PO-1');
  }
});

test('a number that is sent stays', () => {
  const sent = part({ releasedPoNumber: 'PO-9' });
  assert.equal(keep(part({ releasedPoNumber: 'PO-1' }), sent), false);
  assert.equal(sent.releasedPoNumber, 'PO-9');
});

test('without a stored number nothing is added', () => {
  for (const stored of [null, part(), part({ releasedPoNumber: '' })]) {
    const sent = part();
    assert.equal(keep(stored, sent), false);
    assert.deepEqual(sent, part());
  }
});

test('an old copy saved late keeps the number, and a new part beside it gets none', () => {
  const stored = [{ id: 'l1', components: [part({ releasedPoNumber: 'PO-1' })] }];
  const late = [{ id: 'l1', components: [part({ poNumber: 'PO-1' }), part({ id: 'b' })] }];
  poFieldsKeepStored(stored, late);
  assert.deepEqual(late, [{ id: 'l1', components: [part({ releasedPoNumber: 'PO-1' }), part({ id: 'b' })] }]);
});
