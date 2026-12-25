import test from 'node:test'; import assert from 'node:assert';
import { planStockReturn } from '../shared/stockReturn.js';

const plan = (orderCancelled, taken, used, offBase, otherUsed) =>
    planStockReturn({ orderCancelled, taken, used, offBase, otherUsed });
const is = (actual, back, record) => assert.deepStrictEqual(actual, { back, record });

test('not cancelled: back = taken - used, record 0, offBase and otherUsed ignored', () => {
    is(plan(false, 4, 2, 2, 0), 2, 0);
    is(plan(false, 3, 3, 0, 5), 0, 0);
});
test('only true means cancelled', () => {
    for (const flag of [undefined, null, 1, 'true', 'yes', {}]) is(plan(flag, 4, 2, 2, 0), 2, 0);
});
test('cancelled samples', () => {
    is(plan(true, 4, 2, 2, 0), 4, 0);
    is(plan(true, 4, 2, 0, 0), 2, 2);
    is(plan(true, 3, 2, 5, 3), 3, 0);
    is(plan(true, 3, 3, 4, 3), 1, 2);
});
test('cancelled: other entries take their share of offBase first', () => {
    is(plan(true, 4, 2, 2, 5), 2, 2);
    is(plan(true, 4, 2, 9, 0), 4, 0);
});
test('used never counts above taken', () => {
    is(plan(false, 2, 7, 0, 0), 0, 0);
    is(plan(true, 2, 7, 0, 0), 0, 2);
    is(plan(true, 2, 7, 9, 0), 2, 0);
});
test('the whole argument may be missing', () => {
    is(planStockReturn(), 0, 0);
    is(planStockReturn(undefined), 0, 0);
    is(planStockReturn(null), 0, 0);
    is(planStockReturn({}), 0, 0);
});
test('a figure that is not a finite number above 0 counts 0', () => {
    for (const bad of [undefined, null, NaN, Infinity, -Infinity, -1, 0, '', 'abc', 'Infinity', true, [3], {}, 5n, Symbol('x'), Object.create(null)]) {
        is(plan(true, bad, 2, 2, 0), 0, 0);
        is(plan(true, 4, bad, 2, 0), 4, 0);
        is(plan(true, 4, 2, bad, 0), 2, 2);
        is(plan(true, 4, 2, 2, bad), 4, 0);
    }
});
test('numeric text counts', () => {
    is(plan(true, '3', '3', '4', '3'), 1, 2);
    is(plan(false, '4', ' 1.5 ', 0, 0), 2.5, 0);
});
test('results have at most 3 decimals', () => {
    is(plan(false, 0.3, 0.1, 0, 0), 0.2, 0);
    is(plan(true, 1, 0.3, 0.3, 0.1), 0.9, 0.1);
    is(plan(true, 1.23456, 1.00049, 0, 0), 0.235, 1);
});
test('the input is not changed', () => {
    const input = Object.freeze({ orderCancelled: true, taken: '4', used: 2, offBase: 2, otherUsed: 0 });
    const copy = { ...input };
    is(planStockReturn(input), 4, 0);
    assert.deepStrictEqual({ ...input }, copy);
});
test('never throws: a field that cannot be read counts as missing', () => {
    const full = { orderCancelled: true, taken: 4, used: 2, offBase: 2, otherUsed: 0 };
    const broken = (name) => Object.defineProperty({ ...full }, name, { get() { throw new Error('unreadable'); } });
    is(planStockReturn(broken('orderCancelled')), 2, 0);
    is(planStockReturn(broken('taken')), 0, 0);
    is(planStockReturn(broken('used')), 4, 0);
    is(planStockReturn(broken('offBase')), 2, 2);
    is(planStockReturn(broken('otherUsed')), 4, 0);
    is(planStockReturn(new Proxy(full, { get() { throw new Error('unreadable'); } })), 0, 0);
    const { proxy, revoke } = Proxy.revocable(full, {});
    revoke();
    is(planStockReturn(proxy), 0, 0);
});
