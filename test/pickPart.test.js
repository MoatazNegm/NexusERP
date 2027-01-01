// t210 g1: which part of a line revert-po means when two parts carry one id (shared/pickPart.js). The route itself: scripts/fb12860.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickPart } from '../shared/pickPart.js';

const part = (poNumber, more = {}) => ({ id: 'p', description: 'Bolt', poNumber, status: 'ORDERED', ...more });
const pick = (parts, poNumber, id = 'p') => pickPart(parts, id, poNumber, 'Revert PO');
const isUnclear = (result, ...words) => {
    assert.deepEqual(Object.keys(result).sort(), ['error', 'errorAr']);
    for (const text of [result.error, result.errorAr]) {
        assert.doesNotMatch(text, /[\r\n]|undefined|null|NaN|\[object/);
        for (const word of ['Revert PO', 'Bolt', 'p', ...words]) assert.ok(text.includes(word), `${word} in ${text}`);
    }
    assert.match(result.error, /not clear.*Nothing was changed\.$/);
    assert.match(result.errorAr, /غير واضح.*رقم أمر الشراء.*لم يتم تغيير أي شيء\.$|غير واضح.*أرقام أوامر الشراء.*لم يتم تغيير أي شيء\.$/);
    return result;
};

test('each of two or three parts is found by its PO number', () => {
    const parts = [part('PO-1'), part('PO-2'), part('PO-3')];
    parts.forEach((p) => assert.equal(pick(parts, p.poNumber).part, p));
    assert.equal(pick(parts, ' PO-2 ').part, parts[1]);
});

test('no PO number given is clear for one part only', () => {
    for (const none of [undefined, null]) {
        const one = part('PO-1');
        assert.equal(pick([null, one], none).part, one);
        for (const parts of [[part('PO-1'), part('PO-2')], [part('PO-1'), part(undefined, { status: 'AWARDED' })], [part(), part()]])
            assert.match(isUnclear(pick(parts, none)).error, /PO number \(poNumber\) must be given/);
    }
});

test('a PO number that no part has, also with one part', () => {
    for (const parts of [[part('PO-1')], [part('PO-1'), part('PO-2')]])
        assert.match(isUnclear(pick(parts, ' PO-9 '), 'PO-9', ...parts.map((p) => p.poNumber)).error, /no part with this id has the PO number PO-9/);
});

test('two parts on the same PO cannot be told apart, a third one can', () => {
    const parts = [part('PO-1'), part(' PO-1 '), part('PO-2')];
    assert.match(isUnclear(pick(parts, 'PO-1'), 'PO-1', 'PO-2').error, /several parts with this id have the PO number PO-1/);
    assert.equal(pick(parts, 'PO-2').part, parts[2]);
});

test('a part without a PO number beside one with', () => {
    for (const none of [undefined, null, '', '  ']) {
        const parts = [part('PO-1'), part(none)];
        for (const asked of ['', '   ']) assert.equal(pick(parts, asked).part, parts[1]);
        assert.equal(pick(parts, 'PO-1').part, parts[0]);
        assert.match(isUnclear(pick(parts, 'PO-9'), 'PO-1').error, /PO-1, no PO number\./);
        assert.match(isUnclear(pick([...parts, part(none)], '')).error, /several parts with this id have no PO number/);
    }
    assert.match(isUnclear(pick([part('PO-1')], '')).error, /every part with this id has a PO number/);
});

test('a text and a number that read the same', () => {
    const parts = [part(1), part('2'), part(0)];
    assert.equal(pick(parts, '1').part, parts[0]);
    assert.equal(pick(parts, 2).part, parts[1]);
    assert.equal(pick(parts, 0).part, parts[2]);
});

test('odd input', () => {
    for (const parts of [undefined, null, 'text', {}, 5, [], [null, 'p', 5, ['p']], [part('PO-1', { id: 'q' })]]) assert.equal(pick(parts, 'PO-1'), null);
    assert.equal(pick([part('PO-1', { id: 7 })], 'PO-1', '7'), null);
    for (const odd of [{}, [], true, false, NaN, Infinity, Symbol('x')])
        assert.match(isUnclear(pick([part('PO-1')], odd), 'PO-1').error, /must be given as a text or a number/);
    for (const odd of [{}, true, NaN]) assert.match(pick([part(odd), part('PO-1')], '').error, /not readable, PO-1\./);
    assert.match(pick([part('PO-1', { description: 'Bolt\nM8' })], 'PO-\n9').error, /"Bolt M8".*PO- 9/);
    const parts = Object.freeze([Object.freeze(part('PO-1')), Object.freeze(part('PO-2'))]);
    assert.equal(pick(parts, 'PO-2').part, parts[1]);
});
