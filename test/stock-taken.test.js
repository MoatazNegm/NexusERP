// t170: units taken from a stock order by parts of every kind of id (own, shared, none). Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { settleStockTaken } from '../shared/stockTaken.js';
import { putBackLinks } from '../shared/stockLinks.js';
import { isDeadLink } from '../shared/deadLink.js';
import { isRealStockAllocation, stockIdCopies, stockDupFree } from '../shared/orderPermissions.js';

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const a = (count = 4, more = {}) => ({ description: 'p', componentNumber: 'c', status: 'RESERVED', source: 'BOUGHT', poNumber: 'D-1', quantity: count, allocatedFromStockOrderId: 'F', allocatedFromStockOrderRef: 'f', allocatedFromStockCompId: 'k', allocatedFromStockItemId: 'F1', ...more });
const x = (count = 4, more = {}) => a(count, { id: 'x', ...more });
const bare = (count = 4, more = {}) => {
  const p = a(count, more);
  for (const f of LINK) delete p[f];
  return p;
};
const row = (id, ...pieces) => ({ id, components: pieces });
const r = (...pieces) => row('r', ...pieces);
const s = (...pieces) => row('s', ...pieces);

// Result as [asked, free] pairs, with 8 units free.
const run = (stored, sent, free = 8) => settleStockTaken(stored, sent, () => free).map((e) => [e.asked, e.free]);

const samples = [
  [1, [r(a())], [r(a(900))], [[896, 8]]],
  [2, [r(x(), x())], [r(x(4), x(13))], [[9, 8]]],
  [3, [r(a()), s(a())], [r(a(9)), s(a(8))], [[9, 8]]],
  [4, [r(a())], [r(a(12))], []],
  [4, [r(a())], [r(a())], []],
  [4, [r(a())], [r(a(1))], []],
  [5, [r(a(), a())], [r(a(20), a(1))], [[13, 8]]],
  [6, [r(a(), a())], [r(a(12))], []],
  [7, [r(a(), a())], [r(a(13))], [[9, 8]]],
  [8, [r(a())], [r(bare(5))], []],
  [9, [r(a())], [r(bare(900))], [[896, 8]]],
  [10, [r(a()), s()], [r(), s(a(900))], [[896, 8]]],
  [11, [r(a())], [r(a(), a(900))], []],
  [12, [r(x(), a())], [r(x(9), a(8))], [[9, 8]]],
];
samples.forEach(([no, stored, sent, want], i) => {
  test(`sample ${no} (case ${i + 1})`, () => assert.deepEqual(run(structuredClone(stored), structuredClone(sent)), want));
});

test('the result names the stored piece that freeOf was given, once per source', () => {
  const stored = [r(a(), a())];
  const calls = [];
  const found = settleStockTaken(stored, [r(a(20), a(20))], (p) => { calls.push(p); return 8; });
  assert.equal(calls.length, 1);
  assert.equal(found[0].piece, calls[0]);
  assert.ok(stored[0].components.includes(calls[0]));
});

test('freeOf is not called when nothing more is asked; unknown free is not judged', () => {
  settleStockTaken([r(a())], [r(a(2))], () => assert.fail('called'));
  assert.deepEqual(run([r(a())], [r(a(900))], null), []);
});

test('a link comes back exactly as stored, and missing fields are deleted', () => {
  const stored = a();
  delete stored.allocatedFromStockItemId;
  const sent = bare(5, { allocatedFromStockItemId: 'other', allocatedFromStockOrderRef: 'wrong', allocatedFromStockOrderId: '' });
  run([r(stored)], [r(sent)]);
  assert.deepEqual(LINK.map((f) => sent[f]), ['F', 'f', 'k', undefined]);
  assert.equal('allocatedFromStockItemId' in sent, false);
  assert.equal(sent.quantity, 5);
});

