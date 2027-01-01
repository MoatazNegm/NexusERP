import test from 'node:test';
import assert from 'node:assert/strict';
import { unitsToTakeOff } from '../shared/keptStockUnits.js';

const kept = { id: 'P', quantity: 3, allocatedQty: 4 };
const stock = { id: 'S', items: [{ components: [kept] }] };

const rules = {
  counted: (part, order) => (order && order.status === 'CANCELLED' ? 0 : part.quantity),
  arrived: (part) => part.receivedQty,
  source: (part) => (part.allocatedFromStockOrderId === 'S' ? { order: stock, part: kept } : null)
};

const part = (more) => ({
  id: 'e',
  quantity: 4,
  allocatedFromStockOrderId: 'S',
  allocatedFromStockCompId: 'P',
  ...more
});

const order = (more) => ({
  id: 'O',
  items: [{ components: [part()] }],
  ...more
});

test('step 1-6 worked example 1: none arrived, cancelled while part stays', () => {
  const before = order();
  const after = order({ status: 'CANCELLED' });
  const result = unitsToTakeOff(before, after, rules);
  assert.equal(result.length, 1);
  assert.equal(result[0].order, stock);
  assert.equal(result[0].part, kept);
  assert.equal(result[0].units, 4);
  assert.deepEqual(Object.keys(result[0]).sort(), ['order', 'part', 'units']);
});

test('worked example 2: cancelled with new frozen row', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  const after = order({
    status: 'CANCELLED',
    items: [{ components: [part({ quantity: 1, receivedQty: 1 })] }],
    allocHeldOnCancel: [{ stockOrderId: 'S', stockPartId: 'P', entryId: 'e', qty: 1, frozen: true }]
  });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 3);
});

test('step 4 worked example 3: record on stock order', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  stock.keptSupplierPos = [{ quantity: 1, keptFromOrderId: 'O', keptFromEntryId: 'e' }];
  try {
    const after = order({
      items: [{ components: [] }],
      allocHeldOnCancel: [{ stockOrderId: 'S', stockPartId: 'P', entryId: 'e', qty: 1, frozen: true }]
    });
    assert.equal(unitsToTakeOff(before, after, rules)[0].units, 3);
  } finally {
    delete stock.keptSupplierPos;
  }
});

test('worked example 3b: part had no id, row names the id', () => {
  const before = order({ items: [{ components: [part({ id: undefined, receivedQty: 1 })] }] });
  stock.keptSupplierPos = [{ quantity: 1, keptFromOrderId: 'O', keptFromEntryId: 'e' }];
  try {
    const after = order({
      items: [{ components: [] }],
      allocHeldOnCancel: [{ stockOrderId: 'S', stockPartId: 'P', entryId: 'e', qty: 1, frozen: true }]
    });
    assert.equal(unitsToTakeOff(before, after, rules)[0].units, 3);
  } finally {
    delete stock.keptSupplierPos;
  }
});

test('worked example 4: arrived unit with no record stays owed on stock part', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  const after = order({ items: [{ components: [] }] });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 3);
});

test('step 4 worked example 5: new kept part on the order', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  const after = order({
    items: [{ components: [] }],
    keptSupplierPos: [{ quantity: 1, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' }]
  });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 4);
});

test('worked example 6: quantity reduced on the line', () => {
  const before = order();
  const after = order({ items: [{ components: [part({ quantity: 3 })] }] });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 1);
});

test('worked example 7: unchanged order', () => {
  const before = order();
  assert.deepEqual(unitsToTakeOff(before, order(), rules), []);
});

test('worked example 7b: only receivedQty changes', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  const after = order({ items: [{ components: [part({ receivedQty: 2 })] }] });
  assert.deepEqual(unitsToTakeOff(before, after, rules), []);
});

test('step 3 worked example 7c: several new frozen rows add up', () => {
  const before = order();
  const after = order({
    status: 'CANCELLED',
    allocHeldOnCancel: [
      { stockOrderId: 'S', stockPartId: 'P', entryId: 'x', qty: 1, frozen: true },
      { stockOrderId: 'S', stockPartId: 'P', entryId: 'y', qty: 3, frozen: true }
    ]
  });
  assert.deepEqual(unitsToTakeOff(before, after, rules), []);
});

test('worked example 8: cancelled order opened again without parts', () => {
  const before = order({ status: 'CANCELLED' });
  const after = order({ items: [] });
  assert.deepEqual(unitsToTakeOff(before, after, rules), []);
});

