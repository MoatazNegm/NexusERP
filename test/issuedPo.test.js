// t157: the coder's own tests of shared/issuedPo.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { giveUpSupplier, takeBackSupplier, isPoWithoutSupplier } from '../shared/issuedPo.js';

test('repro: giving up the supplier keeps the poNumber and marks the part as issued', () => {
  const part = { id: 'a', supplierId: 'o1', supplierName: 'Owner One', poNumber: 'D-1', price: 50 };
  giveUpSupplier(part);
  assert.deepEqual(part, {
    id: 'a',
    poNumber: 'D-1',
    issuedPoNumber: 'D-1',
    issuedToId: 'o1',
    issuedToName: 'Owner One',
    isOutsourcingRequest: true,
    price: 50,
  });
  assert.equal(isPoWithoutSupplier(part), true);
});

test('giveUpSupplier: the listed cases', () => {
  const cases = [
    [
      { id: 'a', supplierId: 'o1', supplierName: 'Owner One', poNumber: 'D-1', price: 50 },
      { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1', issuedToName: 'Owner One', isOutsourcingRequest: true, price: 50 },
    ],
    [
      { id: 'a', supplierId: 'o1', poNumber: 7 },
      { id: 'a', poNumber: 7, issuedPoNumber: 7, issuedToId: 'o1', isOutsourcingRequest: true },
    ],
    [
      { id: 'a', poNumber: 'D-1' },
      { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', isOutsourcingRequest: true },
    ],
    [
      { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1', isOutsourcingRequest: true },
      { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1', isOutsourcingRequest: true },
    ],
    [
      { id: 'a', poNumber: 'D-2', issuedPoNumber: 'D-1', issuedToId: 'o1' },
      { id: 'a', poNumber: 'D-2', issuedPoNumber: 'D-2', isOutsourcingRequest: true },
    ],
    [
      { id: 'a', supplierId: 'o1', poNumber: ' ' },
      { id: 'a', poNumber: ' ', isOutsourcingRequest: true },
    ],
  ];
  for (const [before, after] of cases) {
    const part = structuredClone(before);
    assert.equal(giveUpSupplier(part), undefined);
    assert.deepEqual(part, after);
  }
});

test('giveUpSupplier: supplier field that is not filled deletes its issuedTo field', () => {
  const part = { id: 'a', supplierId: 'o1', poNumber: 7, issuedToName: 'Old', issuedToId: 'x' };
  giveUpSupplier(part);
  assert.deepEqual(part, { id: 'a', poNumber: 7, issuedPoNumber: 7, issuedToId: 'o1', isOutsourcingRequest: true });

  const other = { id: 'a', supplierName: 'Owner Two', poNumber: 7, issuedToId: 'x' };
  giveUpSupplier(other);
  assert.deepEqual(other, { id: 'a', poNumber: 7, issuedPoNumber: 7, issuedToName: 'Owner Two', isOutsourcingRequest: true });
});

test('giveUpSupplier: giving up twice keeps the issued-to fields', () => {
  const part = { id: 'a', supplierId: 'o1', supplierName: 'Owner One', poNumber: 'D-1' };
  giveUpSupplier(part);
  const once = structuredClone(part);
  giveUpSupplier(part);
  assert.deepEqual(part, once);
});

test('giveUpSupplier: same poNumber as text keeps the issued-to fields', () => {
  const part = { id: 'a', poNumber: 5, issuedPoNumber: '5', issuedToId: 'o1', issuedToName: 'Owner One' };
  giveUpSupplier(part);
  assert.deepEqual(part, { id: 'a', poNumber: 5, issuedPoNumber: 5, issuedToId: 'o1', issuedToName: 'Owner One', isOutsourcingRequest: true });
});

test('giveUpSupplier: another poNumber deletes both issued-to fields', () => {
  const part = { id: 'a', poNumber: 'D-2', issuedPoNumber: 'D-1', issuedToId: 'o1', issuedToName: 'Owner One' };
  giveUpSupplier(part);
  assert.deepEqual(part, { id: 'a', poNumber: 'D-2', issuedPoNumber: 'D-2', isOutsourcingRequest: true });
});

test('giveUpSupplier: poNumber not filled deletes the issued fields', () => {
  for (const poNumber of ['', '   ', undefined, null, NaN, true, {}, []]) {
    const part = {
      id: 'a',
      ...(poNumber === undefined ? {} : { poNumber }),
      issuedPoNumber: 'D-1',
      issuedToId: 'o1',
      issuedToName: 'Owner One',
      supplierId: 'o2',
      supplierName: 'Owner Two',
      isOutsourcingRequest: false,
    };
    giveUpSupplier(part);
    assert.equal('issuedPoNumber' in part, false);
    assert.equal('issuedToId' in part, false);
    assert.equal('issuedToName' in part, false);
    assert.equal('supplierId' in part, false);
    assert.equal('supplierName' in part, false);
    assert.equal(part.isOutsourcingRequest, true);
  }
});

test('giveUpSupplier: other fields are left alone', () => {
  const part = { id: 'a', poNumber: 'D-1', price: 0, tags: ['x'], extra: { y: 1 } };
  giveUpSupplier(part);
  assert.deepEqual(part, { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', isOutsourcingRequest: true, price: 0, tags: ['x'], extra: { y: 1 } });
});

test('takeBackSupplier: the listed cases', () => {
  const cases = [
    [
      { id: 'a', poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1', issuedToName: 'Owner One', isOutsourcingRequest: true },
      { id: 'a', poNumber: 'D-1', supplierId: 'o1', supplierName: 'Owner One', isOutsourcingRequest: true },
    ],
    [
      { id: 'a', supplierId: 'o2', issuedPoNumber: 'D-1', issuedToId: 'o1' },
      { id: 'a', supplierId: 'o2' },
    ],
    [
      { id: 'a', issuedToId: 'o1' },
      { id: 'a' },
    ],
  ];
  for (const [before, after] of cases) {
    const part = structuredClone(before);
    assert.equal(takeBackSupplier(part), undefined);
    assert.deepEqual(part, after);
  }
});

test('takeBackSupplier: needs issuedPoNumber to be filled for both supplier fields', () => {
  const part = { id: 'a', issuedPoNumber: 'D-1', issuedToId: 'o1', issuedToName: 'Owner One' };
  takeBackSupplier(part);
  assert.deepEqual(part, { id: 'a', supplierId: 'o1', supplierName: 'Owner One' });

  const onlyName = { id: 'a', issuedPoNumber: 'D-1', issuedToName: 'Owner One' };
  takeBackSupplier(onlyName);
  assert.deepEqual(onlyName, { id: 'a', supplierName: 'Owner One' });

  const noOwner = { id: 'a', supplierId: null, issuedPoNumber: 'D-1', issuedToId: 'o1' };
  takeBackSupplier(noOwner);
  assert.deepEqual(noOwner, { id: 'a', supplierId: 'o1' });
});

test('takeBackSupplier: an supplier field that is filled stops the restore', () => {
  for (const supplier of [{ supplierId: 'o2' }, { supplierName: 'Owner Two' }]) {
    const part = { id: 'a', ...supplier, poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1', issuedToName: 'Owner One', isOutsourcingRequest: true };
    takeBackSupplier(part);
    assert.deepEqual(part, { id: 'a', ...supplier, poNumber: 'D-1', isOutsourcingRequest: true });
  }
});

test('takeBackSupplier: unfilled issuedPoNumber deletes the issued fields only', () => {
  for (const issuedPoNumber of [undefined, '', ' ', null, NaN, true, {}, []]) {
    const part = {
      id: 'a',
      ...(issuedPoNumber === undefined ? {} : { issuedPoNumber }),
      issuedToId: 'o1',
      issuedToName: 'Owner One',
    };
    takeBackSupplier(part);
    assert.equal('issuedPoNumber' in part, false);
    assert.equal('issuedToId' in part, false);
    assert.equal('issuedToName' in part, false);
    assert.equal('supplierId' in part, false);
    assert.equal('supplierName' in part, false);
  }
});

test('isPoWithoutSupplier: the listed cases', () => {
  const cases = [
    [{ poNumber: 'D-1', issuedPoNumber: 'D-1' }, true],
    [{ poNumber: 5, issuedPoNumber: '5', issuedToId: 'o1' }, true],
    [{ poNumber: 'D-1', issuedPoNumber: 'D-1', supplierId: 'o1' }, false],
    [{ poNumber: 'D-1', issuedPoNumber: 'D-1', supplierName: 'Owner One' }, false],
    [{ poNumber: 'D-2', issuedPoNumber: 'D-1' }, false],
    [{ issuedPoNumber: 'D-1' }, false],
    [{ poNumber: 'D-1' }, false],
    [{ poNumber: ' ', issuedPoNumber: ' ' }, false],
    [{ poNumber: 'D-1', issuedPoNumber: 'D-1 ' }, false],
  ];
  for (const [part, expected] of cases) {
    assert.equal(isPoWithoutSupplier(part), expected, JSON.stringify(part));
  }
});

test('isPoWithoutSupplier: unchanged part and odd field values', () => {
  const part = { poNumber: 'D-1', issuedPoNumber: 'D-1', ask: 1 };
  const copy = structuredClone(part);
  assert.equal(isPoWithoutSupplier(part), true);
  assert.deepEqual(part, copy);

  for (const odd of [{}, [], NaN, true, false, null, ' ', '']) {
    assert.equal(isPoWithoutSupplier({ poNumber: odd, issuedPoNumber: 'D-1' }), false);
    assert.equal(isPoWithoutSupplier({ poNumber: 'D-1', issuedPoNumber: odd }), false);
    assert.equal(isPoWithoutSupplier({ poNumber: 'D-1', issuedPoNumber: 'D-1', supplierId: odd }), true);
  }
});

test('all three functions ignore odd data', () => {
  for (const v of [undefined, null, 'x', 5, [], [1], true, NaN]) {
    assert.equal(giveUpSupplier(v), undefined);
    assert.equal(takeBackSupplier(v), undefined);
    assert.equal(isPoWithoutSupplier(v), false);
  }
});
