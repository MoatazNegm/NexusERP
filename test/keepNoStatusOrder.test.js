// t172: the same parts in another order keep what they owe (shared/keepNoStatus.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planKeepNoStatus } from '../shared/keepNoStatus.js';

const due = (x = {}) => ({ description: 't', source: 'PROCUREMENT', supplierId: 'o1', supplierName: 'Owner One', unitCost: 50, quantity: 1, ...x });
const zero = (x = {}) => due({ unitCost: 0, ...x });
const row = (...components) => ({ id: 'r1', components });
const save = (stored, next) => {
  const restore = planKeepNoStatus(stored, next);
  for (const l of next) for (const p of l.components) if (p && typeof p === 'object' && !p.status) p.status = 'NEW';
  restore();
  return next.map((l) => l.components.map((p) => ('status' in p ? p.status : 'none')));
};
// One row on each side.
const one = (stored, next) => save([row(...stored)], [row(...next)])[0];

test('contract sample: two components in reverse order', () => {
  assert.deepEqual(one([due(), zero()], [zero(), due()]), ['NEW', 'none']);
});

test('contract sample: one shared id, reverse order', () => {
  assert.deepEqual(one([due({ id: 's' }), zero({ id: 's' })], [zero({ id: 's' }), due({ id: 's' })]), ['NEW', 'none']);
});

test('contract samples: null status, a staged twin, a new part, the same order', () => {
  assert.deepEqual(one([due({ status: null }), zero()], [zero(), due({ status: null })]), ['NEW', null]);
  assert.deepEqual(one([due(), due({ status: 'NEW' })], [due({ status: 'NEW' }), due()]), ['NEW', 'none']);
  assert.deepEqual(one([due()], [due({ unitCost: 40 }), due()]), ['NEW', 'none']);
  assert.deepEqual(one([due(), zero()], [due(), zero()]), ['none', 'NEW']);
});

test('table rows', () => {
  const X = (x) => due({ description: 'p', ...x });
  const Y = (x) => zero({ description: 'q', ...x });
  assert.deepEqual(one([due(), zero()], [zero(), due()]), ['NEW', 'none']);
  assert.deepEqual(one([X(), Y()], [Y({ unitCost: 40 }), X()]), ['NEW', 'none']);
  assert.deepEqual(one([X(), Y()], [Y(), X({ unitCost: 60 })]), ['NEW', 'none']);
  assert.deepEqual(one([due()], [due({ unitCost: 40 }), due()]), ['NEW', 'none']);
  assert.deepEqual(one([due(), due({ unitCost: 30 }), zero()], [zero(), due({ unitCost: 30 }), due()]), ['NEW', 'none', 'none']);
});

test('groups: ids as text over all rows, 0 is an id', () => {
  const stored = [row(due({ id: 5 }), zero({ id: 0 })), { id: 'r2', components: [zero({ id: '5' }), due({ id: '0' })] }];
  const next = [row(zero({ id: 5 }), due({ id: '0' })), { id: 'r2', components: [due({ id: '5' }), zero({ id: 0 })] }];
  assert.deepEqual(save(stored, next), [['NEW', 'none'], ['none', 'NEW']]);
});

test('groups: no ids are matched within one row id, rows without id are one row', () => {
  assert.deepEqual(save([row(due())], [{ id: 'r2', components: [due()] }]), [['NEW']]);
  assert.deepEqual(save([{ components: [due()] }, { id: '', components: [zero()] }], [{ id: null, components: [zero()] }, { components: [due()] }]), [['NEW'], ['none']]);
});

test('groups: a part with an id never stands for one without', () => {
  assert.deepEqual(one([due({ id: 'a' })], [due()]), ['NEW']);
  assert.deepEqual(one([due()], [due({ id: 'a' })]), ['NEW']);
});

test('differences: empty forms, numbers as text, lists by JSON, unknown fields, the owner as one', () => {
  const X = due({ unitCost: '50', note: '', tags: [1], extra: 'a' });
  const Y = zero({ tags: [2], extra: 'b' });
  assert.deepEqual(one([X, Y], [zero({ tags: [2], extra: 'b', note: null }), due({ tags: [1], extra: 'a' })]), ['NEW', 'none']);
  // Owner counts once: the first sent part differs in 1 field, the second in 2.
  assert.deepEqual(one([due()], [due({ a: 1, b: 1 }), due({ supplierId: 'o2', supplierName: 'Two' })]), ['NEW', 'none']);
});

test('differences: the status is a field, and a value JSON cannot write differs', () => {
  assert.deepEqual(one([due()], [due({ status: 'AWARDED' }), due()]), ['AWARDED', 'none']);
  const loop = () => { const o = {}; o.o = o; return o; };
  assert.deepEqual(one([due({ x: loop() })], [due({ x: loop(), y: 1 }), due()]), ['NEW', 'none']);
});

