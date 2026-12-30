// t210 g2: a PO at 0 units is read by the amounts report as 1 unit (shared/partShares.js); the server: sheet FB12410
import test from 'node:test';
import assert from 'node:assert/strict';
import { partShares } from '../shared/partShares.js';

const part = (more = {}) => ({ id: 'c1', poNumber: 'PO-A', quantity: 0, unitCost: 50, taxPercent: 14, ...more });
const freeze = (x) => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
const seen = (orders, target) => {
    const calls = [];
    const result = {};
    assert.equal(partShares(orders, target, (...args) => { calls.push(args); return result; }), result);
    assert.equal(calls.length, 1);
    return calls[0];
};

test('no units: a stand-in with 1 unit at the same place, the rest untouched', () => {
    for (const quantity of [0, '0', -2, undefined, null, 'x', NaN, '']) {
        for (const poNumber of ['PO-A', 0, 7]) {
            const target = part({ quantity, poNumber, note: 'n' });
            const twin = part();
            const other = { id: 'o2', items: [{ id: 'l9', components: [part()] }] };
            const orders = freeze([null, other, { id: 'o1', x: 1, items: [null, { id: 'l2', components: 'bad' }, { id: 'l1', components: [twin, null, target] }] }, { id: 'o3' }]);
            const [list, standIn] = seen(orders, target);
            assert.deepEqual(standIn, { ...target, quantity: 1 });
            assert.equal(list[2].items[2].components[2], standIn);
            assert.equal(list[2].items[2].components[0], twin);
            assert.equal(list[1], other);
            assert.equal(list[2].items[1], orders[2].items[1]);
            assert.equal(list[2].x, 1);
            assert.equal(list.length, 4);
        }
    }
});

test('every other case: the arguments as they came', () => {
    const cases = [
        ...[0.5, 1, '2', Infinity].map((quantity) => part({ quantity })),
        ...['', '  ', undefined, null, NaN, Infinity, false, {}].map((poNumber) => part({ poNumber })),
    ];
    for (const target of cases) {
        const orders = [{ id: 'o1', items: [{ id: 'l1', components: [target] }] }];
        const [list, one] = seen(orders, target);
        assert.equal(list, orders);
        assert.equal(one, target);
    }
});

test('target not inside, or no list: the arguments as they came', () => {
    const target = part();
    const inside = [null, NaN, { items: NaN }, { items: [{ components: [part()] }] }];
    for (const orders of [inside, [], null, undefined, NaN, {}, 'x']) {
        const [list, one] = seen(orders, target);
        assert.ok(Object.is(list, orders));
        assert.equal(one, target);
    }
    for (const none of [null, undefined]) assert.equal(seen(inside, none)[1], none);
});

test('one object at two places stays one object; an error from read goes on', () => {
    const target = part();
    const orders = freeze([{ items: [{ components: [target] }, { components: [target] }] }]);
    const [list, standIn] = seen(orders, target);
    assert.equal(list[0].items[0].components[0], standIn);
    assert.equal(list[0].items[1].components[0], standIn);
    assert.throws(() => partShares(orders, target, () => { throw new Error('boom'); }), /boom/);
    assert.equal(orders[0].items[0].components[0], target);
});
