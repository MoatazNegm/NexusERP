// t224: shared/paymentSchedule.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderSchedule, customerSchedule } from '../shared/paymentSchedule.js';
const inv = (id, toPay, issueDate, dueDate) => ({ id, number: 'INV-' + id, toPay, issueDate, dueDate });
const input = (more) => ({ orderId: 'o1', orderNumber: 'INT-1', reference: 'PO-77', rate: 1, committed: 1140, received: 0, invoices: [], ...more });
const T = '2027-02-10', c = (x) => Math.round(x * 100);
const brief = (s) => s.rows.map(r => [r.id, r.amount, r.received, r.outstanding, r.state, r.partly, r.days]);
const sums = (i, s) => { assert.equal(c(s.totals.outstanding) + c(s.totals.received), c(i.committed)); assert.equal(c(s.totals.outstanding), c(s.totals.overdue) + c(s.totals.notYetDue) + c(s.totals.notInvoiced));
    for (const r of [...s.rows, ...s.notInvoiced]) { assert.equal(c(r.received) + c(r.outstanding), c(r.amount)); for (const k of ['amount', 'received', 'outstanding']) assert.equal(r[k], Math.round(r[k] * 100) / 100); } };

test('1 money covers one and a half invoices', () => {
    const i = input({ received: 600, invoices: [inv('a', 400, '2027-01-01', '2027-01-31'), inv('b', 400, '2027-01-15', '2027-02-20')] }), snap = structuredClone(i), s = orderSchedule(i, T);
    assert.deepEqual(brief(s), [['a', 400, 400, 0, 'paid', false, 10], ['b', 400, 200, 200, 'due', true, 10]]);
    assert.deepEqual(s.notInvoiced, [{ orderId: 'o1', orderNumber: 'INT-1', reference: 'PO-77', amount: 340, received: 0, outstanding: 340 }]);
    assert.deepEqual(s.totals, { invoiced: 800, received: 600, overdue: 0, notYetDue: 200, notInvoiced: 340, outstanding: 540 }); assert.equal(s.overpaid, 0); assert.deepEqual(i, snap);
});
test('2 issued later, due earlier: paid first and listed first', () => {
    const s = orderSchedule(input({ received: 300, invoices: [inv('a', 500, '2027-01-01', '2027-03-31'), inv('b', 640, '2027-01-20', '2027-01-25')] }), T);
    assert.deepEqual(brief(s), [['b', 640, 300, 340, 'overdue', true, 16], ['a', 500, 0, 500, 'due', false, 49]]); assert.deepEqual(s.notInvoiced, []);
});
test('3 same due date: issue date, then number', () => {
    const s = orderSchedule(input({ received: 100, invoices: [inv('c', 100, '2027-01-05', '2027-02-10'), inv('b', 100, '2027-01-05', '2027-02-10'), inv('z', 100, '2027-01-04', '2027-02-10')] }), T);
    assert.deepEqual(s.rows.map(r => r.id), ['z', 'b', 'c']); assert.deepEqual(s.rows.map(r => r.state), ['paid', 'due', 'due']); assert.equal(s.rows[1].days, 0);
});
test('4 advance without an invoice; overpaid; negative', () => {
    let s = orderSchedule(input({ received: 200 }), T); assert.deepEqual(s.rows, []); assert.deepEqual([s.notInvoiced[0].received, s.notInvoiced[0].outstanding, s.totals.received, s.totals.outstanding], [200, 940, 200, 940]);
    s = orderSchedule(input({ received: 1500, invoices: [inv('a', 140, '2027-01-01', '2027-01-31')] }), T); assert.equal(s.overpaid, 360); assert.equal(s.totals.received, 1140); assert.equal(s.totals.outstanding, 0); assert.equal(s.notInvoiced[0].amount, 1000); assert.equal(s.rows[0].state, 'paid');
    s = orderSchedule(input({ received: -50 }), T); assert.equal(s.totals.outstanding, 1140); assert.equal(s.overpaid, 0);
});
test('5 one percent kept back, two tax rates: every invoice brings its own amount', () => {
    const i = input({ committed: 2120, received: 1200, invoices: [inv('a', 1130, '2027-01-01', '2027-01-31')] }), s = orderSchedule(i, T);
    assert.deepEqual(brief(s), [['a', 1130, 1130, 0, 'paid', false, 10]]); assert.deepEqual([s.notInvoiced[0].amount, s.notInvoiced[0].received, s.notInvoiced[0].outstanding], [990, 70, 920]); sums(i, s);
    const j = input({ committed: 2120, received: 565, invoices: [inv('a', 1130, '2027-01-01', '2027-01-31'), inv('b', 990, '2027-01-02', '2027-02-28')] }), u = orderSchedule(j, T); assert.deepEqual(brief(u), [['a', 1130, 565, 565, 'overdue', true, 10], ['b', 990, 0, 990, 'due', false, 18]]); assert.deepEqual(u.notInvoiced, []); sums(j, u);
});
test('6 other currency: L.E. rows add up to what the order commits', () => {
    const i = input({ rate: 47.3, committed: 4730, received: 1000, invoices: [inv('a', 40, '2027-01-01', '2027-01-31')] }), s = orderSchedule(i, T); assert.deepEqual(brief(s), [['a', 1892, 1000, 892, 'overdue', true, 10]]); assert.equal(s.notInvoiced[0].amount, 2838); sums(i, s);
    const t = orderSchedule(input({ rate: 47.337, committed: 473.37, invoices: ['a', 'b', 'd'].map((x, k) => inv(x, [3.33, 3.33, 3.34][k], '2027-01-0' + (k + 1), '2027-03-01')) }), T); assert.deepEqual(t.rows.map(r => r.amount), [157.63, 157.63, 158.11]); assert.deepEqual(t.notInvoiced, []);
    // every row rounded by itself would leave one cent: 473.47 + 473.47 + 472.05
    const o = input({ rate: 47.3, committed: 1419, invoices: [inv('a', 10.01, '2027-01-01', '2027-03-01'), inv('b', 10.01, '2027-01-02', '2027-03-02'), inv('d', 9.98, '2027-01-03', '2027-03-03')] }), v = orderSchedule(o, T); assert.deepEqual(v.rows.map(r => r.amount), [473.47, 473.48, 472.05]); assert.deepEqual(v.notInvoiced, []); sums(o, v);
});
test('7 nothing there, odd figures', () => {
    for (const i of [input({ rate: 0, committed: 0, invoices: [inv('a', 10, '2027-01-01', '2027-01-31')] }), input({ committed: 0, invoices: [inv('a', 10, '2027-01-01', '2027-01-31')] })]) { const s = orderSchedule(i, T); assert.deepEqual(brief(s), [['a', 0, 0, 0, 'paid', false, 10]]); assert.deepEqual(s.notInvoiced, []); }
    const s = orderSchedule({ orderId: 'x', rate: undefined, committed: null, received: 'abc' }, T); assert.deepEqual([s.rows, s.notInvoiced, s.totals.outstanding, s.overpaid], [[], [], 0, 0]); assert.equal(JSON.stringify(s).includes('null'), false);
    const more = orderSchedule(input({ rate: undefined, committed: 100, invoices: [inv('a', 80, '2027-01-01', '2027-01-31'), inv('b', 50, '2027-01-02', '2027-02-28')] }), T); assert.deepEqual(more.rows.map(r => r.amount), [80, 20]); assert.deepEqual(more.notInvoiced, []);
});
test('8 days over a change of the clock', () => {
    const s = orderSchedule(input({ invoices: [inv('a', 10, '2027-01-01', '2027-11-01'), inv('b', 10, '2027-01-01', '2028-03-01')] }), '2027-04-20'); assert.deepEqual(s.rows.map(r => r.days), [195, 316]);
    const before = process.env.TZ;
    try { for (const zone of ['UTC', 'Africa/Cairo', 'Europe/Berlin', 'America/New_York']) { process.env.TZ = zone; for (const [today, due, days, state] of [['2027-02-01', '2027-07-01', 150, 'due'], ['2027-07-01', '2027-12-15', 167, 'due'], ['2027-07-01', '2027-02-01', 150, 'overdue'], ['2027-12-15', '2027-07-01', 167, 'overdue']]) {
        const r = orderSchedule(input({ invoices: [inv('a', 10, '2027-01-01', due)] }), today).rows[0]; assert.deepEqual([r.days, r.state], [days, state], zone + ' ' + today); } } }
    finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});
