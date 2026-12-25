// t112: a bought status on a part of a NEW order is removed AND named in the order's history.
// The steps are those of order create in server.js, on the real modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPartsServerFields, reallyDroppedCount, droppedFieldsLogText } from '../shared/orderPermissions.js';
import { cleanNewItems } from '../shared/buyingGate.js';

const run = (part) => {
    const items = [{ id: 'l1', components: [{ ...part }] }]; const out = [];
    newPartsServerFields([], items, { receiptOnly: true, out });
    cleanNewItems(items);
    return { part: items[0].components[0], text: droppedFieldsLogText(0, reallyDroppedCount(out, items)) };
};

test('a receipt status on a new order is dropped and named', () => {
    const r = run({ id: 'c1', status: 'RECEIVED' });
    assert.equal(r.part.status, undefined);
    assert.match(r.text, /on 1 new part /);
});

const ONE = /on 1 new part /;

test('ORDERED on a new order is dropped and named', () => {
    for (const status of ['ORDERED', ' ordered ']) {
        const r = run({ id: 'c1', status, source: 'PROCUREMENT' });
        assert.equal(r.part.status, undefined);
        assert.match(r.text, ONE);
    }
});

test('RESERVED not from stock is named', () => {
    const r = run({ id: 'c1', status: 'RESERVED', source: 'PROCUREMENT' });
    assert.equal(r.part.status, undefined);
    assert.match(r.text, ONE);
});

test('RESERVED from stock is kept and gives no text', () => {
    for (const status of ['RESERVED', 'reserved']) {
        const r = run({ id: 'c1', status, source: 'STOCK' });
        assert.equal(r.part.status, 'RESERVED');
        assert.equal(r.text, null);
    }
});

test('NEW, PENDING_OFFER, blank and missing status give no text', () => {
    for (const part of [{ status: 'NEW' }, { status: 'PENDING_OFFER' }, { status: '  ' }, { status: null }, {}]) {
        assert.equal(run({ id: 'c1', ...part }).text, null);
    }
});

test('a received quantity and ORDERED on one part count once', () => {
    const items = [{ id: 'l1', components: [{ id: 'c1', status: 'ORDERED', receivedQty: 3 }] }]; const out = [];
    assert.equal(newPartsServerFields([], items, { receiptOnly: true, out }), 1);
    assert.equal(out.length, 1);
    assert.equal(out[0].status, 'ORDERED');
    assert.equal(out[0].rq, 3);
    cleanNewItems(items);
    assert.match(droppedFieldsLogText(0, reallyDroppedCount(out, items)), ONE);
});

test('stored lines that are not an array count as none', () => {
    const items = [{ id: 'l1', components: [{ id: 'c1', status: 'ORDERED' }] }]; const out = [];
    assert.equal(newPartsServerFields(undefined, items, { receiptOnly: true, out }), 1);
    assert.equal(out[0].status, 'ORDERED');
});

test('with stored lines the status is not recorded', () => {
    const stored = [{ id: 'l0', components: [{ id: 'c0' }] }];
    const items = [{ id: 'l1', components: [{ id: 'c1', status: 'ORDERED' }] }]; const out = [];
    assert.equal(newPartsServerFields(stored, items, { receiptOnly: true, out }), 0);
    assert.deepEqual(out, []);
    assert.equal(items[0].components[0].status, 'ORDERED');
});

test('an unchanged status on the finished order gives no text', () => {
    const items = [{ id: 'l1', components: [{ id: 'c1', status: 'ORDERED' }] }]; const out = [];
    newPartsServerFields([], items, { receiptOnly: true, out });
    assert.equal(droppedFieldsLogText(0, reallyDroppedCount(out, items)), null);
});

test('the new-line call gives the text once per part', () => {
    const items = [{ id: 'l1', components: [{ id: 'c1', status: 'ORDERED' }, { id: 'c2', status: 'RESERVED' }] }]; const out = [];
    newPartsServerFields([], items, { out });
    cleanNewItems(items);
    assert.equal(out.length, 2);
    assert.match(droppedFieldsLogText(0, reallyDroppedCount(out, items)), /on 2 new parts /);
});