test('differences: fields named like object members', () => {
  const odd = (s) => JSON.parse(s);
  assert.deepEqual(one([due(odd('{"__proto__":{},"constructor":1}'))], [due(), due(odd('{"__proto__":{},"constructor":1}'))]), ['NEW', 'none']);
});

test('closest first: same row, then same position, then order', () => {
  const other = (...components) => ({ components });
  assert.deepEqual(save([other(), other(due())], [other(due()), other(due())]), [['NEW'], ['none']]);
  assert.deepEqual(one([zero({ unitCost: 1, quantity: 0 }), due()], [due(), due()]), ['NEW', 'none']);
  assert.deepEqual(save([row(due({ id: 'a' }))], [{ id: 'r2', components: [due({ id: 'a' })] }, row(zero({ id: 'z' }), due({ id: 'a' }))]), [['NEW'], ['NEW', 'none']]);
  assert.deepEqual(one([due(), due()], [due()]), ['none']);
});

test('no id: more than 2 differences needs the same place or the same part text', () => {
  const far = (x) => due({ unitCost: 1, quantity: 2, extra: 1, ...x });
  assert.deepEqual(one([due()], [far({ description: 'u' })]), ['none']);
  assert.deepEqual(one([due()], [zero({ description: 'v', a: 1, b: 1, source: 'x' }), far({ description: 'u' })]), ['none', 'NEW']);
  assert.deepEqual(one([due()], [{ z: 1 }, far()]), ['NEW', 'none']);
  assert.deepEqual(save([row(null, due({ description: ['t'] }))], [row(far({ description: ['t'] }))]), [['NEW']]);
  assert.deepEqual(save([row(null, due({ description: null }))], [row(far({ description: undefined }))]), [['none']]);
  assert.deepEqual(save([row(null, due({ id: 'a' }))], [row(far({ id: 'a', description: 'u' }))]), [['none']]);
});

test('every part of the group takes its own sent part', () => {
  assert.deepEqual(one([due(), zero()], [zero()]), ['NEW']);
  assert.deepEqual(one([due(), due({ status: 'ORDERED' })], [due({ status: 'ORDERED' })]), ['ORDERED']);
  assert.deepEqual(one([due(), zero()], [zero(), zero({ unitCost: 40 })]), ['NEW', 'none']);
});

test('the stored data is not changed and no field is added', () => {
  const stored = [row(due(), zero())];
  const next = [row(zero(), due())];
  const before = JSON.stringify(stored);
  const sent = JSON.stringify(next);
  const restore = planKeepNoStatus(stored, next);
  assert.equal(JSON.stringify(next), sent);
  assert.equal(restore(), undefined);
  assert.equal(JSON.stringify(stored), before);
  assert.equal(JSON.stringify(next), sent);
});

test('odd and very deep data never throws, the other components are still handled', () => {
  let deep = [];
  for (let i = 0; i < 100000; i += 1) deep = [deep];
  const bad = { toString: 1 };
  const odd = () => [null, { id: bad, components: [due({ id: bad }), 5, null, [], due({ description: bad, supplierId: bad, x: deep, status: undefined }), due({ id: deep })] }, { components: 'x' }, row(zero(), due())];
  const next = odd();
  next[3] = row(due(), zero());
  const restore = planKeepNoStatus(odd(), next);
  assert.doesNotThrow(restore);
  assert.equal('status' in next[3].components[0], false);
  for (const x of [undefined, null, 1, 'x', {}, [null], [{ components: [deep, bad] }]]) {
    assert.doesNotThrow(() => planKeepNoStatus(x, x)());
  }
  assert.doesNotThrow(() => planKeepNoStatus([row(due({ status: deep }))], [row(due({ status: deep }))])());
});

test('an owesMoney that throws carries nothing for that part only', () => {
  const trap = () => Object.defineProperty(due({ description: 'bad' }), 'source', { enumerable: true, get() { throw new Error('odd'); } });
  assert.deepEqual(one([trap(), due()], [due(), due({ description: 'bad' })]), ['none', 'NEW']);
});

const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const timed = (stored, next) => {
  const start = performance.now();
  const out = one(stored, next);
  assert.ok(performance.now() - start < 2000);
  return out;
};

test('speed: 3000 unchanged components in reverse order', () => {
  const components = () => many(3000, (i) => due({ id: 's', description: `t${i}`, unitCost: i % 2 }));
  const out = timed(components(), components().reverse());
  assert.deepEqual(out, components().reverse().map((p) => (p.unitCost ? 'none' : 'NEW')));
});

test('speed: 3000 equal components', () => {
  assert.ok(timed(many(3000, () => due()), many(3000, () => due())).every((s) => s === 'none'));
});

test('speed: 300 components that all changed', () => {
  const out = timed(many(300, (i) => due({ description: `t${i}` })), many(300, (i) => due({ description: `t${299 - i}`, quantity: 2 })));
  assert.ok(out.every((s) => s === 'none'));
});
