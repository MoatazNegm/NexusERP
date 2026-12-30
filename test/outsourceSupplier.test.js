import test from 'node:test';
import assert from 'node:assert/strict';
import { capitaliseType, linesWithId, dropSupplierOnOutsourcing as drop } from '../shared/outsourceSupplier.js';

const part = (extra = {}) => ({ id: 'a', source: 'PROCUREMENT', status: 'PENDING_OFFER', supplierId: 's1', supplierName: 'Sup One', ...extra });
const line = (productionType, ...components) => ({ id: 'l1', productionType, components });
const bare = { id: 'a', source: 'PROCUREMENT', status: 'PENDING_OFFER' };

test('the example: supplier taken off a part not bought', () => {
  const next = line('OUTSOURCING', part());
  assert.equal(drop(line('MANUFACTURING', part()), next), 1);
  assert.deepEqual(next.components[0], bare);
});

test('a bought part keeps its supplier', () => {
  for (const extra of [{ status: 'ORDERED' }, { status: 5 }, { status: '', poNumber: 'PO-1' }, { status: null, poNumber: 0 }]) {
    const next = line('OUTSOURCING', part(extra));
    assert.equal(drop(line('TRADING', part(extra)), next), 0);
    assert.deepEqual(next.components[0], part(extra));
  }
});

test('a line already OUTSOURCING, or not becoming one, is left alone', () => {
  for (const [before, after] of [['TRADING', 'MANUFACTURING'], ['TRADING', '']]) {
    const next = line(after, part());
    assert.equal(drop(line(before, part()), next), 0);
    assert.deepEqual(next.components[0], part());
  }
});

test('a stored type not exactly OUTSOURCING does not count as already OUTSOURCING', () => {
  const next = line('OUTSOURCING', part());
  assert.equal(drop(line(' outsourcing ', part()), next), 1);
  assert.deepEqual(next.components[0], bare);
});

test('nothing is dropped when the type is identical to the stored one', () => {
  const next = line('outsourcing', part());
  assert.equal(drop(line('outsourcing', part()), next), 0);
  assert.deepEqual(next.components[0], part());
});

test('a sent line type is stored in capitals; a value sent back as stored and other values stay', () => {
  for (const [sent, stored] of [['manufacturing', 'MANUFACTURING'], [' Trading ', 'TRADING'], ['\toutsourcing\n', 'OUTSOURCING']]) {
    const next = line(sent);
    capitaliseType(next);
    assert.equal(next.productionType, stored);
  }
  const old = { items: [null, line('outsourcing')] };
  for (const [sent, stored] of [['outsourcing', 'outsourcing'], ['Outsourcing', 'OUTSOURCING'], ['manufactured', 'manufactured'], ['', ''], [7, 7], [undefined, undefined]]) {
    const next = line(sent);
    capitaliseType(next, linesWithId(old, 'l1'));
    assert.equal(next.productionType, stored);
  }
  capitaliseType(null);
  assert.deepEqual(linesWithId(null, 'l1'), []);
});

test('type and status ignore case and blanks; a missing stored type is TRADING', () => {
  const next = line(' Outsourcing ', part({ status: ' new ', poNumber: '  ' }));
  assert.equal(drop(line(undefined, part({ status: '' })), next), 1);
  assert.equal(next.components[0].supplierId, undefined);
});

test('a status sent with the change does not count when a stored part exists', () => {
  const kept = line('OUTSOURCING', part({ status: 'NEW' }));
  assert.equal(drop(line('TRADING', part({ status: 'ORDERED' })), kept), 0);
  const dropped = line('OUTSOURCING', part({ status: 'ORDERED' }));
  assert.equal(drop(line('TRADING', part({ status: 'NEW' })), dropped), 1);
});

test('of stored parts sharing an id, or without one, only the one the sent part stands for decides', () => {
  for (const id of ['a', undefined]) {
    const next = line('OUTSOURCING', part({ id }));
    assert.equal(drop(line('TRADING', part({ id }), part({ id, status: 'ORDERED' })), next), 1);
  }
});

test('a part with no stored match is judged on its own fields', () => {
  const next = line('OUTSOURCING', part({ id: 'b' }), part({ id: 'c', status: 'ORDERED' }));
  assert.equal(drop(line('TRADING', part()), next), 1);
  assert.equal(next.components[0].supplierName, undefined);
  assert.equal(next.components[1].supplierName, 'Sup One');
});

test('the very same components array for both lines', () => {
  const components = [part(), part({ id: 'b', status: 'ORDERED' })];
  assert.equal(drop({ productionType: 'TRADING', components }, { productionType: 'OUTSOURCING', components }), 1);
  assert.equal(components[1].supplierId, 's1');
});

test('a STOCK part is never touched', () => {
  const next = line('OUTSOURCING', part({ source: 'STOCK' }));
  assert.equal(drop(line('TRADING', part()), next), 0);
  assert.deepEqual(next.components[0], part({ source: 'STOCK' }));
});

test('odd entries and missing input cause no error and no change', () => {
  const next = line('OUTSOURCING', null, 'text', ['x'], part({ supplierId: ' ', supplierName: undefined }));
  assert.equal(drop(line('TRADING', null, 'text'), next), 0);
  assert.equal(next.components[3].supplierId, ' ');
  assert.equal(drop(undefined, line('OUTSOURCING', part())), 0);
  assert.equal(drop(line('TRADING'), undefined), 0);
  assert.equal(drop(line('TRADING'), { productionType: 'OUTSOURCING', components: 'none' }), 0);
});

test('a number as supplier counts as naming one', () => {
  const next = line('OUTSOURCING', { id: 'a', supplierId: 7 });
  assert.equal(drop(line('TRADING'), next), 1);
  assert.deepEqual(next.components[0], { id: 'a' });
});
