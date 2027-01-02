import test from 'node:test';
import assert from 'node:assert/strict';
import { closingValue, rateRounding } from '../shared/contractClosing.js';

const value = (amount, home) => ({ amount, home });
const one = (amount, rate) => closingValue([{ amount, rate }]);
// One order owed and one payment, both of 50 in the order's currency.
const gapOf = (owedHome, paidHome, owedFigures, paidFigures) => rateRounding({
    owed: [{ amount: 50, home: owedHome, figures: owedFigures }],
    paid: [{ amount: 50, home: paidHome, figures: paidFigures }],
});

test('amounts are rounded one by one before they are added', () => {
    assert.deepEqual(closingValue([{ amount: 0.004 }, { amount: 0.004 }, { amount: 0.004 }]), value(0, 0));
    assert.deepEqual(closingValue([{ amount: 1.005 }, { amount: 1.005 }]), value(2.02, 2.02));
});

test('home: the rounded amount times the rate, rounded by itself', () => {
    // 0.014 is 0.01 first, then 100 times: 1, not 1.4
    assert.deepEqual(one(0.014, 100), value(0.01, 1));
    // two times 0.005 home is two times 0.01, not 0.01 in all
    assert.deepEqual(closingValue([{ amount: 0.01, rate: 0.5 }, { amount: 0.01, rate: 0.5 }]), value(0.02, 0.02));
    assert.deepEqual(one(0.01, 0.49), value(0.01, 0));
});

test('no drift: 0.1 and 0.2, large values, 1,000 entries', () => {
    assert.deepEqual(closingValue([{ amount: 0.1 }, { amount: 0.2 }]), value(0.3, 0.3));
    assert.deepEqual(closingValue(Array.from({ length: 1000 }, () => ({ amount: 0.1, rate: 3 }))), value(100, 300));
    assert.deepEqual(closingValue([{ amount: 1e11, rate: 2 }, { amount: 0.01 }]), value(100000000000.01, 200000000000.01));
});

test('negative values are rounded as the one rounding does and not floored', () => {
    assert.deepEqual(one(-1.005, 1), value(-1, -1));
    assert.deepEqual(one(-0.125, 1), value(-0.12, -0.12));
    assert.deepEqual(closingValue([{ amount: 10, rate: 2 }, { amount: -30, rate: 2 }]), value(-20, -40));
});

test('never -0', () => {
    for (const amount of [-0, -0.001, -0.004, '-0']) assert.deepEqual(one(amount, 5), value(0, 0));
    assert.deepEqual(one(-0.01, 0.001), value(-0.01, 0));
    assert.equal(gapOf(-0, 0), 0);
});

test('a rate that is missing, no number, 0 or below counts as 1', () => {
    for (const rate of [undefined, null, '', 'x', NaN, Infinity, -Infinity, 0, -0, -3, '0', '-2', true, {}, [4], 4n]) {
        assert.deepEqual(one(7, rate), value(7, 7), String(rate));
    }
    assert.deepEqual(one(7, '2.5'), value(7, 17.5));
    assert.deepEqual(one(1000, 0.001), value(1000, 1));
});

test('amounts written as text count, other values are 0', () => {
    assert.deepEqual(one('12.5', 2), value(12.5, 25));
    for (const amount of [undefined, null, '', 'x', '1,5', 'Infinity', NaN, Infinity, true, {}, [5], 5n]) {
        assert.deepEqual(one(amount, 2), value(0, 0), String(amount));
    }
});

test('lists that are no lists and entries that are no objects are left out', () => {
    for (const list of [undefined, null, 5, 'abc', {}, [], { length: 1, 0: { amount: 1 } }]) {
        assert.deepEqual(closingValue(list), value(0, 0));
        assert.equal(rateRounding({ owed: list, paid: list }), 0);
    }
    assert.deepEqual(closingValue([null, 5, 'x', undefined, true, { amount: 2 }]), value(2, 2));
    for (const input of [undefined, null, 5, 'x', {}]) assert.equal(rateRounding(input), 0);
    // what is left out brings no figure: 2 figures do not explain 2 cents
    const junk = [null, 5, 'x', undefined, true];
    assert.equal(rateRounding({ owed: [...junk, { amount: 1, home: 1.02 }], paid: [...junk, { amount: 1, home: 1 }] }), 0);
});

test('owed needs at least one entry', () => {
    const paid = [{ amount: 50, home: -0.01, figures: 9 }];
    assert.equal(rateRounding({ owed: [], paid }), 0);
    assert.equal(rateRounding({ owed: [null, 3], paid }), 0);
    assert.equal(rateRounding({ paid }), 0);
    assert.equal(rateRounding({ owed: [{}], paid }), 0.01);
});

test('paid in full in its own currency, to the cent', () => {
    const owed = [{ amount: 0.1, home: 1 }, { amount: 0.2, home: 1.01 }];
    const paid = (amount) => [{ amount, home: 2, figures: 2 }];
    assert.equal(rateRounding({ owed, paid: paid(0.3) }), 0.01);
    assert.equal(rateRounding({ owed, paid: paid(0.31) }), 0.01);
    assert.equal(rateRounding({ owed, paid: paid(0.29) }), 0);
    assert.equal(rateRounding({ owed, paid: [] }), 0);
    assert.equal(rateRounding({ owed }), 0);
});

test('no gap or more home money than owed: 0', () => {
    assert.equal(gapOf(100, 100, 9, 9), 0);
    assert.equal(gapOf(100, 100.01, 9, 9), 0);
    assert.equal(gapOf(100, 500, 9, 9), 0);
});

