// An order whose units were all returned owes nothing, also when it has bought parts (t271). Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReceivables, orderCommitmentGrossAP, orderReceivableLE } from '../shared/arap.js';
import { ordersByPaymentState } from '../shared/financeDashboard.js';

const part = { id: 'p', quantity: 10, unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's', poNumber: 'P1' };
const line = (o) => ({ id: 'l', quantity: 10, pricePerUnit: 100, taxPercent: 14, components: [part], ...o });
const order = (...items) => ({ id: 'o', internalOrderNumber: 'N1', customerName: 'Made up', status: 'DELIVERED', items });
const owed = (o) => computeReceivables([o]).total;

test('all units returned: nothing is owed for the parts that were bought', () => {
    const o = order(line({ alteredQty: 0 }), line({ id: 'l2', alteredQty: 0 }));
    assert.deepEqual([orderCommitmentGrossAP(o), orderReceivableLE(o, [o]), owed(o)], [0, 0, 0]);
});
test('and it is in no slice of the finance dashboard, paid or not', () => {
    const o = order(line({ alteredQty: 0 })), ctx = { today: '2027-03-01', slaDays: 30, now: Date.parse('2027-03-01') };
    for (const received of [0, 300]) assert.deepEqual(Object.values(ordersByPaymentState([{ orderId: 'o', committed: 0, received, invoices: [] }], [o], ctx)).map(s => s.count), [0, 0, 0, 0]);
});
test('one line returned: the other lines are owed as before', () => {
    assert.equal(owed(order(line({ alteredQty: 0 }), line())), 1140);
    assert.equal(owed(order(line({ pricePerUnit: 0, alteredQty: 0 }), line({ pricePerUnit: 0, components: [{ ...part, quantity: 4 }] }))), 200);
});
test('an order without a price still counts the cost of its parts, and a line without a quantity still counts one unit', () => {
    assert.equal(owed(order(line({ pricePerUnit: 0 }))), 500);
    assert.equal(owed(order(line({ pricePerUnit: 0, quantity: 0 }))), 500);
    assert.equal(owed(order(line({ quantity: 0 }))), 114);
});
