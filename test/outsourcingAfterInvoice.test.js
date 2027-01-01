// t224: an invoiced order that becomes an outsourcing order
import test from 'node:test';
import assert from 'node:assert/strict';
import { issueInvoice, valueRefusal } from '../shared/orderInvoices.js';

const ctx = { today: '2027-01-04', now: '2027-01-04T09:00:00.000Z', user: 'u', rate: 1, status: 'LOGGED', single: false, locked: false, random: () => 0.5, isTaken: () => false };
const line = (id) => ({ id, description: id, quantity: 10, pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING' });
const order = () => ({ id: 'o1', currency: 'L.E.', logs: [], items: [line('a'), line('b')] });
const service = (o, only = () => true) => ({ ...o, items: o.items.map(l => (only(l) ? { ...l, productionType: 'OUTSOURCING' } : l)) });
const issue = (o, lines, random) => assert.equal(issueInvoice(o, { lines }, { ...ctx, random }).ok, true);
const refused = (answer) => {
    assert.equal(answer.ok, false);
    assert.equal(answer.status, 400);
    assert.match(answer.error, /Finance must void the invoices first/);
    assert.match(answer.errorAr, /المالية/);
};

test('no invoice: the order may become service-only', () => {
    assert.equal(valueRefusal(order(), service(order()), {}), null);
});

test('one invoice for everything: allowed', () => {
    const o = order(); issue(o, undefined, () => 0.1);
    assert.equal(valueRefusal(o, service(o), {}), null);
});

test('one part invoice: refused', () => {
    const o = order(); issue(o, [{ lineId: 'a', qty: 10 }], () => 0.1);
    refused(valueRefusal(o, service(o), {}));
});

test('two invoices that cover everything: refused', () => {
    const o = order(); issue(o, [{ lineId: 'a', qty: 10 }], () => 0.1); issue(o, undefined, () => 0.2);
    refused(valueRefusal(o, service(o), {}));
});

test('only some lines become a service: not touched', () => {
    const o = order(); issue(o, [{ lineId: 'a', qty: 4 }], () => 0.1);
    assert.equal(valueRefusal(o, service(o, l => l.id === 'b'), {}), null);
});

test('an order that was service-only already: not touched', () => {
    const o = service(order()); issue(o, [{ lineId: 'a', qty: 4 }], () => 0.1);
    assert.equal(valueRefusal(o, service(o), {}), null);
});