test('half a cent for each figure, exactly and one more', () => {
    assert.equal(gapOf(100.01, 100, 1, 0), 0); // 0.5 cent
    assert.equal(gapOf(100.01, 100, 1, 1), 0.01); // 1 cent, exactly
    assert.equal(gapOf(100.02, 100, 1, 1), 0);
    assert.equal(gapOf(100.01, 100, 2, 1), 0.01); // 1.5 cents
    assert.equal(gapOf(100.02, 100, 2, 1), 0);
    assert.equal(gapOf(100.02, 100, 2, 2), 0.02); // 2 cents, exactly
    assert.equal(gapOf(100.03, 100, 2, 2), 0);
});

test('figures: 1 when missing, whole, cut off, never below 0', () => {
    assert.equal(gapOf(100.01, 100), 0.01);
    assert.equal(gapOf(100.02, 100, '3', '1'), 0.02);
    assert.equal(gapOf(100.02, 100, 2.9, 1.9), 0); // 2 + 1
    for (const none of [0, -5, 0.9, -0.5, null, '', 'x', NaN, Infinity, true, {}]) {
        assert.equal(gapOf(100.01, 100, 1, none), 0, String(none));
        assert.equal(gapOf(100.01, 100, 2, none), 0.01, String(none));
    }
    // below 0 takes nothing from the figures of the others
    assert.equal(gapOf(100.01, 100, -5, 2), 0.01);
});

test('home money is read like every figure, payments may be below 0', () => {
    assert.equal(gapOf('100.01', '100'), 0.01);
    assert.equal(gapOf(0.01, 'x'), 0.01);
    assert.equal(rateRounding({
        owed: [{ amount: 50, home: 100.01 }],
        paid: [{ amount: 60, home: 120 }, { amount: -10, home: -20 }],
    }), 0.01);
    assert.equal(rateRounding({ owed: [{ amount: -5, home: -10 }], paid: [{ amount: -5, home: -10.01 }] }), 0.01);
});

test('1,000 entries', () => {
    const owed = Array.from({ length: 1000 }, () => ({ amount: 0.1, home: 0.1 }));
    const paid = (home) => [{ amount: 100, home }];
    assert.equal(rateRounding({ owed, paid: paid(99.99) }), 0.01);
    assert.equal(rateRounding({ owed, paid: paid(95) }), 5); // 500 cents of 500.5
    assert.equal(rateRounding({ owed, paid: paid(94.99) }), 0);
});

const freeze = (x) => {
    if (x && typeof x === 'object') Object.values(x).forEach(freeze);
    return Object.freeze(x);
};

test('inputs are not changed and the same answer comes twice', () => {
    const orders = freeze([{ amount: '33.333', rate: '0' }, { amount: -1.005, rate: 50.25 }]);
    assert.deepEqual(closingValue(orders), closingValue(orders));
    const input = freeze({ owed: [{ amount: '50', home: 100.01, figures: '1.5' }], paid: [{ amount: 50, home: 100 }] });
    assert.equal(rateRounding(input), 0.01);
    assert.equal(rateRounding(input), 0.01);
});

// A second calculation in whole numbers, against many made-up inputs (fixed seed).
let seed = 12345;
const random = (from, to) => {
    seed = (seed * 48271) % 2147483647;
    return from + (seed % (to - from + 1));
};
const floorDiv = (a, b) => a / b - (a % b < 0n ? 1n : 0n); // b above 0
const money = (c) => Number(c) / 100;

test('closingValue against BigInt on random orders', () => {
    for (let run = 0; run < 3000; run += 1) {
        let amount = 0n;
        let home = 0n;
        const orders = [];
        for (let i = random(0, 12); i > 0; i -= 1) {
            const a = random(-10000000, 10000000); // cents
            const r = random(1, 10000000); // ten thousandths
            orders.push({ amount: a / 100, rate: r / 10000 });
            const product = BigInt(a) * BigInt(r);
            let h = floorDiv(2n * product + 10000n, 20000n); // half goes up, as Math.round does
            // exactly half a cent: floating point decides, so the one rounding is the answer
            if ((2n * product) % 10000n === 0n && product % 10000n !== 0n) {
                h = BigInt(Math.round(((a / 100) * (r / 10000) + Number.EPSILON) * 100));
            }
            amount += BigInt(a);
            home += h;
        }
        assert.deepEqual(closingValue(orders), value(money(amount), money(home)), JSON.stringify(orders));
    }
});

test('rateRounding against BigInt on random contracts', () => {
    let found = 0;
    for (let run = 0; run < 20000; run += 1) {
        const sum = { owed: [0n, 0n], paid: [0n, 0n] };
        let figures = 0n;
        const list = (side, size, amounts, homes) => Array.from({ length: size }, (_, i) => {
            const f = random(-1, 4);
            sum[side][0] += BigInt(amounts[i]);
            sum[side][1] += BigInt(homes[i]);
            figures += BigInt(f === -1 ? 1 : f);
            return { amount: amounts[i] / 100, home: homes[i] / 100, ...(f === -1 ? {} : { figures: f }) };
        });
        const size = random(0, 5);
        const amounts = Array.from({ length: size }, () => random(-100000, 10000000));
        const homes = Array.from({ length: size }, () => random(-100000, 500000000));
        const owed = list('owed', size, amounts, homes);
        // paid: the same figures, a few cents beside
        const paid = list('paid', size, amounts.map((a) => a + random(-1, 2)), homes.map((h) => h - random(-2, 4)));
        const gap = sum.owed[1] - sum.paid[1];
        const ok = size > 0 && sum.paid[0] >= sum.owed[0] && gap > 0n && 2n * gap <= figures;
        found += ok ? 1 : 0;
        assert.equal(rateRounding({ owed, paid }), ok ? money(gap) : 0, JSON.stringify({ owed, paid }));
    }
    assert.ok(found > 1000, `only ${found} contracts with a rounding gap`);
});
