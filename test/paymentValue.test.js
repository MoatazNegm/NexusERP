import test from 'node:test';
import assert from 'node:assert/strict';
import { homeValue, splitValue } from '../shared/paymentValue.js';

test('a part of what is open: amount x rate', () => assert.equal(homeValue({ amount: 20, rate: 47.3, open: 50, openHome: 2365 }), 946));
test('the last part takes the cent that is left', () => assert.equal(homeValue({ amount: 29.97, rate: 47.3, open: 29.97, openHome: 1417.59 }), 1417.59));
test('never less than amount x rate', () => assert.equal(homeValue({ amount: 29.97, rate: 47.3, open: 29.97, openHome: 1417.57 }), 1417.58));
test('a rest that is real money stays open', () => assert.equal(homeValue({ amount: 29.97, rate: 47.3, open: 29.97, openHome: 1500 }), 1417.58));
test('wallet and cash add up to the value', () => {
    assert.deepEqual(splitValue({ amount: 30, rate: 47.3, home: 1419, fromWallet: 10, credit: 2000 }), { wallet: 473, cash: 946 });
    assert.deepEqual(splitValue({ amount: 30, rate: 47.3, home: 1419, fromWallet: 0, credit: 2000 }), { wallet: 0, cash: 1419 });
});
test('all out of the wallet', () => assert.deepEqual(splitValue({ amount: 29.97, rate: 47.3, home: 1417.59, fromWallet: 29.97, credit: 1417.58 }), { wallet: 1417.58, cash: 0 }));