test('non-frozen and already existing rows are not taken off again', () => {
  const existing = { stockOrderId: 'S', stockPartId: 'P', entryId: 'old', qty: 2, frozen: true };
  const before = order({ allocHeldOnCancel: [existing] });
  const after = order({
    status: 'CANCELLED',
    allocHeldOnCancel: [
      existing,
      { stockOrderId: 'S', stockPartId: 'P', entryId: 'n1', qty: 1, frozen: false },
      { stockOrderId: 'S', stockPartId: 'P', entryId: 'n2', qty: 1 }
    ]
  });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 4);
});

test('step 2 and step 3: numeric text quantities and ids compared as text', () => {
  const before = order({
    id: 7,
    items: [{
      components: [part({
        id: 5,
        quantity: '4',
        receivedQty: '1',
        allocatedFromStockOrderId: 1,
        allocatedFromStockCompId: 2
      })]
    }]
  });
  const localKept = { id: 2, quantity: 3, allocatedQty: '4' };
  const localStock = { id: 1, items: [{ components: [localKept] }] };
  const localRules = {
    counted: (p, o) => (o && o.status === 'CANCELLED' ? 0 : p.quantity),
    arrived: (p) => p.receivedQty,
    source: () => ({ order: localStock, part: localKept })
  };
  const after = order({
    id: 7,
    status: 'CANCELLED',
    items: [{ components: [part({ id: 5, quantity: '1', receivedQty: '1', allocatedFromStockOrderId: 1, allocatedFromStockCompId: 2 })] }],
    allocHeldOnCancel: [{ stockOrderId: '1', stockPartId: '2', entryId: 5, qty: '1', frozen: true }]
  });
  const result = unitsToTakeOff(before, after, localRules);
  assert.equal(result.length, 1);
  assert.equal(result[0].part, localKept);
  assert.equal(result[0].units, 3);
});

test('step 4: many parts in one group add up; arrived is capped per part', () => {
  const before = order({
    items: [{
      components: [
        part({ id: 'a', quantity: 2, receivedQty: 5 }),
        part({ id: 'b', quantity: 3, receivedQty: 1 })
      ]
    }]
  });
  const after = order({ items: [{ components: [] }] });
  // counted 5, arrived 2 + 1 = 3 (capped), unrecorded 3, units 2
  const result = unitsToTakeOff(before, after, rules);
  assert.equal(result.length, 1);
  assert.equal(result[0].units, 2);
});

