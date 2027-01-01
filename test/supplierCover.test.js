// t260: shared/supplierCover.js and own money in shared/paymentSchedule.js. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderSchedule, customerSchedule } from '../shared/paymentSchedule.js';
import { scheduleInput, supplierSchedule, planNewPayment, planTie } from '../shared/supplierCover.js';

const TODAY = '2027-03-01';
const c = (x) => Math.round(x * 100);
const inv = (id, amount, dueDate = '2027-03-10', issueDate = '2027-01-01', number = `F-${id}`) => ({ id, number, issueDate, dueDate, amount });
const link = (invoiceId, amount, more) => ({ invoiceId, amount, ...more });
const pay = (id, amount, links = [], date = '2027-02-01') => ({ id, date, amount, links });
const po = (more) => ({ key: 'k', poNumber: 'PO-1', reference: 'R', committed: 1000, received: 0, invoices: [], payments: [], ...more });
const row = (invoiceId, amount, dueDate, own) => ({ id: invoiceId, number: invoiceId, issueDate: '2027-01-01', dueDate, toPay: amount, ...(own === undefined ? {} : { own }) });
const order = (received, invoices, more) => ({ orderId: 'o', orderNumber: 'N', reference: 'R', rate: 1, committed: 1000, received, invoices, ...more });
const got = (schedule) => Object.fromEntries(schedule.rows.map((r) => [r.id, r.received]));
const own = (purchase) => Object.fromEntries(scheduleInput(purchase).invoices.map((i) => [i.id, i.own]));
const short = (r) => { assert.equal(r.ok, true, r.error); return r.links.map((l) => [l.invoiceId, l.amount]); };
const from = (r) => { assert.equal(r.ok, true, r.error); return r.links.map((l) => [l.invoiceId, l.amount, l.fromPo, l.fromFree]); };
const refused = (r, status, ...has) => {
    assert.equal(r.ok, false);
    assert.equal(r.status, status, r.error);
    assert.match(r.error, /^Refused: .*Nothing was changed\.$/);
    assert.ok(r.errorAr.startsWith('مرفوض: ') && /[؀-ۿ]/.test(r.errorAr.slice(7)), r.errorAr);
    for (const text of has) assert.ok(r.error.includes(text), `${r.error} lacks ${text}`);
};
const freeze = (x) => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };

test('1 tied money stays with its invoice, the rest goes by due date then to what has no invoice', () => {
    const rows = [row('a', 400, '2027-01-31'), row('b', 300, '2027-02-15', 200)];
    assert.deepEqual(got(orderSchedule(order(500, rows), TODAY)), { a: 300, b: 200 });
    const more = orderSchedule(order(750, rows), TODAY);
    assert.deepEqual(got(more), { a: 400, b: 300 });
    assert.equal(more.notInvoiced[0].received, 50);
    assert.equal(orderSchedule(order(1100, rows), TODAY).overpaid, 100);
    const partly = orderSchedule(order(200, rows), TODAY).rows;
    assert.deepEqual(partly.map((r) => [r.received, r.outstanding, r.state, r.partly]), [[0, 400, 'overdue', false], [200, 100, 'overdue', true]]);
});
test('1 own covers at most the amount, and all own at most what was received, in due order', () => {
    assert.deepEqual(got(orderSchedule(order(500, [row('a', 100, '2027-02-01'), row('b', 300, '2027-03-01', 900)]), TODAY)), { a: 100, b: 300 });
    const s = orderSchedule(order(250, [row('late', 300, '2027-04-01', 200), row('soon', 300, '2027-02-01', 200)]), TODAY);
    assert.deepEqual(got(s), { soon: 200, late: 50 });
    // The amount of a row is what the PO still allows.
    const capped = orderSchedule(order(300, [row('a', 200, '2027-02-01'), row('b', 200, '2027-03-01', 200)], { committed: 250 }), TODAY);
    assert.deepEqual(got(capped), { a: 200, b: 50 });
    assert.equal(capped.overpaid, 50);
});
test('2 no own, 0, nothing, text or a negative number: the same answer and no new field', () => {
    const plain = [row('a', 400, '2027-01-31'), row('b', 300, '2027-02-15')];
    const base = orderSchedule(order(500, plain), TODAY);
    for (const value of [0, null, undefined, 'abc', '200', '', -5, NaN, Infinity, {}]) {
        const rows = plain.map((r) => ({ ...r, own: value }));
        assert.equal(JSON.stringify(orderSchedule(order(500, rows), TODAY)), JSON.stringify(base), String(value));
        assert.equal(JSON.stringify(customerSchedule([order(500, rows)], TODAY)), JSON.stringify(customerSchedule([order(500, plain)], TODAY)));
    }
    const tied = orderSchedule(order(500, [row('a', 400, '2027-01-31', 10)]), TODAY);
    assert.deepEqual(Object.keys(tied.rows[0]), ['orderId', 'orderNumber', 'reference', 'id', 'number', 'amount', 'issueDate', 'dueDate', 'received', 'outstanding', 'state', 'partly', 'days']);
});
test('2 customerSchedule follows own', () => {
    const s = customerSchedule([order(100, [row('a', 100, '2027-01-31'), row('b', 100, '2027-02-15', 100)])], TODAY);
    assert.deepEqual(got(s), { a: 0, b: 100 });
});

