// t209
import test from 'node:test';
import assert from 'node:assert/strict';
import { freeToTake, keepAtClose, neverOrdered, takenStatus, usedOwn } from '../shared/usedUnits.js';

const part = (more) => Object.freeze({ source: 'PROCUREMENT', status: 'Manufactured', quantity: 3, ...more });
const EARLY = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const odd = [null, 'x', '', {}, [], NaN, true];

test('neverOrdered', () => {
    for (const status of EARLY.flatMap((s) => [s, s.toLowerCase()])) {
        assert.equal(neverOrdered(part({ status })), true);
        for (const empty of ['DEPLETED', 'Depleted']) assert.equal(neverOrdered(part({ status: empty, statusBeforeDepleted: status })), true);
        assert.equal(neverOrdered(part({ status: 'ORDERED', statusBeforeDepleted: status })), false);
    }
    for (const status of ['ORDERED', 'Manufactured', 'DEPLETED', ' NEW', undefined, 5, ['NEW'], { toString: null }, ...odd]) {
        assert.equal(neverOrdered(part({ status })), false);
        assert.equal(neverOrdered(part({ status: 'DEPLETED', statusBeforeDepleted: status })), false);
    }
});

test('usedOwn: a stored number, between 0 and the quantity', () => {
    for (const status of ['Manufactured', 'ORDERED', undefined]) {
        for (const [usedOwnQty, own] of [[0, 0], [1, 1], ['1', 1], [3, 3], [5, 3], [-1, 0], [0.12345, 0.123], ...odd.map((v) => [v, 0])]) {
            assert.equal(usedOwn(part({ status, usedOwnQty })), own);
            assert.equal(usedOwn(part({ status, usedOwnQty, statusBeforeDepleted: 'ORDERED' })), own);
        }
    }
});

test('usedOwn: without a stored number', () => {
    for (const status of ['ORDERED', 'manufactured', 'DEPLETED', undefined, ...odd]) assert.equal(usedOwn(part({ status })), 0);
    for (const [quantity, own] of [['3', 3], [0.1 + 0.2, 0.3], [0, 0], [-2, 0], [undefined, 0], ...odd.map((v) => [v, 0])]) assert.equal(usedOwn(part({ quantity })), own);
    assert.equal(usedOwn(part({ statusBeforeDepleted: 'Manufactured' })), 3);
    for (const statusBeforeDepleted of ['ORDERED', 'manufactured', ...odd]) assert.equal(usedOwn(part({ statusBeforeDepleted })), 0);
});

test('freeToTake', () => {
    for (const source of ['PROCUREMENT', 'CONSUMED']) {
        const free = (more) => freeToTake(part({ source, ...more }));
        assert.equal(free(), 0);
        assert.equal(free({ usedOwnQty: 1 }), 2);
        assert.equal(free({ usedOwnQty: 1, receivedQty: 1 }), 1);
        assert.equal(free({ usedOwnQty: 0, receivedQty: '1', releasedToStockQty: 1 }), 1);
        assert.equal(free({ usedOwnQty: 1, receivedQty: 3 }), 0);
        assert.equal(free({ usedOwnQty: 0.1, quantity: '0.3' }), 0.2);
        assert.equal(free({ quantity: -1 }), 0);
        for (const status of ['ORDERED', 'manufactured', undefined]) assert.equal(free({ status, usedOwnQty: 1, receivedQty: 1 }), 3);
    }
    for (const source of ['STOCK', 'procurement', ...odd]) assert.equal(freeToTake(part({ source, usedOwnQty: 1, receivedQty: 1 })), 3);
    for (const [quantity, free] of [['2.5', 2.5], [1.23456, 1.235], [null, 0], [-1, -1]]) assert.equal(freeToTake(part({ status: 'ORDERED', quantity })), free);
});

test('takenStatus', () => {
    for (const source of ['PROCUREMENT', 'CONSUMED']) {
        assert.equal(takenStatus(part({ source })), 'ORDERED');
        for (const status of ['manufactured', 'DEPLETED', undefined, null, 5]) assert.equal(takenStatus(part({ source, status })), status);
    }
    for (const source of ['STOCK', 'procurement', undefined, null]) assert.equal(takenStatus(part({ source })), 'Manufactured');
});

test('keepAtClose: null for other origins and for parts never ordered', () => {
    for (const source of ['STOCK', 'procurement', undefined, ...odd]) assert.equal(keepAtClose(part({ source }), 5, 0), null);
    for (const status of EARLY) {
        assert.equal(keepAtClose(part({ status }), 5, 0), null);
        assert.equal(keepAtClose(part({ status: 'DEPLETED', statusBeforeDepleted: status }), 5, 0), null);
    }
    assert.equal(keepAtClose(part({ source: 'CONSUMED' }), 0, 0), 3);
});

test('keepAtClose: the own units', () => {
    assert.equal(keepAtClose(part({ usedOwnQty: 1 }), 0, 0), 1);
    for (const field of ['receivedQty', 'releasedToStockQty']) assert.equal(keepAtClose(part({ usedOwnQty: 1, [field]: 1 }), 0, 0), 3);
    assert.equal(keepAtClose(part({ status: 'ORDERED', usedOwnQty: 1 }), 0, 0), 3);
    assert.equal(keepAtClose(part({ status: 'ORDERED', quantity: '0.12345' }), 0, 0), 0.123);
    assert.equal(keepAtClose(part({ usedOwnQty: 0 }), 0, 0), null);
    assert.equal(keepAtClose(part({ status: 'ORDERED', quantity: -2 }), 0, 0), null);
    assert.equal(keepAtClose(part({ status: 'ORDERED', quantity: -2 }), 1, 0), 0);
});

test('keepAtClose: the units lent out', () => {
    const empty = { status: 'DEPLETED', statusBeforeDepleted: 'ORDERED', quantity: 0 };
    for (const [away, unordered, kept] of [[1, 0, 0], ['1', '0', 0], [3, 2, 0], [3, 3, null], [2, 3, null], [0, 0, null], [0, -1, null], [-1, -5, null],
        [0.3, 0.1 + 0.2, null], [0.8 - 0.1, 0.7, null], [0.7, 0.8 - 0.1, null], ...odd.flatMap((v) => [[v, 0, null], [1, v, 0]])]) {
        assert.equal(keepAtClose(part(empty), away, unordered), kept);
    }
    assert.equal(keepAtClose(part({ usedOwnQty: 0 }), 2, 1), 0);
    assert.equal(keepAtClose(part({ usedOwnQty: 1 }), 0, 5), 1, 'too many unordered units do not touch the own ones');
});
