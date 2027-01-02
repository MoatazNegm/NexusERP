// Half a cent of an order value is rounded up, as by hand; what was settled at the older figure stays settled (t271). Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReceivables, orderCommitmentGrossAP, orderCommittedLE, orderReceivableLE, orderWhtAmountAP } from '../shared/arap.js';
import { orderFigures, quote } from '../shared/invoiceParts.js';

const order = (price, more = {}) => ({ id: 'o', internalOrderNumber: 'N1', customerName: 'Made up', status: 'LOGGED', items: [{ id: 'l', quantity: 1, pricePerUnit: price, taxPercent: 5 }], ...more });
const usd = { currency: 'USD', conversionRate: 47.3 };
const row = (o) => { const r = computeReceivables([o]).byOrder[0]; assert.equal(orderReceivableLE(o, [o]), r.receivable); return [r.committed, r.paid, r.receivable, r.overpaid]; };
const paid = (...amounts) => ({ payments: amounts.map(amount => ({ amount })) });

test('4.30 and 5% are 4.515 and so 4.52', () => {
    assert.equal(orderCommitmentGrossAP(order(4.3)), 4.52);
    assert.deepEqual(row(order(4.3)), [4.52, 0, 4.52, 0]);
    assert.deepEqual(row(order(4.3, paid(4.52))), [4.52, 4.52, 0, 0]);
    assert.deepEqual(row(order(4.3, paid(3))), [4.52, 3, 1.52, 0]);
});
test('every price up to 2,000.00 at 14%, 5% and 2 pieces, against whole-number arithmetic', () => {
    for (let c = 1; c <= 200000; c++) for (const [qty, tax] of [[1, 14], [2, 5]]) {
        const o = { items: [{ quantity: qty, pricePerUnit: c / 100, taxPercent: tax }] }, by100 = BigInt(c * qty * (100 + tax));
        assert.equal(orderCommitmentGrossAP(o), Number((by100 + 50n) / 100n) / 100, `${qty} x ${c / 100} at ${tax}%`);
    }
});
test('in foreign currency: the value, then its L.E. at the rate, each rounded once', () => {
    assert.deepEqual(row(order(4.3, usd)), [213.8, 0, 213.8, 0]); // 4.52 x 47.3 = 213.796
    const at = { ...usd, conversionRate: 47.5 }, small = (more) => ({ ...order(0.09, { ...at, ...more }), items: [{ id: 'l', quantity: 1, pricePerUnit: 0.09, taxPercent: 0 }] });
    assert.deepEqual(row(small()), [4.28, 0, 4.28, 0]); // 4.275
    assert.deepEqual(row(small(paid(0.09))), [4.28, 4.28, 0, 0]);
});
test('the 1% withholding: half a cent up, so the customer owes no cent too much', () => {
    const o = { ...order(1, { appliesWithholdingTax: true }), items: [0.42, 0.04, 0.04].map((pricePerUnit, i) => ({ id: 'l' + i, quantity: 1, pricePerUnit, taxPercent: 14 })) }; // 0.57 less 0.005
    assert.equal(orderWhtAmountAP(o), 0.01); assert.deepEqual(row(o), [0.56, 0, 0.56, 0]); assert.equal(orderFigures(o).wht, 0.01);
    assert.deepEqual(row({ ...o, ...paid(0.57) }), [0.57, 0.57, 0, 0]); // paid at the older figure
});
test('an order paid or invoiced at the older figure owes no cent more', () => {
    assert.deepEqual(row(order(4.3, paid(4.51))), [4.51, 4.51, 0, 0]);
    assert.deepEqual(row(order(4.3, { ...usd, ...paid(4.51) })), [213.32, 213.32, 0, 0]);
    assert.deepEqual(row(order(4.3, { ...usd, payments: [{ amount: 4.51, amountLE: 213.32 }] })), [213.32, 213.32, 0, 0]);
    assert.deepEqual(row(order(4.3, paid(4.5))), [4.52, 4.5, 0.02, 0]);
    const invoices = [{ id: 'v', number: 'I1', amount: 4.51, net: 4.3, vat: 0.21, wht: 0, issueDate: '2027-01-01', dueDate: '2027-01-31', parts: [{ lineId: 'l', qty: 1, pricePerUnit: 4.3, taxPercent: 5, net: 4.3, vat: 0.21, wht: 0 }] }];
    assert.deepEqual(row(order(4.3, { status: 'INVOICED', invoices })), [4.51, 0, 4.51, 0]);
});
test('a contract closed at the older figures leaves no cent open on its call-offs', () => {
    const root = { ...order(1000, paid(9.02)), id: 'r', internalOrderNumber: 'R', blanketOrder: true, contractClosed: true, closedDeliveredGross: 9.02, status: 'FULFILLED' };
    const call = (id) => ({ ...order(4.3), id, internalOrderNumber: id, blanketContractId: 'r' });
    const { byOrder, total } = computeReceivables([root, call('c1'), call('c2')]);
    assert.equal(total, 0); assert.deepEqual(byOrder.map(r => r.receivable), [0, 0, 0]);
    const open = computeReceivables([{ ...root, ...paid(6) }, call('c1'), call('c2')]);
    assert.deepEqual(open.byOrder.map(r => r.receivable), [0, 0, 3.03]);
});
test('a new invoice says what the order owes', () => {
    assert.equal(orderFigures(order(4.3)).gross, 4.52);
    const q = quote(order(4.3), []); assert.deepEqual([q.net, q.vat, q.amount], [4.3, 0.22, 4.52]);
});
test('odd stored figures read as before', () => {
    assert.equal(orderCommitmentGrossAP({ items: [{ quantity: '2', pricePerUnit: '10', taxPercent: null }] }), 20);
    assert.equal(orderCommittedLE({ items: [] }), 0);
    assert.deepEqual(row(order(4.3, { conversionRate: 'x', payments: [null, { amount: 'x' }].filter(Boolean) })), [4.52, 0, 4.52, 0]);
});
test('a supplier PO keeps the rounding of the payables, so its value, its invoices and Accounts payable agree', async () => {
    const { allPurchasesWithMoney } = await import('../shared/supplierPos.js'), { computePayables } = await import('../shared/arap.js');
    const part = { id: 'a', supplierId: 's', poNumber: 'P', source: 'PROCUREMENT', status: 'ORDERED', description: 'd', quantity: 5, unitCost: 0.86, taxPercent: 5 };
    const db = { orders: [{ id: 'o', status: 'LOGGED', items: [{ id: 'l', components: [part] }] }], supplierPayments: [], supplierInvoices: [] };
    const [po] = allPurchasesWithMoney(db); assert.equal(po.committed, computePayables(db).total);
    assert.equal(quote(po.state.basis, []).amount, po.committed);
});
test('the payments of a PO as rows add up to the money received, the cent of a half cent on the last one', async () => {
    const { receivedRowsLE } = await import('../shared/arap.js'), rows = (...amounts) => receivedRowsLE({ ...order(100, { ...usd, conversionRate: 47.5 }), payments: amounts.map(amount => ({ amount })) }).map(r => Math.round(r.le * 1e6) / 1e6);
    assert.deepEqual(rows(0.09), [4.28]); assert.deepEqual(rows(2, 4), [95, 190]); assert.deepEqual(rows(), []);
});
