import test from 'node:test'; import assert from 'node:assert';
import { keptRaiseRefusal } from '../shared/raiseKeep.js';

const KEPT = { id: 'p1', description: 'rod', quantity: 2, unitCost: 100, taxPercent: 14, consumedQty: 1 };
const orderOf = (parts, extra = {}) => ({ id: 'o1', status: 'REJECTED', items: [{ components: parts }], ...extra });
const lines = (...parts) => [{ components: parts }];
const judge = (stored, sent, extra) => keptRaiseRefusal(orderOf(stored, extra), lines(...sent));
const refused = (stored, sent, message) => assert.ok(judge(stored, sent)?.error, message);
const accepted = (stored, sent, message) => assert.strictEqual(judge(stored, sent), null, message);
const changed = (change, base = KEPT) => ({ ...base, ...change });

test('rule 1: only a cancelled order is judged', () => {
    for (const status of ['APPROVED', 'rejected', 'CANCELLED', '', undefined]) {
        assert.strictEqual(judge([KEPT], [changed({ quantity: 9 })], { status }), null, String(status));
    }
    refused([KEPT], [changed({ quantity: 9 })]);
});

test('rule 2: each way of being frozen, and nothing short of it', () => {
    const loose = { id: 'p1', quantity: 2, unitCost: 100 };
    const raise = stored => judge([stored], [changed({ quantity: 9 }, stored)]);
    const frozen = [
        { allocatedFromStockOrderId: 's1' }, { allocatedFromStockOrderId: 7 },
        { consumedQty: 0.001 }, { consumedQty: '2' },
        { poNumber: 'PO1', keptOnOrderCancel: true }, { poNumber: 'PO1', keptOnPoRevert: true },
        { poNumber: 'PO1', lastAction: 'KEPT_ON_ORDER_CANCEL' },
    ];
    const free = [
        {}, { allocatedFromStockOrderId: '' }, { allocatedFromStockOrderId: null },
        { consumedQty: 0 }, { consumedQty: -1 }, { consumedQty: 'abc' }, { consumedQty: true },
        { poNumber: 'PO1' }, { keptOnOrderCancel: true }, { keptOnPoRevert: true },
        { lastAction: 'KEPT_ON_ORDER_CANCEL' }, { poNumber: '', keptOnOrderCancel: true },
        { poNumber: 'PO1', keptOnOrderCancel: false }, { poNumber: 'PO1', lastAction: 'EDITED' },
    ];
    for (const marks of frozen) assert.ok(raise({ ...loose, ...marks }), JSON.stringify(marks));
    for (const marks of free) assert.strictEqual(raise({ ...loose, ...marks }), null, JSON.stringify(marks));
});

test('rule 2: marks on the sent parts do not count, either way', () => {
    const loose = { id: 'p1', quantity: 2, unitCost: 100 };
    accepted([loose], [changed({ quantity: 9, consumedQty: 5, allocatedFromStockOrderId: 's1' }, loose)]);
    refused([KEPT], [{ id: 'p1', quantity: 9, unitCost: 100 }]);
});

test('rule 3: quantity is the total of the group', () => {
    refused([KEPT], [changed({ quantity: 2 }), changed({ quantity: 1 })], 'extra row');
    accepted([KEPT], [changed({ quantity: 1 }), changed({ quantity: 1 })], 'split');
    accepted([KEPT, KEPT], [changed({ quantity: 4 })], 'merged');
    refused([KEPT, KEPT], [changed({ quantity: 4.001 })]);
});

test('rule 3: decimal totals are exact, both ways', () => {
    accepted([changed({ quantity: 0.3 })], [changed({ quantity: 0.1 }), changed({ quantity: 0.2 })]);
    accepted([changed({ quantity: 0.1 }), changed({ quantity: 0.2 })], [changed({ quantity: 0.3 })]);
    refused([changed({ quantity: 0.3 })], [changed({ quantity: 0.30000000000000004 })]);
    refused([KEPT], [changed({ quantity: 1e17 }), changed({ quantity: 5 }), changed({ quantity: -1e17 })]);
    accepted([KEPT], [changed({ quantity: 1e17 }), changed({ quantity: 2 }), changed({ quantity: -1e17 })]);
    refused([changed({ quantity: 1e-7 })], [changed({ quantity: 2e-7 })]);
    accepted([changed({ quantity: -0.5 })], [changed({ quantity: -0.5 })]);
    refused([changed({ quantity: -1.5e-7 })], [changed({ quantity: -0.5e-7 })]);
    refused([KEPT], [changed({ quantity: 1.5e21 })]);
});

