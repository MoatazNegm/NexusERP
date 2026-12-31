// t143: a stored part of an OUTSOURCING line that names no supplier gets none later. The write routes: scripts/fb12900.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnAddedParts, dropSupplierOnOutsourcing, dropSupplierOnUpdatedPart } from '../shared/outsourceSupplier.js';
import { supplierOwed } from '../shared/owedRouteBase.js';

const base = { id: 'a', source: 'PROCUREMENT', status: 'PENDING_OFFER', quantity: 1, unitCost: 100, taxPercent: 14 };
const sup = { supplierId: 's1', supplierName: 'Sup One' };
const orderOf = (parts, productionType = 'OUTSOURCING') => (
  { id: 'o1', status: 'WAITING_SUPPLIERS', items: [{ id: 'l1', productionType, components: structuredClone(parts) }] });
// What the two routes do around the rule: `extra` is sent for the first part. Returns the order and the number of parts changed.
const writes = {
  edit: (stored, extra) => {
    const order = structuredClone(stored);
    Object.assign(order.items[0].components[0], extra);
    return { order, changed: dropSupplierOnAddedParts(stored.items[0], order.items[0], stored, order) };
  },
  update: (stored, extra) => {
    const order = structuredClone(stored);
    const part = order.items[0].components[0];
    Object.assign(part, extra);
    return { order, changed: dropSupplierOnUpdatedPart(order.items[0], stored.items[0].components[0], part) };
  },
};

for (const [name, write] of Object.entries(writes)) {
  const dropped = (stored, extra, count = 1) => {
    const { order, changed } = write(orderOf([stored]), extra);
    const part = order.items[0].components[0];
    assert.equal('supplierId' in part || 'supplierName' in part, false);
    assert.equal(supplierOwed(order, part), supplierOwed(orderOf([stored]), { ...stored, quantity: part.quantity })); // no more than before
    assert.equal(changed, count);
    return part;
  };

  test(`${name}: a stored part without a supplier gets none`, () => {
    for (const status of ['PENDING_OFFER', 'NEW', undefined, 'AWARDED']) dropped({ ...base, status }, sup);
    for (const extra of [{ supplierId: 's1' }, { supplierName: 'Sup One' }, { supplierId: 7 }]) dropped(base, extra);
    dropped({ ...base, supplierId: ' ', supplierName: '' }, sup);
  });

  test(`${name}: a stored order number stays when the supplier goes`, () => {
    assert.equal(dropped({ ...base, status: 'ORDERED', poNumber: 'P1' }, sup).poNumber, 'P1');
  });

  test(`${name}: STOCK parts and other fields`, () => {
    dropped(base, { ...sup, source: 'STOCK' });
    dropped({ ...base, source: 'STOCK' }, sup);
    const part = dropped({ ...base, ...sup, source: 'STOCK' }, { source: 'PROCUREMENT', description: 'd', quantity: 3 });
    assert.deepEqual([part.source, part.description, part.quantity], ['PROCUREMENT', 'd', 3]);
  });

  test(`${name}: an older bought part beside keeps its supplier and amount`, () => {
    const old = { ...base, ...sup, id: 'b', status: 'ORDERED', poNumber: 'P1' };
    const { order, changed } = write(orderOf([base, old]), sup);
    assert.deepEqual(order.items[0].components[1], old);
    assert.equal(Math.round(supplierOwed(order, order.items[0].components[1])), 114);
    assert.equal(changed, 1);
  });

  test(`${name}: stored suppliers and other line types stay`, () => {
    const other = { supplierId: 's2', supplierName: 'Sup Two' };
    for (const [stored, extra, type] of [[{ ...base, ...sup }, other], [{ ...base, ...sup, source: 'STOCK' }, other],
      [base, sup, 'TRADING'], [base, sup, 'MANUFACTURING'], [base, sup, 'outsourcing'], [base, { description: 'x' }]]) {
      const { order, changed } = write(orderOf([stored], type), extra);
      assert.equal(order.items[0].components[0].supplierId, extra.supplierId ?? stored.supplierId);
      assert.equal(changed, 0);
    }
  });

  test(`${name}: blank or odd values leave neither key and are not counted`, () => {
    for (const value of ['', '  ', null, true, false, ['s1'], { id: 's1' }]) {
      for (const extra of [{ supplierId: value }, { supplierName: value }]) {
        dropped(base, extra, 0);
        dropped({ ...base, ...extra }, { description: 'x' }, 0);
      }
    }
  });
}

test('an old copy of the line, saved after the switch, does not bring the supplier back', () => {
  for (const poNumber of [undefined, 'P1']) {
    const before = orderOf([{ ...base, ...sup, status: 'NEW', poNumber }], 'TRADING');
    const now = structuredClone(before);
    now.items[0].productionType = 'OUTSOURCING';
    assert.equal(dropSupplierOnOutsourcing(before.items[0], now.items[0], before, now), 1);
    const late = structuredClone(before);
    late.items[0].productionType = 'OUTSOURCING';
    delete late.items[0].components[0].poNumber; // poFieldsKeepStored, ahead of the rule in the route
    assert.equal(dropSupplierOnAddedParts(now.items[0], late.items[0], now, late), 1);
    assert.equal('supplierId' in late.items[0].components[0], false);
  }
});

test('line edit: a new part with a blank or odd value, and a part without an id', () => {
  for (const supplierId of ['', null, true]) {
    const stored = orderOf([base]);
    const order = orderOf([base, { ...base, id: 'n', supplierId }]);
    assert.equal(dropSupplierOnAddedParts(stored.items[0], order.items[0], stored, order), 0);
    assert.equal(order.items[0].components[1].supplierId, supplierId);
  }
  const { id, ...anon } = base;
  const { order, changed } = writes.edit(orderOf([anon]), sup);
  assert.equal('supplierId' in order.items[0].components[0], false);
  assert.equal(changed, 1);
});

test('dropSupplierOnUpdatedPart: odd input and count', () => {
  const line = { productionType: 'OUTSOURCING' };
  for (const odd of [undefined, null, 'x', []]) {
    assert.equal(dropSupplierOnUpdatedPart(odd, base, { ...sup }), 0);
    assert.equal(dropSupplierOnUpdatedPart(line, base, odd), 0);
    const part = { ...sup };
    assert.equal(dropSupplierOnUpdatedPart(line, odd, part), 1);
    assert.deepEqual(part, {});
  }
});
