import test from 'node:test';
import assert from 'node:assert/strict';
import { keepReleasedNumber as keep } from '../shared/releasedNumber.js';

test('finite numeric released numbers, including zero, are kept exactly', () => {
  const stored = { releasedPoNumber: 0, status: 'OPEN' };
  const sent = { releasedPoNumber: '  ', poNumber: 'PO-2', status: 'NEW' };
  assert.equal(keep(stored, sent), true);
  assert.equal(sent.releasedPoNumber, 0);
  assert.equal(sent.poNumber, 'PO-2');
  assert.equal(sent.status, 'NEW');
});

test('blank or non-finite stored values do not add a field', () => {
  for (const value of ['', ' \t ', Infinity, NaN, false, 4n]) {
    const sent = { id: 'part' };
    assert.equal(keep({ releasedPoNumber: value }, sent), false);
    assert.deepEqual(sent, { id: 'part' });
  }
});

test('non-plain inputs return false without throwing or mutation', () => {
  const sent = { id: 'part' };
  for (const stored of [null, undefined, 'stored', [], new Date()]) {
    assert.equal(keep(stored, sent), false);
  }
  for (const invalidSent of [null, undefined, 'sent', []]) {
    assert.equal(keep({ releasedPoNumber: 'PO-1' }, invalidSent), false);
  }
  assert.deepEqual(sent, { id: 'part' });
});

test('the sent value is preserved whenever it names anything', () => {
  for (const value of [0, false, {}, Infinity]) {
    const sent = { releasedPoNumber: value };
    assert.equal(keep({ releasedPoNumber: 'PO-1' }, sent), false);
    assert.equal(sent.releasedPoNumber, value);
  }
});
