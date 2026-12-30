// t194: an order takes no more own-stock units than the stock row has free
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeStockRefusal } from '../shared/ownStockFree.js';

const part = (quantity, o = {}) => ({ id: 'c1', quantity, source: 'STOCK', status: 'RESERVED', inventoryItemId: 'r1', ...o });
const order = (parts, status = 'LOGGED') => ({ id: 'A', status, items: [{ id: 'L1', components: parts }] });
const db = (quantityInStock, quantityReserved) => ({ inventory: [{ id: 'r1', sku: 'S1', quantityInStock, quantityReserved }] });
const ask = (before, after, row = db(14, 8)) => freeStockRefusal(row, before, after, (o, p) => Number(p.quantity) || 0);

test('a raise above the free units is refused in both languages, with the figures', () => {
    const r = ask(order([part(4)]), order([part(11)]));
    assert.match(r.error, /S1: 7 more asked, 6 free/);
    assert.match(r.errorAr, /[\u0600-\u06FF].*S1.*7.*6/);
});
test('a raise by exactly the free units is accepted', () => assert.equal(ask(order([part(4)]), order([part(10)])), null));
test('a new order counts all its parts together', () => assert.ok(ask(null, order([part(4), part(3, { id: 'c2' })]))));
test('an over-held row: unchanged and lowered accepted, raised refused', () => {
    assert.equal(ask(order([part(4)]), order([part(4)]), db(10, 20)), null);
    assert.equal(ask(order([part(4)]), order([part(2)]), db(10, 20)), null);
    assert.match(ask(order([part(4)]), order([part(5)]), db(10, 20)).error, /1 more asked, 0 free/);
});
test('units moved between two parts of one order are accepted', () => assert.equal(ask(order([part(6), part(2, { id: 'c2' })]), order([part(1), part(7, { id: 'c2' })]), db(8, 8)), null));
test('parts taken from a stock order are left to their own rule', () => assert.equal(ask(order([]), order([part(900, { allocatedFromStockOrderId: 'S' })])), null));
