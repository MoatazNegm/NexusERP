import test from 'node:test';
import assert from 'node:assert/strict';
import { closingValue, rateRounding } from '../shared/contractClosing.js';

test('three orders: each one rounded, then added', () => {
    assert.deepEqual(closingValue([{ amount: 33.33, rate: 50.25 }, { amount: 44.45, rate: 50.25 }, { amount: 21.31, rate: 50.25 }]), { amount: 99.09, home: 4979.27 });
});
test('a long list does not drift, rate 1 when there is none', () => {
    assert.deepEqual(closingValue(Array.from({ length: 1000 }, () => ({ amount: 0.1 }))), { amount: 100, home: 100 });
});
test('a cent that only rounding took', () => {
    assert.equal(rateRounding({ owed: [{ amount: 50, home: 100.01 }], paid: [{ amount: 50, home: 100 }] }), 0.01);
});
test('not paid in full in its own currency', () => {
    assert.equal(rateRounding({ owed: [{ amount: 50, home: 100.01 }], paid: [{ amount: 49.99, home: 100 }] }), 0);
});
test('a gap that rounding cannot explain', () => {
    const owed = [{ amount: 50, home: 100.02 }];
    assert.equal(rateRounding({ owed, paid: [{ amount: 50, home: 100 }] }), 0);
    assert.equal(rateRounding({ owed, paid: [{ amount: 50, home: 100, figures: 3 }] }), 0.02);
});
