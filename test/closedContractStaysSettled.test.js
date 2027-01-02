// A blanket contract that was closed and settled when half a cent was still rounded down stays settled; so do the orders paid at that time (t271). Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReceivables, orderReceivableLE } from '../shared/arap.js';

const order = (id, qty, price, tax, paid = [], more = {}) => ({ id, internalOrderNumber: `N-${id}`, customerName: 'Made up', status: 'DELIVERED', items: [{ id: `l${id}`, quantity: qty, pricePerUnit: price, taxPercent: tax }], payments: paid.map(amount => ({ amount })), ...more });
const root = (paid, moved, movedLE = moved, more = {}) => order('K', 1000, 10, 14, paid, { blanketOrder: true, contractClosed: true, status: 'FULFILLED', surplusMovedToWallet: moved, surplusMovedToWalletLE: movedLE, ...more });
const call = (id, qty, price, tax, paid, more = {}) => order(id, qty, price, tax, paid, { blanketContractId: 'K', ...more });
const open = (orders) => { const r = computeReceivables(orders); r.byOrder.forEach((x, i) => assert.equal(orderReceivableLE(orders[i], orders), x.receivable)); return r.byOrder.map(x => [x.receivable, x.overpaid]); };
const settled = (orders) => assert.deepEqual(open(orders), orders.map(() => [0, 0]));

test('an overpaid call-off of 4.515, closed at 4.51, does not open the paid call-off beside it', () => {
    settled([root([], 0), call('a', 1, 4.3, 5, [50]), call('b', 10, 10, 14, [68.51])]); // 118.51 paid, 118.51 settled
});
test('nor the contract, when its whole surplus went to the wallet', () => {
    settled([root([], 45.49, 45.49, { closedDeliveredGross: 4.51 }), call('a', 1, 4.3, 5, [50])]);
});
test('in foreign currency, where the cent is half a pound', () => {
    const usd = { currency: 'USD', conversionRate: 50.25 };
    settled([root([], 45.49, 2285.87, usd), call('a', 1, 4.3, 5, [50], usd)]); // 2,512.50 - 226.63
});
test('closed at the figure of today it stays settled too', () => {
    settled([root([], 45.48, 45.48, { closedDeliveredGross: 4.52 }), call('a', 1, 4.3, 5, [50])]);
    settled([root([], 0), call('a', 1, 4.3, 5, [50]), call('b', 10, 10, 14, [68.52])]);
});
test('only as many call-offs take the older figure as the money is short: no cent is left over', () => {
    settled([root([], 0), call('a', 1, 4.3, 5, [50]), call('b', 1, 4.3, 5, []), call('c', 10, 10, 14, [73.03])]); // 123.03 = 4.51 + 4.52 + 114
});
test('a contract that is really short shows what is owed', () => {
    assert.deepEqual(open([root([], 0), call('a', 1, 4.3, 5, [50]), call('b', 10, 10, 14, [60])]), [[0, 0], [0, 0], [8.51, 0]]);
});