test('3 a freed link or one of another invoice does not count, and stays in the list', () => {
    const p = freeze(po({ received: 500, invoices: [inv('a', 400)], payments: [pay('p', 500, [link('a', 100, { freedAt: '2027-02-02' }), link('gone', 100), link('a', 50)])] }));
    assert.deepEqual(own(p), { a: 50 });
    assert.equal(p.payments[0].links.length, 3);
});
test('3 payments by date, equal dates as given, links in order', () => {
    const invoices = [inv('a', 100), inv('b', 100)];
    const late = pay('l', 100, [link('a', 100)], '2027-02-09');
    const early = pay('e', 100, [link('b', 100)], '2027-02-01');
    assert.deepEqual(own(po({ received: 100, invoices, payments: [late, early] })), { a: 0, b: 100 });
    assert.deepEqual(own(po({ received: 100, invoices, payments: [{ ...late, date: early.date }, early] })), { a: 100, b: 0 });
    assert.deepEqual(own(po({ received: 500, invoices, payments: [pay('p', 100, [link('b', 70), link('a', 70)])] })), { a: 30, b: 70 });
});
test('3 each link is held by its amount, the payment on the PO, the invoice and the received money', () => {
    const one = (received, amount, invoice, linked) => own(po({ received, invoices: [inv('a', invoice)], payments: [pay('p', amount, [link('a', linked)])] })).a;
    assert.equal(one(900, 900, 900, 10), 10);
    assert.equal(one(900, 20, 900, 900), 20);
    assert.equal(one(900, 900, 30, 900), 30);
    assert.equal(one(40, 900, 900, 900), 40);
    assert.equal(one(900, 0, 900, 900), 0);
    assert.deepEqual(own(po({ received: 900, invoices: [inv('a', 100)], payments: [pay('p', 80, [link('a', 80)]), pay('q', 80, [link('a', 80)])] })), { a: 100 });
});