test('rule 3: unit cost and tax are held to the highest stored in the group', () => {
    const dear = changed({ unitCost: 150, taxPercent: 20, consumedQty: 0 });
    accepted([KEPT, dear], [changed({ unitCost: 150, taxPercent: 20 }), KEPT]);
    refused([KEPT, dear], [changed({ unitCost: 150.01 }), KEPT]);
    refused([KEPT, dear], [changed({ taxPercent: 20.01 }), KEPT]);
    refused([KEPT], [changed({ unitCost: 100.01, quantity: 1 })], 'cost up although quantity down');
    refused([KEPT], [changed({ taxPercent: 15, unitCost: 1 })], 'tax up although cost down');
});

test('rule 3: ids as text or number, and parts without one', () => {
    const numbered = changed({ id: 5 });
    refused([numbered], [changed({ id: '5', quantity: 9 })]);
    accepted([numbered], [changed({ id: '5' })]);
    const bare = changed({ id: undefined });
    for (const id of [undefined, null, '', NaN, {}]) refused([bare], [changed({ id, quantity: 9 })], String(id));
    refused([bare, { quantity: 1, unitCost: 100 }], [bare, { quantity: 2, unitCost: 100 }], 'one group');
    accepted([KEPT, changed({ id: 'p2', consumedQty: 0 })], [KEPT, changed({ id: 'p2', quantity: 9 })], 'other group');
    accepted([changed({ id: '__proto__' })], [changed({ id: '__proto__' })]);
    refused([changed({ id: 'constructor' })], [changed({ id: 'constructor', quantity: 9 })]);
});

test('rule 4: unreadable figures count 0, numeric text counts', () => {
    accepted([KEPT], [changed({ quantity: '2', unitCost: '100', taxPercent: '14' })]);
    refused([KEPT], [changed({ quantity: '3' })]);
    refused([KEPT], [changed({ unitCost: '101' })]);
    refused([KEPT], [changed({ taxPercent: '15' })]);
    for (const junk of ['abc', NaN, Infinity, '1,000', true, [500], {}, null, undefined]) {
        accepted([KEPT], [changed({ quantity: junk, unitCost: junk })], String(junk));
        refused([changed({ unitCost: junk })], [changed({ unitCost: 1 })], String(junk));
    }
});

test('rule 4: a tax that is missing, null or empty counts 14', () => {
    for (const blank of [undefined, null, '']) {
        accepted([KEPT], [changed({ taxPercent: blank })], 'sent blank, stored 14');
        accepted([changed({ taxPercent: blank })], [changed({ taxPercent: 14 })], 'stored blank');
        refused([changed({ taxPercent: blank })], [changed({ taxPercent: 14.5 })]);
        refused([changed({ taxPercent: 0 })], [changed({ taxPercent: blank })], 'blank raises 0 to 14');
    }
    accepted([KEPT], [changed({ taxPercent: 'abc' })], 'unreadable is 0, not 14');
});

test('rule 5: lower figures, other fields and removal are accepted', () => {
    accepted([KEPT], [changed({ quantity: 1, unitCost: 99, taxPercent: 0 })]);
    accepted([KEPT], [changed({ description: 'new', poNumber: 'X', note: 'n' })]);
    accepted([KEPT], []);
    accepted([changed({ quantity: -1 })], [], 'removing a negative row is still a removal');
    accepted([KEPT], [changed({ id: 'other', quantity: 9 })], 'new part, kept one removed');
});

test('rule 6: odd shapes count as nothing and never throw', () => {
    const junk = [undefined, null, 0, 'x', true, [], new Date(), new Map()];
    for (const value of junk) {
        assert.strictEqual(keptRaiseRefusal(value, lines(KEPT)), null);
        assert.strictEqual(keptRaiseRefusal(orderOf([KEPT]), value), null);
        assert.strictEqual(keptRaiseRefusal(orderOf([KEPT]), [value, { components: value }]), null);
        assert.strictEqual(keptRaiseRefusal({ status: 'REJECTED', items: value }, lines(KEPT)), null);
        assert.ok(keptRaiseRefusal(orderOf([value, KEPT]), [value, ...lines(value, changed({ quantity: 9 }))]));
    }
    const hostile = JSON.parse('{"toString":1,"valueOf":1}');
    const stored = changed({ id: hostile, description: hostile, quantity: hostile, consumedQty: hostile,
        allocatedFromStockOrderId: hostile });
    const result = keptRaiseRefusal(orderOf([stored], { internalOrderNumber: hostile, customerReferenceNumber: hostile }),
        lines(changed({ id: hostile, quantity: 1, unitCost: hostile, taxPercent: hostile })));
    assert.ok(result.error.includes('o1') && result.error.includes('unnamed part'));
    class Row { constructor() { Object.assign(this, KEPT, { quantity: 9 }); } }
    for (const row of [new Row(), Object.assign([], KEPT, { quantity: 9 })]) {
        accepted([KEPT], [row], 'a sent part that is not a plain object counts as nothing');
        assert.strictEqual(keptRaiseRefusal(orderOf([row]), lines(changed({ quantity: 99 }))), null, 'nor a stored one');
        assert.strictEqual(keptRaiseRefusal(orderOf([KEPT]), [Object.assign(new (class Line {})(), { components: [changed({ quantity: 9 })] })]), null);
    }
    const bare = Object.assign(Object.create(null), KEPT);
    refused([bare], [changed({ quantity: 9 })], 'object without prototype is plain');
});

