// An order settled when half a cent was still rounded down keeps that figure when something happens to it afterwards: one more payment, a payment taken
// back, an invoice, the close of its contract (t271). 4.30 and 5% are 4.515: 4.51 before, 4.52 now. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReceivables, contractValueLE, orderCommittedLE, orderKeepsAP, orderKeepsGrossAP, orderKeepsGrossLE } from '../shared/arap.js';
import { invoiceState, issueInvoice, correctInvoice } from '../shared/orderInvoices.js';
import { poDueLE } from '../shared/accountMoves.js';
import { orderPaidInLE, orderReceivableLE } from '../shared/arap.js';

const order = (paid = [], more = {}) => ({ id: 'o', internalOrderNumber: 'N1', customerName: 'Made up', status: 'IN_PRODUCT_HUB', items: [{ id: 'l', quantity: 1, pricePerUnit: 4.3, taxPercent: 5 }], payments: paid.map(amount => ({ amount })), ...more });
const ctx = { today: '2026-12-01', now: '2026-12-01T08:00:00Z', user: 'fin', rate: 1, status: 'IN_PRODUCT_HUB', random: Math.random, isTaken: () => false };
const usd = { currency: 'USD', conversionRate: 47.3 };

test('money above the value: counted from the figure the order stands at', () => {
    assert.equal(orderKeepsAP(order()), 4.52);
    assert.equal(orderKeepsAP(order([4.52])), 4.52);
    assert.equal(orderKeepsAP(order([50])), 4.52); // paid above the value in one go, now
    assert.equal(orderKeepsAP(order([4.51, 1])), 4.51);
    assert.equal(orderKeepsAP(order([2, 2.51, 1])), 4.51);
    assert.equal(orderKeepsAP(order([50, 1], { surplusMovedToWallet: 45.49, surplusMovedToWalletLE: 45.49 })), 4.51); // settled before, 1.00 more now
    assert.equal(orderKeepsAP(order([50, 1], { surplusMovedToWallet: 45.48, surplusMovedToWalletLE: 45.48 })), 4.52);
    assert.equal(orderKeepsAP(order([50], { surplusMovedToWallet: 45.49, surplusMovedToWalletLE: 45.49, paymentMovedToWallet: 4.51, status: 'REJECTED' })), 4.51); // cancelled
});
test('an order invoiced at the older figure keeps it when it is overpaid now', () => {
    const o = order([50]); issueInvoice(o, {}, ctx);
    for (const i of [o.invoices[0], o.invoices[0].parts[0]]) { if (i.amount) i.amount = 4.51; i.vat = 0.21; }
    assert.equal(orderKeepsAP(o), 4.51);
    assert.equal(orderCommittedLE(o), 4.51);
});
test('paid in full at the older figure and invoiced now: one amount on the invoice, the receivable and the money', () => {
    for (const more of [{}, usd]) {
        const o = order([4.51], more), done = issueInvoice(o, {}, { ...ctx, rate: more.conversionRate || 1 }), r = computeReceivables([o]).byOrder[0], s = invoiceState(o);
        assert.ok(done.ok, done.error);
        assert.deepEqual([done.invoice.amount, done.invoice.grossLE, r.receivable, s.open, s.value.gross], [4.51, r.committed, 0, 0, 4.51]);
        const again = correctInvoice(o, { reason: 'made up' }, { ...ctx, rate: more.conversionRate || 1, status: 'DELIVERED' });
        assert.equal(again.invoice.amount, 4.51);
    }
    const o = order(); assert.equal(issueInvoice(o, {}, ctx).invoice.amount, 4.52);
});
test('the 1% withholding of such an invoice is the one the receivable had', () => {
    const line = (id, price) => ({ id, quantity: 2, pricePerUnit: price, taxPercent: 5 }); // net 650.50, 1% 6.505: 6.50 before, 6.51 now
    const o = order([676.53], { appliesWithholdingTax: true, items: [line('a', 130.85), line('b', 143.45), line('c', 50.95)] });
    const { invoice } = issueInvoice(o, {}, ctx), r = computeReceivables([o]).byOrder[0];
    assert.deepEqual([Math.round((invoice.amount - invoice.wht) * 100) / 100, r.committed, r.receivable], [676.53, 676.53, 0]);
});
test('the L.E. of an invoice in foreign currency end on the same cent as the receivable', () => {
    const o = order([], { ...usd, items: [{ id: 'l', quantity: 1, pricePerUnit: 1662.15, taxPercent: 0 }] });
    assert.equal(issueInvoice(o, {}, { ...ctx, rate: 47.3 }).invoice.grossLE, 78619.7); // 78,619.695
    assert.equal(orderCommittedLE(o), 78619.7);
});
test('a call-off paid at the older figure is closed at it', () => {
    assert.deepEqual([orderKeepsGrossAP(order([4.51])), orderKeepsGrossAP(order([50])), orderKeepsGrossAP(order())], [4.51, 4.52, 4.52]);
    assert.deepEqual([orderKeepsGrossLE(order([4.51], usd)), orderKeepsGrossLE(order([], usd))], [213.32, 213.8]);
});
test('a contract filled at the older figure has no room for one more cent', () => {
    const k = (paid) => order(paid, { blanketOrder: true }), arap = { orderPaidInLE, orderReceivableLE };
    assert.deepEqual([contractValueLE(k([]), 1, 4.51), contractValueLE(k([]), 1, 4.5), contractValueLE(k([]), 1, 4.52)], [4.51, 4.52, 4.52]);
    assert.deepEqual([4.51, 4, 4.52].map(p => poDueLE(k([p]), [k([p])], arap)), [0, 0.52, 0]);
});