test('4 scheduleInput: the shape of its answer', () => {
    const p = po({ committed: 900, received: 500, invoices: [inv('a', 400)], payments: [pay('p', 500, [link('a', 250)])] });
    assert.deepEqual(scheduleInput(p), {
        orderId: 'k', orderNumber: 'PO-1', reference: 'R', rate: 1, committed: 900, received: 500,
        invoices: [{ id: 'a', number: 'F-a', issueDate: '2027-01-01', dueDate: '2027-03-10', toPay: 400, own: 250 }],
    });
});
test('4 supplierSchedule is customerSchedule over all, with the advance in overpaid', () => {
    const list = freeze([po({ received: 1000.1, invoices: [inv('a', 400)] }), po({ key: 'm', poNumber: 'PO-2', received: 30, invoices: [inv('b', 50, '2027-02-01')] })]);
    const base = customerSchedule(list.map(scheduleInput), TODAY);
    assert.deepEqual(supplierSchedule(list, 0, TODAY), base);
    assert.deepEqual(supplierSchedule(list, 0.2, TODAY), { ...base, overpaid: 0.3 });
    for (const bad of [null, undefined, 'x', -3]) assert.equal(supplierSchedule(list, bad, TODAY).overpaid, 0.1);
});

const two = (more) => po({ invoices: [inv('a', 400, '2027-01-31'), inv('b', 300, '2027-02-15')], ...more });
test('5 asked amounts first, then the others by due date; links in due order, none of 0, and the rest', () => {
    const r = planNewPayment([two()], { amount: 500, invoices: [{ id: 'a' }, { id: 'b', amount: 250 }] });
    assert.deepEqual(r, { ok: true, links: [{ key: 'k', poNumber: 'PO-1', invoiceId: 'a', amount: 250 }, { key: 'k', poNumber: 'PO-1', invoiceId: 'b', amount: 250 }], rest: 0 });
    assert.deepEqual(short(planNewPayment([two()], { amount: 300, invoices: [{ id: 'a' }, { id: 'b', amount: 300 }] })), [['b', 300]]);
    assert.equal(planNewPayment([two()], { amount: 1000, invoices: [{ id: 'a' }, { id: 'b' }] }).rest, 300);
});
test('5 order is due date, issue date, number, over all purchases', () => {
    const list = [
        po({ invoices: [inv('c', 10, '2027-02-01', '2027-01-02', 'F-1')] }),
        po({ key: 'm', poNumber: 'PO-2', invoices: [inv('b', 10, '2027-02-01', '2027-01-01', 'F-9'), inv('a', 10, '2027-02-01', '2027-01-01', 'F-2')] }),
    ];
    const r = planNewPayment(list, { amount: 25, invoices: [{ id: 'c' }, { id: 'b' }, { id: 'a' }] });
    assert.deepEqual(short(r), [['a', 10], ['b', 10], ['c', 5]]);
    assert.deepEqual(r.links.map((l) => l.key), ['m', 'm', 'k']);
});
test('5 open is the outstanding of the schedule, tied and untied money both paid', () => {
    const p = two({ received: 500, payments: [pay('p', 500, [link('b', 200)])] });
    assert.deepEqual(short(planNewPayment([p], { amount: 900, invoices: [{ id: 'a' }, { id: 'b' }] })), [['a', 100], ['b', 100]]);
});
test('6 every refusal of a new payment', () => {
    const plan = (amount, invoices, list = [two()]) => planNewPayment(list, { amount, invoices });
    for (const none of [[], undefined, null, 'a', [null]]) refused(plan(100, none), 400);
    refused(planNewPayment([two()], null), 400);
    refused(plan(100, [{ id: 'zz' }]), 409);
    refused(plan(100, [{ id: 'a' }, { id: 'a' }]), 400);
    for (const amount of [0, -1, 1.005, '1.005', 'ten', '', '1,5', true, NaN, Infinity, [5], 0.001]) refused(plan(100, [{ id: 'a', amount }]), 400);
    refused(plan(900, [{ id: 'a', amount: 400.01 }]), 409, 'F-a', '400.01', '400.00');
    refused(plan(500, [{ id: 'a', amount: 300 }, { id: 'b', amount: 300 }]), 400);
    for (const amount of [0, -1, 1.005, 'x', undefined, null]) refused(plan(amount, [{ id: 'a' }]), 400);
    refused(plan(100, [{ id: 'a' }], [two({ received: 1000 })]), 409);
});
test('6 amounts as text are fine and cents are exact', () => {
    assert.deepEqual(short(planNewPayment([two()], { amount: '200.50', invoices: [{ id: 'a', amount: '200.50' }] })), [['a', 200.5]]);
    const r = planNewPayment([two()], { amount: 0.3, invoices: [{ id: 'a', amount: 0.1 }, { id: 'b', amount: 0.2 }] });
    assert.deepEqual([short(r), r.rest], [[['a', 0.1], ['b', 0.2]], 0]);
    assert.deepEqual(short(planNewPayment([two()], { amount: 0.1 + 0.2, invoices: [{ id: 'a' }] })), [['a', 0.3]]);
});

