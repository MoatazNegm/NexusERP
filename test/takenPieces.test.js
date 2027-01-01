// t209
import test from 'node:test';
import assert from 'node:assert/strict';
import { leavesWithSource, pieceGone, pieceUsed, unitsWithdrawn } from '../shared/takenPieces.js';

const odd = [null, {}, [], 'x', '', NaN, true];
// Calls with a frozen copy, so that a write throws.
const frozen = (piece) => Object.freeze({ ...piece });

test('pieceUsed: only a Manufactured part of a finished order', () => {
    for (const finished of [true, 1, 'yes']) assert.equal(pieceUsed(frozen({ status: 'Manufactured' }), finished), true);
    for (const finished of [false, undefined, null, 0, '']) assert.equal(pieceUsed(frozen({ status: 'Manufactured' }), finished), false);
    for (const status of ['ORDERED', 'manufactured', ' Manufactured', undefined, null, 5, {}]) assert.equal(pieceUsed(frozen({ status }), true), false);
});

test('pieceUsed: a stored number not above 0 and no arrival', () => {
    const used = (more) => pieceUsed(frozen({ status: 'Manufactured', ...more }), true);
    for (const usedOwnQty of [0, '0', -1, ...odd]) {
        assert.equal(used({ usedOwnQty }), false);
        assert.equal(used({ usedOwnQty, receivedQty: 1 }), true);
        assert.equal(used({ usedOwnQty, releasedToStockQty: '1' }), true);
        assert.equal(used({ usedOwnQty, receivedQty: 0, releasedToStockQty: null }), false);
        assert.equal(used({ usedOwnQty, receivedQty: 1, releasedToStockQty: -1 }), false);
    }
    for (const usedOwnQty of [undefined, 1, '2', 0.5]) assert.equal(used({ usedOwnQty }), true);
});

test('pieceGone: cancelled before and not kept', () => {
    for (const closed of [true, 1]) {
        for (const keptOnOrderCancel of [undefined, false, null, 0]) assert.equal(pieceGone(frozen({ keptOnOrderCancel }), closed), true);
        for (const keptOnOrderCancel of [true, 1, 'yes']) assert.equal(pieceGone(frozen({ keptOnOrderCancel }), closed), false);
    }
    for (const closed of [false, undefined, null, 0]) assert.equal(pieceGone(frozen({}), closed), false);
});

test('leavesWithSource: 0 for an order of its own, units taken off already, an arrival, a withdrawn order', () => {
    const leaves = (more, units = 2, own = false, arrived = 0) => leavesWithSource(frozen({ status: 'ORDERED', quantity: 9, ...more }), units, own, arrived);
    assert.equal(leaves({}), 2);
    for (const own of [true, 1, 'yes']) assert.equal(leaves({}, 2, own), 0);
    for (const own of [false, 0, null, undefined]) assert.equal(leaves({}, 2, own), 2);
    for (const offStockPo of [true, 1]) assert.equal(leaves({ offStockPo }), 0);
    for (const arrived of [1, '0.5']) assert.equal(leaves({}, 2, false, arrived), 0);
    for (const arrived of [0, -1, '0', undefined, ...odd]) assert.equal(leaves({}, 2, false, arrived), 2);
    for (const status of ['CANCELLED', 'cancelled', 'Cancelled']) assert.equal(leaves({ status }), 0);
    for (const status of ['AWARDED', 'Manufactured', undefined, null, 5, {}, ['CANCELLED'], { toString: null }]) assert.equal(leaves({ status }), 2);
});

test('unitsWithdrawn: 0 when they were taken off already, less what a kept part holds', () => {
    for (const offStockPo of [true, 1]) assert.equal(unitsWithdrawn(3, frozen({ offStockPo, keptOnOrderCancel: true, quantity: 1 })), 0);
    for (const keptOnOrderCancel of [true, 1]) {
        assert.equal(unitsWithdrawn(3, frozen({ keptOnOrderCancel, quantity: 1 })), 2);
        assert.equal(unitsWithdrawn(3, frozen({ keptOnOrderCancel, quantity: 3 })), 0);
        assert.equal(unitsWithdrawn(3, frozen({ keptOnOrderCancel, quantity: 4 })), 0);
        for (const quantity of [undefined, -1, ...odd]) assert.equal(unitsWithdrawn(3, frozen({ keptOnOrderCancel, quantity })), 3);
    }
    for (const keptOnOrderCancel of [undefined, false, 0]) assert.equal(unitsWithdrawn(3, frozen({ keptOnOrderCancel, quantity: 1 })), 3);
});

test('units: numbers, not below 0, 3 decimals', () => {
    assert.equal(unitsWithdrawn(0.3, { keptOnOrderCancel: true, quantity: 0.1 }), 0.2);
    assert.equal(unitsWithdrawn('0.3', { keptOnOrderCancel: true, quantity: '0.1' }), 0.2);
    for (const [units, expected] of [['2', 2], [1.23456, 1.235], [-1, 0], [-0, 0], ...[undefined, ...odd].map((v) => [v, 0])]) {
        assert.equal(leavesWithSource({}, units, false, 0), expected);
        assert.equal(unitsWithdrawn(units, {}), expected);
    }
});
