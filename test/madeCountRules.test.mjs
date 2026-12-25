import test from 'node:test';
import assert from 'node:assert';
import { madeCountRefusal, isLineMadeHere } from '../shared/madeCountRules.js';

const line = (part, extra = {}) => ({ id: 'L1', productionType: 'TRADING',
  components: [{ source: 'PROCUREMENT', quantity: 5, ...part }], ...extra });

test('refused while a part is still due', () => {
  assert.ok(madeCountRefusal(line({ status: 'ORDERED' }), 5));
});

test('accepted once the part has arrived', () => {
  assert.strictEqual(madeCountRefusal(line({ status: 'RECEIVED' }), 5), null);
});

test('a trading line is not made here', () => {
  assert.strictEqual(isLineMadeHere(line({ status: 'ORDERED' })), false);
});

test('a part stored as manufactured or delivered has arrived', () => {
  for (const status of ['MANUFACTURED', 'DELIVERED', 'Manufactured']) {
    assert.strictEqual(madeCountRefusal(line({ status }), 5), null, status);
  }
});

test('letter case of an arrived status is ignored', () => {
  for (const status of ['RECEIVED', 'RESERVED', 'IN_STOCK', 'CONSUMED', 'MANUFACTURED', 'DELIVERED']) {
    const capitalised = status[0] + status.slice(1).toLowerCase();
    for (const s of [status, status.toLowerCase(), capitalised]) {
      assert.strictEqual(madeCountRefusal(line({ status: s }), 5), null, s);
    }
  }
});

test('a part with no status or an unknown one is still due', () => {
  const unknown = [undefined, null, '', 'ordered', 'PARTIALLY_DELIVERED', 'NOT_RECEIVED', ' delivered',
    'DELIVERED ', 'IN STOCK', 'delıvered', 'conſumed', ['DELIVERED'], { toString: () => 'DELIVERED' }, 1];
  for (const status of unknown) {
    assert.ok(madeCountRefusal(line({ status }), 5), String(status));
  }
});

test('a fully received part has arrived whatever its status', () => {
  assert.strictEqual(madeCountRefusal(line({ status: 'ordered', receivedQty: 5 }), 5), null);
  assert.ok(madeCountRefusal(line({ status: 'ordered', receivedQty: 4.999 }), 5));
});

test('one part still due refuses the line', () => {
  const parts = ['delivered', 'ORDERED'].map((status) => ({ source: 'PROCUREMENT', status, quantity: 5 }));
  assert.ok(madeCountRefusal(line({}, { components: parts }), 5));
});

test('arrived goods already received at the hub are still refused', () => {
  const part = { status: 'delivered' };
  assert.ok(madeCountRefusal(line(part, { manufacturedQty: 2, hubReceivedQty: 5 }), 3));
  assert.strictEqual(madeCountRefusal(line(part, { manufacturedQty: 2, hubReceivedQty: 4.999 }), 3), null);
});

test('the list of parts that are not due is compared exactly', () => {
  const hub = { hubReceivedQty: 99 };
  for (const status of ['CANCELLED', 'ORDERED_FOR_STOCK', 'STOCKED']) {
    assert.strictEqual(madeCountRefusal(line({ status }, hub), 5), null, status);
    assert.ok(madeCountRefusal(line({ status: status.toLowerCase() }, hub), 5), status.toLowerCase());
  }
});

test('the line is not changed', () => {
  const input = line({ status: 'delivered' });
  const before = structuredClone(input);
  madeCountRefusal(input, 5);
  assert.deepStrictEqual(input, before);
});
