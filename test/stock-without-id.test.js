import { test } from 'node:test';
import assert from 'node:assert/strict';
import { owedPartsRefusal } from '../shared/owedKeep.js';

const part = (more) => ({ description: 'bolt', quantity: 4, unitCost: 100, taxPercent: 14, supplierId: 's1', poNumber: 'N1',
    source: 'PROCUREMENT', status: 'ORDERED', allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'k', ...more });
const record = (components) => ({ id: 'A', status: 'OPEN', items: [{ id: 'A1', components }] });
const send = (components) => [{ id: 'A1', components }];
const judge = (was, sent) => owedPartsRefusal(record(was), send(sent));

test('a lower price of a part without an id is refused and the part is named', () => {
    assert.match(judge([part()], [part({ unitCost: 10 })]).error, /bolt/);
});
test('a lower tax is refused', () => {
    assert.ok(judge([part()], [part({ taxPercent: 0 })]));
});
test('a changed supplier is refused', () => {
    assert.ok(judge([part()], [part({ supplierId: 's2' })]));
});
test('two prices of one source: each sent part needs its own stored part', () => {
    const dear = part();
    const cheap = part({ unitCost: 10 });
    assert.ok(judge([dear, cheap], [cheap, cheap]));
    assert.ok(judge([cheap, dear], [cheap, cheap]));
    assert.equal(judge([dear, cheap], [cheap, dear]), null);
    assert.equal(judge([dear, cheap], [part({ unitCost: 120 }), part({ unitCost: 50 })]), null);
});
test('the matching is not fooled by a greedy choice', () => {
    const a = part({ unitCost: 10, taxPercent: 14 });
    const b = part({ unitCost: 20, taxPercent: 5 });
    assert.equal(judge([a, b], [part({ unitCost: 25, taxPercent: 14 }), part({ unitCost: 15, taxPercent: 14 })]), null);
});
test('removal, unchanged send and harmless changes are allowed', () => {
    assert.equal(judge([part(), part({ unitCost: 10 })], []), null);
    assert.equal(judge([part(), part({ unitCost: 10 })], [part({ unitCost: 10 })]), null);
    assert.equal(judge([part()], [part()]), null);
    assert.equal(judge([part()], [part({ quantity: 1, unitCost: 110, taxPercent: 15, description: 'nut' })]), null);
});
test('a quantity of 0 or one extra row of a source is refused', () => {
    assert.ok(judge([part()], [part({ quantity: 0 })]));
    assert.ok(judge([part()], [part(), part()]));
});
test('another source: the older rule over all entries without an id still judges it', () => {
    assert.ok(judge([part()], [part({ unitCost: 10, allocatedFromStockOrderId: 'T' })]));
    assert.ok(judge([part()], [part({ unitCost: 10, allocatedFromStockCompId: 'm' })]));
    assert.equal(judge([part()], [part({ allocatedFromStockOrderId: 'T' })]), null);
    assert.equal(judge([part()], [part({ unitCost: 10, allocatedFromStockOrderId: undefined })]), null);
});
test('missing comp ids count as equal', () => {
    const was = part({ allocatedFromStockCompId: undefined });
    assert.ok(judge([was], [part({ allocatedFromStockCompId: null, unitCost: 10 })]));
});
test('odd values never throw and the inputs stay as they were', () => {
    const bare = Object.create(null);
    const odd = part({ id: {}, quantity: {}, unitCost: bare, allocatedFromStockOrderId: bare, allocatedFromStockCompId: { toString: null } });
    const was = [null, odd, part()];
    const sent = [null, 7, part({ unitCost: 10, id: NaN })];
    assert.ok(judge(was, sent));
    assert.doesNotThrow(() => judge([odd], [odd]));
    assert.deepEqual([was.length, sent.length, sent[2].unitCost], [3, 3, 10]);
});
test('a row of the same source that owes nothing does not block an unchanged send', () => {
    for (const status of ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED']) {
        for (const unitCost of [100, 0, 250]) {
            const other = part({ status, unitCost });
            assert.equal(judge([part(), other], [part(), other]), null, status);
            assert.equal(judge([part(), other], [other, part()]), null, status);
            assert.equal(judge([part(), other], [part({ description: 'nut' }), other]), null, status);
            assert.equal(judge([part(), other], [other]), null, status);
        }
    }
});
test('a row that owes nothing never stands for an owed sent part', () => {
    const cheap = part({ status: 'CANCELLED', unitCost: 10 });
    assert.ok(judge([part(), cheap], [part({ unitCost: 10 })]));
    assert.ok(judge([part(), cheap], [part({ unitCost: 10 }), cheap]));
    assert.ok(judge([part(), cheap], [part({ unitCost: 10 }), part({ unitCost: 10 })]));
    assert.ok(judge([part()], [part(), cheap]));
});
