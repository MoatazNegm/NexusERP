import test from 'node:test';
import assert from 'node:assert/strict';
import { partsWithIdOf, paidOnPart } from '../shared/paidOnPart.js';

const part = (poNumber, more) => ({ id: 'p1', source: 'PROCUREMENT', poNumber, ...more });
const order = (id, ...components) => ({ id, items: [{ components }] });
const alloc = (amount, more) => ({ componentId: 'p1', amount, ...more });
const paid = (orders, target, allocations, share = 0, givenAway = false) =>
    paidOnPart(allocations, target, partsWithIdOf(orders, target), share, givenAway);

test('money that names a PO counts on the part of that PO only, whatever the report says', () => {
    const a = part('PO-1'), b = part('PO-2'), orders = [order('A', a, b)];
    const money = [alloc(228, { orderId: 'A', poNumber: 'PO-2 ' })];
    assert.equal(paid(orders, a, money, 228), 0);
    assert.equal(paid(orders, b, money, 0), 228);
});
test('money that names only its order counts on the one part with the id there', () => {
    const a = part('PO-1'), b = part('PO-1'), orders = [order('S', a), order('T', b)];
    const money = [alloc(228, { orderId: 'S' })];
    assert.equal(paid(orders, a, money, 0), 228);
    assert.equal(paid(orders, b, money, 228), 0);
});
test('money that fits several parts goes by the report, never above the money', () => {
    const a = part('PO-1'), b = part('PO-1'), orders = [order('A', a, b)];
    const money = [alloc(100, { orderId: 'A', poNumber: 'PO-1' })];
    assert.equal(paid(orders, a, money, 60), 60);
    assert.equal(paid(orders, b, money, 40), 40);
    assert.equal(paid(orders, a, money, 999), 100);
    assert.equal(paid(orders, a, [alloc('50')], 20), 20);
});
test('units given away: the open money of the id still counts on the part', () => {
    const a = part('PO-1'), b = part('PO-1');
    assert.equal(paid([order('S', a, b)], a, [alloc(228, { orderId: 'S', poNumber: 'PO-1' })], 0, true), 228);
});
test('parts are found on lines and among the kept POs; a stock part with the id is no holder', () => {
    const a = part('PO-1'), kept = part('PO-2'), stock = { id: 'p1', source: 'STOCK' };
    const orders = [{ id: 'A', items: [{ components: [a, stock, null] }, null], keptSupplierPos: [kept] }, null];
    assert.deepEqual(partsWithIdOf(orders, a).map((h) => h.part), [a, kept]);
    assert.deepEqual(partsWithIdOf(null, a), []);
});
