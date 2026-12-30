import test from 'node:test';
import assert from 'node:assert/strict';
import { laterStageRefusal, keepArrivedCount, keepCounts } from '../shared/statusKeep.js';

const ARRIVED = ['RECEIVED', 'RESERVED', 'STOCKED'];
const LATER = ['IN_STOCK', 'IN_MANUFACTURING', 'MANUFACTURED', 'CONSUMED', 'DEPLETED', 'DELIVERED'];
const NINE = [...ARRIVED, ...LATER];

const counted = (p) => (Number(p.receivedQty) || 0) + (Number(p.releasedToStockQty) || 0);
const facts = {
  arrived: (p) => counted(p) || (ARRIVED.includes(p.status) ? p.count : 0),
  owes: (p) => p.price > 0,
  loose: (p) => p.link === 'nothing',
};
const piece = (extra = {}) => ({ id: 'a', text: 'thing', status: 'RECEIVED', count: 4, price: 50, ...extra });
const boom = () => { throw new Error('boom'); };
const says = (arrived, owes = true, loose = false) => ({ arrived: () => arrived, owes: () => owes, loose: () => loose });

// [number, stored extra, sent, refusal, sent afterwards (null: keepArrivedCount is not called)]
const samples = [
  [1, { status: 'RECEIVED' }, { status: 'IN_STOCK' }, null, { status: 'IN_STOCK', receivedQty: 4 }],
  [2, { status: 'RESERVED' }, { status: 'ORDERED', receivedQty: null }, null, { status: 'ORDERED', receivedQty: 4 }],
  [3, { status: 'RECEIVED', receivedQty: 3 }, { status: 'CONSUMED' }, null, { status: 'CONSUMED' }],
  [4, { status: 'RECEIVED' }, { status: 'STOCKED' }, null, { status: 'STOCKED' }],
  [5, { status: 'ORDERED' }, { status: 'IN_STOCK' }, { to: 'IN_STOCK' }, null],
  [6, { status: 'ORDERED' }, { status: ' in-manufacturing ' }, { to: 'IN_MANUFACTURING' }, null],
  [7, { status: 'ORDERED', receivedQty: 1 }, { status: 'MANUFACTURED' }, null, { status: 'MANUFACTURED' }],
  [8, { status: 'ORDERED', price: 0 }, { status: 'DELIVERED' }, null, { status: 'DELIVERED' }],
  [9, { status: 'IN_STOCK' }, { status: 'DELIVERED' }, null, { status: 'DELIVERED' }],
  [10, { status: 'RECEIVED', link: 'nothing' }, { status: 'CONSUMED' }, null, { status: 'CONSUMED', receivedQty: 4, deadLinkReceived: true }],
  [11, { status: 'RECEIVED' }, { price: 5 }, null, { price: 5 }],
  [12, { status: 'ORDERED' }, { status: 'RESERVED' }, { to: 'RESERVED' }, null],
];

for (const [n, extra, sent, refusal, after] of samples) {
  test(`sample ${n}`, () => {
    const stored = piece(extra);
    const before = { ...stored };
    const s = { ...sent };
    assert.deepStrictEqual(laterStageRefusal(stored, s, facts), refusal);
    assert.deepStrictEqual(s, sent);
    if (after) {
      assert.equal(keepArrivedCount(stored, s, facts), undefined);
      assert.deepStrictEqual(s, after);
    }
    assert.deepStrictEqual(stored, before);
  });
}

const kept = [
  [13, { status: 'RECEIVED', receivedQty: 3 }, { status: 'CONSUMED' }, { status: 'CONSUMED', receivedQty: 3 }],
  [14, { status: 'ORDERED', receivedQty: 1, releasedToStockQty: 2, deadLinkReceived: true }, { status: 'ORDERED', receivedQty: null },
    { status: 'ORDERED', receivedQty: null, releasedToStockQty: 2, deadLinkReceived: true }],
  [15, { status: 'RECEIVED' }, { status: 'RECEIVED' }, { status: 'RECEIVED' }],
];

for (const [n, extra, sent, after] of kept) {
  test(`sample ${n}`, () => {
    const stored = piece(extra);
    const before = { ...stored };
    const s = { ...sent };
    assert.equal(keepCounts(stored, s), undefined);
    assert.deepStrictEqual(s, after);
    assert.deepStrictEqual(stored, before);
  });
}

const notPlain = () => [undefined, null, 5, 'IN_STOCK', true, [], new Map(), new (class A {})(), () => {}];

test('the stage counts as changed only for plain objects and an own stage field', () => {
  const open = says(0, true);
  const ready = piece({ status: 'ORDERED' });
  for (const bad of notPlain()) {
    const sent = bad !== null && typeof bad === 'object' || typeof bad === 'function' ? Object.assign(bad, { status: 'IN_STOCK' }) : bad;
    assert.equal(laterStageRefusal(ready, sent, open), null);
    assert.equal(laterStageRefusal(bad, { status: 'IN_STOCK' }, open), null);
  }
  assert.equal(laterStageRefusal(ready, Object.create({ status: 'IN_STOCK' }), open), null);
  const inherited = Object.create({ status: 'CONSUMED' });
  keepArrivedCount(piece(), inherited, says(4));
  assert.deepEqual(Object.keys(inherited), []);
  const bare = Object.assign(Object.create(null), { status: 'IN_STOCK' });
  assert.deepStrictEqual(laterStageRefusal(ready, bare, open), { to: 'IN_STOCK' });
  keepArrivedCount(piece(), bare, says(4));
  assert.equal(bare.receivedQty, 4);
});

