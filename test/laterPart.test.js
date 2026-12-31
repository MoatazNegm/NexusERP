// t183: the shared rules of a later part; the amend and the hard delete on the real server: scripts/fb12660
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveredUnits, settleReceipt } from '../shared/deliveredUnits.js';
import { keepPartArrived, keepPartsArrived } from '../shared/statusKeep.js';

const part = (status, more) => ({ id: 'p1', source: 'PROCUREMENT', status, quantity: 2, unitCost: 100, poNumber: 'N-1', supplierId: 'v1', ...more });
const record = (p) => ({ id: 'r1', status: 'OPEN', items: [{ id: 'l1', productionType: 'TRADING', components: [p] }] });

test('a later part counts its quantity', () => {
    for (const status of ['received', 'In Stock', 'in-manufacturing', 'Manufactured', 'CONSUMED', 'DEPLETED', 'DELIVERED']) assert.equal(deliveredUnits(part(status)), 2);
    // t217: also with only a supplier or without any mark; a service part without a supplier is a cost
    for (const more of [{ poNumber: ' ' }, { poNumber: '', supplierId: '' }]) assert.equal(deliveredUnits(part(' in \t-stock ', more)) + deliveredUnits(part('MANUFACTURED', more)), 4);
    for (const more of [{ noRfpNeeded: true }, { isOutsourcingRequest: true }, { contractNumber: 'C-1' }]) {
        assert.equal(deliveredUnits(part('MANUFACTURED', { poNumber: '', supplierId: '', ...more })), 0);
        assert.equal(deliveredUnits(part('MANUFACTURED', { poNumber: '', ...more })), 2);
    }
    assert.equal(deliveredUnits(part('MANUFACTURED', { poNumber: '', supplierId: '', contractNumber: { toString: 1, valueOf: 1 } })), 0);
    assert.equal(deliveredUnits(part('MANUFACTURED', { taxPercent: { toString: 1, valueOf: 1 } })), 2);
    assert.equal(deliveredUnits(part('ORDERED')), 0);
});

test('the count is written when the new status no longer proves delivery', () => {
    const a = part('DELIVERED');
    settleReceipt(a, 'IN_STOCK', []);
    settleReceipt(a, undefined, []);
    assert.equal(a.receivedQty, undefined);
    settleReceipt(a, 'ORDERED', []);
    assert.deepEqual([a.receivedQty, a.consumedQty], [2, 2]);

    const kept = { status: 'CONSUMED' };
    keepPartArrived(record(), part('DELIVERED'), kept, []);
    assert.deepEqual(kept, { status: 'CONSUMED' });
    const lost = { status: 'ORDERED' };
    keepPartArrived(record(), part('DELIVERED'), lost, []);
    assert.deepEqual(lost, { status: 'ORDERED', receivedQty: 2, consumedQty: 2 });
});

test('a write to a delivered mark records the units of a later part, one part or whole lines', () => {
    for (const status of ['RECEIVED', 'STOCKED', 'RESERVED']) {
        const one = { status };
        keepPartArrived(record(), part('DELIVERED'), one, []);
        assert.deepEqual(one, { status, receivedQty: 2, consumedQty: 2 });

        const sent = part(status);
        keepPartsArrived(record(), record(part('DELIVERED')).items, record(sent).items, []);
        assert.deepEqual([sent.receivedQty, sent.consumedQty], [2, 2]);

        const exact = { status: 'RECEIVED' };
        keepPartArrived(record(), part('RESERVED'), exact, []);
        assert.deepEqual(exact, { status: 'RECEIVED' });
    }
});
