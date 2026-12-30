import test from 'node:test';
import assert from 'node:assert/strict';
import { matchParts } from '../shared/matchParts.js';

const nut = { id: 'a', description: 'nut', quantity: 1, unitCost: 100 };
const entry = (part, at, more = {}) => ({ part, at, key: part.id ?? '', here: true, ...more });
const storedList = (...parts) => parts.map((p, at) => entry(p, at, { keep: false }));
const sentList = (...parts) => parts.map((p, at) => entry(p, at));
// For each sent entry the index of its stored entry, or null.
const run = (stored, sent) => {
  const map = matchParts(stored, sent);
  assert.ok(map instanceof Map);
  for (const key of map.keys()) assert.ok(sent.includes(key));
  return sent.map((t) => (map.has(t) ? stored.indexOf(map.get(t)) : null));
};

test('the same parts in another order', () => {
  const bolt = { ...nut, description: 'bolt' };
  assert.deepEqual(run(storedList(nut, bolt), sentList(bolt, nut)), [1, 0]);
});

test('only equal keys; what is left over stands for nothing', () => {
  assert.deepEqual(run(storedList(nut), sentList({ ...nut, id: 'b' }, nut, nut)), [null, 0, null]);
  assert.deepEqual(run([], sentList(nut)), [null]);
  assert.deepEqual(run(storedList(nut), []), []);
});

test('closest over all pairs, not one stored part after another', () => {
  const x = { ...nut, description: 'x', quantity: 5 };
  // stored 0 is one field away from sent 0, but stored 1 is equal to it
  assert.deepEqual(run(storedList({ ...x, quantity: 6 }, x), sentList(x, nut)), [1, 0]);
});

test('an order number outweighs everything else', () => {
  const s = storedList({ ...nut, poNumber: 'PO-1', status: 'ORDERED' }, { ...nut, status: 'NEW', description: 'new text' });
  assert.deepEqual(run(s, sentList({ ...nut, poNumber: ' PO-1 ', status: 'NEW', description: 'new text', quantity: 9 }, nut)), [0, 1]);
  assert.deepEqual(run(storedList({ ...nut, poNumber: ' ' }, { ...nut, status: 'NEW' }), sentList({ ...nut, poNumber: ' ', status: 'NEW' })), [1]);
});

test('an equal status outweighs changed fields', () => {
  const due = { ...nut }; // no status
  const edited = { ...nut, description: 'other', quantity: 3, unitCost: 110 };
  const copy = { ...nut, status: 'PENDING_OFFER' };
  assert.deepEqual(run(storedList(due), sentList(copy, edited)), [null, 0]);
  const asked = { ...nut, status: 'RFP_SENT', description: 'x' };
  assert.deepEqual(run(storedList(due, asked), sentList({ ...asked, status: ' rfp_sent ' }, edited)), [1, 0]);
  assert.deepEqual(run(storedList({ ...nut, status: null }, copy), sentList({ ...edited, status: ' ' })), [0]);
});

test('missing and null are the same; lists are compared by content; own fields only', () => {
  const s = storedList({ ...nut, tags: ['p', 'q'] }, { ...nut, tags: ['q'], note: 1 });
  assert.deepEqual(run(s, sentList({ ...nut, tags: ['q'], note: '1' }, { ...nut, tags: ['p', 'q'], note: null })), [1, 0]);
  assert.deepEqual(run(storedList({ ...nut, constructor: 1 }, nut), sentList(nut)), [1]);
});

test('ties: same side first, then keep false, then the same place, then the earlier one', () => {
  const s = (more) => entry(nut, 0, { keep: false, ...more });
  assert.deepEqual(run([s({ here: false }), s({ keep: true })], [entry(nut, 0)]), [1]);
  assert.deepEqual(run([s({ keep: true }), s({ at: 1 })], [entry(nut, 0)]), [1]);
  assert.deepEqual(run([s({ at: 1 }), s({ at: 0 })], [entry(nut, 0)]), [1]);
  assert.deepEqual(run([s({ at: 1 }), s({ at: 2 })], [entry(nut, 5), entry(nut, 6)]), [0, 1]);
});

test('nothing is changed', () => {
  const s = storedList(nut, { ...nut, status: 'NEW' });
  const t = sentList({ ...nut, status: 'NEW' }, nut);
  const before = JSON.stringify([s, t]);
  run(s, t);
  assert.equal(JSON.stringify([s, t]), before);
});