const tie = (list, payment, invoices) => planTie(list, payment, { invoices });
test('7 first the own untied money on the purchase, then the free money', () => {
    const p = two({ received: 250, payments: [pay('p', 250, [link('b', 100)])] });
    assert.deepEqual(from(tie([p], { id: 'p', free: 1000 }, [{ id: 'a' }])), [['a', 400, 150, 250]]);
    // Money of another payment is not this one's.
    assert.deepEqual(from(tie([p], { id: 'other', free: 30 }, [{ id: 'a' }])), [['a', 30, 0, 30]]);
});
test('7 never more than what is untied of received', () => {
    const p = two({ received: 120, payments: [pay('q', 100, [link('b', 100)]), pay('p', 500)] });
    assert.deepEqual(from(tie([p], { id: 'p', free: 0 }, [{ id: 'a' }])), [['a', 20, 20, 0]]);
});
test('7 free money only as far as the purchase has something to pay, once over all its links', () => {
    const p = two({ committed: 700, received: 250 });
    assert.deepEqual(from(tie([p], { id: 'p', free: 5000 }, [{ id: 'a' }, { id: 'b' }])), [['a', 400, 0, 400], ['b', 50, 0, 50]]);
    refused(tie([two({ committed: 700, received: 700 })], { id: 'p', free: 5000 }, [{ id: 'a' }]), 409);
});
test('7 an invoice takes its amount less what is tied, untied cover does not count', () => {
    const p = two({ received: 700, payments: [pay('q', 100, [link('a', 100)]), pay('p', 600)] });
    assert.deepEqual(from(tie([p], { id: 'p', free: 0 }, [{ id: 'a' }, { id: 'b' }])), [['a', 300, 300, 0], ['b', 300, 300, 0]]);
});
test('8 asked first, then the others; above possible names both figures', () => {
    const p = two();
    assert.deepEqual(from(tie([p], { id: 'p', free: 500 }, [{ id: 'a' }, { id: 'b', amount: 250 }])), [['a', 250, 0, 250], ['b', 250, 0, 250]]);
    refused(tie([p], { id: 'p', free: 200 }, [{ id: 'a', amount: 200.01 }]), 409, '200.01', '200.00');
    refused(tie([two({ committed: 100 })], { id: 'p', free: 500 }, [{ id: 'a', amount: 80 }, { id: 'b', amount: 80 }]), 409, '80.00', '20.00');
    refused(tie([p], { id: 'p', free: 0 }, [{ id: 'a' }]), 409);
});
test('8 the other refusals as for a new payment', () => {
    const money = { id: 'p', free: 100 };
    for (const none of [[], undefined, 'a']) refused(tie([two()], money, none), 400);
    refused(planTie([two()], money, null), 400);
    refused(tie([two()], money, [{ id: 'zz' }]), 409);
    refused(tie([two()], money, [{ id: 'a' }, { id: 'a' }]), 400);
    for (const amount of [0, -2, 1.001, 'x']) refused(tie([two()], money, [{ id: 'a', amount }]), 400);
    refused(tie([two()], money, [{ id: 'a', amount: 80 }, { id: 'b', amount: 80 }]), 400);
    refused(tie([two()], null, [{ id: 'a' }]), 409);
});