test('the refusal names the order and at most 3 parts, in both languages', () => {
    const stored = [1, 2, 3, 4].map(n => changed({ id: `p${n}`, description: n === 2 ? '' : `rod${n}` }));
    const raisedAll = stored.map(part => changed({ quantity: 9 }, part));
    const names = [
        [{ internalOrderNumber: 'INT-7', customerReferenceNumber: 'CUS-8' }, 'INT-7'],
        [{ internalOrderNumber: '', customerReferenceNumber: 'CUS-8' }, 'CUS-8'],
        [{}, 'o1'],
    ];
    for (const [extra, name] of names) {
        const { error, errorAr } = judge(stored, raisedAll, extra);
        for (const text of [error, errorAr]) {
            for (const wanted of [name, 'rod1', 'p2', 'rod3']) assert.ok(text.includes(wanted), wanted);
            assert.ok(!text.includes('rod4'));
        }
        assert.match(error, /cancelled.*cannot be raised/);
        assert.match(errorAr, /ملغى.*لا يمكن زيادة/);
    }
    const one = judge(stored, [stored[0], changed({ quantity: 9 }, stored[2])]);
    assert.ok(one.error.includes('rod3') && !one.error.includes('rod1'), 'only the raised part is named');
});

test('the inputs are not changed', () => {
    const freeze = value => {
        if (value && typeof value === 'object') Object.values(value).forEach(freeze);
        return Object.freeze(value);
    };
    const order = freeze(orderOf([changed({})]));
    const next = freeze(lines(changed({ quantity: 9 })));
    const before = JSON.stringify([order, next]);
    assert.ok(keptRaiseRefusal(order, next));
    assert.strictEqual(JSON.stringify([order, next]), before);
});

const TAKEN = { id: 's1', description: 'bolt', quantity: 4, unitCost: 100, allocatedFromStockOrderId: 'so1' };
const resent = changed({ allocatedFromStockOrderId: undefined }, TAKEN);

test('stock-taken: dropping the id is refused', () => {
    refused([TAKEN], [changed({ id: 'new', quantity: 40 }, TAKEN)], 'new id');
    refused([TAKEN], [changed({ id: undefined, quantity: 40 }, TAKEN)], 'no id');
    refused([TAKEN], [], 'nothing in its place');
    for (const next of [[], [{ components: [] }], null, undefined, 'x']) {
        assert.ok(keptRaiseRefusal(orderOf([TAKEN]), next)?.error, 'line dropped');
    }
    refused([changed({ id: 0 }, TAKEN)], [], 'number id');
});

test('stock-taken: the id is what counts, as text, on any line', () => {
    accepted([TAKEN], [resent], 'no mark on the sent part');
    accepted([changed({ id: 5 }, TAKEN)], [changed({ id: '5' }, resent)]);
    const order = { status: 'REJECTED', items: [{ components: [TAKEN] }, { components: [] }] };
    assert.strictEqual(keptRaiseRefusal(order, [{ components: [] }, { components: [resent] }]), null);
});

test('stock-taken: parts sharing an id need as many sent', () => {
    const half = changed({ quantity: 2 }, TAKEN);
    refused([half, half], [changed({ quantity: 1 }, half)]);
    accepted([half, half], [half, half]);
    const order = { status: 'REJECTED', items: [{ components: [half] }, { components: [half] }] };
    assert.ok(keptRaiseRefusal(order, lines(half))?.error);
});

test('stock-taken: no usable id, not from stock, or order not cancelled is not judged', () => {
    for (const id of [undefined, null, '', NaN, Infinity, {}, ['a']]) accepted([changed({ id }, TAKEN)], [], String(id));
    accepted([changed({ allocatedFromStockOrderId: '' }, TAKEN)], []);
    accepted([KEPT], [], 'used but not taken from stock');
    assert.strictEqual(judge([TAKEN], [], { status: 'APPROVED' }), null);
});

test('stock-taken: the refusal names the order and at most 3 dropped parts, in both languages', () => {
    const stored = [1, 2, 3, 4, 5].map(n => changed({ id: `s${n}`, description: n === 2 ? '' : `bolt${n}` }, TAKEN));
    const { error, errorAr } = judge(stored, [stored[4]], { internalOrderNumber: 'INT-7' });
    for (const text of [error, errorAr]) {
        for (const wanted of ['INT-7', 'bolt1', 's2', 'bolt3']) assert.ok(text.includes(wanted), wanted);
        assert.ok(!text.includes('bolt4') && !text.includes('bolt5'));
    }
    assert.match(error, /Use Remove on the part/);
    assert.match(errorAr, /إزالة/);
});
