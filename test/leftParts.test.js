import test from 'node:test';
import assert from 'node:assert/strict';
import { shelveLeft, returnToClosed } from '../shared/leftParts.js';
import { makeRelease } from './leftPartsRelease.js';

const part = (more) => ({ id: 'p1', description: 'bolt', quantity: 4, receivedQty: 4, status: 'RECEIVED', source: 'PROCUREMENT', allocatedFromStockOrderId: 'S1', allocatedFromStockCompId: 'a1', ...more });

test('the arrived units of a removed part without a stock row go to stock', () => {
    const p = part(), stored = { id: 'R1', status: 'OPEN', items: [{ id: 'l1', productionType: 'MANUFACTURING', components: [p] }] };
    const next = { id: 'R1', status: 'OPEN', items: [{ id: 'l1', productionType: 'MANUFACTURING', components: [] }] };
    const store = { inventory: [] }, { release } = makeRelease();
    assert.deepEqual(shelveLeft(stored, next, [p], store, release, 'removed', 'u1'), [p]);
    assert.equal(store.inventory[0].quantityInStock, 4);
    assert.equal(p.receivedQty, 4);
});

test('a part that has its stock row is left alone', () => {
    const p = part({ inventoryItemId: 'i1' }), stored = { id: 'R1', status: 'OPEN', items: [{ id: 'l1', productionType: 'MANUFACTURING', components: [p] }] };
    const store = { inventory: [{ id: 'i1', description: 'bolt', quantityInStock: 4 }] }, { release, calls } = makeRelease();
    assert.deepEqual(shelveLeft(stored, { items: [] }, [p], store, release, 'removed', 'u1'), []);
    assert.equal(calls.length, 0);
});

test('units go back to the figures of a closed part and its line', () => {
    assert.deepEqual(returnToClosed({ quantity: 6, allocatedQty: 4, originalQuantity: 10 }, { quantity: 6, allocatedQty: 4, originalQuantity: 10 }, 4, 4),
        { part: { quantity: 10, allocatedQty: 0 }, line: { quantity: 10, allocatedQty: 0 } });
});
