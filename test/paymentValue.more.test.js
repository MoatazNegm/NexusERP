import test from 'node:test';
import assert from 'node:assert/strict';
import { homeValue, splitValue } from '../shared/paymentValue.js';

const value = (amount, rate, open, openHome) => homeValue({ amount, rate, open, openHome });
const split = (amount, rate, home, fromWallet, credit) => splitValue({ amount, rate, home, fromWallet, credit });
const both = (wallet, cash) => ({ wallet, cash });

test('amount, open and openHome are rounded first', () => {
    assert.equal(value(29.9699999, 47.3, 29.970001, 1417.5899999), 1417.59);
    assert.equal(value(0.1 + 0.2, 47.3, 0.3, 14.2), 14.2);
    assert.equal(value(1.005, 2, 5, 10), 2.02);
});

test('an amount of 0 or below has its plain value', () => {
    assert.ok(Object.is(value(0, 47.3, 0, 0.1), 0));
    assert.ok(Object.is(value(-0, 47.3, -0, 0.1), 0));
    assert.ok(Object.is(value(-0.001, 47.3, 0, 0.1), 0));
    assert.equal(value(-29.97, 47.3, -29.97, -1417.57), -1417.58);
});

test('less than half a cent of the order currency is taken, exactly that much is not', () => {
    assert.equal(value(10, 47.3, 10, 473.23), 473.23);
    assert.equal(value(10, 47.3, 10, 473.24), 473);
    assert.equal(value(10, 46, 10, 460.22), 460.22);
    assert.equal(value(10, 46, 10, 460.23), 460);
    assert.equal(value(10, 200, 10, 2000.99), 2000.99);
    assert.equal(value(10, 200, 10, 2001), 2000);
    assert.equal(value(10, 2, 10, 20.01), 20);
    assert.equal(value(10, 1, 10, 10.01), 10);
});

test('a payment below or above what is open has its plain value', () => {
    assert.equal(value(29.96, 47.3, 29.97, 1417.59), 1417.11);
    assert.equal(value(29.98, 47.3, 29.97, 1418.07), 1418.05);
});

test('the rate: missing, no number, 0 or below is 1; text counts', () => {
    for (const rate of [undefined, null, '', 'abc', NaN, Infinity, 0, -47.3, true, [47.3], {}]) assert.equal(value(12.5, rate, 20, 20), 12.5);
    assert.equal(value('20', '47.3', '50', '2365'), 946);
});

test('damaged values count as 0 and nothing throws', () => {
    const bad = [undefined, null, '', 'abc', '12,5', NaN, Infinity, -Infinity, true, false, [5], {}, 5n, Symbol('x'), () => 5, { valueOf() { throw new Error('no'); } }];
    for (const v of bad) {
        assert.equal(value(v, 47.3, 10, 473), 0);
        assert.equal(value(10, 47.3, v, 473.1), 473);
        assert.equal(value(10, 47.3, 10, v), 473);
        assert.deepEqual(split(v, 47.3, 473, 5, 1000), both(0, 0));
        assert.deepEqual(split(10, 47.3, v, 0, 1000), both(0, 0));
        assert.deepEqual(split(10, 47.3, 473, v, 1000), both(0, 473));
        assert.deepEqual(split(10, 47.3, 473, 10, v), both(0, 0));
    }
    for (const input of [undefined, null, 7, 'x']) {
        assert.equal(homeValue(input), 0);
        assert.deepEqual(splitValue(input), both(0, 0));
    }
    assert.ok(Number.isFinite(value(1e308, 1e308, 1e308, 1)));
});

test('large values keep their cents', () => {
    assert.equal(value(123456789.01, 47.3, 123456789.01, 5839506120.18), 5839506120.18);
    assert.deepEqual(split(100000000, 47.3, 4730000000.01, 0.01, 10), both(0.47, 4729999999.54));
});

