import test from 'node:test';
import assert from 'node:assert';
import { receiptKeepStored, listUnmarkedReceipts, isForStockBySpelling } from '../shared/receiptKeep.js';
import { takeStockForLine } from '../shared/deliveryStock.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const part = (extra = {}) => ({ id: 'c1', source: 'PROCUREMENT', status: 'ORDERED', quantity: 3, ...extra });
const lines = (...parts) => [{ id: 'l1', productionType: 'TRADING', quantity: 3, components: parts }];
const got = { receivedQty: 1, viaWarehouse: true, inventoryItemId: 'r1' };

test('a received part keeps its stored mark and link, a copy gets neither', () => {
  for (const send of [{ viaWarehouse: false, inventoryItemId: 'r2' }, { viaWarehouse: null, inventoryItemId: null }, {}]) {
    const stored = lines(part(got));
    const one = { ...part({ receivedQty: 1 }), ...send };
    const sent = lines(one, clone(one));
    receiptKeepStored(stored, sent);
    const [first, copy] = sent[0].components;
    assert.deepStrictEqual([first.viaWarehouse, first.inventoryItemId], [true, 'r1']);
    assert.ok(!('viaWarehouse' in copy) && !('inventoryItemId' in copy));
  }
});

test('parts not yet received and new parts stay as sent; a field the stored part lacks is not added', () => {
  const sent = lines(part({ viaWarehouse: true, inventoryItemId: 'x' }), part({ id: 'n1', inventoryItemId: 'y' }));
  receiptKeepStored(lines(part({ receivedQty: 0 })), sent);
  assert.deepStrictEqual(sent[0].components.map((c) => c.inventoryItemId), ['x', 'y']);
  const lacks = lines(part({ receivedQty: 1, viaWarehouse: true, inventoryItemId: 'x' }));
  receiptKeepStored(lines(part({ receivedQty: 1 })), lacks);
  assert.ok(!('viaWarehouse' in lacks[0].components[0]) && !('inventoryItemId' in lacks[0].components[0]));
});

test('report lists only unmarked customer receipts and changes nothing', () => {
  const orders = [null, { id: 'o1', items: lines(part({ id: 'a', receivedQty: 1 }), part({ id: 'b', ...got }),
    part({ id: 'f', receivedQty: 1, status: ' Ordered-For-Stock ' }), part({ id: 's', receivedQty: 1, source: 'consumed' })) },
    { id: 'o2', stockOrder: true, items: lines(part({ receivedQty: 1 })) }];
  const before = clone(orders);
  assert.deepStrictEqual(listUnmarkedReceipts(orders), [{ orderId: 'o1', lineId: 'l1', partId: 'a', receivedQty: 1 }]);
  assert.deepStrictEqual(clone(orders), before);
});

test('a delivery takes nothing from a partly received part ordered for stock, in any spelling', () => {
  for (const status of ['ORDERED_FOR_STOCK', 'ordered for stock', ' Ordered-For-Stock ']) {
    const item = lines(part({ status, receivedQty: 1, inventoryItemId: 'r1' }))[0];
    const rows = [{ id: 'r1', quantityInStock: 1, quantityReserved: 0 }];
    takeStockForLine({ order: {}, item, rows, before: 0, sent: 1, takenReserved: new Map() },
      { effectiveQty: () => 3, reservedUnits: () => null, takeUnits: () => assert.fail('stock taken for ' + status) });
  }
});

test('a hold stored before t168 stays counted: a marked part, or a part on another line, in any spelling', () => {
  const held = (productionType, extra) => {
    const p = part({ status: 'ordered for stock', receivedQty: 1, inventoryItemId: 'r1', ...extra });
    return isForStockBySpelling({ items: [{ id: 'l1', productionType, components: [p] }] }, p);
  };
  assert.strictEqual(held('TRADING', { viaWarehouse: true }), false); // released code's receipt: reserved, must be released later
  assert.strictEqual(held('MANUFACTURING', {}), false); // released code's receipt on a manufacturing line: reserved, no mark
  assert.strictEqual(held('TRADING', {}), true); // booked into free stock
  assert.strictEqual(held('TRADING', { status: 'ORDERED' }), false);
});
