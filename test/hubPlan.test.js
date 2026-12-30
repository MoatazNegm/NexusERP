import test from 'node:test';
import assert from 'node:assert/strict';
import { planRelease, unitsLeavingCount, arrivedStatus } from '../shared/hubPlan.js';

const part = (kind, held, more = {}) => ({ kind, held, released: 0, offCount: 0, taken: 0, ...more });
const b = (held, more) => part('bay', held, more);
const w = (held, more) => part('row', held, more);
const r = (held, more) => part('restock', held, more);
const o = (held, more) => part('own', held, more);
const none = (held, more) => part('none', held, more);
const gone = (n, offCount = 0) => ({ released: n, offCount });

const freeze = (value) => {
    if (value && typeof value === 'object') Object.values(value).forEach(freeze);
    return Object.freeze(value);
};

// name, count, delivered, parts, asked, move, countAfter, add, offCount
const cases = [
    ['table 1: all released', 3, 0, [b(3), r(3)], null, 3, 0, [0, 0], [3, 3]],
    ['table 2: restock part asked', 3, 0, [b(3), r(3)], 1, 0, 3, [0, 0], [0, 3]],
    ['table 3: restock gone earlier', 3, 0, [b(3), r(0, gone(3, 3))], 0, 3, 0, [0, 0], [3, 3]],
    ['table 4: second bay part asked', 5, 0, [b(3), b(2), r(3)], 1, 2, 3, [0, 0, 0], [0, 2, 0]],
    ['table 5: row part stays', 6, 0, [b(3), w(3), r(3)], 0, 3, 3, [0, 0, 0], [3, 0, 0]],
    ['table 6: some delivered', 3, 2, [b(3), r(3)], null, 1, 0, [0, 0], [3, 3]],
    ['table 7: add on the second bay part', 4, 0, [b(4), b(4), r(1)], null, 4, 0, [0, 4, 0], [4, 4, 1]],
    ['table 8: all delivered', 3, 3, [b(3), r(3)], null, 0, 3, [0, 0], [0, 3]],
    ['asked -1 releases nothing', 3, 0, [b(3), r(3)], -1, 0, 3, [0, 0], [0, 0]],
    ['asked names a row part', 6, 0, [b(3), w(3), r(3)], 1, 0, 6, [0, 0, 0], [0, 0, 0]],
    ['asked names an own part', 5, 0, [b(3), o(2), r(1)], 1, 0, 5, [0, 0, 0], [0, 0, 0]],
    ['own and none parts keep offCount', 6, 0, [b(3), o(2, gone(1, 1)), none(5), r(1)], null,
        4, 0, [0, 0, 0, 0], [3, 1, 0, 1]],
    ['offCount on a none part is enough to answer', 3, 0, [b(3), none(0, gone(1, 1))], null,
        3, 0, [0, 0], [3, 1]],
    ['taken lowers gone', 6, 5, [b(3), w(1, { taken: 2 }), o(0, { taken: 1 }), r(2)], null,
        3, 0, [0, 0, 0, 0], [3, 1, 0, 2]],
    ['gone is not below 0', 3, 1, [b(3), w(0, { taken: 2 }), r(1)], null, 3, 0, [0, 0, 0], [3, 0, 1]],
    ['free is not below 0', 1, 0, [b(3), w(3), r(1)], null, 0, 1, [3, 0, 0], [0, 0, 1]],
    ['bay asked, less free than held', 2, 0, [b(3), r(1)], 0, 2, 0, [1, 0], [3, 0]],
    ['count already 0', 0, 0, [b(3), r(3)], null, 0, 0, [3, 0], [0, 3]],
    ['half units, all released', 2.5, 0, [b(2.5), b(2.5), r(2.5)], null, 2.5, 0, [0, 2.5, 0], [2.5, 2.5, 2.5]],
    ['half units, one bay part', 5, 1.5, [b(2.5), b(2.5), r(2.5)], 1, 2.5, 2.5, [0, 0, 0], [0, 2.5, 0]],
    ['float sums are rounded', 0.4, 0, [w(0.1), w(0.2), b(1), r(1)], null,
        0.1, 0, [0, 0, 0.9, 0], [0.1, 0.2, 1, 1]],
    ['float difference is not below 0', 0.3, 0, [w(0.1), w(0.2), b(1), r(1)], null,
        0, 0.3, [0, 0, 1, 0], [0, 0, 0, 1]],
    ['row released earlier, without offCount', 6, 0, [b(3), w(0, gone(3)), r(3)], 0,
        3, 3, [0, 0, 0], [3, 0, 0]],
    ['row released earlier, with offCount', 6, 0, [b(3), w(0, gone(3, 3)), r(3)], 0,
        3, 3, [0, 0, 0], [3, 3, 0]],
    ['emptied count takes in a row released earlier', 6, 0, [b(3), w(0, gone(3)), r(3)], null,
        3, 0, [0, 0, 0], [3, 3, 3]],
    ['emptied by one bay part', 3, 0, [b(3), w(0, gone(2, 2)), r(3)], 0, 3, 0, [0, 0, 0], [3, 2, 0]],
];

for (const [name, count, delivered, parts, asked, move, countAfter, add, offCount] of cases) {
    test(name, () => {
        const plan = planRelease(freeze({ count, delivered }), freeze(parts), asked);
        assert.deepStrictEqual(plan, { move, countAfter, parts: add.map((n, i) => ({ add: n, offCount: offCount[i] })) });
    });
}

test('null without restock part and offCount (table 9)', () => {
    assert.equal(planRelease({ count: 3, delivered: 0 }, [b(3), w(3)], null), null);
});
test('null without held bay units (table 10)', () => {
    assert.equal(planRelease({ count: 3, delivered: 0 }, [b(0), r(3)], null), null);
    assert.equal(planRelease({ count: 3, delivered: 0 }, [w(3), r(3)], null), null);
    assert.equal(planRelease({ count: 3, delivered: 0 }, [], null), null);
});
test('unitsLeavingCount counts row parts only', () => {
    assert.equal(unitsLeavingCount(freeze(w(2.5))), 2.5);
    assert.ok(Object.is(unitsLeavingCount(w(-0)), 0));
    for (const make of [b, o, r, none]) assert.equal(unitsLeavingCount(make(3)), 0);
});
test('arrivedStatus', () => {
    const row = { kind: 'row', held: 3, quantity: 3, linked: true };
    assert.equal(arrivedStatus(freeze({ ...row })), 'RESERVED');
    assert.equal(arrivedStatus({ ...row, held: 4 }), 'RESERVED');
    for (const change of [{ held: 2.5 }, { held: 0, quantity: 0 }, { linked: false },
        { kind: 'bay' }, { kind: 'own' }, { kind: 'restock' }, { kind: 'none' }]) {
        assert.equal(arrivedStatus({ ...row, ...change }), 'Manufactured');
    }
});