test('step 4: new kept part id check and record entry id check', () => {
  const before = order({
    items: [{ components: [part({ id: 'e', receivedQty: 1 })] }],
    keptSupplierPos: [{ id: 'k1', quantity: 0 }]
  });
  stock.keptSupplierPos = [
    { quantity: 1, keptFromOrderId: 'O', keptFromEntryId: 'e' },
    { quantity: 1, keptFromOrderId: 'other', keptFromEntryId: 'e' },
    { quantity: 1, keptFromOrderId: 'O', keptFromEntryId: '' },
    { quantity: 1, keptFromOrderId: 'O' }
  ];
  try {
    const after = order({
      items: [{ components: [part({ id: 'e', receivedQty: 1 })] }],
      keptSupplierPos: [
        { id: 'k1', quantity: 0, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' },
        { id: 'k2', quantity: 2, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' },
        { quantity: 3, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' }
      ]
    });
    // counted 4 - 4 = 0, so no units; use a variant where after removes e below.
    assert.deepEqual(unitsToTakeOff(before, after, rules), []);

    const afterRemoved = order({
      items: [{ components: [] }],
      keptSupplierPos: after.keptSupplierPos
    });
    // recorded: new k2 (2) + no-id part (3) + stock record keptFromEntryId e (1) = 6
    // arrived 1, unrecorded 0, units 4 (capped at allocatedQty)
    assert.equal(unitsToTakeOff(before, afterRemoved, rules)[0].units, 4);
  } finally {
    delete stock.keptSupplierPos;
  }
});

test('step 6: rounding to 3 decimals and cap at allocatedQty', () => {
  const localKept = { id: 'P', quantity: 1, allocatedQty: 2.5 };
  const localStock = { id: 'S', items: [{ components: [localKept] }] };
  const localRules = {
    counted: (p, o) => (o && o.status === 'CANCELLED' ? 0 : p.quantity),
    arrived: (p) => p.receivedQty,
    source: () => ({ order: localStock, part: localKept })
  };
  const before = order({
    items: [{
      components: [part({ quantity: 2.34567, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' })]
    }]
  });
  const after = order({
    status: 'CANCELLED',
    items: [{
      components: [part({ quantity: 2.34567, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' })]
    }]
  });
  assert.equal(unitsToTakeOff(before, after, localRules)[0].units, 2.346);

  const beforeBig = order({
    items: [{
      components: [part({ quantity: 9, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' })]
    }]
  });
  const afterBig = order({
    status: 'CANCELLED',
    items: [{
      components: [part({ quantity: 9, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' })]
    }]
  });
  assert.equal(unitsToTakeOff(beforeBig, afterBig, localRules)[0].units, 2.5);
});

test('step 6: groups stay in first-met order and shared stock part gets one row', () => {
  const keptA = { id: 'A', quantity: 1, allocatedQty: 5 };
  const keptB = { id: 'B', quantity: 1, allocatedQty: 5 };
  const stockOrder = { id: 'S', items: [{ components: [keptA, keptB] }] };
  const localRules = {
    counted: (p, o) => (o && o.status === 'CANCELLED' ? 0 : p.quantity),
    arrived: (p) => p.receivedQty,
    source: (p) => ({
      order: stockOrder,
      part: p.allocatedFromStockCompId === 'A' ? keptA : keptB
    })
  };
  const before = {
    id: 'O',
    items: [{
      components: [
        part({ id: 'e1', quantity: 2, allocatedFromStockCompId: 'B' }),
        part({ id: 'e2', quantity: 1, allocatedFromStockCompId: 'A' }),
        part({ id: 'e3', quantity: 1, allocatedFromStockCompId: 'A' })
      ]
    }]
  };
  const after = { id: 'O', status: 'CANCELLED', items: [{ components: [] }] };
  const result = unitsToTakeOff(before, after, localRules);
  assert.equal(result.length, 2);
  assert.equal(result[0].part, keptB);
  assert.equal(result[0].units, 2);
  assert.equal(result[1].part, keptA);
  assert.equal(result[1].units, 2);
});

test('odd data: null orders and odd lists, lines, parts and rows', () => {
  assert.deepEqual(unitsToTakeOff(null, null, rules), []);
  assert.deepEqual(unitsToTakeOff(null, order(), rules), []);
  assert.deepEqual(unitsToTakeOff(order(), null, rules)[0].units, 4);
  assert.deepEqual(
    unitsToTakeOff(
      { id: 'O', items: 'nope', keptSupplierPos: 4, allocHeldOnCancel: 'x' },
      { id: 'O', items: [null, 2, { components: [null, 3, 's'] }] },
      rules
    ),
    []
  );
  const before = {
    id: 'O',
    items: [null, { components: [null, 1, 'x', part()] }],
    keptSupplierPos: [null, 'x', 2],
    allocHeldOnCancel: [null, 1, 'x']
  };
  const after = order({
    status: 'CANCELLED',
    allocHeldOnCancel: [null, 1, 'x', null, { stockOrderId: 'S', stockPartId: 'P', entryId: '', qty: 'bad', frozen: true }]
  });
  assert.equal(unitsToTakeOff(before, after, rules)[0].units, 4);
});

test('odd data: bad quantities count 0, rules see only object parts with their order', () => {
  const seen = [];
  const localRules = {
    counted: (p, o) => {
      seen.push([p, o]);
      return o && o.status === 'CANCELLED' ? 0 : p.quantity;
    },
    arrived: (p) => p.receivedQty,
    source: () => ({ order: stock, part: kept })
  };
  const before = {
    id: 'O',
    items: [{ components: [part({ quantity: 'Infinity', receivedQty: -2 })] }]
  };
  assert.deepEqual(unitsToTakeOff(before, before, localRules), []);
  assert.ok(seen.every(([p, o]) => p && typeof p === 'object' && o === before));

  const beforeGood = order({
    items: [{
      components: [part({ quantity: 4, receivedQty: 'NaN', allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'P' })]
    }]
  });
  const afterGood = order({ status: 'CANCELLED' });
  assert.equal(unitsToTakeOff(beforeGood, afterGood, localRules)[0].units, 4);
});

test('idempotent, changed order as both inputs gives nothing, and inputs are not changed', () => {
  const before = order({ items: [{ components: [part({ receivedQty: 1 })] }] });
  const after = order({
    status: 'CANCELLED',
    items: [{ components: [part({ quantity: 1, receivedQty: 1 })] }],
    allocHeldOnCancel: [{ stockOrderId: 'S', stockPartId: 'P', entryId: 'e', qty: 1, frozen: true }]
  });
  const snapshotBefore = JSON.stringify(before);
  const snapshotAfter = JSON.stringify(after);
  const first = unitsToTakeOff(before, after, rules);
  const second = unitsToTakeOff(before, after, rules);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(before), snapshotBefore);
  assert.equal(JSON.stringify(after), snapshotAfter);
  assert.deepEqual(unitsToTakeOff(after, after, rules), []);
});