test('the same value is no change', () => {
  for (const stage of ['ORDERED', 'consumed', undefined]) {
    const sent = { status: stage };
    assert.equal(laterStageRefusal(piece({ status: stage }), sent, says(0)), null);
    keepArrivedCount(piece({ status: stage }), sent, says(4));
    assert.deepStrictEqual(sent, { status: stage });
  }
});

test('the sent and stored stages are compared in plain spelling', () => {
  for (const stage of NINE) {
    const spelled = `  ${stage.toLowerCase().replaceAll('_', ' - ')}\t`;
    assert.deepStrictEqual(laterStageRefusal(piece({ status: 'ORDERED' }), { status: stage }, says(0)), { to: stage });
    assert.deepStrictEqual(laterStageRefusal(piece({ status: 'ORDERED' }), { status: spelled }, says(0)), { to: stage });
    for (const to of NINE) {
      assert.equal(laterStageRefusal(piece({ status: spelled }), { status: to }, says(0)), null);
    }
  }
  assert.deepStrictEqual(laterStageRefusal(piece({ status: 'ORDERED' }), { status: 'in  - - manufacturing' }, says(0)), { to: 'IN_MANUFACTURING' });
});

test('a stage that is not a text or not one of the nine is no known stage', () => {
  for (const stage of [undefined, null, 1, ['IN_STOCK'], { toString: () => 'IN_STOCK' }, new String('IN_STOCK'), Symbol('IN_STOCK'), '', 'RE_CEIVED', 'ORDERED', 'RECEIVE']) {
    assert.equal(laterStageRefusal(piece({ status: 'ORDERED' }), { status: stage }, says(0)), null);
  }
  for (const stored of [{}, { status: null }, { status: 7 }, { status: ['RECEIVED'] }, { status: 'other' }]) {
    assert.deepStrictEqual(laterStageRefusal(stored, { status: 'CONSUMED' }, says(0)), { to: 'CONSUMED' });
  }
});

test('refused only without a finite arrived number above 0 and with owes exactly true', () => {
  const stored = piece({ status: 'ORDERED' });
  const sent = { status: 'CONSUMED' };
  for (const arrived of [0, -1, NaN, Infinity, -Infinity, '4', 4n, null, undefined, {}]) {
    assert.deepStrictEqual(laterStageRefusal(stored, sent, says(arrived)), { to: 'CONSUMED' });
  }
  for (const arrived of [1, 0.5]) assert.equal(laterStageRefusal(stored, sent, says(arrived)), null);
  for (const owes of [false, 1, 'true', {}, null, undefined]) {
    assert.equal(laterStageRefusal(stored, sent, { arrived: () => 0, owes: () => owes }), null);
  }
});

test('owes is asked only when all the other points hold', () => {
  let asked = 0;
  const spy = (arrived) => ({ arrived: () => arrived, owes: (p) => { asked += 1; assert.equal(p, stored); return true; } });
  let stored = piece({ status: 'ORDERED' });
  laterStageRefusal(stored, { price: 1 }, spy(0));
  laterStageRefusal(stored, { status: 'ORDERED' }, spy(0));
  laterStageRefusal(stored, { status: 'OTHER' }, spy(0));
  laterStageRefusal(stored, { status: 'CONSUMED' }, spy(2));
  stored = piece({ status: 'IN_STOCK' });
  laterStageRefusal(stored, { status: 'CONSUMED' }, spy(0));
  assert.equal(asked, 0);
  stored = piece({ status: 'ORDERED' });
  laterStageRefusal(stored, { status: 'CONSUMED' }, spy(0));
  assert.equal(asked, 1);
});

test('only the three exact arrived stages leave the count unwritten', () => {
  for (const stage of ARRIVED) {
    const sent = { status: stage };
    keepArrivedCount(piece({ status: 'ORDERED' }), sent, says(4, true, true));
    assert.deepStrictEqual(sent, { status: stage });
  }
  for (const stage of [...LATER, 'received', ' RESERVED', 'STOCK-ED', 'ORDERED', 'other', '', null, undefined, 3]) {
    const sent = { status: stage, receivedQty: 99, price: 1 };
    keepArrivedCount(piece(), sent, says(4));
    assert.deepStrictEqual(sent, { status: stage, receivedQty: 4, price: 1 });
  }
});

