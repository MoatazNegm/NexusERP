// t143: a part that is new on an OUTSOURCING line gives up its supplier. The write routes: scripts/fb12580.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnAddedParts as drop } from '../shared/outsourceSupplier.js';

const part = (extra = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'PENDING_OFFER', supplierId: 's1', supplierName: 'Sup One', quantity: 1, unitCost: 100, ...extra });
const line = (productionType, components, id = 'l1') => ({ id, productionType, components });
const names = (l) => l.components.map((p) => p.supplierId);
const orderOf = (...items) => ({ status: 'WAITING_SUPPLIERS', items });

test('a new line: whatever status or PO number is sent, only a stock part keeps its supplier', () => {
  const next = line('OUTSOURCING', [part(), part({ id: 'b', status: 'ORDERED', poNumber: 'PO-9' }), part({ id: 'c', status: 'AWARDED' }), part({ id: 'd', source: 'STOCK' })]);
  assert.equal(drop(undefined, next, null, orderOf(next)), 3);
  assert.deepEqual(names(next), [undefined, undefined, undefined, 's1']);
  assert.ok(!('supplierName' in next.components[0]));
  assert.equal(next.components[0].unitCost, 100);
});

test('other line types are left alone', () => {
  for (const type of ['MANUFACTURING', 'TRADING', 'SERVICE', undefined]) {
    const next = line(type, [part()]);
    assert.equal(drop(undefined, next, null, orderOf(next)), 0);
    assert.deepEqual(names(next), ['s1']);
  }
});

test('a stored line: older parts, bought and not, stay; a new one beside them loses its supplier', () => {
  const old = [part({ id: 'x', status: 'ORDERED', poNumber: 'PO-1' }), part({ id: 'y', status: 'NEW' })];
  const stored = line('OUTSOURCING', old), next = line('OUTSOURCING', [...structuredClone(old), part({ id: 'z', status: 'ORDERED', poNumber: 'PO-2' })]);
  assert.equal(drop(stored, next, orderOf(stored), orderOf(next)), 1);
  assert.deepEqual(names(next), ['s1', 's1', undefined]);
});

test('a copy of a stored part is new: only the first keeps the supplier', () => {
  const stored = line('OUTSOURCING', [part({ status: 'ORDERED' })]), next = line('OUTSOURCING', [part({ status: 'ORDERED' }), part({ status: 'ORDERED' })]);
  assert.equal(drop(stored, next, orderOf(stored), orderOf(next)), 1);
  assert.deepEqual(names(next), ['s1', undefined]);
});

test('parts without an id: the stored one stays, the new one does not', () => {
  const stored = line('OUTSOURCING', [part({ id: undefined })]), next = line('OUTSOURCING', [part({ id: undefined }), part({ id: undefined, description: 'second' })]);
  assert.equal(drop(stored, next, orderOf(stored), orderOf(next)), 1);
  assert.deepEqual(names(next), ['s1', undefined]);
});

test('a part moved from another line keeps its supplier only when bought or due', () => {
  for (const [extra, keeps] of [[{ status: 'ORDERED' }, true], [{ status: 'AWARDED' }, true], [{ status: undefined, poNumber: 'PO-1' }, true], [{ poNumber: 'PO-1' }, false], [{ status: 'NEW' }, false], [{}, false]]) {
    for (const storedLine of [undefined, line('OUTSOURCING', [])]) {
      const stored = { status: 'WAITING_SUPPLIERS', items: [line('TRADING', [part(extra)], 'l0'), ...(storedLine ? [storedLine] : [])] };
      const next = line('OUTSOURCING', [part({ ...extra, ...(keeps ? {} : { status: 'ORDERED' }) })]);
      const order = { status: 'WAITING_SUPPLIERS', items: [line('TRADING', [], 'l0'), next] };
      assert.equal(drop(storedLine, next, stored, order), keeps ? 0 : 1, JSON.stringify(extra));
      assert.equal(next.components[0].supplierId, keeps ? 's1' : undefined);
      assert.equal(next.components[0].poNumber, keeps ? extra.poNumber : undefined); // t159 g2: a number alone would still be owed
    }
  }
});

test('one named field is enough, and both keys are deleted', () => {
  const next = line('OUTSOURCING', [{ id: 'a', supplierId: 7, supplierName: ' ' }, { id: 'b', supplierName: 'Sup', supplierId: null }]);
  assert.equal(drop(undefined, next, null, { items: [next] }), 2);
  assert.deepEqual(next.components, [{ id: 'a' }, { id: 'b' }]);
});

test('odd entries and odd input cause no error and no change', () => {
  const next = line('OUTSOURCING', [null, 'text', ['x'], 4]);
  assert.equal(drop(undefined, next, null, { items: [null, 'text', { components: 'none' }, next] }), 0);
  assert.deepEqual(next.components, [null, 'text', ['x'], 4]);
  for (const odd of [undefined, null, 'text', 5, [], { productionType: 'OUTSOURCING' }, { productionType: 'OUTSOURCING', components: 'none' }]) {
    assert.equal(drop(undefined, odd, null, null), 0);
  }
  for (const odd of [null, 'text', 5, {}]) {
    const kept = line('OUTSOURCING', [part()]);
    assert.equal(drop(odd, kept, odd, odd), 0);
    assert.deepEqual(kept.components, [part()]);
  }
  const mixed = line('OUTSOURCING', [null, part()]);
  assert.equal(drop(undefined, mixed, 'text', null), 1);
});
