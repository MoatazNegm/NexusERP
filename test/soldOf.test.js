// t224: soldOf / isRealizedSale of shared/orderMoney.js: which orders are realized, by their invoices
import test from 'node:test';
import assert from 'node:assert/strict';
import { soldOf, soldInBooks, isRealizedSale } from '../shared/orderMoney.js';
import { issueInvoice } from '../shared/orderInvoices.js';

const line = (id, more) => ({ id, quantity: 10, pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', ...more });
const order = (more) => ({ id: 'o1', customerName: 'Alpha', status: 'WAITING_SUPPLIERS', items: [line('a'), line('b', { taxPercent: 0 })], logs: [], ...more });
const issue = (o, lines) => assert.equal(issueInvoice(o, { lines }, { today: '2027-01-04', now: '2027-01-04T09:00:00Z', user: 'u', rate: 1, status: o.status, single: false, locked: false, random: Math.random }).ok, true);

test('orders without an invoice list keep the old rule', () => {
    for (const status of ['INVOICED', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']) assert.equal(isRealizedSale(order({ status })), true, status);
    for (const status of ['LOGGED', 'IN_HOLD', 'ISSUE_INVOICE', undefined]) { assert.equal(isRealizedSale(order({ status })), false, String(status)); assert.equal(isRealizedSale(order({ status, invoiceNumber: 'INV-1' })), true, 'number'); }
    assert.equal(isRealizedSale(order({ status: 'REJECTED', invoiceNumber: 'INV-1' })), false); assert.equal(isRealizedSale(null), false); assert.equal(isRealizedSale({}), false);
    const root = order({ id: 'r', internalOrderNumber: 'R-1', blanketOrder: true, contractClosed: true, invoiceNumber: 'INV-9' }), call = order({ blanketContractId: 'r' }); assert.equal(isRealizedSale(call, [root, call]), true); assert.equal(isRealizedSale(call), false); assert.equal(isRealizedSale(root, [root]), true);
});
test('a part, all of it, on hold, delivered; the 1% only when it is kept back', () => {
    const o = order({ items: [null, line('a'), line('b', { taxPercent: 0 })] }); issue(o, [{ lineId: 'a', qty: 5 }]); let s = soldOf(o); assert.deepEqual([s.state, s.net, s.vat, s.wht, s.share], ['part', 500, 70, 0, [0, 0.5, 0]]); assert.equal(isRealizedSale(o), false); assert.equal(soldOf({ ...o, appliesWithholdingTax: true }).wht, 5); assert.equal(soldOf({ ...o, status: 'REJECTED' }).state, 'none');
    assert.deepEqual(soldInBooks(o, s, [0, 300, 200], 100, 2040), { revenue: 500, outputVat: 70, withheld: 0, cost: 150, profit: 350, inProgress: 350, openOrder: 1570 });
    assert.equal(soldOf({ ...o, status: 'INVOICED' }).state, 'part', 'the list decides'); assert.equal(soldOf({ ...o, status: 'IN_HOLD', statusBeforeHold: 'DELIVERED' }).state, 'all'); assert.equal(soldOf({ ...o, status: 'IN_HOLD', statusBeforeHold: 'MANUFACTURING' }).state, 'part'); assert.equal(soldOf({ ...o, status: 'DELIVERED' }).net, 2000);
    issue(o, null); s = soldOf(o); assert.deepEqual([s.state, s.net, s.vat, s.share], ['all', 2000, 140, [0, 1, 1]]); assert.equal(isRealizedSale(o), true);
});