test('the stored rows are not changed, sent pieces only in the link fields', () => {
  const stored = [r(a())], before = structuredClone(stored), sent = [r(bare(900, { extra: [1] }))];
  run(stored, sent);
  assert.deepEqual(stored, before);
  assert.deepEqual(sent, [r(a(900, { extra: [1] }))]);
});

test('with a shelf: same shelf, and only the filled fields must be equal, without case and blanks', () => {
  const sh = (p) => ({ ...p, inventoryItemId: 'h' });
  const sent = sh(bare(5, { status: ' reserved ', source: '', poNumber: null, description: 'other' }));
  run([r(sh(a()))], [r(sent)]);
  assert.equal(sent.allocatedFromStockOrderId, 'F');
  for (const more of [{ inventoryItemId: 'g' }, { inventoryItemId: '' }, { inventoryItemId: 'h', status: 'NEW' }]) {
    const no = bare(5, more);
    run([r(sh(a()))], [r(no)]);
    assert.equal('allocatedFromStockOrderId' in no, false);
  }
});

// t179: the stock order F is gone and the receipt marked the part; the order holds two lines, as in the order save and the line edit.
const MARK = { deadLinkReceived: true, receivedQty: 4, source: 'CONSUMED' };
for (const [route, linesOf] of [['order save', (rows) => rows], ['line edit', (rows) => rows.slice(0, 1)]]) {
  for (const status of ['Manufactured', 'AWARDED', 'NEW', 'CANCELLED']) {
    for (const shelf of [{}, { inventoryItemId: 'h' }]) {
      test(`${route}, ${status}, ${shelf.inventoryItemId ? 'a' : 'no'} shelf: a dead link comes back with the mark of its receipt`, () => {
        const order = { id: 'A', items: [r(a(4, { ...MARK, ...shelf, status })), s(x())] }, orders = [order];
        const sent = bare(4, { ...MARK, ...shelf, status });
        delete sent.deadLinkReceived;
        const next = [r(sent), s(x())];
        assert.equal(isDeadLink(order.items[0].components[0], orders, order), true);
        putBackLinks(linesOf(order.items), linesOf(next), orders);
        assert.deepEqual(settleStockTaken(order.items, next, () => null), []);
        assert.equal(sent.allocatedFromStockOrderId, 'F');
        assert.equal(sent.deadLinkReceived, true);
        assert.equal(isDeadLink(sent, orders, order), true);
      });
    }
  }
}

test('no mark comes with a link whose stored piece has none', () => {
  const sent = bare(5);
  run([r(a(4, { deadLinkReceived: 'yes' }))], [r(sent)]);
  assert.equal(sent.allocatedFromStockOrderId, 'F');
  assert.equal('deadLinkReceived' in sent, false);
});

test('without a shelf: all five fields must be equal', () => {
  const sent = bare(5, { description: ' P ', componentNumber: 'C' });
  run([r(a())], [r(sent)]);
  assert.equal(sent.allocatedFromStockOrderId, 'F');
  for (const more of [{ description: 'q' }, { componentNumber: '' }, { poNumber: null }, { inventoryItemId: 'h' }]) {
    const no = bare(5, more);
    run([r(a())], [r(no)]);
    assert.equal('allocatedFromStockOrderId' in no, false);
  }
});

test('keepers use up their stored piece first', () => {
  const sent = bare(5);
  run([r(a())], [r(a(), sent)]);
  assert.equal('allocatedFromStockOrderId' in sent, false);
});

test('pairs: fewer different fields first, then the same place', () => {
  const other = { allocatedFromStockOrderRef: 'g' };
  const near = bare(7);
  run([r(a(4), a(7, other))], [r(near)]);
  assert.equal(near.allocatedFromStockOrderRef, 'g');
  const placed = [bare(5, { description: 'p' }), bare(5)];
  run([r(a(4), a(4, other))], [r({ quantity: 0 }, placed[1])]);
  assert.equal(placed[1].allocatedFromStockOrderRef, 'g');
});

