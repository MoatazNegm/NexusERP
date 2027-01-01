// Finance Dashboard: shared/financeDashboard.js. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ordersByPaymentState, purchasesByPaymentState } from '../shared/financeDashboard.js';
import { allPurchasesWithMoney } from '../shared/supplierPos.js';

const TODAY = '2027-03-01', now = Date.parse('2027-03-01T12:00:00Z'), ctx = { today: TODAY, slaDays: 30, now };
const inv = (id, toPay, dueDate) => ({ id, number: id, issueDate: '2027-01-01', dueDate, toPay });
const input = (orderId, committed, received, invoices = []) => ({ orderId, orderNumber: orderId, reference: '', rate: 1, committed, received, invoices });
const seen = (slices) => Object.fromEntries(Object.entries(slices).filter(([, s]) => s.count).map(([k, s]) => [k, [s.amount, s.late, ...(s.orderIds || s.poKeys)]]));
const orders = (...rows) => seen(ordersByPaymentState(rows.map(r => r[0]), rows.map(([i, o]) => ({ id: i.orderId, status: 'LOGGED', ...o })), ctx));

test('each order is in one slice, paid in full first, then overdue, partly paid, not due', () => {
    assert.deepEqual(orders([input('a', 100, 100, [inv('1', 100, '2027-01-31')])], [input('b', 100, 20, [inv('2', 60, '2027-02-28')])], [input('c', 100, 20)], [input('d', 100, 0, [inv('3', 100, TODAY)])]),
        { fully_paid: [100, 0, 'a'], overdue: [80, 40, 'b'], partially_paid: [80, 0, 'c'], not_due: [100, 0, 'd'] });
});
test('a contract is counted only with what is invoiced on it', () => {
    assert.deepEqual(orders([input('root', 0, 0), { blanketOrder: true }], [input('call', 100, 0), {}]), { not_due: [100, 0, 'call'] });
    assert.deepEqual(orders([input('root', 50, 0, [inv('1', 50, '2027-02-01')]), { blanketOrder: true }]), { overdue: [50, 50, 'root'] });
});
test('an order without a price is not shown as paid', () => assert.deepEqual(orders([input('a', 0, 0), {}]), { not_due: [0, 0, 'a'] }));
test('an order from before the invoices is late after its payment days, also once the goods have left', () => {
    const logs = [{ status: 'INVOICED', timestamp: '2027-01-01T00:00:00Z' }];
    for (const status of ['INVOICED', 'HUB_RELEASED', 'WAITING_GOVE', 'FULFILLED']) assert.deepEqual(orders([input('a', 100, 0), { status, logs }]), { overdue: [100, 100, 'a'] });
    assert.deepEqual(orders([input('a', 100, 0), { status: 'INVOICED', logs, paymentSlaDays: 90 }]), { not_due: [100, 0, 'a'] });
    assert.deepEqual(orders([input('a', 100, 0), { status: 'LOGGED', logs }]), { not_due: [100, 0, 'a'] });
});
test('many small amounts add up to the cent', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => [input('o' + i, 0.1, 0), {}]);
    assert.equal(orders(...rows).not_due[0], 100);
});
test('supplier POs of all suppliers, late by their invoices', () => {
    const part = (id, supplierId, poNumber) => ({ id, supplierId, supplierName: supplierId, poNumber, source: 'PROCUREMENT', status: 'ORDERED', description: id, quantity: 10, unitCost: 10, taxPercent: 0 });
    const order = { id: 'o', internalOrderNumber: 'N', status: 'WAITING_SUPPLIERS', items: [{ id: 'l', components: [part('a', 's1', 'P1'), part('b', 's1', 'P2'), part('c', 's2', 'P1')] }] };
    const invoice = (id, poNumber, dueDate, more) => ({ id, supplierId: 's1', poNumber, number: id, amount: 50, net: 50, vat: 0, issueDate: '2027-01-01', dueDate, parts: [{ lineId: poNumber === 'P1' ? 'o::a' : 'o::b', qty: 5, pricePerUnit: 10, taxPercent: 0, net: 50, vat: 0 }], ...more });
    const db = { orders: [order], supplierPayments: [{ id: 'p', supplierId: 's2', amount: 100, date: '2027-02-01', allocations: [{ componentId: 'c', orderId: 'o', amount: 100 }] }],
        supplierInvoices: [invoice('v1', 'P1', '2027-02-28'), invoice('v2', 'P2', '2027-02-28', { cancelled: { at: '2027-02-02', user: 'u', reason: 'r' } })] };
    const before = JSON.stringify(db);
    assert.deepEqual(seen(purchasesByPaymentState(allPurchasesWithMoney(db), TODAY)), { paid: [100, 0, 's2|P1'], overdue: [100, 50, 's1|P1'], not_due: [100, 0, 's1|P2'] });
    assert.equal(JSON.stringify(db), before);
});
