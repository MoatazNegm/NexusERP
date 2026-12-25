import test from 'node:test';
import assert from 'node:assert';
import { takeStockForLine } from '../shared/deliveryStock.js';

const tools = {
    effectiveQty: i => i.quantity,
    reservedUnits: () => null,
    takeUnits: (r, p, n) => { r.quantityInStock -= n; },
};
const part = (id, over) => ({ inventoryItemId: id, source: 'PROCUREMENT', viaWarehouse: true, status: 'ORDERED', quantity: 2, ...over });
const full = () => part('b', { status: 'RECEIVED', receivedQty: 2 });

// sends `sent` units of an item of 4; returns the units taken from each component and the shortages
function send(components, sent, stock = {}) {
    const rows = components.map(p => ({ id: p.inventoryItemId, sku: p.inventoryItemId.toUpperCase(), quantityInStock: stock[p.inventoryItemId] ?? 10, quantityReserved: 0 }));
    const before = components.map(p => p.consumedQty || 0);
    const short = takeStockForLine({ order: {}, item: { quantity: 4, components }, rows, before: 0, sent, takenReserved: new Map() }, tools);
    return { got: components.map((p, i) => (p.consumedQty || 0) - before[i]), short };
}

for (const viaWarehouse of [true, false]) {
    test(`a partly arrived component gives only what arrived, viaWarehouse ${viaWarehouse}`, () => {
        const first = part('a', { viaWarehouse, receivedQty: 1 });
        assert.deepStrictEqual(send([first, full()], 3), { got: [1, 2], short: [] });
    });
}

test('units already consumed count against what arrived', () => {
    assert.deepStrictEqual(send([part('a', { receivedQty: 1, consumedQty: 1 }), full()], 2).got, [0, 2]);
    assert.deepStrictEqual(send([part('a', { receivedQty: 0, consumedQty: 1 }), full()], 2), { got: [0, 2], short: [] });
});

test('shortages count no more than what arrived', () => {
    const { got, short } = send([part('a', { receivedQty: 1 }), full()], 4, { a: 0, b: 1 });
    assert.deepStrictEqual(got, [0, 1]);
    assert.deepStrictEqual(short, [
        { inventoryItemId: 'a', sku: 'A', missing: 1, taken: 0 },
        { inventoryItemId: 'b', sku: 'B', missing: 1, taken: 1 },
    ]);
});

test('other components are not limited by what arrived', () => {
    assert.deepStrictEqual(send([part('a', { status: 'RESERVED', receivedQty: 1 }), full()], 3).got, [2, 1]);
    assert.deepStrictEqual(send([part('a', { source: 'STOCK', receivedQty: 1 }), full()], 3).got, [2, 1]);
    assert.deepStrictEqual(send([part('a', {}), full()], 3).got, [2, 1]);
    assert.deepStrictEqual(send([part('a', { receivedQty: null }), full()], 3).got, [2, 1]);
    assert.deepStrictEqual(send([part('a', { status: 'CANCELLED', receivedQty: 1 }), full()], 2).got, [0, 2]);
});
