// An amount part is not lost to a look-alike that has a status.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planKeepNoStatus } from '../shared/keepNoStatus.js';

const nut = (x = {}) => ({ id: 's', description: 'nut', source: 'PROCUREMENT', supplierId: 'o1', unitCost: 100, quantity: 1, ...x });
const other = (x = {}) => nut({ description: 'x', status: 'RFP_SENT', ...x });
const edited = (x = {}) => nut({ description: 'nut (new text)', quantity: 3, ...x });
const row = (...components) => ({ id: 'r1', components });
const save = (stored, next) => {
  const before = structuredClone(stored);
  const restore = planKeepNoStatus(stored, next);
  for (const l of next) for (const p of l.components) if (p && !p.status) p.status = 'NEW';
  restore();
  assert.deepEqual(stored, before);
  return next.map((l) => l.components.map((p) => ('status' in p ? p.status : 'none')));
};
const one = (stored, next) => save([row(...stored)], [row(...next)])[0];
const noId = (parts) => parts.map(({ id, ...p }) => p);

test('the sample, with an id and without', () => {
  for (const status of ['PENDING_OFFER', 'NEW', 'cancelled', 'Awarded', 'RFP_SENT']) {
    const sent = () => [nut({ status }), edited(), other()];
    assert.deepEqual(one([nut(), other()], sent()), [status, 'none', 'RFP_SENT']);
  }
  assert.deepEqual(one(noId([nut(), other()]), noId([nut({ status: 'PENDING_OFFER' }), edited(), other()])), ['PENDING_OFFER', 'none', 'RFP_SENT']);
});

test('the stored empty value comes back', () => {
  for (const status of [null, '']) assert.deepEqual(one([nut({ status }), other()], [nut({ status: 'NEW' }), edited({ status: '' }), other()]), ['NEW', status, 'RFP_SENT']);
});

test('an amount part without a partner', () => {
  // the sent part without a status stands for a stored part with one, from which it differs in the status only
  assert.deepEqual(one([nut(), nut({ description: 'nut (new text)', quantity: 3, status: 'NEW' })], [edited()]), ['none']);
});

test('one that became ORDERED keeps that pair', () => {
  for (const status of ['ORDERED', 'ordered', 'RECEIVED', ' NEW']) assert.deepEqual(one([nut(), other()], [nut({ status }), edited(), other()]), [status, 'NEW', 'RFP_SENT']);
});

test('one whose sent part has no status keeps that pair', () => {
  assert.deepEqual(one([nut(), other()], [nut({ quantity: 2 }), edited(), other()]), ['none', 'NEW', 'RFP_SENT']);
});

test('two amount parts at once, closest first', () => {
  const [a, b] = [nut({ unitCost: 10 }), nut({ unitCost: 20, description: 'bolt' })];
  const sent = [{ ...a, status: 'NEW' }, { ...b, status: 'NEW' }, { ...b, quantity: 5, note: 'n' }, { ...a, quantity: 5, note: 'n' }];
  assert.deepEqual(one([a, b], structuredClone(sent)), ['NEW', 'NEW', 'none', 'none']);
  assert.deepEqual(one([a, b], structuredClone(sent.slice(0, 3))), ['NEW', 'NEW', 'none']);
});

test('one sent part for one amount part: the first of two equal ones', () => {
  const sent = [nut({ status: 'NEW' }), nut({ status: 'NEW' }), edited({ status: null })];
  assert.deepEqual(one([nut({ status: null }), nut({ status: '' })], sent), ['NEW', 'NEW', null]);
});

test('a sent part that stands for a stored part without a status is not open', () => {
  const free = nut({ description: 'nut (new text)', quantity: 3, unitCost: 0 });
  assert.deepEqual(one([nut(), free], [nut({ status: 'NEW' }), structuredClone(free)]), ['NEW', 'NEW']);
});

test('without an id: far apart needs the same place or the same description', () => {
  const far = (x) => edited({ unitCost: 7, ...x });
  const go = (sent) => one(noId([nut(), other()]), noId([nut({ status: 'NEW' }), other(), sent]));
  assert.deepEqual(go(far()), ['NEW', 'RFP_SENT', 'NEW']);
  assert.deepEqual(go(far({ description: 'nut', note: 'n' })), ['NEW', 'RFP_SENT', 'none']);
  assert.deepEqual(one([nut(), other()], [nut({ status: 'NEW' }), other(), far()]), ['NEW', 'RFP_SENT', 'none']);
});

test('two groups never mix', () => {
  assert.deepEqual(one([nut(), other()], [nut({ status: 'NEW' }), edited({ id: 't' }), other()]), ['NEW', 'NEW', 'RFP_SENT']);
  assert.deepEqual(save([row(...noId([nut()]))], [row(...noId([nut({ status: 'NEW' })])), { id: 'r2', components: noId([edited()]) }]), [['NEW'], ['NEW']]);
});

test('odd statuses do not throw', () => {
  const bad = { toString: 1 };
  for (const status of [bad, 5, true, [], ['NEW']]) {
    const next = [row(nut({ status }), edited(), null, other())];
    assert.doesNotThrow(() => planKeepNoStatus([row(nut(), other({ status }))], next)());
    assert.equal(next[0].components[0].status, status);
  }
});

test('speed: 300 changed amount parts, each with a look-alike', () => {
  const parts = Array.from({ length: 300 }, (_, i) => nut({ description: `t${i}` }));
  const start = performance.now();
  const out = one(parts, parts.flatMap((p) => [{ ...p, status: 'NEW' }, { ...p, quantity: 2, unitCost: 5 }]));
  assert.ok(performance.now() - start < 2000);
  assert.ok(out.every((s, i) => s === (i % 2 ? 'none' : 'NEW')));
});
