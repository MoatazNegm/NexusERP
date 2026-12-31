// t197: parts in transit stored without an id (shared/partIds.js). The whole app is covered by scripts/fb12480.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GIVEN_IDS_F, givePartIds, leavingParts, standIns, withPartIds } from '../shared/partIds.js';

const part = (more) => ({ description: 'bolt', quantity: 4, unitCost: 100, taxPercent: 14, supplierId: 's1', poNumber: 'N1', source: 'PROCUREMENT', receivedQty: 4, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'a', ...more });
const order = (...parts) => ({ id: 'A', items: [{ id: 'A1', components: parts }] });
const left = (olds, news) => leavingParts(order(...olds), order(...news), []).map(c => c.description).sort();

test('of two equal parts one leaves when one is sent, two when none is sent, none when both are sent', () => {
    assert.equal(left([part(), part()], [part()]).length, 1);
    assert.equal(left([part(), part()], []).length, 2);
    assert.deepEqual(left([part(), part()], [part(), part()]), []);
});

test('a part that is renamed, has a new id, another PO number or another quantity stays', () => {
    for (const more of [{ id: 'new' }, { notes: 'x' }, { quantity: 3 }, { description: 'bolt M8' }, { poNumber: 'N2' }, { poNumber: undefined }]) assert.deepEqual(left([part()], [part(more)]), []);
});

test('the least alike of two leaves; a renamed part does not take the place of the one sent as it was', () => {
    assert.deepEqual(left([part({ description: 'nut' }), part()], [part()]), ['nut']);
    assert.deepEqual(left([part({ description: 'nut' }), part()], [part(), part({ description: 'nut M8' })]), []);
});

test('a part of another stock part or without a link does not stand for it', () => {
    for (const more of [{ allocatedFromStockCompId: 'b' }, { allocatedFromStockOrderId: 'S2' }, { allocatedFromStockOrderId: undefined }]) assert.equal(left([part()], [part(more)]).length, 1);
    assert.deepEqual(left([part({ id: 'e1' }), part({ description: 'nut' })], [part({ id: 'e1' })]), ['nut']);
});

test('parts that leave have different ids, the same ones when asked again; the stored order is not changed', () => {
    const stored = order(part(), part()), next = order();
    const ids = leavingParts(stored, next, []).map(c => c.id);
    assert.equal(new Set(ids).size, 2);
    assert.deepEqual(leavingParts(stored, next, []).map(c => c.id), ids);
    assert.equal(stored.items[0].components[0].id, undefined);
});

test('ids given at the start of an action stand on the record and at the same places of the copy', () => {
    const record = order(part({ id: 'e1' }), part(), null, part({ allocatedFromStockOrderId: undefined }), part({ id: '' }));
    record.keptSupplierPos = [part({ id: null })];
    const stored = structuredClone(record);
    givePartIds(record, [], stored);
    const ids = (o) => o.items[0].components.map(c => c && c.id).concat(o.keptSupplierPos.map(c => c.id));
    assert.deepEqual(ids(record), ids(stored));
    assert.equal(ids(record)[0], 'e1');
    assert.equal(ids(record)[3], undefined); // not in transit
    assert.deepEqual(record[GIVEN_IDS_F], [ids(record)[1], ids(record)[4], ids(record)[5]]);
    assert.deepEqual(stored[GIVEN_IDS_F], record[GIVEN_IDS_F]);
    givePartIds(record, [], stored);
    assert.equal(record[GIVEN_IDS_F].length, 3);
});

test('a part with a given id is still found when an older copy without that id is sent', () => {
    const stored = order(part()); givePartIds(stored, []);
    const next = order(part());
    assert.deepEqual(leavingParts(stored, next, []), []);
    assert.equal(next.items[0].components[0].id, stored.items[0].components[0].id);
});

test('asking about a change works on copies, and passes everything through when there is nothing to name', () => {
    const stored = order(part()), sent = [{ id: 'A1', components: [part({ description: 'renamed' })] }], orders = [stored];
    const view = withPartIds(stored, sent, orders);
    assert.equal(view.order.items[0].components[0].id, view.nextItems[0].components[0].id);
    assert.equal(view.orders[0], view.order);
    assert.equal(stored.items[0].components[0].id, undefined);
    assert.equal(sent[0].components[0].id, undefined);
    const named = order(part({ id: 'e1' }));
    assert.equal(withPartIds(named, [], [named]).order, named);
    for (const nothing of [undefined, null]) assert.equal(withPartIds(nothing, [], []).order, nothing);
    assert.equal(standIns({ id: 'A', items: null }, null, []).size, 0);
});