test('a piece paired with an unlinked stored piece stays as it is', () => {
  const sent = bare(900);
  assert.deepEqual(run([r(bare()), s(a())], [r(sent), s(a())]), []);
  assert.equal('allocatedFromStockOrderId' in sent, false);
});

test('a piece moved to another row without its link is counted but not changed', () => {
  const sent = bare(900);
  assert.deepEqual(run([r(a()), s()], [r(), s(sent)]), [[896, 8]]);
  assert.equal('allocatedFromStockOrderId' in sent, false);
  assert.deepEqual(run([r(a())], [s(), row('t', bare(900))]), [[896, 8]]);
});

test('renamed rows go with the stored row at the same place; taken and nameless rows are left over', () => {
  const sent = bare(5);
  run([r(a())], [row('new', sent)]);
  assert.equal(sent.allocatedFromStockOrderId, 'F');
  assert.deepEqual(run([r(a())], [row('new', a(900))]), [[896, 8]]);
  assert.deepEqual(run([row('', a())], [row('', a(900))]), [[896, 8]]);
  assert.deepEqual(run([r(a())], [s(), row('t', a(900))]), [[896, 8]]);
});

test('row and piece ids are compared as text, rows may share an id', () => {
  assert.deepEqual(run([row(1, a(4, { id: 5 })), row('1', a())], [row('1', a(9, { id: '5' }), a(8))]), [[9, 8]]);
});

test('a missing, null or empty stock part id is one source; another stock part id is another', () => {
  assert.deepEqual(run([r(a(4, { allocatedFromStockCompId: null })), s(a(4, { allocatedFromStockCompId: '' }))], [r(a(9, { allocatedFromStockCompId: null })), s(a(8, { allocatedFromStockCompId: '' }))]), [[9, 8]]);
  assert.deepEqual(run([r(a()), s(a(4, { allocatedFromStockCompId: 'm' }))], [r(a(9)), s(a(8, { allocatedFromStockCompId: 'm' }))]), []);
});

test('units: number or text; odd and negative counts are 0; sums are rounded', () => {
  assert.deepEqual(run([r(a())], [r(a('900'))]), [[896, 8]]);
  for (const odd of ['x', -5, null, true, [9], Infinity]) assert.deepEqual(run([r(a(odd))], [r(a(9))]), [[9, 8]]);
  assert.deepEqual(run([r(a(0, { id: 1 }), a(0, { id: 2 }))], [r(a(0.1, { id: 1 }), a(0.2, { id: 2 }))], 0.3), []);
});

test('a lowered piece pays for a raised one', () => {
  assert.deepEqual(run([r(a(10)), s(a(10))], [r(a(19)), s(a(1))]), []);
});

test('an id sent once counts linked or not, with a source the id has', () => {
  assert.deepEqual(run([r(x())], [r(bare(900, { id: 'x' }))]), [[896, 8]]);
  assert.deepEqual(run([r(x())], [r(x(900, { allocatedFromStockOrderId: 'Z' }))]), [[896, 8]]);
  const two = [r(x(4)), s(x(800, { allocatedFromStockOrderId: 'G' }))];
  assert.deepEqual(run(two, [s(bare(900, { id: 'x' }))]), [[100, 8]]);
});

test('an id sent more than once counts only its linked pieces; a new id does not count', () => {
  assert.deepEqual(run([r(x())], [r(x(4), bare(900, { id: 'x' }))]), []);
  assert.deepEqual(run([r(a())], [r(a(), a(900, { id: 'new' }))]), []);
});

test('odd data gives no error and keeps its place', () => {
  for (const odd of [undefined, null, 'text', 5, {}, []]) {
    assert.deepEqual(run(odd, odd), []);
    assert.deepEqual(run([odd, r(odd, a()), row('q', ...[odd])], [odd, r(odd, a(900)), { id: 'q', components: odd }]), [[896, 8]]);
  }
});

