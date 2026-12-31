// t222 (money): a taken part whose stock part was bought again is not raised
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceGoneRefusal } from '../shared/deadStock.js';

const part = (more) => ({ id: 'e1', description: 'Bolt', quantity: 4, unitCost: 100, source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'N1', allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'a', ...more });
const lines = (...components) => [{ id: 'L', components }];
const sourceOf = (p) => p.from ?? 'kept';
const ask = (stored, sent, of = sourceOf) => {
    const order = { id: 'A', status: 'WAITING_SUPPLIERS', items: lines(...stored) }, next = lines(...sent);
    const before = structuredClone([order, next]);
    const answer = sourceGoneRefusal(order, next, of);
    assert.deepEqual([order, next], before);
    return answer;
};
const passes = (stored, sent, of) => assert.equal(ask(stored, sent, of), null);
const refuses = (stored, sent, of) => assert.deepEqual(Object.keys(ask(stored, sent, of)), ['error', 'errorAr']);

test('without released units the same quantity passes and any higher one is refused', () => {
    for (const from of ['kept', 'gone', undefined]) {
        for (const quantity of [4, '4', ' 4.0 ']) passes([part({ from })], [part({ from, quantity })]);
        for (const quantity of [6, '6', 4.001, 4.0000000001, Infinity]) refuses([part({ from })], [part({ from, quantity })]);
    }
    refuses([part()], [part({ quantity: 6 })], () => { throw new Error('no source'); });
    passes([part({ from: 'live' })], [part({ quantity: 6 })]);
});

test('released units may come back, and no more than those', () => {
    for (const poReleasedQty of [2, '2']) {
        for (const quantity of [4, 5, 6, '6', 1]) passes([part({ poReleasedQty })], [part({ quantity })]);
        for (const quantity of [6.001, 7]) refuses([part({ poReleasedQty })], [part({ quantity })]);
    }
    for (const poReleasedQty of [undefined, null, 0, -3, '', 'x', NaN, Infinity, {}, [2], true]) {
        passes([part({ poReleasedQty })], [part()]);
        refuses([part({ poReleasedQty })], [part({ quantity: 6 })]);
    }
    refuses([part()], [part({ quantity: 6, poReleasedQty: 2 })]);
});

test('sums of decimals do not refuse by a hair', () => {
    for (let a = 1; a < 60; a += 1) {
        for (let b = 1; b < 60; b += 7) {
            const stored = part({ quantity: a / 10, poReleasedQty: b / 1000 }), sum = (a * 100 + b) / 1000;
            passes([stored], [part({ quantity: sum })]);
            refuses([stored], [part({ quantity: (a * 100 + b + 1) / 1000 })]);
        }
    }
    passes([part({ quantity: 0.7, poReleasedQty: 0.1 })], [part({ quantity: 0.8 })]);
    passes([part({ quantity: 3, poReleasedQty: 0.3 })], [part({ quantity: 1.1 + 2.2 })]);
});

test('one id on several parts: the best possible pairing', () => {
    for (const id of ['e1', undefined, null, '']) {
        const p = (quantity, from) => part({ id, quantity, from });
        for (const sent of [[4, 6], [6, 4], [4, 1]]) passes([p(4), p(4, 'live')], sent.map((q) => p(q)));
        refuses([p(4), p(4, 'live')], [p(6), p(6)]);
        passes([p(4), p(6)], [p(6), p(4)]);
        refuses([p(4), p(6)], [p(5), p(5)]);
    }
});

test('a raise is refused also when another part is lowered by as much', () => {
    const other = (quantity, more) => part({ id: 'e2', description: 'Nut', quantity, ...more });
    for (const more of [{ from: 'live' }, { source: 'STOCK' }]) refuses([part(), other(4, more)], [part({ quantity: 6 }), other(2, more)]);
    assert.match(ask([part(), other(4, { from: 'live' })], [part({ quantity: 6 }), other(2)]).error, /part "Bolt"/);
});

test('unchanged: nothing owed, not on the way, a cancelled order, removed and added parts, odd stored quantities', () => {
    for (const more of [{ status: 'AWARDED' }, { status: 'cancelled' }, { source: 'CONSUMED', stockAllocMark: { fromStock: true } }, { source: 'STOCK' }, { allocatedFromStockOrderId: undefined }, { quantity: 0 }, { quantity: -1 }, { quantity: 'x' }, { quantity: null }]) {
        passes([part(more)], [part({ ...more, quantity: 6 })]);
    }
    assert.equal(sourceGoneRefusal({ status: 'REJECTED', items: lines(part()) }, lines(part({ quantity: 6 })), sourceOf), null);
    passes([part()], []);
    passes([part()], [part(), part({ id: 'e9', quantity: 9 })]);
    for (const quantity of [[4], true]) passes([part({ quantity })], [part({ quantity: 6 })]);
    refuses([part()], [part({ quantity: 3 })]);
    refuses([part()], [part({ status: 'NEW' })]);
    refuses([part()], [part({ quantity: 'x' })]);
});

test('both texts fit lowering and raising', () => {
    for (const quantity of [3, 6]) {
        const { error, errorAr } = ask([part()], [part({ quantity })]);
        assert.match(error, /^Record A, part "Bolt": .*lowering, raising.*For more units, add a new part\..*Remove.*cancel this whole record\. Nothing was changed\.$/);
        assert.match(errorAr, /السجل A، البند "Bolt": .*زيادتها.*بنداً جديداً.*"حذف".*ألغِ هذا السجل بالكامل\. لم يتم تغيير أي شيء\.$/);
    }
});

test('made-up orders against a plain rule', () => {
    let seed = 7;
    const pick = (...list) => { seed = (seed * 1103515245 + 12345) % 2147483648; return list[Math.floor((seed / 2147483648) * list.length)]; };
    // every way to give the stored parts sent parts of their own id
    const fits = (s, n) => s.from === 'live' || (n.quantity <= s.quantity + (s.poReleasedQty || 0) && n.quantity >= (s.poReleasedQty && s.first ? 0 : s.quantity));
    const most = (stored, sent) => {
        if (!stored.length) return 0;
        const [s, ...rest] = stored;
        return Math.max(most(rest, sent), ...sent.map((n, i) => (fits(s, n) ? 1 + most(rest, sent.filter((_, j) => j !== i)) : 0)));
    };
    let refused = 0;
    for (let i = 0; i < 3000; i += 1) {
        const random = (more) => part({ id: pick('e1', 'e1', 'e2'), quantity: pick(3, 4, 5, 6), ...more() });
        const stored = Array.from({ length: pick(1, 2, 3) }, () => random(() => ({ from: pick('live', 'kept', 'gone'), ...pick({}, {}, { poReleasedQty: pick(1, 2) }) })));
        const sent = Array.from({ length: pick(1, 2, 3, 4) }, () => random(() => ({})));
        const allowed = ['e1', 'e2'].every((id) => {
            const mine = stored.filter((s) => s.id === id).map((s, at) => ({ ...s, first: at === 0 })), theirs = sent.filter((n) => n.id === id);
            return most(mine, theirs) === Math.min(mine.length, theirs.length);
        });
        const answer = ask(stored, sent);
        assert.equal(answer === null, allowed, JSON.stringify([stored, sent]));
        refused += answer ? 1 : 0;
    }
    assert.ok(refused > 300 && refused < 2700);
});
