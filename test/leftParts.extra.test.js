import test from 'node:test';
import assert from 'node:assert/strict';
import { shelveLeft, returnToClosed } from '../shared/leftParts.js';
import { makeRelease } from './leftPartsRelease.js';

const part = (more) => ({ id: 'p1', description: 'bolt', quantity: 4, receivedQty: 4, status: 'RECEIVED', source: 'PROCUREMENT', ...more });

test('identity picks the right line, duplicates count once, and stored stays unchanged', () => {
    const leftPart = part({ id: 'same' });
    const rightPart = part({ id: 'same' });
    const stored = { id: 'R1', status: 'OPEN', items: [
        { id: 'l1', productionType: 'TRADING', hubReceivedQty: 4, components: [rightPart] },
        { id: 'l2', productionType: 'TRADING', hubReceivedQty: 4, components: [leftPart] },
    ] };
    const next = { id: 'R1', status: 'OPEN', items: [
        { id: 'l1', productionType: 'TRADING', hubReceivedQty: 4, components: [rightPart] },
        { id: 'l2', productionType: 'TRADING', hubReceivedQty: 4, components: [] },
    ] };
    const store = { inventory: [] }, { release, calls } = makeRelease();
    const result = shelveLeft(stored, next, [leftPart, leftPart, { ...leftPart }], store, release, 'r', 'u');
    assert.deepEqual(result, [leftPart]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].part.id, 'same');
    assert.equal(leftPart.receivedQty, 4);
    assert.equal(stored.items[1].hubReceivedQty, 4);
    assert.equal(next.items[0].hubReceivedQty, 4);
    assert.equal(next.items[1].hubReceivedQty, 0);
    assert.equal(store.inventory[0].quantityInStock, 4);
});

test('same copy is reused in left order and next is never lowered below zero', () => {
    const a = part({ id: 'a', quantity: 2, receivedQty: 2 });
    const b = part({ id: 'b', quantity: 3, receivedQty: 3 });
    const stored = { id: 'R1', status: 'OPEN', items: [{ id: 'l1', productionType: 'TRADING', hubReceivedQty: 5, components: [a, b] }] };
    const next = { id: 'R1', status: 'OPEN', items: [{ id: 'l1', productionType: 'TRADING', hubReceivedQty: 1, components: [] }] };
    const store = { inventory: [{ id: 'old', description: 'bolt', quantityInStock: 1, quantityReserved: 0 }] };
    const { release, calls } = makeRelease();
    const result = shelveLeft(stored, next, [b, a], store, release, 'r', 'u');
    assert.deepEqual(result, [b, a]);
    assert.equal(calls[0].record, calls[1].record);
    assert.notEqual(calls[0].record, stored);
    assert.equal(next.items[0].hubReceivedQty, 0);
    assert.equal(stored.items[0].hubReceivedQty, 5);
});

test('rejected record and parts with a live stock row release nothing', () => {
    const p = part();
    const stored = { id: 'R1', status: 'REJECTED', items: [{ id: 'l1', components: [p] }] };
    const { release, calls } = makeRelease();
    assert.deepEqual(shelveLeft(stored, stored, [p], { inventory: [] }, release, 'r', 'u'), []);
    assert.equal(calls.length, 0);

    const q = part({ inventoryItemId: 'gone' });
    const open = { id: 'R2', status: 'OPEN', items: [{ id: 'l2', components: [q] }] };
    const store = { inventory: [] };
    assert.deepEqual(shelveLeft(open, { items: [] }, [q], store, release, 'r', 'u'), [q]);
    assert.equal(store.inventory.length, 1);
});

test('odd entries never throw', () => {
    const p = part();
    const stored = { status: 'OPEN', items: [null, 'x', { id: 'l1', components: [p] }] };
    const { release } = makeRelease();
    assert.deepEqual(shelveLeft(stored, null, [null, 'x', p], {}, release, 'r', 'u'), [p]);
    assert.deepEqual(shelveLeft(null, null, null, null, release, 'r', 'u'), []);
    assert.deepEqual(returnToClosed(null, 'text', 1, 2), { part: { quantity: 2, allocatedQty: 0 }, line: null });
});

test('returnToClosed handles texts, decimals, caps and null line', () => {
    assert.deepEqual(returnToClosed({ quantity: '6', allocatedQty: '4', originalQuantity: null }, { quantity: 6, allocatedQty: 4 }, '4', '3'),
        { part: { quantity: 9, allocatedQty: 0 }, line: { quantity: 9, allocatedQty: 0 } });
    assert.deepEqual(returnToClosed({ quantity: 0.1, allocatedQty: 0.3, originalQuantity: '' }, null, 0.1, 0.2),
        { part: { quantity: 0.3, allocatedQty: 0.2 }, line: null });
    assert.deepEqual(returnToClosed({ quantity: 6, allocatedQty: 6, originalQuantity: 10 }, { quantity: 5, allocatedQty: 9, originalQuantity: 7 }, 4, 5),
        { part: { quantity: 8, allocatedQty: 2 }, line: { quantity: 2, allocatedQty: 5 } });
    const input = { quantity: 3, allocatedQty: 1, originalQuantity: 4 };
    returnToClosed(input, input, 2, 2);
    assert.deepEqual(input, { quantity: 3, allocatedQty: 1, originalQuantity: 4 });
});
