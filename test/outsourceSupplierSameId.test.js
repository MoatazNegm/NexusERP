// Parts of one line that share an id, together with the amount rule (a stored part that owes its supplier keeps it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnOutsourcing as drop } from '../shared/outsourceSupplier.js';

const copy = (v) => JSON.parse(JSON.stringify(v));
const bought = (x = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-1', description: 'nut', quantity: 1, unitCost: 100, taxPercent: 14, supplierId: 's1', supplierName: 'One', ...x });
const open = (x = {}) => bought({ status: 'PENDING_OFFER', poNumber: undefined, description: 'bolt', supplierId: 's2', supplierName: 'Two', ...x });
const order = (...components) => ({ id: 'o', status: 'WAITING_SUPPLIERS', items: [{ id: 'l', productionType: 'MANUFACTURING', quantity: 1, components }] });
// As server.js calls it: the line and both orders; `apart`: the stored order is a copy (line edit).
const run = (stored, sent, apart) => {
  const before = order(...copy(stored));
  const after = order(...copy(sent));
  after.items[0].productionType = 'OUTSOURCING';
  const n = drop(before.items[0], after.items[0], apart ? copy(before) : before, after);
  return [n, after.items[0].components.map((c) => c.supplierId ?? null)];
};

for (const apart of [false, true]) {
  for (const id of ['a', undefined]) {
    test(`${id ? 'one id' : 'no ids'}, stored order ${apart ? 'a copy' : 'itself'}: only the part not bought loses the supplier`, () => {
      const b = bought({ id });
      const o = open({ id });
      assert.deepEqual(run([b, o], [b, o], apart), [1, ['s1', null]]);
      assert.deepEqual(run([b, o], [o, b], apart), [1, [null, 's1']]);
      assert.deepEqual(run([o, b], [o, b], apart), [1, [null, 's1']]);
      assert.deepEqual(run([b, o], [{ ...b, quantity: 2 }, o], apart), [1, ['s1', null]]);
      assert.deepEqual(run([b], [b, o], apart), [1, ['s1', null]]);
    });
  }

  test(`a part with no status that owes its supplier keeps it, the other one does not (${apart ? 'copy' : 'itself'})`, () => {
    const due = bought({ status: undefined, poNumber: undefined });
    assert.deepEqual(run([due, open()], [due, open()], apart), [1, ['s1', null]]);
    assert.deepEqual(run([open(), due], [due, open()], apart), [1, ['s1', null]]);
  });

  test(`two bought parts and one not bought (${apart ? 'copy' : 'itself'})`, () => {
    const b2 = bought({ poNumber: 'PO-2', supplierId: 's3' });
    assert.deepEqual(run([open(), bought(), b2], [b2, open(), bought()], apart), [1, ['s3', null, 's1']]);
  });
}

test('a bought part that moved to another line does not protect the one left under its id', () => {
  const before = order(bought(), open());
  before.items.push({ id: 'l2', productionType: 'MANUFACTURING', quantity: 1, components: [] });
  const after = copy(before);
  after.items[0].productionType = 'OUTSOURCING';
  after.items[1].components.push(after.items[0].components.shift());
  assert.equal(drop(before.items[0], after.items[0], before, after), 1);
  assert.equal(after.items[0].components[0].supplierId, undefined);
  assert.equal(after.items[1].components[0].supplierId, 's1');
});