test('9 a customer: orders keep their own money', () => {
    const orders = [
        input({ orderId: 'o3', orderNumber: 'INT-3', committed: 100 }), input({ orderId: 'o1', orderNumber: 'INT-1', committed: 200, received: 350, invoices: [inv('a', 200, '2027-01-01', '2027-01-31')] }),
        input({ orderId: 'o2', orderNumber: 'INT-2', committed: 300, received: 50, invoices: [inv('b', 120, '2027-01-01', '2027-02-01'), inv('d', 80, '2027-01-03', '2027-02-20')] })];
    const s = customerSchedule(orders, T);
    assert.deepEqual(s.rows.map(r => [r.orderNumber, r.id, r.state, r.outstanding]), [['INT-1', 'a', 'paid', 0], ['INT-2', 'b', 'overdue', 70], ['INT-2', 'd', 'due', 80]]);
    assert.deepEqual(s.notInvoiced.map(r => [r.orderNumber, r.outstanding]), [['INT-2', 100], ['INT-3', 100]]);
    assert.deepEqual(s.totals, { invoiced: 400, received: 250, overdue: 70, notYetDue: 80, notInvoiced: 200, outstanding: 350 }); assert.equal(s.overpaid, 150);
    for (const e of [[], undefined, null]) { const z = customerSchedule(e, T); assert.deepEqual([z.rows, z.notInvoiced, z.overpaid, z.totals.outstanding], [[], [], 0, 0]); }
    const tie = customerSchedule(['B', 'A'].map(x => input({ orderNumber: x, invoices: [inv('a', 1, '2027-01-01', '2027-01-31')] })), T); assert.deepEqual(tie.rows.map(r => r.orderNumber), ['A', 'B']);
});
test('10 random: always exact', () => {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, cent = (m) => Math.round(rnd() * m) / 100;
    for (let k = 0; k < 3000; k++) {
        const worth = cent(1e6) + 1, rate = rnd() < 0.5 ? 1 : 47.337, committed = Math.round(worth * rate * 100) / 100, invoices = []; let left = c(worth);
        for (let q = 0; q < rnd() * 6 && left > 0; q++) { const a = Math.min(left, 1 + Math.round(rnd() * left)); left -= a; invoices.push(inv(String(q), a / 100, '2027-01-0' + (q + 1), '2027-0' + (1 + (rnd() * 8 | 0)) + '-15')); }
        const i = input({ rate, committed, received: rnd() < 0.2 ? 0 : cent(1.2e6), invoices }), s = orderSchedule(i, T); sums(i, s);
        assert.equal(c(s.overpaid), Math.max(0, c(i.received) - c(committed))); let open = false; for (const r of s.rows) { if (open) assert.equal(r.received, 0); if (r.outstanding > 0) open = true; }
        if (left === 0) assert.equal(s.rows.reduce((t, r) => t + c(r.amount), 0), c(committed));
    }
});
test('11 many orders in time', () => {
    const many = Array.from({ length: 5000 }, (_, k) => input({ orderId: 'o' + k, orderNumber: 'INT-' + k, received: k % 900, invoices: [1, 2, 3, 4].map(q => inv(k + '-' + q, 250, '2027-01-0' + q, '2027-0' + (1 + (k + q) % 9) + '-11')) }));
    let best = Infinity; for (let k = 0; k < 3 && best >= 1000; k++) { const t = performance.now(), s = customerSchedule(many, T); best = Math.min(best, performance.now() - t); assert.equal(s.rows.length, 20000); } assert.ok(best < 1000, `${best} ms`); // best of three: the host may be busy
});
