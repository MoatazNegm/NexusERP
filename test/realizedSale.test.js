// t224: shared/realizedSale.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { soldPart, bookedFigures } from '../shared/realizedSale.js';
const c = (x) => Math.round(x * 100), l = (lineId, qty, net, vat, wht = Math.round(net) / 100) => ({ lineId, qty, net, vat, wht }), inv = (...parts) => ({ parts });
const two = [l('a', 10, 1000, 140, 10), l('b', 10, 1000, 0, 10)], input = (m) => ({ status: 'WAITING_SUPPLIERS', closed: false, single: false, hasNumber: false, lines: two, invoices: [], ...m });
const full = { state: 'all', net: 2000, vat: 140, gross: 2140, wht: 20, share: [1, 1], rest: { net: 0, vat: 0, gross: 0, wht: 0 } }, none = { state: 'none', net: 0, vat: 0, gross: 0, wht: 0, share: [0, 0], rest: { net: 2000, vat: 140, gross: 2140, wht: 20 } };

test('1 the example', () => {
    const i = input({ invoices: [inv(l('a', 10, 1000, 140, 10))] }), snap = structuredClone(i), s = soldPart(i); assert.deepEqual(s, { state: 'part', net: 1000, vat: 140, gross: 1140, wht: 10, share: [1, 0], rest: { net: 1000, vat: 0, gross: 1000, wht: 10 } }); assert.deepEqual(i, snap);
    assert.deepEqual(bookedFigures({ sold: s, rate: 1, lineCosts: [500, 700], paid: 100, receivable: 2020 }), { revenue: 1000, outputVat: 140, withheld: 10, cost: 500, profit: 500, inProgress: 700, openOrder: 990 });
});
test('2 three parts step by step; full is the order, once', () => {
    const p = [inv(l('a', 3, 300, 42, 3)), inv(l('a', 7, 700, 98, 7), l('b', 1, 100, 0, 1)), inv(l('b', 9, 900, 0, 9))]; assert.deepEqual([1, 2, 3].map(k => { const s = soldPart(input({ invoices: p.slice(0, k) })); return [s.state, s.net, s.vat, s.wht, s.share]; }), [['part', 300, 42, 3, [0.3, 0]], ['part', 1100, 140, 11, [1, 0.1]], ['all', 2000, 140, 20, [1, 1]]]);
    assert.deepEqual(soldPart(input({ invoices: p, status: 'INVOICED' })), full); assert.deepEqual(soldPart(input({ invoices: p, status: 'DELIVERED' })), full, 'not twice'); assert.equal(soldPart(input({ invoices: [p[0], p[2]] })).net, 1200, 'one cancelled in between');
});
test('3 the goods left, a settled contract, a cancelled order', () => {
    for (const status of ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']) for (const invoices of [[], [inv(l('a', 1, 100, 14, 1))]]) assert.deepEqual(soldPart(input({ status, invoices })), full);
    assert.deepEqual(soldPart(input({ closed: true })), full); assert.deepEqual(soldPart(input({ closed: true, invoices: [inv(l('a', 1, 100, 14, 1))] })), full);
    assert.deepEqual(soldPart(input({ status: 'REJECTED', closed: true, hasNumber: true, invoices: [inv(l('a', 1, 100, 14, 1))] })), none);
});
test('4 records from before; an order invoiced and then grown', () => {
    assert.deepEqual(soldPart(input()), none); for (const m of [{ status: 'INVOICED' }, { hasNumber: true }, { status: 'IN_HOLD', hasNumber: true }]) assert.deepEqual(soldPart(input(m)), full);
    const s = soldPart(input({ status: 'INVOICED', hasNumber: true, invoices: [inv(l('a', 10, 1000, 140, 10))] })); assert.deepEqual([s.state, s.net], ['part', 1000], 'the list decides once it is there'); assert.deepEqual(soldPart(input({ invoices: [null, 'x'] })), none);
});
test('5 one-invoice orders', () => { assert.deepEqual(soldPart(input({ single: true, invoices: [inv(l('a', 1, 100, 14, 1))] })), full); assert.deepEqual(soldPart(input({ single: true })), none); });
test('6 free lines, lines of nothing, unknown lines', () => {
    const lines = [l('a', 2, 20, 0, 0.2), l('f', 5, 0, 0, 0), l('z', 0, 0, 0, 0)]; assert.deepEqual(soldPart(input({ lines, invoices: [inv(l('a', 2, 20, 0, 0.2))] })).share, [1, 1, 1]);
    const s = soldPart(input({ lines, invoices: [inv(l('a', 1, 10, 0, 0.1), l('f', 1, 0, 0, 0))] })); assert.deepEqual([s.state, s.share], ['part', [0.5, 0.2, 0]]);
    const g = soldPart(input({ invoices: [inv(l('gone', 5, 50, 7, 0.5), l('a', 20, 100, 14, 1))] })); assert.deepEqual([g.state, g.net, g.vat, g.wht, g.share], ['part', 150, 21, 1.5, [1, 0]]);
    assert.equal(soldPart(input({ lines: [l('f', 5, 0, 0, 0)], invoices: [inv(l('f', 5, 0, 0, 0))] })).state, 'part');
});
test('7 other currency, costs in L.E., loss', () => {
    const s = soldPart(input({ lines: [l('a', 3, 100, 14, 1)], invoices: [inv(l('a', 1, 33.33, 4.67, 0.33))] })), b = bookedFigures({ sold: s, rate: 47.337, lineCosts: [10000], paid: 0, receivable: 5349.08 });
    assert.deepEqual([b.revenue, b.outputVat, b.withheld, b.cost, b.inProgress, b.profit], [1577.74, 221.06, 15.62, 3333.33, 6666.67, -1755.59]); assert.equal(b.openOrder, 3565.9);
    assert.equal(bookedFigures({ sold: s, rate: 0, lineCosts: [3], paid: 0, receivable: 0 }).revenue, 33.33);
    // the cost is rounded once: 3 x 3.333... is 10.00, never 9.99
    const three = ['a', 'b', 'd'].map(x => l(x, 3, 30, 0, 0.3)), t = soldPart(input({ lines: three, invoices: [inv(...three.map(x => l(x.lineId, 1, 10, 0, 0.1)))] })), k = bookedFigures({ sold: t, rate: 1, lineCosts: [10, 10, 10], paid: 0, receivable: 0 }); assert.deepEqual([k.cost, k.inProgress, k.profit], [10, 20, 20]);
});
test('8 all and none in the books', () => {
    assert.deepEqual(bookedFigures({ sold: soldPart(input({ status: 'DELIVERED' })), rate: 1, lineCosts: [500, 700.005], paid: 1500, receivable: 620 }), { revenue: 2000, outputVat: 140, withheld: 20, cost: 1200.01, profit: 799.99, inProgress: 0, openOrder: 0 });
    assert.deepEqual(bookedFigures({ sold: soldPart(input()), rate: 1, lineCosts: [500, 700], paid: 100, receivable: 2020 }), { revenue: 0, outputVat: 0, withheld: 0, cost: 0, profit: 0, inProgress: 1200, openOrder: 2120 });
});
test('9 odd input never throws, no NaN', () => {
    for (const i of [undefined, null, {}, { lines: 'x', invoices: 5 }, { lines: [null, {}], invoices: [{}, { parts: [null, {}] }] }, { status: 5, lines: [l('a', 'x', 'y', null, undefined)], invoices: [inv(l('a', 1, NaN, 1, 1))] }]) { const s = soldPart(i); assert.ok(['none', 'part', 'all'].includes(s.state)); assert.equal(/null|NaN/.test(JSON.stringify([s, bookedFigures({ sold: s, rate: 'x', lineCosts: null, paid: undefined, receivable: 'q' }), bookedFigures({ sold: s, lineCosts: [null, 'z'] })])), false); }
});
test('10 random: both sides of the books are equal, sold and rest are the order', () => {
    let seed = 3; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, cent = (m) => Math.round(rnd() * m) / 100;
    for (let k = 0; k < 3000; k++) {
        const lines = Array.from({ length: 1 + rnd() * 4 | 0 }, (_, i) => l('x' + i, 1 + rnd() * 9 | 0, cent(1e6), cent(1e5))), invoices = Array.from({ length: rnd() * 3 | 0 }, () => inv(...lines.filter(() => rnd() < 0.5).map(x => { const q = 1 + rnd() * x.qty | 0; return l(x.lineId, q, Math.round(x.net * q / x.qty * 100) / 100, Math.round(x.vat * q / x.qty * 100) / 100); })));
        const s = soldPart(input({ lines, invoices, status: ['LOGGED', 'INVOICED', 'DELIVERED'][rnd() * 3 | 0] })), lineCosts = lines.map(() => rnd() * 5000), paid = cent(1e6), receivable = cent(1e6), b = bookedFigures({ sold: s, rate: rnd() < 0.5 ? 1 : 47.337, lineCosts, paid, receivable });
        assert.equal(c(paid) + c(receivable) + c(b.withheld) + c(b.inProgress), c(b.openOrder) + c(b.outputVat) + c(b.profit) + c(b.cost) + c(b.inProgress)); assert.equal(c(b.cost) + c(b.inProgress), Math.round(lineCosts.reduce((t, x) => t + x, 0) * 100));
        for (const m of ['net', 'vat', 'wht']) assert.equal(c(s[m]) + c(s.rest[m]), lines.reduce((t, x) => t + c(x[m]), 0)); assert.equal(c(s.gross), c(s.net) + c(s.vat)); assert.ok(s.share.length === lines.length && s.share.every(x => x >= 0 && x <= 1));
        for (const o of [s, s.rest, b]) for (const v of Object.values(o)) if (typeof v === 'number') assert.equal(v, Math.round(v * 100) / 100);
    }
});
