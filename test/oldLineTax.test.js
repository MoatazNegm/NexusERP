// t224: a line stored without a tax percent is invoiced with 14%; a stored 0 and a line that is invoiced already keep their percent (shared/oldLineTax.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { withOldLineTax } from '../shared/oldLineTax.js';
import { issueInvoice, correctInvoice, voidInvoice, invoiceState } from '../shared/orderInvoices.js';
import { orderVatOwedLE, soldOf } from '../shared/orderMoney.js';
import { quote } from '../shared/invoiceParts.js';

const line = (id, more = {}) => ({ id, description: 'part ' + id, quantity: 10, unit: 'pcs', pricePerUnit: 100, ...more });
const order = (items, more = {}) => ({ id: 'o', status: 'LOGGED', items, logs: [], ...more });
const ctx = (status = 'LOGGED') => ({ today: '2027-01-01', now: '2027-01-01T10:00:00.000Z', user: 'u', rate: 1, status, single: false, locked: false, random: () => 0.5, isTaken: () => false });
const old = (items, more = {}) => order(items, { status: 'DELIVERED', invoiceNumber: 'INV-261201-111', invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: 1000, invoiceVatLE: 0, invoiceGrossLE: 1000, ...more });

test('missing, null and blank are 14; 0, "0" and 5 stay; the order given is not changed', () => {
    const o = order([line('a'), line('b', { taxPercent: null }), line('c', { taxPercent: ' ' }), line('d', { taxPercent: 0 }), line('e', { taxPercent: '0' }), line('f', { taxPercent: 5 })]), was = JSON.stringify(o);
    assert.deepEqual(withOldLineTax(o, []).items.map(l => l.taxPercent), [14, 14, 14, 0, '0', 5]);
    assert.equal(JSON.stringify(o), was);
    const whole = order([line('d', { taxPercent: 0 })]);
    assert.equal(withOldLineTax(whole, []), whole);
    for (const odd of [null, undefined, {}, { items: null }, { items: [null, 'x', 3] }]) assert.equal(withOldLineTax(odd, []), odd);
});
test('issue: the screen and the invoice say 14%, the line keeps it', () => {
    const o = order([line('a'), line('z', { taxPercent: 0, quantity: 1 })]);
    const s = invoiceState(o);
    assert.deepEqual([s.value.gross, s.open], [1240, 1240]);
    const r = issueInvoice(o, { lines: [{ lineId: 'a', qty: 4 }], seen: s.seen, amount: 456 }, ctx());
    assert.deepEqual([r.ok, r.invoice.vat, r.invoice.amount, r.taxGiven, o.items.map(l => l.taxPercent)], [true, 56, 456, ['part a'], [14, 0]]);
    const rest = issueInvoice(o, {}, ctx());
    assert.deepEqual([rest.invoice.amount, rest.full, rest.taxGiven, o.invoiceVatLE], [784, true, [], 140]);
});
test('a refused invoice changes nothing', () => {
    const o = order([line('a')]), was = JSON.stringify(o);
    assert.equal(issueInvoice(o, { lines: [{ lineId: 'a', qty: 11 }] }, ctx()).ok, false);
    assert.equal(issueInvoice(o, { lines: [] }, ctx()).ok, false);
    assert.equal(JSON.stringify(o), was);
});
test('an invoice from before keeps its figures; a line beside it is taxed', () => {
    const o = old([line('a'), line('b', { quantity: 1 })], { status: 'LOGGED', invoices: [{ id: 'i', number: 'N', amount: 1000, net: 1000, vat: 0, wht: 10, rate: 1, netLE: 1000, vatLE: 0, grossLE: 1000, issueDate: '2026-12-01', dueDate: '2026-12-31', parts: [{ lineId: 'a', qty: 10, pricePerUnit: 100, taxPercent: 0, net: 1000, vat: 0, wht: 10 }] }] });
    assert.deepEqual(withOldLineTax(o, o.invoices).items.map(l => l.taxPercent), [undefined, 14]);
    const r = issueInvoice(o, {}, ctx());
    assert.deepEqual([r.invoice.amount, o.invoices[0].amount, 'taxPercent' in o.items[0], o.items[1].taxPercent], [114, 1000, false, 14]);
    const whole = old([line('a')]), state = invoiceState(whole);
    assert.deepEqual([state.value.gross, state.open, state.full], [1000, 0, true]);
});
test('voided or corrected, the next invoice has 14%', () => {
    const v = old([line('a')], { status: 'INVOICED' });
    assert.equal(voidInvoice(v, { reason: 'x' }, ctx('INVOICED')).ok, true);
    assert.equal('taxPercent' in v.items[0], false);
    assert.equal(issueInvoice(v, {}, ctx()).invoice.amount, 1140);
    const c = old([line('a')]), before = orderVatOwedLE(c, soldOf(c, [c]), 140);
    const r = correctInvoice(c, { reason: 'x', amount: 1140 }, ctx('DELIVERED'));
    assert.deepEqual([r.ok, r.invoice.vat, r.replaced.vatLE, c.creditNotes[0].grossLE, r.taxGiven, c.items[0].taxPercent], [true, 140, 0, 1000, ['part a'], 14]);
    assert.deepEqual([before, orderVatOwedLE(c, soldOf(c, [c]), 140)], [140, 140]);
});
test('goods gone, one line invoiced: the VAT of the other counts with 14%', () => {
    const o = order([line('a', { taxPercent: 14 }), line('b')], { status: 'DELIVERED' });
    issueInvoice(o, { lines: [{ lineId: 'a', qty: 10 }] }, ctx('DELIVERED'));
    delete o.items[1].taxPercent;
    assert.equal(orderVatOwedLE(o, soldOf(o, [o]), 280), 280);
});
test('the figures while the user types are those of the server', () => {
    const o = order([line('a')]), ask = [{ lineId: 'a', qty: 3 }];
    assert.equal(quote(withOldLineTax(o, []), [], ask).amount, issueInvoice(o, { lines: ask }, ctx()).invoice.amount);
});
