// t158: shared/orderLines.js, with the real shared/storedHistory.js.   node --test test/orderLines.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropNonLines } from '../shared/orderLines.js';
import { openAll } from '../shared/storedHistory.js';

const AT = '2026-01-05T08:00:00.000Z';
const order = (over = {}) => ({ id: 'o1', internalOrderNumber: 'N-1', status: 'LOGGED', logs: [], items: [null, { id: 'l1' }], ...over });
const note = (i, v, at = AT) => ({ timestamp: at, message: `Entry ${i} of the order lines was no line and was removed: ${v}`, status: 'LOGGED', user: 'System' });

test('every plain value and empty entry is removed and noted in order; objects and lists stay the same ones', () => {
  const a = { id: 'a' }, list = ['x'];
  const o = order({ items: [null, 0, a, '', false, list, true, 'two', -1.5] }), logs = o.logs;
  assert.equal(dropNonLines({ orders: [o] }, AT), true);
  assert.equal(o.items.length, 2); assert.equal(o.items[0], a); assert.equal(o.items[1], list); assert.equal(o.logs, logs);
  assert.deepEqual(o.logs, [note(1, 'null'), note(2, '0'), note(4, '""'), note(5, 'false'), note(7, 'true'), note(8, '"two"'), note(9, '-1.5')]);
  assert.equal(a.orderNumber, 'N-1-3'); assert.equal(list.orderNumber, undefined);
});

test('line numbers: only missing ones, from the stored place, only with an order number', () => {
  const o = order({ items: [null, { orderNumber: 'keep' }, { orderNumber: '' }, { orderNumber: null }, { orderNumber: 0 }, {}] });
  dropNonLines({ orders: [o] }, AT);
  assert.deepEqual(o.items.map((l) => l.orderNumber), ['keep', 'N-1-3', 'N-1-4', 'N-1-5', 'N-1-6']);
  const d = order({ internalOrderNumber: '', items: [null, {}] });
  dropNonLines({ orders: [d] }, AT); assert.deepEqual(d.items, [{}]);
});

test('nothing to remove and odd data: left alone, false', () => {
  const clean = { id: 'c', internalOrderNumber: 'N-2', items: [{}, []] }, items = clean.items;
  const odd = [null, 5, 'order', [], { id: 'x' }, { items: 'no list', logs: 'old' }, { items: { 0: null } }, clean], before = JSON.stringify(odd);
  assert.equal(dropNonLines({ orders: odd }, AT), false);
  assert.equal(JSON.stringify(odd), before); assert.equal(clean.items, items);
  for (const data of [null, undefined, 3, 'x', [], {}, { orders: null }, { orders: {} }]) assert.equal(dropNonLines(data, AT), false);
});

test('a history stored as something else keeps its value in the file; a second run finds nothing', () => {
  for (const [logs, first] of [['old text', ['old text']], [{ a: 1 }, [{ a: 1 }]], [null, []], [undefined, []]]) {
    const db = openAll({ orders: [order({ logs })] });
    assert.equal(dropNonLines(db, AT), true);
    const stored = JSON.parse(JSON.stringify(db));
    assert.deepEqual(stored.orders[0].logs, [...first, note(1, 'null')]);
    assert.equal(dropNonLines(openAll(stored), AT), false);
  }
});
