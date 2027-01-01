// t224: shared/oldLineIds.js, the tests of the slice
import test from 'node:test';
import assert from 'node:assert/strict';
import { giveOldLineIds, withOldLineIds, oldLineId } from '../shared/oldLineIds.js';
import { issueInvoice, valueRefusal } from '../shared/orderInvoices.js';
import { lineState } from '../shared/invoiceParts.js';

const ctx = { today: '2027-01-04', now: '2027-01-04T09:00:00.000Z', user: 'u', rate: 1, status: 'LOGGED', single: false, locked: false, random: () => 0.5, isTaken: () => false };
const line = (description, extra = {}) => ({ description, quantity: 10, pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', ...extra });
const order = (items, extra = {}) => ({ id: 'o1', currency: 'L.E.', logs: [], items, ...extra });
const invoice = (...ids) => ({ id: 'inv_1', number: 'INV-1', amount: 1, note: 'kept', parts: ids.map(lineId => ({ lineId, qty: 2, extra: 'x' })) });
const pair = (lines, storedLines) => {
    assert.ok([...lines, ...storedLines].every(l => l.id === undefined || l.id === ''), 'pair gets lines without an id only');
    return lines.map(l => storedLines.find(s => s.description === l.description));
};
const clone = (x) => structuredClone(x);
const ids = (o) => o.items.map(l => l?.id);
const names = (o) => o.invoices.flatMap(i => i.parts.map(p => p.lineId));
const save = (stored, sent) => { giveOldLineIds(stored, sent, pair); return sent; };

test('the id follows from the order id and the stored place', () => {
    const stored = order([line('a'), line('b', { id: '' }), line('c', { id: null }), line('d', { id: 'own' })]);
    assert.equal(oldLineId(stored, stored.items[0]), 'item_o1_line1');
    assert.equal(oldLineId(stored, stored.items[2]), 'item_o1_line3');
    assert.deepEqual(ids(withOldLineIds(stored)), ['item_o1_line1', 'item_o1_line2', 'item_o1_line3', 'own']);
    assert.deepEqual(ids(save(stored, clone(stored))), ids(withOldLineIds(stored)));
});

test('a held place id sends the line behind the list', () => {
    const stored = order([line('a'), line('b'), line('c', { id: 'item_o1_line1' }), line('d', { id: 'item_o1_line5' })], { invoices: [invoice('#1', '#2')] });
    const expected = ['item_o1_line6', 'item_o1_line2', 'item_o1_line1', 'item_o1_line5'];
    assert.deepEqual(ids(withOldLineIds(stored)), expected);
    const saved = save(stored, clone(stored));
    assert.deepEqual(ids(saved), expected);
    assert.deepEqual(names(saved), ['item_o1_line6', 'item_o1_line2']);
});

test('0 counts as no id, and its parts follow', () => {
    const stored = order([line('a', { id: 0 }), line('b', { id: 0 })], { invoices: [invoice(0, '#2')] });
    for (const o of [withOldLineIds(stored), save(stored, clone(stored))]) {
        assert.deepEqual(ids(o), ['item_o1_line1', 'item_o1_line2']);
        assert.deepEqual(names(o), ['item_o1_line1', 'item_o1_line2']);
    }
});

test('lines taken off, added and moved keep their ids and parts', () => {
    const stored = order([line('a'), line('b'), line('c')], { invoices: [invoice('#1', '#2', '#3')] });
    const saved = save(stored, order([line('new'), line('c'), line('a')], { invoices: clone(stored.invoices) }));
    assert.deepEqual(ids(saved), [undefined, 'item_o1_line3', 'item_o1_line1']);
    assert.deepEqual(names(saved), ['item_o1_line1', 'item_o1_line2', 'item_o1_line3']);
    assert.deepEqual(saved.invoices[0], { ...invoice('item_o1_line1', 'item_o1_line2', 'item_o1_line3') });
    assert.equal(saved.invoices.length, 1);
});

test('an older screen gets the same id again', () => {
    const first = withOldLineIds(order([line('a'), line('b')], { invoices: [invoice('#1', '#2')] }));
    const saved = save(first, order([line('b'), line('a')], { invoices: [invoice('#1', '#2')] }));
    assert.deepEqual(ids(saved), ['item_o1_line2', 'item_o1_line1']);
    assert.deepEqual(names(saved), ['item_o1_line1', 'item_o1_line2']);
});

test('never an id another line holds, none for new lines or lines with an own id', () => {
    const stored = order([line('a', { id: 'item_o1_line1' }), line('b', { id: 'own' })]);
    const saved = save(stored, order([line('a', { id: 'item_o1_line1' }), line('a'), line('b'), line('new')]));
    assert.deepEqual(ids(saved), ['item_o1_line1', undefined, undefined, undefined]);
    const twice = save(order([line('a')]), order([line('a'), line('a')]));
    assert.deepEqual(ids(twice), ['item_o1_line1', undefined]);
});

test('a line sent with its rule id still moves the parts', () => {
    const stored = order([line('a')], { invoices: [invoice('#1')] });
    const saved = save(stored, order([line('a', { id: 'item_o1_line1' })], { invoices: clone(stored.invoices) }));
    assert.deepEqual(names(saved), ['item_o1_line1']);
});

test('the stored order is never written, also when the order shares it', () => {
    const stored = order([line('a'), line('b', { id: 0 })], { invoices: [invoice('#1', '0')] });
    const before = clone(stored);
    for (const sent of [{ ...stored }, { ...stored, items: [...stored.items] }]) {
        save(stored, sent);
        assert.deepEqual(stored, before);
        assert.deepEqual(ids(sent), ['item_o1_line1', 'item_o1_line2']);
        const was = withOldLineIds(stored);
        assert.deepEqual(ids(was), ids(sent));
        assert.deepEqual(names(was), names(sent));
    }
    const copy = withOldLineIds(stored);
    copy.items[0].description = 'z';
    copy.invoices[0].parts[0].qty = 9;
    assert.deepEqual(stored, before);
});

test('an id held twice keeps its place name', () => {
    const stored = order([line('a', { id: 'x' }), line('b', { id: 'x' }), line('c')], { invoices: [invoice('x', '#2', '#3')] });
    for (const o of [withOldLineIds(stored), save(stored, clone(stored))]) assert.deepEqual(names(o), ['x', '#2', 'item_o1_line3']);
});

test('odd data is no error', () => {
    for (const odd of [undefined, null, 5, 'x', {}, { items: 'x' }, { items: [null, 3, 'a', []], invoices: 'x' }, { items: [line('a')], invoices: [null, 4, { parts: 'x' }, { parts: [null, 2] }] }]) {
        assert.doesNotThrow(() => { withOldLineIds(odd); giveOldLineIds(odd, clone(odd), () => undefined); oldLineId(odd, null); });
    }
    const stored = order([null, line('a')], { invoices: [null, { id: 'i' }, invoice('#2')] });
    const saved = save(stored, clone(stored));
    assert.deepEqual(ids(saved), [undefined, 'item_o1_line2']);
    assert.deepEqual(saved.invoices.slice(0, 2), [null, { id: 'i' }]);
});

test('after the first save an invoiced line is still found', () => {
    const stored = order([line('a'), line('b')]);
    assert.equal(issueInvoice(stored, { lines: [{ lineId: '#2', qty: 4 }] }, ctx).ok, true);
    const saved = save(stored, { ...stored, items: stored.items.map(l => ({ ...l })) });
    assert.equal(valueRefusal(withOldLineIds(stored), saved, {}), null);
    assert.equal(issueInvoice(saved, { lines: [{ lineId: 'item_o1_line2', qty: 7 }] }, ctx).ok, false);
    const less = save(stored, { ...stored, items: [{ ...stored.items[0] }, { ...stored.items[1], quantity: 3 }] });
    assert.equal(valueRefusal(withOldLineIds(stored), less, {}).status, 400);
    const gone = save(stored, { ...stored, items: [{ ...stored.items[0] }] });
    assert.equal(valueRefusal(withOldLineIds(stored), gone, {}).status, 400);
});

// items [a (no id), c (holds the place id of a)]: the first save sends a behind the list
const behind = () => order([line('a'), line('c', { id: 'item_o1_line1' })], { invoices: [invoice('#1')] });

test('a stale place name never moves to another line', () => {
    const first = save(behind(), behind());
    assert.deepEqual(ids(first), ['item_o1_line3', 'item_o1_line1']);
    assert.deepEqual(names(first), ['item_o1_line3']);
    const before = clone(first);
    for (const items of [[line('a'), line('c', { id: 'item_o1_line1' })], [line('c'), line('a')], clone(first.items)]) {
        const sent = save(first, order(items, { invoices: [invoice('#1')] }));
        assert.deepEqual(names(sent), ['item_o1_line3']);
        assert.deepEqual(sent.invoices, first.invoices);
    }
    assert.deepEqual(first, before);
});

test('a stale place name that the store cannot tell stays as it is', () => {
    const first = save(behind(), behind());
    const other = (extra) => ({ ...invoice('#1'), ...extra });
    const otherUnits = { ...invoice('#1'), parts: [{ lineId: '#1', qty: 3 }] };
    for (const sentInvoice of [other({ id: 'inv_9' }), other({ number: 'INV-9' }), otherUnits, { parts: invoice('#1').parts }]) {
        assert.deepEqual(names(save(first, order(clone(first.items), { invoices: [clone(sentInvoice)] }))), ['#1']);
    }
    assert.deepEqual(names(save({ ...first, invoices: undefined }, order(clone(first.items), { invoices: [invoice('#1')] }))), ['#1']);
    // two stored parts fit and neither stands at the place of the sent one
    const two = save(order([line('a'), line('b')]), order([line('a'), line('b')], { invoices: [invoice('#1', '#2')] }));
    const alone = { ...invoice(), parts: [null, null, { lineId: '#1', qty: 2, extra: 'x' }] };
    assert.deepEqual(save(two, order(clone(two.items), { invoices: [alone] })).invoices[0].parts[2].lineId, '#1');
});

test('the stored part gives the name, also when lines moved after the first save', () => {
    const first = save(order([line('a'), line('b')]), order([line('a'), line('b')], { invoices: [invoice('#1', '#2')] }));
    const moved = { ...first, items: [first.items[1], first.items[0]] };
    assert.deepEqual(names(save(moved, order(clone(moved.items), { invoices: [invoice('#1', '#2')] }))), ['item_o1_line1', 'item_o1_line2']);
    const units = (a, b) => ({ id: 'inv_2', number: 'INV-2', parts: [{ lineId: a, qty: 3 }, { lineId: b, qty: 5 }] });
    const stored = { ...moved, invoices: [units('item_o1_line1', 'item_o1_line2')] };
    const swapped = { ...units('#2', '#1'), parts: [{ lineId: '#2', qty: 5 }, { lineId: '#1', qty: 3 }] };
    // the older screen lists the parts the other way round: the units still tell them apart
    assert.deepEqual(names(save(stored, order(clone(moved.items), { invoices: [swapped] }))), ['item_o1_line2', 'item_o1_line1']);
});

test('a part named by id keeps its stored part, the place name gets the other one', () => {
    const first = save(behind(), order(behind().items, { invoices: [invoice('#1', 'item_o1_line1')] }));
    const sent = save(first, order(clone(first.items), { invoices: [invoice('item_o1_line1', '#1')] }));
    assert.deepEqual(names(sent), ['item_o1_line1', 'item_o1_line3']);
});

test('after an older screen saved again, the invoiced line still counts as invoiced', () => {
    const legacy = order([line('a'), line('c', { id: 'item_o1_line1' })]);
    assert.equal(issueInvoice(legacy, { lines: [{ lineId: '#1', qty: 10 }] }, ctx).ok, true);
    const first = save(legacy, clone(legacy));
    const again = save(first, clone(legacy));
    assert.deepEqual(ids(again), ['item_o1_line3', 'item_o1_line1']);
    assert.deepEqual(lineState(again, again.invoices).map(l => l.invoiced), [10, 0]);
    assert.equal(valueRefusal(withOldLineIds(first), again, {}), null);
    assert.equal(issueInvoice(again, { lines: [{ lineId: 'item_o1_line3', qty: 1 }] }, ctx).ok, false);
});

test('the ids 0 and "0" both count as none, no part loses its line', () => {
    const stored = order([line('a', { id: 0 }), line('b', { id: '0' })], { invoices: [invoice('0', '#2')] });
    assert.deepEqual(lineState(stored, stored.invoices).map(l => l.invoiced), [2, 2]);
    for (const o of [withOldLineIds(stored), save(stored, clone(stored))]) {
        assert.deepEqual(ids(o), ['item_o1_line1', 'item_o1_line2']);
        assert.deepEqual(names(o), ['item_o1_line1', 'item_o1_line2']);
        assert.deepEqual(lineState(o, o.invoices).map(l => l.invoiced), [2, 2]);
    }
    const alone = order([line('a', { id: '0' })], { invoices: [invoice('0')] });
    assert.deepEqual(names(withOldLineIds(alone)), ['item_o1_line1']);
    assert.equal(oldLineId(alone, alone.items[0]), 'item_o1_line1');
});

test('an older screen with the old name 0 gets the new name too', () => {
    for (const zero of [0, '0']) {
        const old = () => order([line('a', { id: zero }), line('b')], { invoices: [invoice('0')] });
        const first = save(old(), old());
        const again = save(first, old());
        assert.deepEqual(ids(again), ['item_o1_line1', 'item_o1_line2']);
        assert.deepEqual(names(again), ['item_o1_line1']);
        assert.equal(valueRefusal(first, again, {}), null);
    }
});

test('odd invoices on either side of a stale name are no error', () => {
    const odd = [null, 4, 'x', [], {}, { id: {}, parts: 'x' }, { id: 'inv_1', number: 'INV-1', parts: [null, 2, []] }];
    const stored = order([line('a', { id: 'item_o1_line1' })], { invoices: odd });
    const sent = save(stored, order([line('a')], { invoices: [...clone(odd), invoice('#1')] }));
    assert.deepEqual(sent.invoices.at(-1), invoice('#1'));
    assert.deepEqual(sent.invoices.slice(0, -1), odd);
});