test('stored counts must both read as 0', () => {
  for (const zero of [undefined, null, 0, '0', '', 'x', NaN, false, [], {}, Symbol('n'), Object.create(null), { valueOf: boom }]) {
    for (const field of ['receivedQty', 'releasedToStockQty']) {
      const sent = { status: 'CONSUMED' };
      keepArrivedCount(piece({ [field]: zero }), sent, says(4));
      assert.deepStrictEqual(sent, { status: 'CONSUMED', receivedQty: 4 });
    }
  }
  for (const some of [1, -1, '2', true, [3], 5n, Infinity]) {
    for (const field of ['receivedQty', 'releasedToStockQty']) {
      const sent = { status: 'CONSUMED' };
      keepArrivedCount(piece({ [field]: some }), sent, says(4, true, true));
      assert.deepStrictEqual(sent, { status: 'CONSUMED' });
    }
  }
});

test('nothing is written without a finite arrived number above 0', () => {
  for (const arrived of [0, -2, NaN, Infinity, '4', null, undefined]) {
    const sent = { status: 'CONSUMED' };
    keepArrivedCount(piece(), sent, says(arrived, true, true));
    assert.deepStrictEqual(sent, { status: 'CONSUMED' });
  }
});

test('the loose mark is written only for exactly true', () => {
  for (const loose of [false, 1, 'true', null, undefined]) {
    const sent = { status: 'CONSUMED', deadLinkReceived: 'kept' };
    keepArrivedCount(piece(), sent, says(2, true, loose));
    assert.deepStrictEqual(sent, { status: 'CONSUMED', deadLinkReceived: 'kept', receivedQty: 2 });
  }
});

test('facts that throw or are missing cause no error', () => {
  const throwing = { arrived: boom, owes: boom, loose: boom };
  for (const f of [throwing, {}, undefined, null]) {
    const sent = { status: 'CONSUMED' };
    assert.equal(laterStageRefusal(piece({ status: 'ORDERED' }), sent, f), null);
    keepArrivedCount(piece(), sent, f);
    assert.deepStrictEqual(sent, { status: 'CONSUMED' });
  }
  assert.deepStrictEqual(laterStageRefusal(piece({ status: 'ORDERED' }), { status: 'CONSUMED' }, { arrived: boom, owes: () => true }), { to: 'CONSUMED' });
  const sent = { status: 'CONSUMED' };
  keepArrivedCount(piece(), sent, { arrived: () => 4, loose: boom });
  assert.deepStrictEqual(sent, { status: 'CONSUMED', receivedQty: 4 });
});

test('a count that cannot be read at all reads as 0', () => {
  const stored = piece();
  Object.defineProperty(stored, 'receivedQty', { get: boom, enumerable: true });
  const sent = { status: 'CONSUMED' };
  keepArrivedCount(stored, sent, says(4));
  assert.deepStrictEqual(sent, { status: 'CONSUMED', receivedQty: 4 });
  const whole = { status: 'CONSUMED' };
  keepCounts(stored, whole);
  assert.deepStrictEqual(whole, { status: 'CONSUMED' });
});

test('keepCounts copies own stored fields only where sent has none of its own', () => {
  const mark = { any: 'value' };
  const stored = { status: 'RECEIVED', receivedQty: undefined, releasedToStockQty: 'two', deadLinkReceived: mark, price: 5 };
  const sent = {};
  keepCounts(stored, sent);
  assert.deepStrictEqual(Object.keys(sent), ['receivedQty', 'releasedToStockQty', 'deadLinkReceived']);
  assert.equal(sent.receivedQty, undefined);
  assert.equal(sent.releasedToStockQty, 'two');
  assert.equal(sent.deadLinkReceived, mark);
  for (const value of [0, null, undefined]) {
    const own = { receivedQty: value, releasedToStockQty: value, deadLinkReceived: value };
    keepCounts({ receivedQty: 1, releasedToStockQty: 2, deadLinkReceived: true }, own);
    assert.deepStrictEqual(own, { receivedQty: value, releasedToStockQty: value, deadLinkReceived: value });
  }
  const none = {};
  keepCounts(Object.create({ receivedQty: 1, releasedToStockQty: 2, deadLinkReceived: true }), none);
  keepCounts({}, none);
  assert.deepStrictEqual(none, {});
});

test('keepCounts does nothing unless both are plain objects', () => {
  for (const bad of notPlain()) {
    const sent = {};
    const stored = bad !== null && typeof bad === 'object' || typeof bad === 'function' ? Object.assign(bad, { receivedQty: 1 }) : bad;
    keepCounts(stored, sent);
    assert.deepStrictEqual(sent, {});
    if (bad !== null && typeof bad === 'object') {
      delete bad.receivedQty;
      keepCounts({ receivedQty: 1 }, bad);
      assert.equal(Object.hasOwn(bad, 'receivedQty'), false);
    } else {
      assert.equal(keepCounts({ receivedQty: 1 }, bad), undefined);
    }
  }
});

test('only spaces and - are joined as one _ in the plain spelling', () => {
  const stored = piece({ status: 'ORDERED' });
  for (const gap of ['\t', '\n', '\r\n', '\u00a0', ' \t']) {
    assert.equal(laterStageRefusal(stored, { status: `RECEIVED${gap}WORK` }, says(0)), null);
  }
  assert.deepStrictEqual(laterStageRefusal(stored, { status: '\n in - manufacturing \t' }, says(0)), { to: 'IN_MANUFACTURING' });
});
