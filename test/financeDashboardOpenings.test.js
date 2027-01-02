// Opening balances on the Finance Dashboard (t271): shared/financeDashboard.js. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ordersByPaymentState, purchasesByPaymentState, openingsOf, withOpenings } from '../shared/financeDashboard.js';
import { allPurchasesWithMoney } from '../shared/supplierPos.js';
import { computePayables, computeReceivables } from '../shared/arap.js';

const TODAY = '2027-03-01', ctx = { today: TODAY, slaDays: 30, now: Date.parse('2027-03-01T12:00:00Z') };
const opening = (accountKey, amount, more) => ({ id: accountKey + amount, type: 'OPENING', category: 'Opening Balance', accountKey, amount, date: '2020-01-01T00:00:00Z', ...more });
const customers = [{ id: 'c1', name: 'Customer 1' }, { id: 'c2', name: 'Customer 2' }, { id: 'c3', name: 'Customer 3' }], suppliers = [{ id: 's1', name: 'Supplier 1' }, { id: 's2', name: 'Supplier 2' }];
const order = (id, customerName, paid) => ({ id, internalOrderNumber: id, customerName, status: 'LOGGED', items: [{ id: 'l' + id, quantity: 1, pricePerUnit: 100, taxPercent: 14, components: [{ id: 'p' + id, supplierId: 's1', supplierName: 'Supplier 1', poNumber: 'P' + id, source: 'PROCUREMENT', status: 'ORDERED', description: id, quantity: 1, unitCost: 50, taxPercent: 14 }] }], payments: paid ? [{ amount: paid }] : [] });
const board = (db) => {
    const inputs = computeReceivables(db.orders).byOrder.map(r => ({ orderId: r.orderId, rate: 1, committed: r.committed, received: r.paid, invoices: [] })), o = openingsOf(db);
    return [withOpenings(ordersByPaymentState(inputs, db.orders, ctx), o.customers), withOpenings(purchasesByPaymentState(allPurchasesWithMoney(db), TODAY), o.suppliers)];
};
const seen = (slices) => Object.fromEntries(Object.entries(slices).filter(([, s]) => s.count).map(([k, s]) => [k, [s.count, s.amount, s.late, ...s.openings.map(x => `${x.name} ${x.amount}`)]]));
const open = (slices) => Object.entries(slices).filter(([k]) => !['fully_paid', 'paid'].includes(k)).reduce((t, [, s]) => t + s.amount, 0);

test('an opening balance counts as not due, however old it is, next to the orders and never twice', () => {
    const db = { orders: [order('a', 'Customer 1', 0), order('b', 'Customer 2', 14)], customers, suppliers, ledger: [opening('AR:c1', 1000), opening('AR:c3', 250), opening('AP:s2', 700)], supplierPayments: [] };
    const text = JSON.stringify(db), [c, s] = board(db);
    assert.deepEqual(seen(c), { partially_paid: [1, 100, 0], not_due: [3, 1364, 0, 'Customer 1 1000', 'Customer 3 250'] });
    assert.deepEqual(seen(s), { not_due: [3, 814, 0, 'Supplier 2 700'] });
    assert.equal(open(c), computeReceivables(db.orders, db.ledger, customers).total); assert.equal(open(s), computePayables(db).total);
    assert.equal(JSON.stringify(db), text);
});
test('only what is still open of it: later opening entries of the account are added up', () => {
    const [c, s] = board({ orders: [], customers, suppliers, ledger: [opening('AR:c1', 1000), opening('AR:c1', -400), opening('AR:c2', 500), opening('AR:c2', -500), opening('AP:s1', 300), opening('AP:s1', -100)] });
    assert.deepEqual(seen(c), { not_due: [1, 600, 0, 'Customer 1 600'] }); assert.deepEqual(seen(s), { not_due: [1, 200, 0, 'Supplier 1 200'] });
});
test('the opposite sign is its own line below zero and takes nothing off the orders', () => {
    const db = { orders: [order('a', 'Customer 1', 0)], customers, suppliers, ledger: [opening('AR:c1', -40), opening('AP:s1', -7), opening('AP:s2', -3)], supplierPayments: [] }, [c, s] = board(db);
    assert.deepEqual(seen(c), { not_due: [1, 114, 0], credit: [1, -40, 0, 'Customer 1 -40'] }); assert.deepEqual(seen(s), { not_due: [1, 57, 0], credit: [2, -10, 0, 'Supplier 1 -7', 'Supplier 2 -3'] });
    assert.equal(open(c), computeReceivables(db.orders, db.ledger, customers).total); assert.equal(open(s), computePayables(db).total);
});
test('openings on wallets, PO wallets, cash, taxes and other entries are no debt of an order or a PO', () => {
    const ledger = ['CUST_SELF:c1', 'CUST_PROJECT:c1:P', 'PO:a', 'SUP_GEN:s1', 'BANK', 'TAX_VAT', 'LEDGER:x'].map(k => opening(k, 99)).concat([opening('AR:c1', 5, { type: 'ADDITION' }), { type: 'OPENING', amount: 5 }, null]);
    for (const slices of board({ orders: [], customers, suppliers, ledger })) assert.deepEqual(seen(slices), {});
});
test('a renamed customer, a deleted supplier and missing lists', () => {
    const [c, s] = board({ orders: [], customers: [null, { id: 'c1', name: 'New name' }], suppliers: [null], ledger: [opening('AR:c1', 10, { customerName: 'Old name' }), opening('AR:gone', 20, { customerName: 'Gone' }), opening('AP:gone', 30)] });
    assert.deepEqual([seen(c), seen(s)], [{ not_due: [2, 30, 0, 'New name 10', 'Gone 20'] }, { not_due: [1, 30, 0, 'Unknown 30'] }]);
    for (const slices of board({ orders: [] })) assert.deepEqual(seen(slices), {});
});
