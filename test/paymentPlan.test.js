// The time plans behind "Accounts receivable" and "Accounts payable" of the Finance Dashboard (t279, t280): shared/paymentPlan.js. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_PARTS, planPeriods, receivablePlan, payablePlan } from '../shared/paymentPlan.js';
import { allPurchasesWithMoney } from '../shared/supplierPos.js';
import { computePayables, computeReceivables } from '../shared/arap.js';

const TODAY = '2027-03-01', DONE = [{ status: 'DELIVERED', timestamp: '2027-01-01T08:00:00Z' }]; // a Monday
const customers = [{ id: 'c1', name: 'Customer 1' }, { id: 'c2', name: 'Customer 2' }], suppliers = [{ id: 's1', name: 'Supplier 1' }, { id: 's2', name: 'Supplier 2' }];
const opening = (accountKey, amount) => ({ id: accountKey + amount, type: 'OPENING', accountKey, amount, date: '2020-01-01T00:00:00Z' });
const order = (id, customerName, paid, more) => ({ id, internalOrderNumber: 'INT-' + id, customerName, status: 'LOGGED', items: [{ id: 'l' + id, quantity: 10, pricePerUnit: 100, taxPercent: 0 }], payments: paid ? [{ amount: paid }] : [], ...more });
const bill = (id, dueDate, toPay) => ({ id, number: 'N' + id, issueDate: '2027-01-01', dueDate, toPay });
// the schedule input of each order as server.js makes it (scheduleInputs), with the invoices given here
const receivable = (orders, invoices = {}, ledger = []) => {
    const db = { orders, ledger, customers }, receivables = computeReceivables(orders, ledger, customers);
    const inputs = receivables.byOrder.map(r => ({ orderId: r.orderId, orderNumber: r.internalOrderNumber, reference: '', rate: 1, committed: r.committed, received: r.paid, invoices: invoices[r.orderId] || [] }));
    const text = JSON.stringify([db, inputs]), plan = receivablePlan({ inputs, receivables, db, today: TODAY, slaDays: 30, now: Date.parse(TODAY + 'T12:00:00Z') });
    assert.equal(JSON.stringify([db, inputs]), text, 'nothing is changed'); assert.equal(plan.total, receivables.total); whole(plan);
    return plan;
};
const payable = (parts, more = {}) => {
    const db = { orders: [order('o', 'Customer 1', 0, { items: [{ id: 'l', quantity: 1, pricePerUnit: 1, components: parts }] })], suppliers, ledger: [], supplierPayments: [], supplierInvoices: [], ...more };
    const text = JSON.stringify(db), payables = computePayables(db), plan = payablePlan({ purchases: allPurchasesWithMoney(db), payables, db, today: TODAY });
    assert.equal(JSON.stringify(db), text, 'nothing is changed'); assert.equal(plan.total, payables.total); whole(plan);
    return plan;
};
const cents = (x) => Math.round(x * 100), whole = (p) => { assert.equal(Object.values(p.parts).reduce((t, s) => t + cents(s.amount), 0), cents(p.total)); assert.equal(p.lines.reduce((t, l) => t + cents(l.amount), 0), cents(p.total)); };
const seen = (p) => Object.fromEntries(Object.entries(p.parts).filter(([, s]) => s.count).map(([k, s]) => [k, s.amount]));
const part = (id, supplierId, poNumber, more) => ({ id, supplierId, supplierName: supplierId ? 'Supplier ' + supplierId.slice(1) : 'Somebody', poNumber, source: 'PROCUREMENT', status: 'ORDERED', quantity: 10, unitCost: 10, taxPercent: 0, description: id, ...more });

