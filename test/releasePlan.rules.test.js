import test from 'node:test';
import assert from 'node:assert/strict';
import { planRelease } from '../shared/releasePlan.js';

const bay = (quantity, held, more = {}) => ({ kind: 'bay', quantity, receivedQty: held, held, ...more });
const row = (quantity, receivedQty, more = {}) => ({ kind: 'row', quantity, receivedQty, ...more });
const shelf = (quantity, more = {}) => ({ kind: 'shelf', quantity, ...more });

test('figures: text, negative, NaN, Infinity and unconvertible values count as 0', () => {
    const odd = [ 'abc', -3, NaN, Infinity, Symbol('x'), undefined, null, {} ];
    for (const v of odd) {
        assert.deepEqual(planRelease({ quantity: 5, bayQty: v }, [bay(5, 5)]), { shared: 0, add: [5], bayQty: 0 });
        assert.deepEqual(planRelease({ quantity: 5, bayQty: 5 }, [bay(5, v)]), { shared: 5, add: [0], bayQty: 0 });
    }
    assert.deepEqual(planRelease({ quantity: 5, bayQty: '5' }, [bay(5, '5')]), { shared: 5, add: [0], bayQty: 0 });
});

test('released pieces: only bay pieces; asked 0 is the first; bad asked releases nothing', () => {
    const parts = [ bay(2, 2), row(3, 3), bay(1, 1) ];
    const line = { quantity: 6, bayQty: 3 };
    assert.deepEqual(planRelease(line, parts, 0), { shared: 0, add: [2, 0, 0], bayQty: 3 });
    assert.deepEqual(planRelease(line, parts, 2), { shared: 0, add: [0, 0, 1], bayQty: 3 });
    for (const a of [ 1, 3, -1, 1.5, NaN ]) {
        assert.deepEqual(planRelease(line, parts, a), { shared: 0, add: [0, 0, 0], bayQty: 3 });
    }
    assert.deepEqual(planRelease(line, [ { kind: 'none', quantity: 1 } ], 0), { shared: 0, add: [0], bayQty: 3 });
});

test('figures of the line: onRows, taken, handed, free', () => {
    // onRows = 2 + 1 + 1 = 4, taken = 1 + 1 = 2, handed = 3 - 2 = 1, free = 10 - 4 - 1 = 5
    const parts = [ row(2, 2, { releasedQty: 1, consumedQty: 1 }), shelf(1, { consumedQty: 1 }), bay(4, 4) ];
    const r = planRelease({ quantity: 6, bayQty: 10, deliveredQty: 3 }, parts);
    assert.equal(r.shared, 5);
    // handed larger than the bay count: free is never negative
    assert.equal(planRelease({ quantity: 6, bayQty: 2, deliveredQty: 9 }, [ bay(4, 4) ]).shared, 0);
});

test('left, perPiece: held minus the share handed over, never below 0', () => {
    const parts = [ bay(2, 2), bay(2, 2) ];
    const line = { quantity: 4, bayQty: 4, deliveredQty: 2, perPiece: true };
    // share = 2 * 2 / 4 = 1 -> left 1 each; free = 4 - 0 - 2 = 2
    assert.deepEqual(planRelease(line, parts), { shared: 2, add: [0, 0], bayQty: 0 });
    assert.deepEqual(planRelease(line, parts, 1), { shared: 1, add: [0, 0], bayQty: 3 });
    // held below the share: left 0
    assert.deepEqual(planRelease({ ...line, deliveredQty: 4 }, [ bay(2, 0) ], 0), { shared: 0, add: [0], bayQty: 4 });
    // line.quantity 0: nothing handed over
    assert.deepEqual(planRelease({ quantity: 0, bayQty: 3, deliveredQty: 3, perPiece: true }, [ bay(2, 2) ], 0), { shared: 0, add: [2], bayQty: 1 });
});

test('left, pool: units handed over come off the pool in list order', () => {
    // pool = 3 + 2 - 2 = 3; left = [3, 0]
    const parts = [ bay(3, 3), bay(2, 2) ];
    const line = { quantity: 5, bayQty: 5, deliveredQty: 2 };
    assert.deepEqual(planRelease(line, parts, 0), { shared: 3, add: [0, 0], bayQty: 2 });
    assert.deepEqual(planRelease(line, parts, 1), { shared: 2, add: [0, 0], bayQty: 3 });
    // nothing free: the units are added on the piece's own row
    assert.deepEqual(planRelease({ quantity: 5, bayQty: 1, deliveredQty: 2 }, parts, 0), { shared: 0, add: [3, 0], bayQty: 1 });
    // pool counts ALL bay pieces, so the second piece gets min(held, pool left)
    assert.deepEqual(planRelease({ quantity: 5, bayQty: 5, deliveredQty: 1 }, [ bay(3, 1), bay(2, 4) ], 1), { shared: 4, add: [0, 0], bayQty: 1 });
    // pool never below 0
    assert.deepEqual(planRelease({ quantity: 5, bayQty: 5, deliveredQty: 9 }, parts, 0), { shared: 0, add: [0, 0], bayQty: 5 });
});

