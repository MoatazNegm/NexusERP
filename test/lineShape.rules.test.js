import test from 'node:test';
import assert from 'node:assert/strict';
import { movedBefore, onlyLooksWhole } from '../shared/lineShape.js';

const text = (units, ref, unit = 'pcs ') => `Transferred ${units} ${unit}from Product Hub (Customer Order ${ref}) to General Component Stock due to a change.`;
const note = (message, more = {}) => ({ status: 'RELEASED_TO_STOCK', message, ...more });
const row = (...logs) => ({ sku: 'L-7', description: 'Goods', logs });
// Reads the messages as notes of one matching row.
const units = (messages, refs = ['INT-1']) => movedBefore([row(...messages.map((m) => note(m)))], ['L-7'], refs);
const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };

test('rows: sku or description, as text, without spaces and letter case, read once', () => {
    const rows = freeze([row(note(text(2, 'INT-1')))]);
    for (const names of [['l-7'], [' L-7 '], ['GOODS'], ['L-7', 'goods', 'l-7'], [null, {}, 'x', 'goods']]) assert.equal(movedBefore(rows, names, ['INT-1']), 2);
    for (const names of [['L-'], ['L-70'], [], [''], [undefined], [['L-7']]]) assert.equal(movedBefore(rows, names, ['INT-1']), 0);
    assert.equal(movedBefore([{ sku: 7, logs: [note(text(2, 'INT-1'))] }], ['7'], ['INT-1']), 2);
    assert.equal(movedBefore([{ sku: ' 7', logs: [note(text(2, 'INT-1'))] }], [7], ['INT-1']), 2);
    for (const empty of ['', '  ', undefined, null, {}, true]) assert.equal(movedBefore([{ sku: empty, description: empty, logs: [note(text(2, 'INT-1'))] }], [empty, 'undefined', 'null'], ['INT-1']), 0);
    assert.equal(movedBefore([rows[0], { ...rows[0] }], ['L-7'], ['INT-1']), 4);
});

test('notes: the status and the form of the message', () => {
    for (const status of ['released_to_stock', ' RELEASED_TO_STOCK', undefined, null, ['RELEASED_TO_STOCK']]) assert.equal(movedBefore([row(note(text(2, 'INT-1'), { status }))], ['L-7'], ['INT-1']), 0);
    assert.equal(units([text('2.5', 'INT-1'), text('1', 'INT-1', ''), text('1', 'INT-1', 'big boxes ')]), 4.5);
    for (const bad of [text('-2', 'INT-1'), text('two', 'INT-1'), text('2.', 'INT-1'), text('.5', 'INT-1'), text('1e3', 'INT-1'), text('2,5', 'INT-1'), text('', 'INT-1'), ` ${text(2, 'INT-1')}`,
        `Note: ${text(2, 'INT-1')}`, text(2, 'INT-1').toLowerCase(), 'Transferred 2 pcs from Product Hub (Customer Order INT-1) to General Component Stock', 'Transferred 2 pcs from Product Hub (Order INT-1) to General Component Stock due to x',
        'Transferred 2from Product Hub (Customer Order INT-1) to General Component Stock due to x', text(2, 'INT-1').replace(' due to ', ' due to: ')]) assert.equal(units([bad]), 0, bad);
    for (const message of [undefined, null, 5, {}, [text(2, 'INT-1')]]) assert.equal(units([message]), 0);
});

test('notes: the number ends at the first end mark, the free text is not read', () => {
    assert.equal(units([text(2, 'INT (1) (b)')], ['INT (1) (b)']), 2);
    const free = `${text(2, 'INT-1')} See ${text(9, 'INT-2')}`;
    assert.equal(units([free], ['INT-1']), 2);
    assert.equal(units([free], ['INT-2']), 0);
    assert.equal(units([`${text(2, 'INT-1')}\nmore`]), 2);
});

