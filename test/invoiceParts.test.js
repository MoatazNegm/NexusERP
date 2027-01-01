// t224: shared/invoiceParts.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { shareOut, orderFigures, lineState, quote, allInvoiced } from '../shared/invoiceParts.js';
const line = (id, quantity, pricePerUnit, taxPercent = 14, more = {}) => ({ id, description: 'Part ' + id, unit: 'pcs', quantity, pricePerUnit, taxPercent, ...more });
const order = (...items) => ({ currency: 'L.E.', items });
const c = (x) => Math.round(x * 100), sum = (l, k) => l.reduce((s, x) => s + c(x[k]), 0), units = (qty, lineId = 'a') => [{ lineId, qty }];
const good = (q) => { assert.equal(q.ok, true, JSON.stringify(q)); return q; };
const ties = (o, invoices) => { const f = orderFigures(o); for (const [a, b] of [['net', 'net'], ['vat', 'vat'], ['wht', 'wht'], ['amount', 'gross']]) assert.equal(sum(invoices, a), c(f[b]), a + ' ' + JSON.stringify(o.items)); };

test('1 sharing out whole units', () => {
    assert.deepEqual(shareOut(100, [1, 1, 1]), [34, 33, 33]); assert.deepEqual(shareOut(10, [1, 0, 3]), [3, 0, 7]); assert.deepEqual(shareOut(5, [0, 0]), [0, 0]); assert.deepEqual(shareOut(5, []), []); assert.deepEqual(shareOut(0, [2, 1]), [0, 0]);
    assert.deepEqual(shareOut(101, [0.2, 0.3, 0.5]), [20, 30, 51]); assert.deepEqual(shareOut(3, [5, 1, 1, 1]), [2, 1, 0, 0]);
});
test('2 the order and its lines', () => {
    const f = orderFigures(order(line('a', 10, 100), line('b', 10, 100, 0)));
    assert.deepEqual([f.currency, f.net, f.vat, f.gross, f.wht], ['L.E.', 2000, 140, 2140, 20]);
    assert.deepEqual(f.lines, [{ at: 0, lineId: 'a', description: 'Part a', unit: 'pcs', qty: 10, pricePerUnit: 100, taxPercent: 14, net: 1000, vat: 140, wht: 10 }, { at: 1, lineId: 'b', description: 'Part b', unit: 'pcs', qty: 10, pricePerUnit: 100, taxPercent: 0, net: 1000, vat: 0, wht: 10 }]);
    const t = orderFigures(order(line('a', 1, 0.004), line('b', 1, 0.004), line('d', 1, 0.004))); assert.deepEqual([t.net, t.wht, t.lines.map(l => l.net)], [0.01, 0, [0.01, 0, 0]]);
    assert.equal(orderFigures(order(line('a', 3, 33.333))).net, 100); assert.equal(orderFigures(order(line('a', 3, 33.333))).gross, 114);
    const w = orderFigures(order(line('a', 1, 0.504, 0), line('b', 1, 0.504, 0))); assert.deepEqual([w.net, w.wht], [1.01, 0.01]);
});
test('3 names of lines, altered quantities, odd entries', () => {
    const f = orderFigures({ items: [line(undefined, 1, 5), null, 'x', line('a', 0, 5), line('a', 9, 5, 14, { alteredQty: 0 }), line(7, 9, 5, 14, { alteredQty: 4 }), { id: 'z', quantity: 2, description: 5 }] });
    assert.deepEqual(f.lines.map(l => [l.at, l.lineId, l.qty]), [[0, '#1', 1], [3, 'a', 1], [4, '#5', 0], [5, '7', 4], [6, 'z', 2]]); assert.deepEqual([f.lines[4].description, f.lines[4].unit, f.lines[4].net, f.lines[4].taxPercent], ['', '', 0, 0]);
    for (const o of [undefined, null, {}, { items: 'x' }, { items: [] }]) { assert.deepEqual(orderFigures(o), { currency: 'L.E.', net: 0, vat: 0, gross: 0, wht: 0, lines: [] }); assert.deepEqual(lineState(o, undefined), []); assert.equal(quote(o, null, null).code, 'nothing'); assert.equal(allInvoiced(o, []), false); }
});
test('4 what is open', () => {
    const o = order(line('a', 10, 100), line('b', 3, 5)), i = [good(quote(o, [], units(4))), good(quote(o, [], units(1))), null, { parts: 'x' }, {}];
    assert.deepEqual(lineState(o, i).map(l => [l.lineId, l.invoiced, l.open]), [['a', 5, 5], ['b', 0, 3]]); assert.equal(lineState(order(line('a', 3, 100)), i)[0].open, 0);
    const f = lineState(order(line('a', 0.3, 100)), [{ parts: [{ lineId: 'a', qty: 0.1 }] }])[0]; assert.equal(f.open, 0.2);
});
test('5 an invoice for one line of a mixed-tax order', () => {
    const o = order(line('a', 10, 100), line('b', 10, 100, 0)), snap = structuredClone(o), q = good(quote(o, [], units(10)));
    assert.deepEqual(q, { ok: true, parts: [{ lineId: 'a', description: 'Part a', unit: 'pcs', qty: 10, pricePerUnit: 100, taxPercent: 14, net: 1000, vat: 140, wht: 10 }], net: 1000, vat: 140, amount: 1140, wht: 10 });
    const r = good(quote(o, [q], null)); assert.deepEqual([r.net, r.vat, r.amount, r.wht], [1000, 0, 1000, 10]); assert.deepEqual(r.parts.map(p => [p.lineId, p.qty]), [['b', 10]]); ties(o, [q, r]); assert.deepEqual(o, snap);
    const two = good(quote(o, [], [{ lineId: 'b', qty: '2' }, { lineId: 'a', qty: 1 }])); assert.deepEqual(two.parts.map(p => [p.lineId, p.qty, p.net, p.vat]), [['a', 1, 100, 14], ['b', 2, 200, 0]]); assert.equal(two.wht, 3);
});
test('6 odd cents, unit by unit: the last one takes the rest', () => {
    const o = order(line('a', 3, 33.333)), i = []; for (let k = 0; k < 3; k++) i.push(good(quote(o, i, units(1)))); assert.deepEqual(i.map(x => [x.net, x.vat]), [[33.33, 4.67], [33.33, 4.67], [33.34, 4.66]]); ties(o, i);
    const p = order(line('a', 10, 0.006, 0)), j = []; while (!allInvoiced(p, j)) { const q = quote(p, j, units(1)); if (!q.ok) { assert.equal(q.code, 'nothing'); break; } j.push(q); } assert.ok(sum(j, 'net') <= 6); ties(p, [...j, ...(allInvoiced(p, j) ? [] : [{ ...quote(p, j, null), ok: 1 }].filter(x => x.net))]);
});
test('7 one in the middle cancelled and issued again in another cut', () => {
    const o = order(line('a', 7, 14.2857), line('b', 5, 3.335, 5)); let i = []; for (const n of [2, 3]) i.push(good(quote(o, i, [{ lineId: 'a', qty: n }, { lineId: 'b', qty: 1 }]))); i.push(good(quote(o, i, null))); ties(o, i);
    i = [i[0], i[2]]; assert.equal(allInvoiced(o, i), false); i.push(good(quote(o, i, units(1)))); i.push(good(quote(o, i, units(1, 'b')))); i.push(good(quote(o, i, null))); assert.equal(allInvoiced(o, i), true); ties(o, i);
});
test('8 a price or tax changed later', () => {
    const o = order(line('a', 10, 100)), x = good(quote(o, [], units(5))), y = good(quote(o, [x], null)); o.items[0].pricePerUnit = 120; const x2 = good(quote(o, [y], units(5))); assert.deepEqual([x2.net, x2.vat, x2.wht], [600, 84, 6]); const y2 = good(quote(o, [x2], units(5))); ties(o, [x2, y2]);
    const t = order(line('a', 3, 33.333)), m = good(quote(t, [], units(1))); t.items[0].taxPercent = 5; assert.deepEqual([quote(t, [m], null).net, quote(t, [m], null).vat], [66.67, 3.33]);
});
test('9 what is refused', () => {
    const o = order(line('a', 10, 100), line('b', 2.5, 10), line('f', 3, 0)), i = [good(quote(o, [], units(4)))], code = (ask) => { const q = quote(o, i, ask); assert.equal(q.ok, false, JSON.stringify(ask)); return q; };
    assert.deepEqual(code(units(7)), { ok: false, code: 'too-many', lineId: 'a', asked: 7, open: 6 }); for (const a of ['x', 5, {}, true]) assert.equal(code(a).code, 'not-a-list');
    assert.deepEqual([code(units(1, 'q')).code, code(units(1, 'q')).lineId, code([null]).code, code([{ qty: 1 }]).code], ['unknown-line', 'q', 'unknown-line', 'unknown-line']); assert.equal(code([...units(1), ...units(1)]).code, 'twice');
    for (const q of [-1, 'x', '1e1', '', null, undefined, NaN, Infinity, true, [], {}, '-1', '0x1']) assert.deepEqual([code(units(q)).code, code(units(q)).lineId], ['not-a-quantity', 'a'], String(q));
    for (const [q, l] of [[1.5, 'a'], ['0.5', 'a'], [1.5, 'b']]) assert.equal(code(units(q, l)).code, 'not-whole'); assert.equal(good(quote(o, i, units(2.5, 'b'))).net, 25); assert.equal(good(quote(o, i, units('2.5', 'b'))).parts[0].qty, 2.5); assert.equal(good(quote(o, i, units(2, 'b'))).net, 20);
    assert.equal(code(units(0)).code, 'nothing'); assert.equal(code(units(3, 'f')).code, 'nothing'); assert.equal(code([{ lineId: 'a', qty: 7 }, { lineId: 'q', qty: 1 }]).code, 'too-many');
    const z = good(quote(o, i, [{ lineId: 'a', qty: 0 }, { lineId: 'f', qty: 1 }, { lineId: 'b', qty: 1 }])); assert.deepEqual(z.parts.map(p => p.lineId), ['b', 'f']); assert.deepEqual(good(quote(o, i, [])).parts.map(p => [p.lineId, p.qty]), [['a', 6], ['b', 2.5], ['f', 3]]);
});
test('10 all invoiced: lines that cost nothing do not count', () => {
    const o = order(line('a', 2, 10), line('f', 3, 0)); assert.equal(allInvoiced(o, []), false); assert.equal(allInvoiced(o, undefined), false); const q = good(quote(o, [], units(1))); assert.equal(allInvoiced(o, [q]), false); assert.equal(allInvoiced(o, [q, good(quote(o, [q], units(1)))]), true);
    assert.equal(allInvoiced(order(line('a', 2, 10, 14, { alteredQty: 0 })), []), false);
});
test('11 random orders cut at random: everything ties, nothing negative', () => {
    let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = (l) => l[rnd() * l.length | 0];
    for (let k = 0; k < 4000; k++) {
        const o = order(...Array.from({ length: 1 + rnd() * 6 | 0 }, (_, n) => line('l' + n, 1 + rnd() * 12 | 0, rnd() < 0.3 ? Math.round(rnd() * 50) / 1000 : Math.round(rnd() * 1e6) / 1000, pick([0, 5, 13.5, 14])))), f = orderFigures(o); let i = [];
        for (const m of ['net', 'vat', 'wht']) { assert.equal(sum(f.lines, m), c(f[m])); assert.ok(f.lines.every(l => l[m] >= 0)); } assert.ok(f.lines.every(l => l.taxPercent || !l.vat));
        for (let g = 0; g < 80 && !allInvoiced(o, i); g++) {
            if (i.length && rnd() < 0.15) { i = i.filter((_, n) => n !== (rnd() * i.length | 0)); continue; }
            const q = quote(o, i, g > 50 || rnd() < 0.1 ? null : lineState(o, i).map(l => ({ lineId: l.lineId, qty: rnd() * (l.open + 1) | 0 }))); if (!q.ok) { assert.equal(q.code, 'nothing'); if (g > 50) break; continue; }
            assert.ok(q.parts.every(p => p.net >= 0 && p.vat >= 0 && p.wht >= 0 && p.qty > 0)); for (const m of ['net', 'vat', 'wht']) assert.equal(sum(q.parts, m), c(q[m])); assert.equal(c(q.net) + c(q.vat), c(q.amount)); i.push(q); assert.ok(sum(i, 'amount') <= c(f.gross));
        }
        if (allInvoiced(o, i)) ties(o, i);
    }
});
test('12 large orders in time', () => {
    const o = order(...Array.from({ length: 300 }, (_, n) => line('l' + n, 100, 1 + n / 7))), i = []; for (let k = 0; k < 40; k++) i.push(good(quote(o, i, lineState(o, i).map(l => ({ lineId: l.lineId, qty: 1 }))))); const t = performance.now(); good(quote(o, i, null)); assert.ok(performance.now() - t < 200);
});
test('13 a line added or raised after another one is invoiced in full: still the order to the cent', () => {
    const o = order(line('a', 1, 0.1, 14), line('b', 1, 0.1, 14)), i = [good(quote(o, [], units(1)))]; assert.equal(i[0].vat, 0.02); o.items.push(line('d', 1, 0.1, 14)); i.push(good(quote(o, i, units(1, 'b')))); i.push(good(quote(o, i, null))); assert.equal(allInvoiced(o, i), true); ties(o, i); assert.equal(i[0].vat, 0.02);
    const old = { parts: [{ lineId: 'a', qty: 1, pricePerUnit: 100, taxPercent: 14, net: 90, vat: 12.6, wht: 0.9 }], net: 90, vat: 12.6, amount: 102.6, wht: 0.9 }, p = order(line('a', 1, 100), line('b', 1, 100)), q = good(quote(p, [old], null)); assert.deepEqual([q.net, q.vat, q.wht], [100, 14, 1], 'more than cents: an old invoice keeps its own figures and moves nothing');
    let seed = 11, n = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, next = (k) => line('l' + k, 1 + rnd() * 5 | 0, Math.round(rnd() * 10000) / 100, [0, 5, 14, 14][rnd() * 4 | 0]);
    for (let k = 0; k < 3000; k++) {
        const o = order(next(0), next(1)); let i = [], at = 2;
        for (let g = 0; g < 60; g++) {
            const s = lineState(o, i), l = s.find(x => x.open > 0);
            if (at < 6 && (rnd() < 0.35 || !l)) { o.items.push(next(at++)); continue; } if (!l) break;
            if (rnd() < 0.15) { o.items[l.at].quantity += 1 + rnd() * 3 | 0; continue; } if (i.length && rnd() < 0.1) { i.splice(rnd() * i.length | 0, 1); continue; }
            const q = quote(o, i, g > 45 || rnd() < 0.4 ? null : s.map(x => ({ lineId: x.lineId, qty: rnd() < 0.4 ? x.open : rnd() * (x.open + 1) | 0 }))); if (!q.ok) { assert.equal(q.code, 'nothing'); continue; }
            assert.ok(q.parts.every(p => p.net >= 0 && p.vat >= 0 && p.wht >= 0 && (p.taxPercent || !p.vat))); i.push(q);
        }
        if (allInvoiced(o, i)) { n++; ties(o, i); }
    }
    assert.ok(n > 2500, String(n));
});
