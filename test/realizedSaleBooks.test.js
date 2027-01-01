import test from 'node:test';
import assert from 'node:assert/strict';
import { soldPart, bookedFigures } from '../shared/realizedSale.js';

const lines = [
    { lineId: 'l1', qty: 10, net: 1000, vat: 140, wht: 10 },
    { lineId: 'l2', qty: 10, net: 1000, vat: 0, wht: 10 },
];
const part = (lineId, qty, net, vat, wht) => ({ lineId, qty, net, vat, wht });
const invoice = (...parts) => ({ parts });
const order = (extra) => ({ status: 'MANUFACTURING', lines, invoices: [], ...extra });
const inCents = (x) => Math.round(x * 100);
const three = [
    invoice(part('l1', 4, 400, 56, 4)),
    invoice(part('l1', 6, 600, 84, 6), part('l2', 3, 300, 0, 3)),
    invoice(part('l2', 7, 700, 0, 7)),
];
const figures = (a) => [a.net, a.vat, a.gross, a.wht];

test('the example of the task', () => {
    const sold = soldPart(order({ invoices: [invoice(part('l1', 10, 1000, 140, 10))] }));
    assert.equal(sold.state, 'part');
    assert.deepEqual(figures(sold), [1000, 140, 1140, 10]);
    assert.deepEqual(sold.share, [1, 0]);
    assert.deepEqual(sold.rest, { net: 1000, vat: 0, gross: 1000, wht: 10 });
    assert.deepEqual(bookedFigures({ sold, lineCosts: [500, 700], paid: 100, receivable: 2020 }),
        { revenue: 1000, outputVat: 140, withheld: 10, cost: 500, profit: 500, inProgress: 700, openOrder: 990 });
});

test('rule 1: a rejected order is not sold', () => {
    const sold = soldPart(order({ status: 'REJECTED', closed: true, hasNumber: true, invoices: three }));
    assert.equal(sold.state, 'none');
    assert.deepEqual(figures(sold), [0, 0, 0, 0]);
    assert.deepEqual(sold.share, [0, 0]);
    assert.deepEqual(sold.rest, { net: 2000, vat: 140, gross: 2140, wht: 20 });
});

test('rule 2: goods that left with only a part invoiced', () => {
    for (const status of ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']) {
        const sold = soldPart(order({ status, invoices: [three[0]] }));
        assert.equal(sold.state, 'all');
        assert.deepEqual(figures(sold), [2000, 140, 2140, 20]);
        assert.deepEqual(sold.share, [1, 1]);
    }
});

test('rule 2: a closed contract counts as all', () => {
    assert.equal(soldPart(order({ closed: true })).state, 'all');
});

test('rule 3: a record from before', () => {
    assert.equal(soldPart(order({ status: 'INVOICED' })).state, 'all');
    assert.equal(soldPart(order({ hasNumber: true })).state, 'all');
    assert.equal(soldPart(order()).state, 'none');
});

test('rule 4: a single-invoice order', () => {
    assert.equal(soldPart(order({ single: true, invoices: [three[0]] })).state, 'all');
    assert.equal(soldPart(order({ single: true })).state, 'none');
});

test('rule 5: lines that cost nothing do not matter', () => {
    const free = [...lines, { lineId: 'f', qty: 2, net: 0, vat: 0, wht: 0 }];
    const sold = soldPart(order({ lines: free, invoices: three }));
    assert.equal(sold.state, 'all');
    assert.deepEqual(sold.share, [1, 1, 1]);
    assert.equal(soldPart(order({ lines: [free[2]], invoices: three })).state, 'part');
});

test('rule 6: shares are capped, unknown lines count in the sums only', () => {
    const sold = soldPart(order({ invoices: [invoice(part('l1', 15, 1500, 210, 15), part('zz', 1, 5, 0, 0))] }));
    assert.equal(sold.state, 'part');
    assert.deepEqual(sold.share, [1, 0]);
    assert.equal(sold.net, 1505);
    assert.equal(sold.rest.net, 495);
    const empty = soldPart(order({ lines: [{ lineId: 'e', qty: 0, net: 5 }], invoices: [invoice(part('e', 1, 5, 0, 0))] }));
    assert.deepEqual(empty.share, [0]);
});