test('10 nothing throws for missing, null or text lists and rows, and no input is changed', () => {
    const junk = [undefined, null, 'text', 7, [], [null], ['x'], {}];
    for (const j of junk) {
        const broken = [j, po({ invoices: j, payments: j }), po({ invoices: [j, inv('a', 10)], payments: [j, pay('p', 5, j), pay('q', 5, [j])] })];
        for (const list of [j, broken]) {
            scheduleInput(j);
            supplierSchedule(list, j, TODAY);
            for (const k of junk) {
                planNewPayment(list, { amount: 5, invoices: k });
                planNewPayment(list, k);
                planTie(list, k, { invoices: [{ id: 'a' }] });
                planTie(list, { id: 'p', free: k }, k);
            }
            planNewPayment(list, { amount: 5, invoices: [{ id: 'a' }] });
        }
        orderSchedule(j, TODAY);
        customerSchedule(j, TODAY);
        customerSchedule([j, order(1, j), order(1, [null, undefined])], TODAY);
    }
    const list = freeze([two({ received: 250, payments: [pay('z', 150, [link('b', 100)], '2027-02-09'), pay('p', 100, [], '2027-01-01')] })]);
    const ask = freeze({ amount: 100, invoices: [{ id: 'b' }, { id: 'a', amount: 5 }] });
    assert.equal(planNewPayment(list, ask).ok, true);
    assert.equal(planTie(list, freeze({ id: 'p', free: 10 }), ask).ok, true);
    supplierSchedule(list, 1, TODAY);
});

