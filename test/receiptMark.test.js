import test from 'node:test';
import assert from 'node:assert/strict';
import { putBackLinks } from '../shared/stockLinks.js';
import { keepReceiptMarks } from '../shared/receiptMark.js';

const part = (more) => ({ description: 'bolt', poNumber: 'PO-7', quantity: 4, allocatedFromStockOrderId: 'S9', allocatedFromStockCompId: 'c3', ...more });
const row = (id, ...components) => ({ id, components });
const run = (stored, sent) => { keepReceiptMarks(stored, sent); return sent.map((r) => r.components.map((p) => p.deadLinkReceived)); };

test('a mark that was left out comes back', () => {
    assert.deepEqual(run([row('L1', part({ deadLinkReceived: true }))], [row('L1', part())]), [[true]]);
});
test('a mark the client made up is taken off', () => {
    const sent = [row('L1', part({ deadLinkReceived: true }))];
    run([row('L1', part())], sent);
    assert.equal('deadLinkReceived' in sent[0].components[0], false);
});
test('of two parts with one source, the marked one is found by its fields', () => {
    const stored = [row('L1', part({ receivedQty: 0 }), part({ receivedQty: 4, deadLinkReceived: true }))];
    assert.deepEqual(run(stored, [row('L1', part({ receivedQty: 4 }), part({ receivedQty: 0 }))]), [[true, undefined]]);
});
test('a renamed row keeps the mark', () => {
    assert.deepEqual(run([row('L1', part({ deadLinkReceived: true }))], [row('new', part())]), [[true]]);
});
test('a part with an id is left alone', () => {
    assert.deepEqual(run([row('L1', part({ id: 'p1', deadLinkReceived: true }))], [row('L1', part({ id: 'p1' }))]), [[undefined]]);
});

const M = { deadLinkReceived: true };