test('invoiced in three parts: each step and the full order', () => {
    const steps = [1, 2, 3].map((n) => soldPart(order({ invoices: three.slice(0, n) })));
    assert.deepEqual(steps.map((s) => s.state), ['part', 'part', 'all']);
    assert.deepEqual(steps.map(figures), [[400, 56, 456, 4], [1300, 140, 1440, 13], [2000, 140, 2140, 20]]);
    assert.deepEqual(steps.map((s) => s.share), [[0.4, 0], [1, 0.3], [1, 1]]);
    for (const s of steps) assert.equal(s.net + s.rest.net, 2000);
    for (const status of ['INVOICED', 'DELIVERED']) {
        assert.deepEqual(figures(soldPart(order({ status, invoices: three }))), figures(steps[2]));
    }
});

test('one invoice cancelled in between', () => {
    const sold = soldPart(order({ invoices: [three[0], three[2]] }));
    assert.equal(sold.state, 'part');
    assert.deepEqual(figures(sold), [1100, 56, 1156, 11]);
    assert.deepEqual(sold.share, [0.4, 0.7]);
});

test('rules 7 to 9: another currency', () => {
    const sold = soldPart(order({ invoices: [invoice(part('l1', 1, 100.01, 14, 1))] }));
    const books = bookedFigures({ sold, rate: 50.5, lineCosts: [500, 700], paid: 0, receivable: 0 });
    assert.deepEqual(books,
        { revenue: 5050.51, outputVat: 707, withheld: 50.5, cost: 50, profit: 5000.51, inProgress: 1150, openOrder: -5707.01 });
});

test('money is exact and half a cent rounds up', () => {
    const sold = soldPart(order({ invoices: [invoice(part('l1', 1, 0.1, 1.005, 0), part('l1', 1, 0.2, 0, 0))] }));
    assert.equal(sold.net, 0.3);
    assert.equal(sold.vat, 1.01);
    assert.equal(bookedFigures({ sold: { net: 0.01 }, rate: 0.5 }).revenue, 0.01);
});

test('rule 8: the cost is rounded once and a third is a third', () => {
    const thirds = [{ lineId: 'a', qty: 3, net: 3 }, { lineId: 'b', qty: 3, net: 3 }];
    const sold = soldPart(order({ lines: thirds, invoices: [invoice(part('a', 1, 1, 0, 0), part('b', 1, 1, 0, 0))] }));
    assert.equal(bookedFigures({ sold, lineCosts: [0.015, 0] }).cost, 0.01);
    assert.equal(bookedFigures({ sold, lineCosts: [0.008, 0.008] }).cost, 0.01);
});

test('rule 10 on random orders', () => {
    let state = 7;
    const random = (n) => {
        state = (state * 48271) % 2147483647;
        return state % n;
    };
    for (let run = 0; run < 500; run++) {
        const made = Array.from({ length: 1 + random(4) }, (_, i) => (
            { lineId: `l${i}`, qty: 1 + random(9), net: random(100000) / 100, vat: random(10000) / 100, wht: random(1000) / 100 }));
        const invoices = Array.from({ length: random(3) }, () => invoice(
            ...made.map((l) => part(l.lineId, random(l.qty + 1), random(50000) / 100, random(5000) / 100, random(500) / 100))));
        const sold = soldPart(order({ lines: made, invoices }));
        const lineCosts = made.map(() => random(100000) / 100);
        const paid = random(100000) / 100;
        const receivable = random(100000) / 100;
        const b = bookedFigures({ sold, rate: 1 + random(5000) / 100, lineCosts, paid, receivable });
        const totalCost = lineCosts.reduce((t, c) => t + inCents(c), 0);
        assert.equal(inCents(b.cost) + inCents(b.inProgress), totalCost);
        assert.equal(inCents(paid) + inCents(receivable) + inCents(b.withheld) + inCents(b.inProgress),
            inCents(b.openOrder) + inCents(b.outputVat) + inCents(b.profit) + totalCost);
    }
});

test('odd and unreadable input: no throw, nothing changed', () => {
    const odd = [undefined, null, 5, 'x', [], {}, { lines: 'x', invoices: {} },
        { lines: [null, 1, { qty: 'x', net: NaN, vat: Infinity }], invoices: [null, { parts: [null, {}] }, {}] }];
    for (const input of odd) {
        assert.doesNotThrow(() => soldPart(input));
        assert.doesNotThrow(() => bookedFigures(input));
        assert.doesNotThrow(() => bookedFigures({ sold: soldPart(input), lineCosts: input, rate: input }));
    }
    assert.deepEqual(soldPart(odd.at(-1)).share, [0]);
    const input = order({ invoices: three });
    const before = structuredClone(input);
    const sold = soldPart(input);
    const soldBefore = structuredClone(sold);
    bookedFigures({ sold, lineCosts: [1, 2] });
    assert.deepEqual(input, before);
    assert.deepEqual(sold, soldBefore);
});