// Repeatable random data.
let seed = 12345;
const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const amount = (max) => (1 + rnd(max)) / 100;
const randomPurchase = (k) => {
    const invoices = Array.from({ length: rnd(5) }, (_, i) => inv(`${k}-${i}`, amount(40000), `2027-0${1 + rnd(5)}-1${rnd(9)}`));
    const payments = Array.from({ length: rnd(4) }, (_, i) => pay(`p${i}`, amount(40000),
        Array.from({ length: rnd(4) }, () => link(invoices.length && rnd(8) ? invoices[rnd(invoices.length)].id : 'gone', amount(30000), rnd(5) ? {} : { freedAt: '2027-02-02' })),
        `2027-02-0${1 + rnd(5)}`));
    return po({ key: `k${k}`, poNumber: `PO-${k}`, committed: amount(100000), received: rnd(6) ? amount(100000) : 0, invoices, payments });
};
test('random: no cent twice, no invoice above its amount, received and outstanding add up to the PO', () => {
    for (let round = 0; round < 4000; round++) {
        const list = freeze(Array.from({ length: 1 + rnd(3) }, (_, k) => randomPurchase(k)));
        const open = new Map();
        for (const p of list) {
            const input = scheduleInput(p);
            const tied = input.invoices.reduce((t, i) => t + c(i.own), 0);
            const onPo = p.payments.reduce((t, x) => t + c(x.amount), 0);
            assert.ok(tied <= c(p.received) && tied <= onPo);
            for (const i of input.invoices) assert.ok(c(i.own) <= c(i.toPay));
            const s = orderSchedule(input, TODAY);
            const all = [...s.rows, ...s.notInvoiced];
            for (const r of all) assert.ok(r.received >= 0 && r.outstanding >= 0 && c(r.received) + c(r.outstanding) === c(r.amount));
            assert.equal(all.reduce((t, r) => t + c(r.amount), 0), c(p.committed));
            assert.equal(all.reduce((t, r) => t + c(r.received), 0) + c(s.overpaid), c(p.received));
            let left = c(p.received);
            for (const r of s.rows) {
                const mine = Math.min(c(input.invoices.find((i) => i.id === r.id).own), c(r.amount), left);
                left -= mine;
                assert.ok(c(r.received) >= mine);
                open.set(r.id, c(r.outstanding));
            }
        }
        const ids = list.flatMap((p) => p.invoices.map((i) => i.id)).filter(() => rnd(3));
        if (!ids.length) continue;
        const ask = { amount: amount(80000), invoices: ids.map((id) => (rnd(3) ? { id } : { id, amount: amount(5000) })) };
        const r = planNewPayment(list, ask);
        if (r.ok) {
            assert.equal(r.links.reduce((t, l) => t + c(l.amount), 0) + c(r.rest), c(ask.amount));
            for (const l of r.links) assert.ok(c(l.amount) > 0 && c(l.amount) <= open.get(l.invoiceId));
            for (const a of ask.invoices) if (a.amount) assert.equal(r.links.find((l) => l.invoiceId === a.id).amount, a.amount);
        }

        const money = { id: 'p0', free: amount(60000) };
        const t = planTie(list, money, { invoices: ask.invoices });
        if (!t.ok) continue;
        assert.ok(t.links.reduce((x, l) => x + c(l.fromFree), 0) <= c(money.free));
        for (const l of t.links) assert.equal(c(l.fromPo) + c(l.fromFree), c(l.amount));
        for (const p of list) {
            const links = t.links.filter((l) => l.key === p.key);
            const before = scheduleInput(p).invoices;
            const tied = before.reduce((x, i) => x + c(i.own), 0);
            const fromPo = links.reduce((x, l) => x + c(l.fromPo), 0);
            const fromFree = links.reduce((x, l) => x + c(l.fromFree), 0);
            assert.ok(fromFree <= Math.max(0, c(p.committed) - c(p.received)));
            assert.ok(fromPo <= Math.max(0, c(p.received) - tied));
            assert.ok(fromPo <= p.payments.filter((x) => x.id === money.id).reduce((x, y) => x + c(y.amount), 0));
            for (const l of links) {
                const i = before.find((x) => x.id === l.invoiceId);
                assert.ok(c(l.amount) + c(i.own) <= c(i.toPay));
            }
        }
    }
});
test('random: stored tie links are held to the cent', () => {
    for (let round = 0; round < 2000; round++) {
        const base = randomPurchase(0);
        // Keep only links that hold in full, as they do before any money leaves a PO.
        let received = c(base.received);
        const room = new Map(base.invoices.map((i) => [i.id, c(i.amount)]));
        const payments = [...base.payments].sort((a, b) => a.date.localeCompare(b.date)).map((p) => {
            let onPo = c(p.amount);
            const links = p.links.filter((l) => {
                const x = c(l.amount);
                if (l.freedAt || !room.has(l.invoiceId) || x > Math.min(onPo, room.get(l.invoiceId), received)) return false;
                onPo -= x; received -= x; room.set(l.invoiceId, room.get(l.invoiceId) - x);
                return true;
            });
            return { ...p, links };
        });
        const p = { ...base, payments };
        const r = planTie([p], { id: 'p0', free: amount(60000) }, { invoices: p.invoices.map((i) => ({ id: i.id })) });
        if (!r.ok) continue;
        const added = r.links.reduce((x, l) => x + c(l.fromFree), 0);
        const mine = payments.find((x) => x.id === 'p0') ?? pay('p0', 0);
        const stored = { ...mine, amount: (c(mine.amount) + added) / 100, links: [...mine.links, ...r.links.map((l) => link(l.invoiceId, l.amount))] };
        const after = { ...p, received: (c(p.received) + added) / 100, payments: [...payments.filter((x) => x !== mine), stored] };
        const was = own(p);
        const is = own(after);
        for (const i of p.invoices) {
            const more = r.links.filter((l) => l.invoiceId === i.id).reduce((x, l) => x + c(l.amount), 0);
            assert.equal(c(is[i.id]), c(was[i.id]) + more, `round ${round}`);
        }
    }
});
