import test from 'node:test';
import assert from 'node:assert/strict';
import { movedBefore, onlyLooksWhole } from '../shared/lineShape.js';

const note = (units, ref, more = {}) => ({ status: 'RELEASED_TO_STOCK', message: `Transferred ${units} pcs from Product Hub (Customer Order ${ref}) to General Component Stock due to a change.`, ...more });
const first = (more = {}) => ({ quantity: 5, receivedQty: 0, status: 'PENDING_OFFER', ...more });
const second = (more = {}) => ({ quantity: 2, receivedQty: 2, status: 'RECEIVED', ...more });

test('units of the notes of this order on the rows of this line', () => {
    const rows = [{ sku: 'L-7', description: 'goods', logs: [note(2, 'INT-1'), note(4, 'INT-2')] }, { sku: 'X', description: 'other', logs: [note(8, 'INT-1')] }];
    assert.equal(movedBefore(rows, ['l-7'], ['rej_2026-01-31_INT-1', undefined]), 2);
    assert.equal(movedBefore(rows, ['none'], ['INT-1']), 0);
});

test('a split line whose first piece took the quantity of the line', () => {
    assert.equal(onlyLooksWhole({ quantity: 5 }, [first(), second()], 2), true);
});

test('nothing was moved earlier, or the line really needs all pieces', () => {
    assert.equal(onlyLooksWhole({ quantity: 5 }, [first(), second()], 0), false);
    assert.equal(onlyLooksWhole({ quantity: 5 }, [first(), second({ quantity: 5 })], 2), false);
});
