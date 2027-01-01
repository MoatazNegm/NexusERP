// t209
import test from 'node:test';
import assert from 'node:assert/strict';
import { boughtLate, finishPart } from '../shared/finishUse.js';

const part = (more) => Object.freeze({ source: 'PROCUREMENT', status: 'ORDERED', quantity: 3, ...more });
const zero = [undefined, null, 0, '0', -1, 'x', '', {}, [], NaN, true];
const USED = { status: 'Manufactured', used: undefined };

test('boughtLate: every condition, both sides', () => {
    assert.equal(boughtLate(part(), false), true);
    assert.equal(boughtLate(part(), true), false);
    for (const usedOwnQty of [0, 2, '0', null, {}]) assert.equal(boughtLate(part({ usedOwnQty }), false), false);
    for (const source of ['CONSUMED', 'STOCK', 'procurement', undefined, null, {}]) assert.equal(boughtLate(part({ source }), false), false);
    for (const status of ['AWARDED', 'Manufactured', 'ordered', undefined, null, {}]) assert.equal(boughtLate(part({ status }), false), false);
    for (const field of ['receivedQty', 'releasedToStockQty', 'consumedQty']) {
        for (const units of [1, '1', 0.001]) assert.equal(boughtLate(part({ [field]: units }), false), false);
        for (const units of zero) assert.equal(boughtLate(part({ [field]: units }), false), true);
    }
});

test('1: a stock part gives null', () => {
    for (const finishing of [true, false]) for (const more of [{}, { usedOwnQty: 1 }, { allocatedQty: 2 }]) assert.equal(finishPart(part({ source: 'STOCK', ...more }), finishing), null);
});

test('2 and 3: a finished record that is saved again', () => {
    assert.deepEqual(finishPart(part(), false), { status: 'ORDERED', used: 0 });
    assert.deepEqual(finishPart(part({ allocatedQty: 2 }), false), { status: 'ORDERED', used: 0 });
    for (const more of [{ status: 'Manufactured' }, { source: 'CONSUMED' }, { receivedQty: 1 }, { consumedQty: 1 }]) assert.equal(finishPart(part(more), false), null);
    for (const [usedOwnQty, used] of [[0, 0], [2, 2], ['2.5', 2.5], [1.23456, 1.235], [null, 0], [{}, 0]]) {
        for (const status of ['Manufactured', 'ORDERED', undefined]) assert.deepEqual(finishPart(part({ status, usedOwnQty }), false), { status, used });
    }
});

test('4: nothing lent out', () => {
    for (const allocatedQty of zero) {
        for (const more of [{}, { quantity: 0 }, { usedOwnQty: 1 }, { receivedQty: 1 }, { source: 'CONSUMED' }, { status: 'DEPLETED' }]) {
            const result = finishPart(part({ allocatedQty, ...more }), true);
            assert.deepEqual(result, USED);
            assert.ok(Object.hasOwn(result, 'used'));
        }
    }
});

test('5: lent out, and some units are held', () => {
    for (const allocatedQty of [2, '2', 0.5]) {
        for (const [quantity, used] of [[1, 1], ['1', 1], [0.1 + 0.2, 0.3], [1.23456, 1.235]]) {
            for (const more of [{}, { usedOwnQty: 9 }, { receivedQty: 1 }, { status: 'DEPLETED' }]) assert.deepEqual(finishPart(part({ allocatedQty, quantity, ...more }), true), { status: 'Manufactured', used });
        }
    }
});

test('6: lent out, and none is held', () => {
    for (const quantity of zero) {
        for (const status of ['DEPLETED', 'ORDERED', undefined]) assert.deepEqual(finishPart(part({ allocatedQty: 3, quantity, status }), true), { status, used: 0 });
        assert.deepEqual(finishPart(part({ allocatedQty: 3, quantity, usedOwnQty: 2 }), true), { status: 'ORDERED', used: 0 });
        for (const field of ['receivedQty', 'releasedToStockQty']) assert.equal(finishPart(part({ allocatedQty: 3, quantity, [field]: 1 }), true), null);
    }
});

test('every call gives an object of its own', () => {
    const p = part();
    for (const finishing of [true, false]) assert.notEqual(finishPart(p, finishing), finishPart(p, finishing));
});