test('split: the edges of the wallet part and of the credit', () => {
    assert.deepEqual(split(0, 47.3, 100, 5, 100), both(0, 0));
    assert.deepEqual(split(-30, 47.3, 1419, 5, 2000), both(0, 0));
    assert.deepEqual(split(30, 47.3, 1419, -5, 2000), both(0, 1419));
    assert.deepEqual(split(30, 47.3, 1419, 0.004, 2000), both(0, 1419));
    assert.deepEqual(split(30, 47.3, 1419, 99, 2000), both(1419, 0));
    assert.deepEqual(split(30, 47.3, 1419, 29.999999, 2000), both(1419, 0));
    assert.deepEqual(split(30, 47.3, 1419, 30, 1000), both(1000, 0));
    assert.deepEqual(split(30, 47.3, 1419, 30, -1), both(0, 0));
    assert.deepEqual(split(30, 47.3, 1419, 10, 100), both(100, 1319));
    assert.deepEqual(split(30, 47.3, 1419, 10, -100), both(0, 1419));
    assert.deepEqual(split(30, 47.3, 100, 10, 2000), both(473, 0));
    assert.deepEqual(split(30, 47.3, -5, 0, 2000), both(0, -5));
    assert.deepEqual(split(30, 47.3, -5, 30, 2000), both(-5, 0));
    assert.deepEqual(split(30, 47.3, -5, 10, 2000), both(473, 0));
    assert.deepEqual(split('30', '47.3', '1419', '10', '2000'), both(473, 946));
    assert.deepEqual(split(1, 1, 0.3, 0.1, 1), both(0.1, 0.2));
});

test('inputs are not changed and a second run gives the same', () => {
    const input = Object.freeze({ amount: '29.971', rate: 47.3, open: 29.97, openHome: 1417.59, home: 1417.59, fromWallet: 10, credit: 2000 });
    const copy = { ...input };
    assert.equal(homeValue(input), homeValue(input));
    assert.deepEqual(splitValue(input), splitValue(input));
    assert.deepEqual(input, copy);
});

// A second calculation in whole numbers: money in cents, the rate in ten-thousandths.
const random = (seed) => () => (seed = (seed * 48271) % 2147483647);
// The possible cents of amountCents x rate: one figure, or two when the product lies exactly on a half cent.
const products = (amountCents, rate4) => {
    const n = BigInt(amountCents) * BigInt(rate4);
    const down = Number(n / 10000n);
    const rest = n % 10000n;
    if (rest === 5000n) return [down, down + 1];
    return [rest > 5000n ? down + 1 : down];
};
const rates = [473000, 460000, 2000000, 10000, 20000, 14000, 5800, 508765, 1234567];
const cent = (figure) => Math.round(figure * 100);

test('random payments agree with whole-number arithmetic', () => {
    const next = random(7);
    for (let i = 0; i < 100000; i++) {
        const rate4 = rates[next() % rates.length];
        const amount = 1 + next() % (i % 2 ? 2000 : 10000000);
        const open = next() % 3 ? amount : amount + (next() % 3) - 1;
        const openHome = products(amount, rate4)[0] + (next() % 131) - 65;
        const got = cent(value(amount / 100, rate4 / 10000, open / 100, openHome / 100));
        const want = products(amount, rate4).map((plain) => {
            const over = openHome - plain;
            return amount === open && over > 0 && over * 20000 < rate4 ? openHome : plain;
        });
        assert.ok(want.includes(got), `${amount} ${rate4} ${open} ${openHome}: ${got} not ${want}`);

        const home = got;
        const fromWallet = [0, amount, next() % (amount + 1)][next() % 3];
        const credit = next() % (2 * home + 2);
        const parts = split(amount / 100, rate4 / 10000, home / 100, fromWallet / 100, credit / 100);
        const wallets = fromWallet === 0 ? [0] : fromWallet === amount ? [Math.min(home, credit)]
            : products(fromWallet, rate4).map((w) => Math.min(w, credit));
        const expected = wallets.map((w) => `${w} ${fromWallet === amount ? 0 : home - w}`);
        assert.ok(expected.includes(`${cent(parts.wallet)} ${cent(parts.cash)}`), `${amount} ${rate4} ${home} ${fromWallet} ${credit}: ${JSON.stringify(parts)} not ${expected}`);
    }
});

test('orders paid in parts: never less than amount x rate, and a rest under the limit is closed', () => {
    const next = random(11);
    for (let i = 0; i < 20000; i++) {
        const rate4 = rates[next() % rates.length];
        let open = 1 + next() % 100000;
        let openHome = products(open, rate4)[0];
        while (open > 0) {
            const amount = next() % 4 ? 1 + next() % open : open;
            const got = cent(value(amount / 100, rate4 / 10000, open / 100, openHome / 100));
            assert.ok(got >= products(amount, rate4)[0]);
            if (amount === open) {
                const left = openHome - got;
                assert.ok(left <= 0 || left * 20000 >= rate4, `left ${left} at ${rate4}`);
            }
            open -= amount;
            openHome -= got;
        }
    }
});
