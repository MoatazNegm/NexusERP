import test from 'node:test';
import assert from 'node:assert/strict';
import { planRelease } from '../shared/releasePlan.js';

const bay = (quantity, held, more = {}) => ({ kind: 'bay', quantity, receivedQty: held, held, ...more });
const row = (quantity, receivedQty, more = {}) => ({ kind: 'row', quantity, receivedQty, ...more });

test('units only at the bay are booked once, on the shared row', () => {
    assert.deepEqual(planRelease({ quantity: 5, bayQty: 5, deliveredQty: 0 }, [bay(5, 5)]), { shared: 5, add: [0], bayQty: 0 });
});

test('one piece of a line that can go without it: the other units stay at the bay', () => {
    assert.deepEqual(planRelease({ quantity: 5, bayQty: 5 }, [bay(3, 3), bay(2, 2)], 1), { shared: 2, add: [0, 0], bayQty: 3 });
});

test('one piece of a set line: no complete unit is left at the bay', () => {
    assert.deepEqual(planRelease({ quantity: 4, bayQty: 4, completeLeft: 0, perPiece: true }, [bay(4, 4), bay(4, 4)], 0), { shared: 4, add: [0, 0], bayQty: 0 });
    // the other piece later: its units are booked on its own row
    assert.deepEqual(planRelease({ quantity: 4, bayQty: 0, completeLeft: 0, perPiece: true }, [bay(4, 0), bay(4, 4)]), { shared: 0, add: [0, 4], bayQty: 0 });
});

test('a set line of which one piece stands on a stock row', () => {
    assert.deepEqual(planRelease({ quantity: 4, bayQty: 4, completeLeft: 0, perPiece: true }, [bay(4, 4), row(4, 4)], 0), { shared: 0, add: [4, 0], bayQty: 0 });
});
