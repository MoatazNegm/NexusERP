import { test } from 'node:test';
import assert from 'node:assert/strict';
import { putBackLinks, linkKeepers } from '../shared/stockLinks.js';
import { owedPartsRefusal } from '../shared/owedKeep.js';
import { buyingFieldsKeepStored, pairLinesAndParts } from '../shared/orderPermissions.js';

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const part = (link, more) => ({ description: 'bolt', quantity: 4, unitCost: 100, taxPercent: 14, supplierId: 's1', poNumber: 'N1',
    source: 'PROCUREMENT', status: 'ORDERED', ...(link ? { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: link } : {}), ...more });
const line = (id, components, more) => ({ id, description: 'pump', ...more, components });
const copy = (v) => structuredClone(v);
const bare = (p, more) => {
    const n = { ...copy(p), ...more };
    for (const f of LINK) delete n[f];
    return n;
};
const linkOf = (p) => p.allocatedFromStockCompId;
// both steps, in the order of a save; the stored data must not change
const save = (stored, sent) => {
    const before = copy(stored);
    buyingFieldsKeepStored(stored, sent);
    putBackLinks(stored, sent);
    assert.deepEqual(stored, before);
    return sent;
};
const partsOf = (lines) => lines.flatMap((l) => l.components);

test('the line that held no part is the only one sent and now holds the owed part, cheaper and without its link', () => {
    const stored = [line('L1', []), line('L1', [part('a')])];
    const [p] = partsOf(save(stored, [line('L1', [bare(part('a'), { unitCost: 10 })])]));
    assert.equal(p.status, 'ORDERED');
    assert.equal(p.supplierId, 's1');
    assert.equal(p.allocatedFromStockOrderId, 'S');
    assert.equal(linkOf(p), 'a');
});

test('each step on its own finds the part on the other line', () => {
    const stored = [line('L1', []), line('L1', [part('a')])];
    const first = [line('L1', [bare(part('a'), { unitCost: 10 })])];
    const { partOf } = pairLinesAndParts(stored, first);
    assert.equal(partOf.get(first[0].components[0]), stored[1].components[0]);
    putBackLinks(stored, first);
    assert.equal(linkOf(first[0].components[0]), 'a');
});

test('an unchanged request keeps every part, lines in any order', () => {
    const a = line('L1', [part('a'), part('b', { unitCost: 7 })]), b = line('L1', [part('c', { poNumber: 'N2' })]);
    const c = line('L1', [part(null, { id: 'c1', status: 'RECEIVED' }), part(null)]);
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
        const stored = [a, b, c].map(copy), sent = order.map((i) => copy(stored[i])), want = copy(sent);
        const { partOf } = pairLinesAndParts(stored, sent);
        sent.forEach((l, at) => l.components.forEach((p, i) => assert.equal(partOf.get(p), stored[order[at]].components[i])));
        assert.deepEqual(save(stored, sent), want);
    }
});

test('parts that differ only in a field the score leaves out still find their own', () => {
    const stored = [line('L1', [part('a', { poNumber: 'N1' })]), line('L1', [part('a', { poNumber: 'N2' })])];
    const sent = [copy(stored[1]), copy(stored[0])];
    const { partOf } = pairLinesAndParts(stored, sent);
    assert.equal(partOf.get(sent[0].components[0]), stored[1].components[0]);
    assert.equal(partOf.get(sent[1].components[0]), stored[0].components[0]);
});

test('between equals the part stays with the line its own line is paired with, before the place', () => {
    const stored = [line('L1', [part('a')], { description: 'one' }), line('L1', [part(null, { description: 'nut', poNumber: 'N9' }), part('b')], { description: 'two' })];
    // the lines swapped; on line two the first part was deleted, so its bolt is at place 0 like the bolt of line one
    const sent = [line('L1', [bare(part('b'))], { description: 'two' }), line('L1', [bare(part('a'))], { description: 'one' })];
    const { partOf } = pairLinesAndParts(stored, sent);
    // the missing link leaves both stored bolts equally good
    assert.equal(partOf.get(sent[0].components[0]), stored[1].components[1]);
    assert.equal(partOf.get(sent[1].components[0]), stored[0].components[0]);
    assert.deepEqual(partsOf(save(stored, sent)).map(linkOf), ['b', 'a']);
});

test('the better pair wins over the own line', () => {
    const stored = [line('L1', [part('a', { unitCost: 100 })], { description: 'one' }), line('L1', [part('b', { unitCost: 55 })], { description: 'two' })];
    const sent = [line('L1', [bare(part('b', { unitCost: 55 }))], { description: 'one' }), line('L1', [bare(part('a'))], { description: 'two' })];
    assert.deepEqual(partsOf(save(stored, sent)).map(linkOf), ['b', 'a']);
});

test('one stored part answers for one sent part only, also across lines', () => {
    const stored = [line('L1', []), line('L1', [part('a')])];
    const sent = [line('L1', [bare(part('a'))]), line('L1', [bare(part('a'))]), line('L1', [bare(part('a'))])];
    const parts = partsOf(save(stored, sent));
    assert.equal(parts.filter((p) => p.status === 'ORDERED').length, 1);
    assert.equal(parts.filter((p) => linkOf(p) === 'a').length, 1);
    assert.equal(parts.filter((p) => p.status === 'NEW').length, 2);
});

