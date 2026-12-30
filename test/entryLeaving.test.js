import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedOn, planLeaving } from '../shared/entryLeaving.js';

const p = Object.freeze({ owed: true, offerId: 'o1', dealId: 'd1', billNo: 'B-1', count: 4, arrived: 2, released: 0 });
const s = Object.freeze({ offerId: 'o2', dealId: 'd2', billNo: 'B-2', open: true });
const n = Object.freeze({ owed: false, offerId: 'o1', count: 4, arrived: 0, released: 0 });
const out = (goesBack, keepOwed, takeOff) => ({ goesBack, keepOwed, takeOff });
const noOffer = { ...p, offerId: null, dealId: '' };

const samples = [
  [1, n, s, false, out(true, 0, 0)],
  [2, { ...n, owed: undefined }, s, false, out(true, 0, 0)],
  [3, { ...p, owed: false }, s, false, out(true, 0, 0)],
  [4, n, { ...s, open: false }, false, out(false, 0, 0)],
  [5, { ...p, owed: 'true' }, s, false, out(true, 0, 0)],
  [6, p, s, true, out(false, 2, 4)],
  [7, { ...p, arrived: 0 }, s, true, out(false, 0, 4)],
  [8, { ...p, released: 1 }, s, true, out(false, 3, 5)],
  [9, p, { ...s, offerId: 'o1', dealId: 'd1' }, false, out(true, 0, 0)],
  [10, p, { ...s, dealId: 'd1', billNo: 'B-1' }, true, out(false, 2, 4)],
  [11, p, { ...s, offerId: 'o1' }, true, out(false, 2, 4)],
  [12, p, { ...s, open: false }, true, out(false, 2, 0)],
  [13, p, null, false, out(false, 2, 0)],
  [14, noOffer, { ...s, billNo: ' b-1 ' }, false, out(true, 0, 0)],
  [15, noOffer, { ...s, earlierBillNo: 'B-1' }, false, out(true, 0, 0)],
  [16, noOffer, s, true, out(false, 2, 4)],
  [17, { ...p, arrived: 9 }, s, true, out(false, 4, 4)],
  [18, { ...p, count: '0.3', arrived: 0.1, released: 0.2 }, s, true, out(false, 0.3, 0.5)],
];

for (const [no, piece, source, moved, plan] of samples) {
  test(`contract sample ${no}`, () => {
    assert.equal(movedOn(piece, source), moved);
    assert.deepEqual(planLeaving(piece, source), plan);
  });
}

test('rule 1: a piece or source that is no plain object has not moved on', () => {
  for (const bad of [null, undefined, 0, 'x', true, [], () => {}]) {
    assert.equal(movedOn(bad, s), false);
    assert.equal(movedOn(p, bad), false);
    assert.deepEqual(planLeaving(bad, s), out(false, 0, 0));
  }
});

test('rule 2: only owed exactly true lets any mark decide', () => {
  const differing = [s, { dealId: 'd2' }, { billNo: 'B-2' }];
  for (const owed of [false, undefined, null, 'true', 1, {}, [true], new Boolean(true)]) {
    for (const source of differing) assert.equal(movedOn({ ...p, owed }, source), false);
  }
  for (const source of differing) assert.equal(movedOn(p, source), true);
});

test('rule 3: the same offer decides nothing, a differing one decides first', () => {
  assert.equal(movedOn(p, { offerId: 'o1' }), false);
  assert.equal(movedOn(p, { offerId: 'o1', dealId: 'd2' }), true);
  assert.equal(movedOn(p, { offerId: 'o2', dealId: 'd1', billNo: 'B-1' }), true);
});

test('rule 4: a deal on both sides decides before the bill number', () => {
  assert.equal(movedOn(p, { dealId: 'd1', billNo: 'B-9' }), false);
  assert.equal(movedOn(p, { dealId: 'd9', billNo: 'B-1' }), true);
});

test('rules 5 and 6: bill numbers, else not known', () => {
  assert.equal(movedOn(p, { billNo: 'B-9', earlierBillNo: 'B-8' }), true);
  assert.equal(movedOn(p, { billNo: 'B-9', earlierBillNo: ' b-1' }), false);
  assert.equal(movedOn(p, { earlierBillNo: 'B-9' }), false);
  assert.equal(movedOn({ owed: true }, s), false);
  assert.equal(movedOn(p, {}), false);
});

test('filled marks: text or finite number, without case and outer blanks', () => {
  for (const v of [undefined, null, '', '  ', NaN, Infinity, true, ['o9'], {}]) {
    assert.equal(movedOn({ owed: true, offerId: v, dealId: v, billNo: v }, s), false);
    assert.equal(movedOn(p, { offerId: v, dealId: v, billNo: v }), false);
  }
  assert.equal(movedOn(p, { offerId: ' O1 ', dealId: 'D1 ' }), false);
  assert.equal(movedOn({ owed: true, offerId: 7 }, { offerId: '7' }), false);
  assert.equal(movedOn({ owed: true, offerId: 0 }, { offerId: 1 }), true);
});

test('open is exactly true, also for a piece never bought apart', () => {
  for (const open of ['true', 1, undefined, false]) {
    assert.deepEqual(planLeaving({ ...n, arrived: 3, released: 1 }, { ...s, open }), out(false, 4, 0));
  }
});

test('units: texts count, odd numbers are 0, results rounded', () => {
  assert.deepEqual(planLeaving({ ...p, count: '4', arrived: '2' }, s), out(false, 2, 4));
  assert.deepEqual(planLeaving({ ...p, count: -1, arrived: Infinity, released: 'x' }, s), out(false, 0, 0));
  assert.deepEqual(planLeaving({ ...p, count: 0.1, arrived: 0.1, released: 0.2 }, s), out(false, 0.3, 0.3));
});

test('nothing throws on hostile data', () => {
  const trap = Object.defineProperty({}, 'owed', { get() { throw new Error('no'); } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.equal(movedOn(trap, s), false);
  assert.equal(movedOn(proxy, s), false);
  assert.equal(movedOn(p, proxy), false);
  assert.deepEqual(planLeaving(p, proxy), out(false, 2, 0));
});
