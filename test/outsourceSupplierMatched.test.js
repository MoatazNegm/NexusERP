import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnOutsourcing as drop } from '../shared/outsourceSupplier.js';

const copy = (v) => JSON.parse(JSON.stringify(v));
const open = (x = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'PENDING_OFFER', description: 'bolt', quantity: 1, unitCost: 100, supplierId: 's2', supplierName: 'Two', ...x });
const bought = (x = {}) => open({ status: 'ORDERED', poNumber: 'PO-1', description: 'nut', supplierId: 's1', supplierName: 'One', ...x });
const due = (x = {}) => { const p = bought(x); delete p.status; delete p.poNumber; return p; };
const order = (...lines) => ({ id: 'o', items: lines.map((components, i) => ({ id: `l${i}`, productionType: 'TRADING', components })) });
// A `match` that pairs by the field `tag`; it notes its calls.
const byTag = (calls = []) => (stored, sent) => {
  calls.push([stored, sent]);
  return new Map(sent.flatMap((t) => { const s = stored.find((e) => e.part.tag === t.part.tag); return s ? [[t, s]] : []; }));
};
// The first line of the sent order becomes OUTSOURCING; gives the count and the suppliers of its parts.
const run = (stored, sent, match, apart = false) => {
  const before = copy(stored), after = copy(sent);
  after.items[0].productionType = 'OUTSOURCING';
  const n = drop(before.items[0], after.items[0], apart ? copy(before) : before, after, match);
  assert.equal(JSON.stringify(before), JSON.stringify(stored)); // stored data is only read
  return [n, after.items[0].components.map((p) => p.supplierId ?? null)];
};

test('fault 1: one bought, one not', () => {
  for (const id of ['a', undefined]) {
    const o = order([bought({ id }), open({ id })]);
    assert.deepEqual(run(o, o), [1, ['s1', null]]);
    assert.deepEqual(run(o, o, undefined, true), [1, ['s1', null]]);
  }
});

test('fault 2: the part with an amount due is edited in the same save', () => {
  for (const id of ['a', undefined]) {
    const sent = order([due({ id, description: 'other', quantity: 2, unitCost: 110 }), open({ id })]);
    assert.deepEqual(run(order([due({ id }), open({ id })]), sent), [1, ['s1', null]]);
  }
});

test('match is called once, with all parts of both orders, before anything is removed', () => {
  const calls = [];
  const stored = order([open({ tag: 1 }), null, bought({ tag: 2 })], [due({ tag: 3, id: 7 })]);
  const sent = order(['text', open({ tag: 1, source: 'STOCK' }), open({ tag: 2, id: undefined })], [due({ tag: 3 })]);
  const before = copy(stored), after = copy(sent);
  after.items[0].productionType = 'OUTSOURCING';
  drop(before.items[0], after.items[0], before, after, (s, t) => { calls.push(copy([s, t])); assert.equal(s[0].part, before.items[0].components[0]); assert.equal(t[0].part, after.items[0].components[1]); return new Map(); });
  assert.equal(calls.length, 1);
  const fields = (list) => list.map((e) => [e.part.tag, e.key, e.here, e.at, e.keep]);
  assert.deepEqual(fields(calls[0][0]), [[1, 'a', true, 0, false], [2, 'a', true, 2, true], [3, '7', false, 0, true]]);
  assert.deepEqual(fields(calls[0][1]).map((f) => f.slice(0, 4)), [[1, 'a', true, 1], [2, '', true, 2], [3, 'a', false, 0]]);
  assert.equal(calls[0][1][1].part.supplierId, 's2');
});

test('the stored part on the changed line decides, not what is sent', () => {
  const stored = order([bought({ tag: 1 }), open({ tag: 2 })]);
  const sent = order([open({ tag: 1 }), bought({ tag: 2 })]);
  assert.deepEqual(run(stored, sent, byTag()), [1, ['s2', null]]);
});

test('a stored part on another line: an amount due keeps, otherwise the sent part itself decides', () => {
  const stored = order([open({ tag: 0 })], [due({ tag: 1 }), bought({ tag: 2, unitCost: 0 }), open({ tag: 3 })]);
  const sent = order([open({ tag: 1 }), open({ tag: 2 }), bought({ tag: 3 }), bought({ tag: 2 })], []);
  assert.deepEqual(run(stored, sent, byTag()), [1, ['s2', null, 's1', 's1']]);
});

test('a sent part that stands for none', () => {
  const none = () => new Map();
  const sent = order([bought(), open()]);
  assert.deepEqual(run(order([open()]), sent, none), [2, [null, null]]);
  assert.deepEqual(run(order([open(), due()]), sent, none), [1, ['s1', null]]);
  assert.deepEqual(run(order([open({ id: 'b' })], [open()]), sent, none), [1, ['s1', null]]);
});

test('one object listed twice keeps when one listing keeps', () => {
  const p = open();
  const before = order([bought(), open()]);
  const line = { id: 'l0', productionType: 'OUTSOURCING', components: [p, p] };
  assert.equal(drop(before.items[0], line, before, { items: [line] }), 0);
  assert.equal(p.supplierId, 's2');
});
