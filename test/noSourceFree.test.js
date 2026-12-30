// t203: a stored received part with no source reserves no more units than the stock row has free
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourcelessRefusal, holdBackReceipt } from '../shared/noSourceFree.js';

const HOLDS = ['RECEIVED', 'RESERVED'];
const units = (o, p) => (HOLDS.includes(p.status) ? Number(p.quantity) || 0 : null);
const part = (quantity, o = {}) => ({ id: 'c1', quantity, status: 'RECEIVED', inventoryItemId: 'r1', ...o });
const order = (parts, status = 'LOGGED') => ({ id: 'A', status, items: [{ id: 'L1', components: parts }] });
const db = (quantityInStock, quantityReserved) => ({ inventory: [{ id: 'r1', sku: 'S1', quantityInStock, quantityReserved }] });
const ask = (before, after, row = db(14, 8)) => sourcelessRefusal(row, before, after, units);

test('a raise above the free units is refused in both languages, with the figures', () => {
    const r = ask(order([part(4)]), order([part(11)]));
    assert.match(r.error, /S1: 7 more asked, 6 free/);
    assert.match(r.errorAr, /[\u0600-\u06FF].*S1.*7.*6/);
});
test('a raise by exactly the free units is accepted', () => assert.equal(ask(order([part(4)]), order([part(10)])), null));
test('an over-held row: unchanged and lowered accepted, raised refused', () => {
    assert.equal(ask(order([part(4)]), order([part(4)]), db(10, 20)), null);
    assert.equal(ask(order([part(4)]), order([part(2)]), db(10, 20)), null);
    assert.match(ask(order([part(4)]), order([part(5)]), db(10, 20)).error, /1 more asked, 0 free/);
});
test('a part with a source is left to its own rules', () => assert.equal(ask(order([part(4, { source: 'STOCK' })]), order([part(99, { source: 'STOCK' })])), null));
test('a receipt on a short row keeps the earlier status and holds nothing', () => {
    const before = order([part(4, { status: 'ORDERED' })]), after = order([part(4, { status: 'RESERVED' })]);
    assert.equal(holdBackReceipt(db(4, 3), before, after, units).length, 1);
    assert.equal(after.items[0].components[0].status, 'ORDERED');
    const free = order([part(4, { status: 'RESERVED' })]);
    assert.deepEqual(holdBackReceipt(db(4, 0), before, free, units), []);
    assert.equal(free.items[0].components[0].status, 'RESERVED');
});
