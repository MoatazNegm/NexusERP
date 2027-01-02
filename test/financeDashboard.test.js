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
test('an order on hold is late as in the status before the hold', () => {
    const logs = [{ status: 'DELIVERED', timestamp: '2026-12-01T00:00:00Z' }];
    assert.deepEqual(orders([input('a', 100, 0), { status: 'IN_HOLD', statusBeforeHold: 'DELIVERED', logs }]), { overdue: [100, 100, 'a'] });
    assert.deepEqual(orders([input('a', 100, 0), { status: 'IN_HOLD', statusBeforeHold: 'LOGGED', logs }]), { not_due: [100, 0, 'a'] });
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
// 300 POs: each invoice and payment is read a few times, not once for every PO (5,000 POs took 5 seconds, on every refresh of the screen)
test('the work grows with the number of POs, not with its square', () => {
    const N = 300; let reads = 0;
    const counted = (row, key) => { const v = row[key]; return Object.defineProperty(row, key, { enumerable: true, get: () => { reads += 1; return v; } }); };
    const orderOf = (i) => ({ id: 'o' + i, internalOrderNumber: 'N' + i, status: 'WAITING_SUPPLIERS', items: [{ id: 'l', components: [{ id: 'c' + i, supplierId: 's', supplierName: 's', poNumber: 'P' + i, source: 'PROCUREMENT', status: 'ORDERED', description: 'd', quantity: 1, unitCost: 100, taxPercent: 0 }] }] });
    const each = (f) => Array.from({ length: N }, (_, i) => f(i));
    const db = { orders: each(orderOf), supplierPayments: each(i => counted({ id: 'p' + i, supplierId: 's', amount: 40, date: '2027-02-01', allocations: [{ componentId: 'c' + i, orderId: 'o' + i, amount: 40 }] }, 'id')),
        supplierInvoices: each(i => counted({ id: 'v' + i, supplierId: 's', poNumber: 'P' + i, number: 'F' + i, amount: 100, net: 100, vat: 0, issueDate: '2027-01-01', dueDate: '2027-02-01', parts: [{ lineId: `o${i}::c${i}`, qty: 1, pricePerUnit: 100, taxPercent: 0, net: 100, vat: 0 }] }, 'supplierId')) };
    const { overdue } = purchasesByPaymentState(allPurchasesWithMoney(db), TODAY);
    assert.deepEqual([overdue.count, overdue.amount, overdue.late], [N, 60 * N, 60 * N]);
    assert.ok(reads < 40 * N, `${reads} reads for ${N} POs`);
});
test('a supplier PO without a recorded invoice is never late, however old it is and however long its goods are here', () => {
    const part = (id, status) => ({ id, supplierId: 's1', supplierName: 's1', poNumber: id, source: 'PROCUREMENT', status, description: id, quantity: 1, receivedQty: status === 'RECEIVED' ? 1 : 0, unitCost: 100, taxPercent: 0, procurementStartedAt: '2020-01-01T00:00:00Z', statusUpdatedAt: '2020-02-01T00:00:00Z' });
    const order = { id: 'o', internalOrderNumber: 'N', status: 'FULFILLED', orderDate: '2020-01-01', paymentSlaDays: 1, logs: [{ status: 'DELIVERED', timestamp: '2020-03-01T00:00:00Z' }], items: [{ id: 'l', components: [part('A', 'ORDERED'), part('B', 'RECEIVED'), part('C', 'RECEIVED')] }] };
    const db = { orders: [order], supplierInvoices: [], supplierPayments: [{ id: 'p', supplierId: 's1', amount: 30, date: '2020-04-01', allocations: [{ componentId: 'C', orderId: 'o', amount: 30 }] }] };
    assert.deepEqual(seen(purchasesByPaymentState(allPurchasesWithMoney(db), TODAY)), { not_due: [270, 0, 's1|A', 's1|B', 's1|C'] });
});
test('the rows of Supplier POs find their slice, also a PO somebody numbered "N/A" next to one without a number', async () => {
    const { poKeyOfRow } = await import('../shared/supplierPos.js');
    const part = (id, poNumber) => ({ id, supplierId: 's1', supplierName: 's1', ...(poNumber ? { poNumber } : {}), source: 'PROCUREMENT', status: 'ORDERED', description: id, quantity: 1, unitCost: 100, taxPercent: 0 });
    const keys = allPurchasesWithMoney({ orders: [{ id: 'o', internalOrderNumber: 'N', status: 'LOGGED', items: [{ id: 'l', components: [part('A', 'N/A'), part('B'), part('C', 'P1')] }] }], supplierInvoices: [], supplierPayments: [] }).map(p => p.key);
    const row = (num, more = '') => poKeyOfRow({ id: `o__s1__${num}${more}`, orderId: 'o', supplierId: 's1', poNumber: num === 'NO_PO' ? 'N/A' : num });
    assert.deepEqual([row('N/A'), row('NO_PO'), row('P1')].sort(), keys.sort()); assert.equal(row('NO_PO', '__kept_rv'), row('NO_PO'));
});
