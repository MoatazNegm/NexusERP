import test from 'node:test';
import assert from 'node:assert/strict';
import { bayHeld } from '../shared/bayHeld.js';

const bay = (quantity, receivedQty, more = {}) => ({ kind: 'bay', quantity, receivedQty, status: 'RECEIVED', hasRow: false, ...more });
const row = (quantity, receivedQty, more = {}) => ({ kind: 'row', quantity, receivedQty, status: 'RESERVED', hasRow: true, ...more });

test('units at the bay are held by the piece that received them', () => {
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 5, complete: null }, [bay(3, 3), row(2, 2)]), { receipts: [3, 0], held: [3, 0], settled: true });
});

test('receipts the bay no longer counts are not held', () => {
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 0, complete: null }, [bay(3, 0, { releasedQty: 3, status: 'AWARDED' }), bay(2, 2)]),
        { receipts: [0, 2], held: [0, 0], settled: false });
});

test('a set line with bay count 0 and right receipts keeps them', () => {
    const parts = [bay(4, 0, { releasedQty: 4, status: 'AWARDED', hasRow: true }), bay(4, 4, { hasRow: true })];
    assert.deepEqual(bayHeld({ quantity: 4, bayQty: 0, complete: 4, settled: true }, parts), { receipts: [0, 4], held: [0, 4], settled: true });
    assert.deepEqual(bayHeld({ quantity: 4, bayQty: 0, complete: 4 }, parts), { receipts: [0, 4], held: [0, 0], settled: false });
});

const shelf = (quantity, more = {}) => ({ kind: 'shelf', quantity, receivedQty: 0, status: 'RESERVED', hasRow: false, ...more });

test('figures: bad values count as 0 and status ignores case', () => {
    const parts = [
        { kind: 'bay', quantity: '2', receivedQty: 'x', status: 'received' },
        { kind: 'bay', quantity: -3, receivedQty: Infinity, status: 'Reserved' },
        { kind: 'bay', quantity: 4, receivedQty: 1.23456, status: 7 },
        { kind: 'none', quantity: 4, receivedQty: 4, status: 'RECEIVED' },
    ];
    assert.deepEqual(bayHeld({ quantity: 10, bayQty: 10, settled: true }, parts), { receipts: [2, 0, 1.235, 0], held: [2, 0, 1.235, 0], settled: true });
});

test('receipt: quantity only when nothing was released', () => {
    const parts = [bay(3, 0, { releasedQty: 1 }), bay(2, 0)];
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 5, settled: true }, parts).receipts, [0, 2]);
});

test('a. settled line changes nothing, set or not', () => {
    const parts = [bay(3, 3), row(2, 2)];
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 0, complete: 0, settled: true }, parts), { receipts: [3, 0], held: [3, 0], settled: true });
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 0, settled: 1 }, parts), { receipts: [3, 0], held: [3, 0], settled: true });
});

test('b. set line: other cases change nothing', () => {
    const parts = [bay(3, 3, { hasRow: true })];
    assert.deepEqual(bayHeld({ quantity: 3, bayQty: 3, complete: 3 }, parts), { receipts: [3], held: [3], settled: true });
    assert.deepEqual(bayHeld({ quantity: 3, bayQty: 0, complete: 0 }, parts), { receipts: [3], held: [3], settled: true });
    assert.deepEqual(bayHeld({ quantity: 3, bayQty: 0, complete: 2 }, [bay(3, 0, { releasedQty: 3, status: 'AWARDED', hasRow: true })]), { receipts: [0], held: [0], settled: true });
});

test('b. set line with bay count 0 clears only pieces that have a row', () => {
    const parts = [bay(2, 2, { hasRow: true }), bay(2, 2)];
    assert.deepEqual(bayHeld({ quantity: 4, bayQty: 0, complete: 2 }, parts), { receipts: [2, 2], held: [0, 2], settled: false });
});

test('c. missing units come off the held units in list order', () => {
    const parts = [bay(2, 2), bay(3, 3)];
    assert.deepEqual(bayHeld({ quantity: 5, bayQty: 1 }, parts), { receipts: [2, 3], held: [0, 1], settled: false });
    assert.deepEqual(bayHeld({ quantity: 4, bayQty: 5 }, parts), { receipts: [2, 3], held: [2, 3], settled: true });
});

test('c. shelf units count only while a row or bay piece is still waiting', () => {
    const waiting = [bay(3, 3), row(2, 1, { releasedQty: 0 }), shelf(2)];
    assert.deepEqual(bayHeld({ quantity: 6, bayQty: 2 }, waiting), { receipts: [3, 0, 0], held: [3, 0, 0], settled: true });
    const done = [bay(3, 3), row(2, 2), shelf(2)];
    assert.deepEqual(bayHeld({ quantity: 6, bayQty: 2 }, done), { receipts: [3, 0, 0], held: [0, 0, 0], settled: false });
});

test('c. missing of 0.0005 or less keeps settled', () => {
    assert.equal(bayHeld({ quantity: 3, bayQty: 2.9996 }, [bay(3, 3)]).settled, true);
    assert.equal(bayHeld({ quantity: 3, bayQty: 2.998 }, [bay(3, 3)]).settled, false);
});

test('3. bay pieces with a status but no receipt take the unexplained units', () => {
    const parts = [bay(3, 0, { status: 'MANUFACTURED' }), bay(4, 0, { status: 'in_stock' }), bay(5, 0, { status: 'MANUFACTURED', releasedQty: 1 }), row(1, 1)];
    assert.deepEqual(bayHeld({ quantity: 12, bayQty: 6 }, parts), { receipts: [0, 0, 0, 0], held: [3, 2, 0, 0], settled: true });
    assert.deepEqual(bayHeld({ quantity: 12, bayQty: 1 }, parts).held, [0, 0, 0, 0]);
});

test('every number is rounded to 3 decimals', () => {
    assert.deepEqual(bayHeld({ quantity: 1, bayQty: 0.12345 }, [bay(1, 0.33333, { status: 'RECEIVED' })]), { receipts: [0.333], held: [0.123], settled: false });
});

test('arguments are not changed', () => {
    const line = { quantity: 5, bayQty: 3, complete: null };
    const parts = [bay(2, 2), bay(3, 3)];
    const copy = JSON.stringify([line, parts]);
    bayHeld(line, parts);
    assert.equal(JSON.stringify([line, parts]), copy);
});