test('booking: shared covers pieces in list order, the rest is added', () => {
    // free = 4; left [3, 3]; shared 4 -> covered 3 + 1; add [0, 2]
    const r = planRelease({ quantity: 6, bayQty: 4 }, [ bay(3, 3), bay(3, 3) ]);
    assert.deepEqual(r, { shared: 4, add: [0, 2], bayQty: 0 });
    // one piece: shared = min(free, out)
    assert.deepEqual(planRelease({ quantity: 6, bayQty: 4 }, [ bay(3, 3), bay(3, 3) ], 1), { shared: 3, add: [0, 0], bayQty: 3 });
    // whole line without any bay piece: shared = free
    assert.deepEqual(planRelease({ quantity: 6, bayQty: 4 }, [ row(2, 1) ]), { shared: 3, add: [0], bayQty: 0 });
    assert.deepEqual(planRelease({ quantity: 6, bayQty: 0 }, []), { shared: 0, add: [], bayQty: 0 });
});

test('new bay count, whole line: 0 above 0.0005, else unchanged', () => {
    assert.deepEqual(planRelease({ quantity: 1, bayQty: 0.0005 }, [ bay(1, 0) ]), { shared: 0.001, add: [0], bayQty: 0.001 });
    assert.deepEqual(planRelease({ quantity: 1, bayQty: 0.0004 }, [ bay(1, 0) ]), { shared: 0, add: [0], bayQty: 0 });
    assert.deepEqual(planRelease({ quantity: 1, bayQty: 0 }, [ bay(1, 0.0006) ]), { shared: 0, add: [0.001], bayQty: 0 });
    assert.deepEqual(planRelease({ quantity: 1, bayQty: 3 }, [ bay(1, 0) ]), { shared: 3, add: [0], bayQty: 0 });
    assert.deepEqual(planRelease({ quantity: 1, bayQty: 3, deliveredQty: 3 }, [ bay(1, 0) ]), { shared: 0, add: [0], bayQty: 3 });
});

test('new bay count, one piece of a set line', () => {
    const parts = [ bay(4, 4), bay(4, 4) ];
    const line = { quantity: 4, bayQty: 4, perPiece: true };
    assert.equal(planRelease({ ...line, completeLeft: 0 }, parts, 0).bayQty, 0);
    assert.equal(planRelease({ ...line, completeLeft: 2 }, parts, 0).bayQty, 2);
    assert.equal(planRelease({ ...line, completeLeft: 0, leftBayQty: 3 }, parts, 0).bayQty, 3);
    assert.equal(planRelease({ ...line, completeLeft: 9, leftBayQty: 1 }, parts, 0).bayQty, 4);
    // completeLeft 0 is a real value: a set line (not the "kept" rule, which would give 4)
    assert.equal(planRelease({ quantity: 4, bayQty: 4, completeLeft: 0 }, parts, 0).bayQty, 0);
    // text counts as 0 but is still a set line
    assert.equal(planRelease({ quantity: 4, bayQty: 4, completeLeft: 'x' }, parts, 0).bayQty, 0);
    // out not above 0.0005: unchanged
    assert.equal(planRelease({ quantity: 4, bayQty: 4, completeLeft: 0 }, [ bay(4, 0), bay(4, 4) ], 0).bayQty, 4);
    // completeLeft and perPiece are independent: set line, pool left
    assert.deepEqual(planRelease({ quantity: 4, bayQty: 4, completeLeft: 1, deliveredQty: 1 }, parts, 0), { shared: 3, add: [1, 0], bayQty: 1 });
});

test('new bay count, one piece of any other line', () => {
    // kept = 2 (bay piece that stays) + 1 (row received) = 3; max(5 - 3, min(5, 3), 0) = 3
    assert.equal(planRelease({ quantity: 5, bayQty: 5 }, [ bay(3, 3), bay(2, 2), row(1, 1) ], 0).bayQty, 3);
    // kept 0: bayQty - out
    assert.equal(planRelease({ quantity: 5, bayQty: 5 }, [ bay(3, 3) ], 0).bayQty, 2);
    // kept above bayQty is capped by bayQty
    assert.equal(planRelease({ quantity: 5, bayQty: 2 }, [ bay(1, 1), bay(9, 9) ], 0).bayQty, 2);
    // null completeLeft is not a set line
    assert.equal(planRelease({ quantity: 5, bayQty: 5, completeLeft: null }, [ bay(3, 3), bay(2, 2) ], 0).bayQty, 2);
    assert.equal(planRelease({ quantity: 5, bayQty: 5, completeLeft: undefined }, [ bay(3, 3), bay(2, 2) ], 0).bayQty, 2);
});

test('numbers are rounded to 3 decimals and no argument is changed', () => {
    const line = { quantity: 3, bayQty: 1, deliveredQty: 0.3333333 };
    const parts = [ bay(3, 1.23456) ];
    const before = JSON.stringify([ line, parts ]);
    const r = planRelease(line, parts);
    assert.equal(JSON.stringify([ line, parts ]), before);
    assert.deepEqual(r, { shared: 0.667, add: [0.235], bayQty: 0 });
    assert.ok(!Object.is(planRelease({ quantity: 1, bayQty: 0 }, [ bay(1, 0) ]).shared, -0));
});
