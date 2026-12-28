import test from 'node:test'; import assert from 'node:assert';
import { keptRaiseRefusal } from '../shared/raiseKeep.js';

const lines = parts => [{ components: parts }];
const orderOf = parts => ({ id: 'o1', status: 'REJECTED', items: lines(parts) });
const judge = (stored, sent, orders) => keptRaiseRefusal(orderOf(stored), lines(sent), orders);
const refused = (stored, sent, orders) => assert.ok(judge(stored, sent, orders)?.error, JSON.stringify([stored, sent]));
const accepted = (stored, sent, orders) => assert.strictEqual(judge(stored, sent, orders), null, JSON.stringify([stored, sent]));

const row = change => ({ id: 'p1', description: 'rod', quantity: 4, unitCost: 100, taxPercent: 14, ...change });
const frozen = change => row({ consumedQty: 1, ...change });
const kept = change => row({ poNumber: 'PO1', keptOnOrderCancel: true, ...change });
const owed = change => kept({ source: 'PROCUREMENT', supplierId: 's1', ...change });

test('worth of all rows: a cheap row cannot take the highest cost or tax', () => {
    const cheap = frozen({});
    const dear = frozen({ quantity: 1, unitCost: 1000 });
    refused([cheap, dear], [{ ...cheap, unitCost: 1000 }, dear]);
    refused([frozen({ taxPercent: 0 }), frozen({})], [frozen({}), frozen({})]);
    accepted([cheap, dear], [dear, cheap]);
});

test('worth of kept rows, and of kept rows naming a supplier', () => {
    const loose = row({ unitCost: 1000 });
    refused([kept({}), loose], [kept({ unitCost: 1000 }), row({})]);
    refused([kept({}), row({ consumedQty: 1 })], [row({ consumedQty: 1 }), kept({ quantity: 5, unitCost: 90 }), row({ quantity: -1 })]);
    for (const supplier of [{ supplierId: 's1' }, { supplierName: 'Acme' }, { supplierId: 0 }]) {
        refused([kept(supplier), kept({ unitCost: 1000 })], [kept({ ...supplier, unitCost: 1000 }), kept({})]);
    }
    for (const supplierId of ['', '  ', null, {}, Infinity]) {
        accepted([kept({ supplierId }), kept({ unitCost: 1000 })], [kept({ supplierId, unitCost: 1000 }), kept({})]);
    }
});

test('owed worth: swapped, lowered or removed rows that are not owed do not pay', () => {
    const paid = owed({});
    const other = row({ unitCost: 1000 });
    refused([paid, other], [{ ...paid, unitCost: 1000 }, { ...other, unitCost: 100 }]);
    refused([paid, other], [{ ...paid, unitCost: 1000 }, { ...other, unitCost: 1 }]);
    refused([paid, other], [{ ...paid, unitCost: 1000 }]);
});

test('owed worth: each supplier on its own, also the empty one', () => {
    const a = owed({ unitCost: 100 });
    for (const supplierId of ['s2', '']) {
        const b = owed({ supplierId, unitCost: 100 });
        refused([a, b], [{ ...a, unitCost: 101 }, { ...b, unitCost: 1 }]);
        accepted([a, b], [b, a]);
    }
});

test('owed worth is judged in every group, also unjudged and new ones', () => {
    // Held units make the owed quantity; the other figures of the rows do not move.
    const loose = owed({ quantity: 0, keptOnOrderCancel: false, keptOnPoRevert: false });
    const result = judge([loose], [{ ...loose, keptOnPoRevert: true, allocatedQty: 2 }]);
    assert.ok(result.error.includes('rod') && result.errorAr.includes('rod'));
    refused([kept({})], [kept({}), owed({ id: 'new', quantity: 1 })]);
    accepted([owed({})], []);
});

test('owed quantities count the units held, including recorded use', () => {
    const orders = [{ allocUsedKept: [{ stockOrderId: 'o1', stockPartId: 'p1', qty: 3 }] }];
    accepted([owed({})], [owed({})], orders);
    refused([owed({})], [owed({}), owed({ quantity: 0 })], orders);
    refused([owed({ quantity: 0, allocatedQty: 4 })], [owed({ quantity: 0, allocatedQty: 5 })]);
});

test('exact comparison', () => {
    for (const make of [frozen, owed]) {
        accepted([make({ quantity: 0.3 })], [make({ quantity: 0.1 }), make({ quantity: 0.2 })]);
        accepted([make({ quantity: 0.1 }), make({ quantity: 0.2 })], [make({ quantity: 0.3 })]);
        refused([make({ quantity: 1e20, unitCost: 1e20 }), make({ quantity: 1, unitCost: 1 })],
            [make({ quantity: 1e20, unitCost: 1e20 }), make({ quantity: 1, unitCost: 1e20 })]);
    }
});

test('infinite and huge figures in owed rows', () => {
    const big = owed({ unitCost: '1e400' });
    accepted([big], [big]);
    // The older rules read an infinite figure as 0, so they still see 1e308 as a raise here.
    refused([big], [owed({ unitCost: 1e308 })]);
    refused([owed({ unitCost: 1e308, quantity: 1e308 })], [big]);
    accepted([owed({ quantity: 0, unitCost: '1e400' })], [owed({ quantity: 0, unitCost: 0 })]);
    accepted([owed({ unitCost: '-1e400' })], [owed({ unitCost: '-1e400' })]);
    refused([owed({ unitCost: '-1e400' })], [owed({ unitCost: 0 })]);
    const mixed = [owed({ quantity: '1e400' }), owed({ quantity: '-1e400' })];
    accepted(mixed, mixed);
    refused(mixed, [owed({ quantity: '1e400' })]);
});

test('negative figures keep their sign', () => {
    accepted([owed({})], [owed({ unitCost: -100 })]);
    refused([owed({ quantity: -4 })], [owed({ quantity: -4, unitCost: -100 })]);
});

test('hostile values never throw and inputs stay as they are', () => {
    const hostile = JSON.parse('{"toString":1,"valueOf":1}');
    const bad = owed({ status: hostile, supplierId: hostile, quantity: hostile, allocatedQty: hostile });
    for (const orders of [undefined, null, 5, [null, hostile, { allocUsedKept: hostile }]]) {
        assert.doesNotThrow(() => judge([bad], [bad], orders));
    }
    const order = orderOf([owed({})]);
    const next = lines([owed({ unitCost: 200 })]);
    const orders = [{ allocUsedKept: [] }];
    const before = JSON.stringify([order, next, orders]);
    assert.ok(keptRaiseRefusal(order, next, orders));
    assert.strictEqual(JSON.stringify([order, next, orders]), before);
});