test('a part without a source never keeps or gets a mark', () => {
    const bare = { allocatedFromStockOrderId: '' };
    assert.deepEqual(run([row('L1', part({ ...bare, ...M }))], [row('L1', part({ ...bare, ...M }))]), [[undefined]]);
});
test('only true on the stored part is a mark, and other sent values are taken off', () => {
    for (const value of [false, null, 'yes', 1]) {
        const sent = [row('L1', part({ deadLinkReceived: value }))];
        run([row('L1', part({ deadLinkReceived: 'true' }))], sent);
        assert.equal('deadLinkReceived' in sent[0].components[0], false);
    }
});
test('row ids are compared as text and rows sharing an id are one group', () => {
    const stored = [row(5, part({ description: 'nut' })), row('5', part(M))];
    assert.deepEqual(run(stored, [row('5', part(), part({ description: 'nut' }))]), [[true, undefined]]);
});
test('rows without an id go by their place only', () => {
    assert.deepEqual(run([row('', part(M))], [row(null, part()), row(undefined, part())]), [[true], [undefined]]);
    assert.deepEqual(run([row('L1', part(M))], [row('', part())]), [[undefined]]);
    assert.deepEqual(run([row('L1', part(M)), row('L2')], [row('new', part()), row('L1')]), [[undefined], []]);
});
test('a changed source is followed only when a name agrees', () => {
    const moved = { allocatedFromStockOrderId: 'S10' };
    assert.deepEqual(run([row('L1', part(M))], [row('L1', part({ ...moved, description: ' BOLT ', poNumber: 'x' }))]), [[true]]);
    assert.deepEqual(run([row('L1', part(M))], [row('L1', part({ ...moved, description: 'nut', poNumber: '' }))]), [[undefined]]);
    const blank = { description: ' ', poNumber: null };
    assert.deepEqual(run([row('L1', part({ ...M, ...blank }))], [row('L1', part({ ...moved, ...blank }))]), [[undefined]]);
});
test('a source that a stored part has is not moved to another stored part', () => {
    const stored = [row('L1', part(), part({ ...M, allocatedFromStockCompId: 'c4' }))];
    assert.deepEqual(run(stored, [row('L1', part(), part())]), [[undefined, undefined]]);
});
test('a stored part without the mark uses up its sent part', () => {
    const stored = [row('L1', part(M), part({ receivedQty: 0 }))];
    assert.deepEqual(run(stored, [row('L1', part({ receivedQty: 0 }))]), [[undefined]]);
});
test('an earlier criterion wins over a later one', () => {
    const stored = [row('L1', part({ ...M, a: 1, b: 1, c: 1 }), part({ poNumber: 'PO-8', a: 2, b: 2, c: 2 }))];
    assert.deepEqual(run(stored, [row('L1', part({ a: 2, b: 2, c: 2 }))]), [[true]]);
});
test('a missing field differs from null, and object key order does not matter', () => {
    const stored = [row('L1', part({ note: null }), part({ ...M, tag: { x: 1, y: [2] } }))];
    assert.deepEqual(run(stored, [row('L1', part({ tag: { y: [2], x: 1 } }))]), [[true]]);
});
test('a second call changes nothing and the stored rows stay as they were', () => {
    const stored = [row('L1', part(M), part({ id: '', receivedQty: 0 }))];
    const sent = [row('L1', part({ receivedQty: 0 }), part(), part({ id: 7, deadLinkReceived: 'x' }))];
    const before = structuredClone(stored);
    keepReceiptMarks(stored, sent);
    const once = structuredClone(sent);
    keepReceiptMarks(stored, sent);
    assert.deepEqual(sent, once);
    assert.deepEqual(stored, before);
    assert.equal(sent[0].components[2].deadLinkReceived, 'x');
});
test('odd input does not throw', () => {
    let deep = [];
    for (let i = 0; i < 100000; i++) deep = [deep];
    const odd = part({ description: { toString: 1 }, poNumber: deep, extra: deep, allocatedFromStockCompId: { toString: 1 } });
    const rows = [null, 3, 'x', { id: { toString: 1 } }, { id: deep, components: 7 }, { components: [null, 4, 'y', [], odd] }];
    for (const a of [undefined, null, 'x', {}, rows]) {
        for (const b of [undefined, null, 'x', {}, structuredClone(rows.slice(0, 4))]) assert.doesNotThrow(() => keepReceiptMarks(a, b));
    }
    assert.doesNotThrow(() => keepReceiptMarks([row('L1', odd)], [row('L1', { ...odd })]));
});
test('a row with 400 parts is settled quickly', () => {
    const make = () => [row('L1', ...Array.from({ length: 400 }, (_, i) => part({ ...M, receivedQty: i, note: 'n', status: 'NEW' })))];
    const sent = make();
    const start = Date.now();
    keepReceiptMarks(make(), sent);
    assert.ok(Date.now() - start < 2000);
    assert.ok(sent[0].components.every((p) => p.deadLinkReceived === true));
});

// t212: the app's own caller (order save and line edit) settles the marks first
const settled = (stored, sent) => { putBackLinks(stored, sent, []); return sent.map((r) => r.components.map((p) => p.deadLinkReceived)); };
const DEAD = { source: 'CONSUMED', receivedQty: 4, quantity: 4 };
for (const status of ['AWARDED', 'NEW', 'CANCELLED', 'Manufactured']) test(`putBackLinks keeps the server's mark, ${status}`, () => {
    for (const sent of [{}, { deadLinkReceived: false }, { deadLinkReceived: null }]) assert.deepEqual(settled([row('L1', part({ ...DEAD, status, ...M }))], [row('L1', part({ ...DEAD, status, ...sent }))]), [[true]]);
    assert.deepEqual(settled([row('L1', part({ ...DEAD, status }))], [row('L1', part({ ...DEAD, status, ...M }))]), [[undefined]]);
});
test('a value that holds itself ends, and one used twice is no loop', () => {
    const loop = {}; loop.self = loop;
    const tag = { x: 1 };
    assert.deepEqual(run([row('L1', part({ ...M, loop }))], [row('L1', part({ loop }))]), [[true]]);
    assert.deepEqual(run([row('L1', part({ note: 1 }), part({ ...M, tags: [tag, tag] }))], [row('L1', part({ tags: [{ x: 1 }, { x: 1 }] }))]), [[true]]);
});