test('a sent line of the id that is paired with no stored line takes part too', () => {
    const stored = [line('L1', []), line('L1', [part('a')])];
    const sent = [line('L1', []), line('L1', [], { description: 'pump' }), line('L1', [bare(part('a'), { unitCost: 1 })], { description: 'x' })];
    const [p] = partsOf(save(stored, sent));
    assert.deepEqual([p.status, linkOf(p)], ['ORDERED', 'a']);
});

test('parts with an id pair by it, parts without an id among those without', () => {
    const stored = [line('L1', [part(null, { id: 'p1' })]), line('L1', [part('a'), part(null, { id: 7, status: 'RECEIVED' })])];
    const sent = [line('L1', [part(null, { id: '7', status: 'ORDERED' }), bare(part('a')), part(null, { id: 'p2' })])];
    const { partOf } = pairLinesAndParts(stored, sent);
    const [byId, loose, other] = sent[0].components;
    assert.equal(partOf.get(byId), stored[1].components[1]);
    assert.equal(partOf.get(loose), stored[1].components[0]);
    assert.equal(partOf.has(other), false);
    save(stored, sent);
    assert.deepEqual([byId.status, loose.status, other.status], ['RECEIVED', 'ORDERED', 'NEW']);
    assert.deepEqual([linkOf(byId), linkOf(loose), linkOf(other)], [undefined, 'a', undefined]);
});

test('ids 1 and "1" are the same line id', () => {
    const stored = [line(1, []), line('1', [part('a')])];
    const [p] = partsOf(save(stored, [line(1, [bare(part('a'))])]));
    assert.deepEqual([p.status, linkOf(p)], ['ORDERED', 'a']);
});

test('the rules for which part gets the link stay: a replaced part, a part not owed and a known other link get none', () => {
    const stored = () => [line('L1', []), line('L1', [part('a')])];
    const link = (p, s = stored()) => { const sent = [line('L1', [p])]; putBackLinks(s, sent); return linkOf(sent[0].components[0]); };
    assert.equal(link(bare(part('a'), { description: 'gasket', poNumber: '' })), undefined);
    assert.equal(link(bare(part('a'), { source: 'STOCK' })), undefined);
    assert.equal(link(bare(part('a'), { status: 'NEW' })), undefined);
    assert.equal(link(part('forged')), 'a');
    assert.equal(link(part('b'), [line('L1', [part('b')]), line('L1', [part('a')])]), 'b');
});

test('ids held by one stored line and lines without an id do not share their parts', () => {
    const stored = [line('L1', []), line('L2', [part('a')]), { components: [] }, { components: [part('b')] }];
    const sent = [line('L1', [bare(part('a'))]), line('L1', [bare(part('a'))]), { components: [bare(part('b'))] }];
    const parts = partsOf(save(stored, sent));
    assert.deepEqual(parts.map((p) => p.status), ['NEW', 'NEW', 'NEW']);
    assert.deepEqual(parts.map(linkOf), [undefined, undefined, undefined]);
});

test('odd values never throw', () => {
    const loop = {};
    loop.self = loop;
    const odd = [undefined, null, '', 0, 1, NaN, true, 'x', [], [1], {}, { toString: 1, valueOf: 1 }, Object.create(null), Symbol('s'), 5n, { n: 5n }, loop, () => 1];
    const fields = ['id', 'description', 'componentNumber', 'quantity', 'unitCost', 'status', 'poNumber', 'source', 'supplierId', 'other', ...LINK];
    for (const v of odd) {
        for (const w of odd) {
            const lists = [v, [v], [line(v, w), line(v, [w])], [line('L1', w), line('L1', [v, part('a')])]];
            for (const s of lists) for (const n of lists) {
                pairLinesAndParts(s, n);
                putBackLinks(s, n);
                linkKeepers(s, n);
            }
        }
        for (const f of fields) {
            const make = () => [line('L1', [part('a', { [f]: v })]), line('L1', [part('b', { [f]: v }), bare(part('c'), { [f]: v })])];
            const s = make(), n = make().reverse();
            pairLinesAndParts(s, n);
            putBackLinks(s, n);
            putBackLinks(s, [line('L1', [bare(part('a'))]), line('L1', [bare(part('b'))])]);
        }
    }
});

test('t169 on a shared line id: another, cheaper part in the place of the owed one is refused on any line of the id, an added part is not', () => {
    const other = bare(part('a'), { description: 'nut', poNumber: '', unitCost: 10 });
    const run = (stored, sent) => {
        putBackLinks(stored, sent);
        return owedPartsRefusal({ id: 'A', status: 'OPEN', items: stored }, sent);
    };
    const stored = () => [line('L1', []), line('L1', [part('a')])];
    assert.ok(run(stored(), [line('L1', [copy(other)]), line('L1', [])])?.error);
    assert.ok(run(stored(), [line('L1', []), line('L1', [copy(other)])])?.error);
    assert.ok(run(stored(), [line('L1', [copy(other)])])?.error);
    assert.equal(run(stored(), [line('L1', [copy(other)]), line('L1', [bare(part('a'))])]), null);
    assert.equal(run(stored(), [line('L1', [bare(part('a'))]), line('L1', [])]), null);
});