test('order numbers: marks at the front, letter case, whole numbers only', () => {
    const mark = 'rej_2026-01-31_';
    for (const number of ['INT-1', ' INT-1 ', `${mark}INT-1`, ` ${mark}rej_2025-12-01_INT-1`]) {
        for (const ref of ['INT-1', `${mark}INT-1 `, `${mark}${mark}INT-1`]) assert.equal(units([text(2, number)], [ref]), 2);
    }
    for (const ref of ['INT-10', 'INT-', 'int-1', 'REJ_2026-01-31_INT-1', 'rej_26-01-31_INT-1', `x${mark}INT-1`]) assert.equal(units([text(2, 'INT-1')], [ref]), 0);
    assert.equal(units([text(2, 15)], [15]), 2);
    assert.equal(units([text(2, `A${mark}1`)], ['A1']), 0);
    for (const empty of ['', ' ', mark]) for (const ref of ['', null, undefined, mark, {}, NaN]) assert.equal(units([text(2, empty)], [ref]), 0);
});

test('sums with 3 decimals, odd lists', () => {
    assert.equal(units([text('0.1', 'INT-1'), text('0.2', 'INT-1')]), 0.3);
    assert.equal(units([text('1.23456', 'INT-1')]), 1.235);
    const good = row(null, 'x', 5, note(text(2, 'INT-1')));
    assert.equal(movedBefore([null, undefined, 'x', 5, { sku: 'L-7' }, { sku: 'L-7', logs: 'x' }, good], ['L-7'], ['INT-1']), 2);
    for (const none of [undefined, null, 'L-7', {}, 5]) {
        assert.equal(movedBefore(none, ['L-7'], ['INT-1']), 0);
        assert.equal(movedBefore([good], none, ['INT-1']), 0);
        assert.equal(movedBefore([good], ['L-7'], none), 0);
    }
});

const first = (more) => ({ quantity: 5, receivedQty: 0, status: 'NEW', ...more });
const zero = [0, -1, 'x', '', undefined, null, NaN, Infinity, {}, Symbol('s'), { valueOf() { throw new Error('odd'); } }];
const looks = (more = {}) => onlyLooksWhole(more.line ?? { quantity: 5 }, more.parts ?? [first(), { quantity: 2 }], 'moved' in more ? more.moved : 2);

test('onlyLooksWhole: the figures', () => {
    assert.equal(looks(), true);
    assert.equal(looks({ line: { quantity: '5' }, moved: '1', parts: [first({ quantity: '5.0' }), { quantity: '4' }] }), true);
    for (const v of zero) {
        assert.equal(looks({ moved: v }), false);
        assert.equal(looks({ line: { quantity: v }, parts: [first({ quantity: v }), { quantity: v }] }), false);
        assert.equal(looks({ parts: [first({ quantity: v }), { quantity: 2 }] }), false);
        assert.equal(looks({ parts: [first({ receivedQty: v }), { quantity: v }] }), true);
    }
    for (const receivedQty of [1, '1', 0.001]) assert.equal(looks({ parts: [first({ receivedQty }), { quantity: 2 }] }), false);
    for (const quantity of [4, 6]) assert.equal(looks({ parts: [first({ quantity }), { quantity: 2 }] }), false);
});

test('onlyLooksWhole: the status of the first piece', () => {
    for (const status of ['', ' ', 'NEW', ' new ', 'pending_offer', 'RFP_SENT', 'Awarded', undefined, null, 5, {}, ['ORDERED']]) assert.equal(looks({ parts: [first({ status }), { quantity: 2 }] }), true);
    for (const status of ['ORDERED', 'RECEIVED', 'CANCELLED', 'NEWER']) assert.equal(looks({ parts: [first({ status }), { quantity: 2 }] }), false);
});

test('onlyLooksWhole: at least two pieces, every other one below the line', () => {
    for (const parts of [undefined, null, 'xx', {}, [], [first()]]) assert.equal(onlyLooksWhole({ quantity: 5 }, parts, 2), false);
    for (const [others, answer] of [[[4.999, 1], true], [[5], false], [[1, 5], false], [[5, 1], false], [[1, 6, 1], false]]) assert.equal(looks({ parts: [first(), ...others.map((quantity) => ({ quantity, status: 'RECEIVED' }))] }), answer);
    assert.equal(looks({ parts: [first(), null, undefined, {}] }), true);
    assert.equal(looks({ parts: [null, first()] }), false);
    for (const line of [null, undefined, {}]) assert.equal(onlyLooksWhole(line, [first(), { quantity: 2 }], 2), false);
    assert.equal(onlyLooksWhole(freeze({ quantity: 5 }), freeze([first(), { quantity: 2 }]), 2), true);
});