test('objects with an odd toString in fields give no error', () => {
  const odd = { toString: 1 };
  for (const f of ['description', 'componentNumber', 'status', 'source', 'poNumber', 'inventoryItemId']) {
    for (const v of [odd, [odd]]) {
      assert.deepEqual(run([r(a(4, { [f]: v }))], [r(bare(900, { [f]: v }))]), [[896, 8]]);
    }
  }
  for (const f of ['allocatedFromStockOrderId', 'allocatedFromStockCompId']) {
    assert.deepEqual(run([r(x(4, { [f]: odd }))], [r(x(900, { [f]: odd }))]), [[896, 8]]);
  }
});

test('a huge count does not overflow when rounded', () => {
  assert.deepEqual(run([r(a(1))], [r(a(1e308))]), [[1e308, 8]]);
});

// The caller in server.js, taken out of its text: the free units come from the stock order.
const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const body = /^function stockTakenRefusal\(.*?^\}\r?$/ms.exec(source)[0];
const stockTakenRefusal = new Function('OrderStatus', 'isRealStockAllocation', 'stockIdCopies', 'stockDupFree', 'settleStockTaken', `${body}\nreturn stockTakenRefusal;`)(
  { REJECTED: 'REJECTED' }, isRealStockAllocation, stockIdCopies, stockDupFree, settleStockTaken);
const L = { allocatedFromStockOrderId: 'S', allocatedFromStockOrderRef: 'REF-S', allocatedFromStockCompId: 'k', allocatedFromStockItemId: 'S1' };
const taken = (quantity, more = {}) => ({ description: 'bolt', status: 'ORDERED', source: 'PROCUREMENT', poNumber: 'PO-1', quantity, ...L, ...more });
const refusal = (stockParts, was, now, more = {}) => {
  const order = { id: 'A', internalOrderNumber: 'INT-A', status: 'WAITING_SUPPLIERS', items: [{ id: 'A1', components: [taken(was)] }] };
  const stock = { id: 'S', isStockOrder: true, status: 'WAITING_SUPPLIERS', items: [{ id: 'S1', components: stockParts }], ...more };
  return stockTakenRefusal({ orders: [stock, order] }, order, [{ id: 'A1', components: [taken(now)] }]);
};
const stockPart = (quantity, more = {}) => ({ id: 'k', description: 'bolt', status: 'ORDERED', source: 'PROCUREMENT', poNumber: 'PO-1', quantity, ...more });

test('fractional quantities: what is free is rounded to 3 decimals, as what is asked', () => {
  const free = 0.3 - 0.1; // 0.19999999999999998
  assert.ok(free < 0.2);
  assert.equal(refusal([stockPart(free)], 0.1, 0.3), null);
  assert.match(refusal([stockPart(free)], 0.1, 0.301).error, /holds only 0\.2 more of bolt, the change asks for 0\.201 more/);
  assert.equal(refusal([stockPart(1.005)], 1, 2.005), null);
});

test('fractional quantities, the stock order holds the part id twice', () => {
  const twice = [stockPart(0.2, { originalQuantity: 0.3, allocatedQty: 0.1 }), stockPart(0.2, { originalQuantity: 0.3, allocatedQty: 0.1 })];
  assert.equal(refusal(twice, 0.1, 0.3), null);
  assert.match(refusal(twice, 0.1, 0.301).error, /holds only 0\.2 more/);
});

test('whole quantities: by the free units accepted, one more refused in both languages', () => {
  assert.equal(refusal([stockPart(8)], 4, 12), null);
  const no = refusal([stockPart(8)], 4, 13);
  assert.match(no.error, /INT-A.*REF-S holds only 8 more of bolt, the change asks for 9 more/);
  assert.match(no.errorAr, /REF-S.*8.*9/);
});

test('a cancelled stock order gives nothing more; a link that names no stock part is not judged, as for a part with its own id', () => {
  assert.match(refusal([stockPart(8)], 4, 5, { status: 'REJECTED' }).error, /holds only 0 more/);
  assert.equal(refusal([], 4, 5), null);
});
