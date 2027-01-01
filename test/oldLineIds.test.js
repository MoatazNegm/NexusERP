// t224: shared/oldLineIds.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { oldLineId, giveOldLineIds, withOldLineIds } from '../shared/oldLineIds.js';
import { valueRefusal } from '../shared/orderInvoices.js';

// by description, else by place among the lines left
const pair = (lines, stored) => { const left = [...stored]; return lines.map((l) => { const i = left.findIndex((s) => s.description === l.description); return left.splice(i < 0 ? 0 : i, 1)[0]; }); };
const line = (description, more = {}) => ({ description, quantity: 10, pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', ...more });
const inv = (...parts) => ({ id: 'inv1', number: 'N-1', amount: 1140, parts: parts.map(([lineId, qty]) => ({ lineId, qty, pricePerUnit: 100, taxPercent: 14, net: qty * 100, vat: qty * 14 })) });
const order = (items, more = {}) => ({ id: 'o1', status: 'WAITING_SUPPLIERS', currency: 'L.E.', logs: [], items, ...more });
const saved = (stored, change = (o) => o) => { const o = change(structuredClone(stored)); giveOldLineIds(stored, o, pair); return o; };
const ids = (o) => o.items.map((l) => l && l.id), names = (o) => o.invoices.map((i) => i.parts.map((p) => p.lineId));

test('the id follows from the order and the place; every save of the same stored order gives the same', () => {
    const s = order([line('a'), line('b', { id: 'x' }), line('c', { id: '' }), line('d', { id: null })]), b = structuredClone(s);
    for (let i = 0; i < 3; i++) assert.deepEqual(ids(saved(s)), ['item_o1_line1', 'x', 'item_o1_line3', 'item_o1_line4']);
    assert.deepEqual(ids(withOldLineIds(s)), ids(saved(s))); assert.equal(oldLineId(s, s.items[2]), 'item_o1_line3'); assert.deepEqual(s, b, 'the stored order is not touched');
});
test('the invoiced parts take the id over in the same save, all else of the invoice stays; the stored list is not written', () => {
    const s = order([line('a'), line('b')], { invoices: [inv(['#1', 4], ['#2', 1]), { id: 'old', number: 'N-0' }] }), list = s.invoices, b = structuredClone(s), o = { ...s, items: structuredClone(s.items) };
    giveOldLineIds(s, o, pair); assert.deepEqual(names({ invoices: [o.invoices[0]] }), [['item_o1_line1', 'item_o1_line2']]); assert.equal(s.invoices, list); assert.deepEqual(s, b);
    assert.deepEqual({ ...o.invoices[0], parts: 0 }, { ...b.invoices[0], parts: 0 }); assert.deepEqual(o.invoices[1], b.invoices[1]); assert.equal(o.invoices[0].parts[0].qty, 4);
    assert.equal(valueRefusal(withOldLineIds(s), o, {}), null); assert.match(valueRefusal(withOldLineIds(s), { ...o, items: [o.items[1]] }, {}).error, /a would have 0 units/);
});
test('also when the caller changed the lines of the stored order itself', () => {
    const s = order([line('a')], { invoices: [inv(['#1', 4])] }), o = { ...s }; giveOldLineIds(s, o, pair); // the same line objects
    assert.deepEqual(names(withOldLineIds(s)), [['item_o1_line1']]); assert.equal(valueRefusal(withOldLineIds(s), o, {}), null);
});
test('a line taken off: the others keep their own id', () => {
    const s = order([line('a', { id: 'x' }), line('b'), line('c')], { invoices: [inv(['#3', 7])] });
    let o = saved(s, (t) => ({ ...t, items: t.items.slice(1) })); assert.deepEqual([ids(o), names(o)], [['item_o1_line2', 'item_o1_line3'], [['item_o1_line3']]]);
    o = saved(s, (t) => ({ ...t, items: [t.items[2]] })); assert.deepEqual(ids(o), ['item_o1_line3']);
});
test('an older screen sends the line without its id again: the same id; a line that is new gets none here', () => {
    const first = saved(order([line('a'), line('b')], { invoices: [inv(['#1', 4])] }));
    const late = saved(first, (o) => ({ ...o, items: [line('a', { quantity: 9 }), line('b')] })); assert.deepEqual([ids(late), names(late)], [ids(first), names(first)]);
    const more = saved(first, (o) => ({ ...o, items: [...o.items, line('new')] })); assert.deepEqual(ids(more), ['item_o1_line1', 'item_o1_line2', undefined]);
    const own = saved(order([line('a', { id: 'x' })]), (o) => ({ ...o, items: [line('a')] })); assert.deepEqual(ids(own), [undefined], 'a line that always had its own id');
});
test('the place names of lines that have an id of their own stay (an id held twice)', () => {
    const s = order([line('a', { id: 'x' }), line('b', { id: 'x' })], { invoices: [inv(['#2', 1])] }); assert.deepEqual(names(saved(s)), [['#2']]); assert.deepEqual(names(withOldLineIds(s)), [['#2']]);
});
test('the id 0 counts as none', () => { const o = saved(order([line('a', { id: 0 })], { invoices: [inv(['0', 1])] })); assert.deepEqual([ids(o), names(o)], [['item_o1_line1'], [['item_o1_line1']]]); });
test('the id of a place is on another line already: the next free place, one id per line, the invoice stays with its line', () => {
    const s = order([line('b', { id: 'item_o1_line2' }), line('y'), line('z')], { invoices: [inv(['#2', 7])] }), o = saved(s);
    assert.deepEqual([ids(o), names(o)], [['item_o1_line2', 'item_o1_line4', 'item_o1_line3'], [['item_o1_line4']]]); assert.deepEqual([ids(withOldLineIds(s)), names(withOldLineIds(s)), oldLineId(s, s.items[1])], [ids(o), names(o), 'item_o1_line4']);
    assert.deepEqual(ids(saved(o, (t) => ({ ...t, items: [line('b'), line('y'), line('z')] }))), ids(o), 'an older screen');
    const twice = order([line('b', { id: 'item_o1_line3' }), line('x', { id: 'x' }), line('x', { id: 'x' })], { invoices: [inv(['#3', 1])] }); assert.deepEqual(names(saved(twice)), [['#3']], 'a place name of a line held twice');
});
test('odd data is no error', () => {
    for (const s of [null, undefined, {}, { id: 'o1', items: 'x' }, order([null, 'x', 5, [], line('a')], { invoices: [null, 'x', { parts: 'x' }, { parts: [null, 3] }] })]) { assert.doesNotThrow(() => withOldLineIds(s)); assert.doesNotThrow(() => giveOldLineIds(s, order([line('a')]), pair)); }
    assert.doesNotThrow(() => giveOldLineIds(order([line('a')]), null, pair));
});