test('the periods: a week ends on Friday, a month on its last day', () => {
    assert.deepEqual(planPeriods('2027-03-01'), { week: '2027-03-05', month: '2027-03-31', next: '2027-04-30' }); // Monday
    assert.deepEqual(planPeriods('2027-03-05'), { week: '2027-03-05', month: '2027-03-31', next: '2027-04-30' }); // Friday
    assert.deepEqual(planPeriods('2027-03-06'), { week: '2027-03-12', month: '2027-03-31', next: '2027-04-30' }); // Saturday
    assert.deepEqual(planPeriods('2027-12-30'), { week: '2027-12-31', month: '2027-12-31', next: '2028-01-31' });
    assert.deepEqual(planPeriods('2028-01-31'), { week: '2028-02-04', month: '2028-01-31', next: '2028-02-29' }); // a week into the next month, a leap year
});
test('each invoice stands in the period of its due date, earliest first, and only with what is open of it', () => {
    const p = receivable([order('a', 'Customer 1', 150), order('b', 'Customer 2')], { a: [bill(1, '2027-02-28', 200), bill(2, '2027-03-01', 100), bill(3, '2027-03-05', 100), bill(4, '2027-03-06', 100), bill(5, '2027-03-31', 100), bill(6, '2027-04-01', 100), bill(7, '2027-05-01', 100)] });
    assert.deepEqual(seen(p), { overdue: 50, week: 200, month: 200, next: 100, later: 100, undated: 1200 });
    assert.deepEqual(p.lines.map(l => l.invoice || l.number), ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'INT-b', 'INT-a']); assert.equal(p.lines[0].days, 1);
    assert.deepEqual(p.lines[0], { part: 'overdue', name: 'Customer 1', number: 'INT-a', reference: '', orderIds: ['a'], invoice: 'N1', dueDate: '2027-02-28', amount: 50, days: 1 });
});
test('an order without an invoice has no due date; its payment days being over is said, as on the pie', () => {
    const p = receivable([order('a', 'Customer 1', 0, { status: 'DELIVERED', logs: DONE }), order('b', 'Customer 1')]);
    assert.deepEqual(p.lines.map(l => [l.part, l.number, l.late]), [['undated', 'INT-a', true], ['undated', 'INT-b', undefined]]);
});
test('opening balances and credit are lines of their own, never netted without a word', () => {
    const p = receivable([order('a', 'Customer 1', 1300), order('b', 'Customer 1', 200), order('c', 'Customer 2', 1500)], {}, [opening('AR:c1', 70), opening('AR:c2', -20)]);
    // Customer 1 paid 300 too much on one order, which the account sets off; what Customer 2 paid too much has nothing to be set off against
    assert.deepEqual(p.lines.map(l => [l.part, l.why, l.name, l.amount, l.orderIds]), [['undated', undefined, 'Customer 1', 800, ['b']], ['openings', 'opening', 'Customer 1', 70, undefined], ['credit', 'opening', 'Customer 2', -20, undefined], ['credit', 'overpaid', 'Customer 1', -300, ['a']]]);
    assert.equal(p.total, 550);
});
test('a contract: its call-offs count, its own invoice counts, one from before the invoice list does not count twice', () => {
    const root = (id) => order(id, 'Customer 1', 0, { blanketOrder: true }), call = order('call', 'Customer 1', 0, { blanketContractId: 'root' });
    const before = receivable([root('root'), call], { root: [bill('old-1', '2027-02-01', 1000)] });
    assert.deepEqual(before.lines.map(l => [l.number, l.amount]), [['INT-call', 1000]]);
});
test('more money taken off an order than it had is owed besides its value', () => {
    const p = receivable([order('a', 'Customer 1', 0, { surplusMovedToWallet: 40.5, surplusMovedToWalletLE: 40.5 })]);
    assert.deepEqual(p.lines.map(l => [l.part, l.number, l.amount]), [['undated', 'INT-a', 1000], ['undated', 'INT-a', 40.5]]);
});
test('suppliers: invoices by due date, a PO without an invoice, one without a supplier record, opening balances', () => {
    const invoice = { id: 'i', supplierId: 's1', poNumber: 'P1', number: 'F1', amount: 40, net: 40, vat: 0, issueDate: '2027-01-01', netDays: 30, dueDate: '2027-01-31', parts: [{ lineId: 'o::x', description: 'x', unit: 'pcs', qty: 4, pricePerUnit: 10, taxPercent: 0, net: 40, vat: 0 }] };
    const p = payable([part('x', 's1', 'P1'), part('y', 's2', 'P2'), part('z', '', 'P3')], { supplierInvoices: [invoice], ledger: [opening('AP:s2', 15), opening('AP:s1', -5)] });
    assert.deepEqual(p.lines.map(l => [l.part, l.name, l.number || '', l.invoice || '', l.amount, l.poKeys?.[0] || '']), [['overdue', 'Supplier 1', 'P1', 'F1', 40, 's1|P1'], ['undated', 'Supplier 2', 'P2', '', 100, 's2|P2'], ['undated', 'Somebody', '', '', 100, ''], ['undated', 'Supplier 1', 'P1', '', 60, 's1|P1'], ['openings', 'Supplier 2', '', '', 15, ''], ['credit', 'Supplier 1', '', '', -5, '']]);
    assert.equal(p.lines[0].days, 29);
});
test('the cent a PO on several orders is rounded by has a line, so the parts still add up to the account', () => {
    const small = (id) => order(id, 'Customer 1', 0, { items: [{ id: 'l' + id, quantity: 1, pricePerUnit: 1, components: [part('p' + id, 's1', 'P', { quantity: 1, unitCost: 0.125 })] }] });
    const p = payable([], { orders: [small('a'), small('b')] }); // 0.13 + 0.13 in the account, 0.25 as one PO
    assert.deepEqual(seen(p), { undated: 0.25, rounding: 0.01 }); assert.equal(p.total, 0.26);
});
test('empty or odd stored data: an answer with zeros, never an error', () => {
    for (const p of [receivable([]), payable([], { orders: [], suppliers: undefined, ledger: undefined, supplierPayments: undefined, supplierInvoices: undefined }), payable([null, 7], { suppliers: [null] })]) { assert.equal(p.total, 0); assert.deepEqual(p.lines, []); assert.deepEqual(Object.keys(p.parts), PLAN_PARTS); }
});
