import test from 'node:test';
import assert from 'node:assert/strict';
import { nameShareSupplier, shareSupplierText } from '../shared/shareSupplier.js';

const stockOrder = (components, id = 'S1') => ({
  id,
  items: [{ id: 'sl', components }],
});

const shareOf = (id, more = {}) => ({
  id,
  description: id,
  source: 'PROCUREMENT',
  quantity: 2,
  unitCost: 50,
  taxPercent: 14,
  allocatedFromStockOrderId: 'S1',
  allocatedFromStockCompId: 'sp',
  ...more,
});

const approx = (actual, expected) => {
  assert.equal(typeof actual, 'number');
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not about ${expected}`);
};

test('sample share is named and gets its stock supplier', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha', poNumber: 'PO-1' }]);
  const share = shareOf('p1', { description: 'Rope' });
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [share] };
  const order = { id: 'o1', items: [storedLine] };
  const line = { ...storedLine, productionType: 'OUTSOURCING', components: [{ ...share }] };
  const ordersBefore = structuredClone([stock, order]);

  const result = nameShareSupplier(order, storedLine, line, [stock, order]);

  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'Rope');
  approx(result[0].amount, 114);
  assert.equal(result[0].payee, 'Alpha');
  assert.deepEqual(Object.keys(result[0]).sort(), ['amount', 'name', 'payee']);
  assert.equal(line.components[0].supplierId, 's1');
  assert.equal(line.components[0].supplierName, 'Alpha');
  assert.equal('poNumber' in line.components[0], false);
  assert.deepEqual(storedLine, { id: 'l1', productionType: 'TRADING', components: [share] });
  assert.deepEqual([stock, order], ordersBefore);
});

test('status on the stored share does not matter', () => {
  for (const status of [undefined, 'ORDERED']) {
    const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
    const share = shareOf('p1', status === undefined ? {} : { status });
    const storedLine = { id: 'l1', productionType: 'TRADING', components: [share] };
    const order = { id: 'o1', items: [storedLine] };
    const line = { id: 'l1', productionType: 'OUTSOURCING', components: [shareOf('p1', { status })] };

    const result = nameShareSupplier(order, storedLine, line, [stock, order]);
    assert.equal(result.length, 1);
    assert.equal(line.components[0].supplierName, 'Alpha');
  }
});

test('a new share already naming a supplier id, supplier name or PO is left alone', () => {
  const cases = [
    { supplierId: 'other' },
    { supplierName: 'Other' },
    { poNumber: 'PO-OTHER' },
  ];
  for (const more of cases) {
    const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
    const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1')] };
    const order = { id: 'o1', items: [storedLine] };
    const sent = shareOf('p1', more);
    const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };

    assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
    assert.deepEqual(sent, shareOf('p1', more));
  }
});

test('a stored share that already has supplier data is not named again', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const stored = shareOf('p1', { supplierName: 'Earlier' });
  const storedLine = { id: 'l1', productionType: 'OUTSOURCING', components: [stored] };
  const order = { id: 'o1', items: [storedLine] };
  const sent = shareOf('p1');
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
  assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
});

test('a part that is not from stock is left alone', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const stored = shareOf('p1', { allocatedFromStockOrderId: 'S2' });
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [stored] };
  const order = { id: 'o1', items: [storedLine] };
  const sent = shareOf('p1', { allocatedFromStockOrderId: 'S2' });
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
  assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
});

test('nothing owed means no naming', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1', { status: 'AWARDED' })] };
  const order = { id: 'o1', items: [storedLine] };
  const sent = shareOf('p1', { status: 'AWARDED' });
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
  assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
  assert.equal(vendorOf(sent), undefined);
});

function vendorOf(part) {
  return part.supplierId;
}

test('stock part with a supplier name only, PO number only, or nothing', () => {
  {
    const stock = stockOrder([{ id: 'sp', supplierName: '  Alpha  ' }]);
    const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1')] };
    const order = { id: 'o1', items: [storedLine] };
    const sent = shareOf('p1');
    const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
    const result = nameShareSupplier(order, storedLine, line, [stock, order]);
    assert.equal(result.length, 1);
    assert.deepEqual(result[0].payee, 'Alpha');
    assert.equal(sent.supplierName, '  Alpha  ');
    assert.equal('supplierId' in sent, false);
    assert.equal('poNumber' in sent, false);
  }
  {
    const stock = stockOrder([{ id: 'sp', poNumber: 'PO-9' }]);
    const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1')] };
    const order = { id: 'o1', items: [storedLine] };
    const sent = shareOf('p1');
    const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
    const result = nameShareSupplier(order, storedLine, line, [stock, order]);
    assert.equal(result.length, 1);
    assert.equal(result[0].payee, 'PO-9');
    assert.equal(sent.poNumber, 'PO-9');
    assert.equal('supplierId' in sent, false);
    assert.equal('supplierName' in sent, false);
  }
  {
    const stock = stockOrder([{ id: 'sp' }]);
    const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1')] };
    const order = { id: 'o1', items: [storedLine] };
    const sent = shareOf('p1');
    const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
    assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
    assert.equal('supplierId' in sent, false);
    assert.equal('supplierName' in sent, false);
    assert.equal('poNumber' in sent, false);
  }
});

test('missing allocatedFromStockCompId takes all parts of the first matching stock order', () => {
  const stock = {
    id: 'S1',
    items: [
      { id: 'sl1', components: [{ id: 'a' }, { id: 'b', supplierId: 's2', supplierName: 'Beta' }] },
      { id: 'sl2', components: [{ id: 'c', supplierId: 's3', supplierName: 'Gamma' }] },
    ],
  };
  const stored = shareOf('p1');
  delete stored.allocatedFromStockCompId;
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [stored] };
  const sent = shareOf('p1');
  delete sent.allocatedFromStockCompId;
  const order = { id: 'o1', items: [storedLine] };
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
  const result = nameShareSupplier(order, storedLine, line, [null, stock, order]);
  assert.equal(result.length, 1);
  assert.equal(sent.supplierId, 's2');
  assert.equal(sent.supplierName, 'Beta');
  assert.equal(result[0].payee, 'Beta');
});

test('mixed line only changes the shares and odd list entries do not throw', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const storedLine = {
    id: 'l1',
    productionType: 'TRADING',
    components: [null, 'text', ['x'], shareOf('p1'), 42],
  };
  const good = shareOf('p1');
  const other = { id: 'p2', description: 'Other', source: 'PROCUREMENT', quantity: 1, unitCost: 5 };
  const sentLine = {
    id: 'l1',
    productionType: 'OUTSOURCING',
    components: [null, good, 'text', ['y'], other],
  };
  const order = { id: 'o1', items: [storedLine] };
  const result = nameShareSupplier(order, storedLine, sentLine, [null, stock, null, order]);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'p1');
  assert.equal(good.supplierName, 'Alpha');
  assert.equal('supplierName' in other, false);
});

test('two parts without ids sent in another order are paired by their contents', () => {
  const stock = stockOrder([
    { id: 'sa', supplierId: 's1', supplierName: 'Alpha' },
    { id: 'sb', supplierId: 's2', supplierName: 'Beta' },
  ]);
  const storedA = shareOf(undefined, {
    description: 'A', quantity: 1, allocatedFromStockCompId: 'sa',
  });
  const storedB = shareOf(undefined, {
    description: 'B', quantity: 3, allocatedFromStockCompId: 'sb',
  });
  delete storedA.id;
  delete storedB.id;
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [storedA, storedB] };
  const order = { id: 'o1', items: [storedLine] };

  const sentB = { ...storedB };
  const sentA = { ...storedA };
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sentB, sentA] };

  const result = nameShareSupplier(order, storedLine, line, [stock, order]);
  assert.deepEqual(result.map((entry) => entry.name), ['B', 'A']);
  assert.deepEqual(result.map((entry) => entry.payee), ['Beta', 'Alpha']);
  assert.equal(sentB.supplierId, 's2');
  assert.equal(sentA.supplierId, 's1');
});

test('an amount that cannot be read in an order: nobody is named and nothing throws', () => {
  const stock = stockOrder([
    { id: 'bad', supplierId: 's1', supplierName: 'Alpha' },
    { id: 'good', supplierId: 's2', supplierName: 'Beta' },
  ]);
  const storedBad = shareOf('bad', {
    quantity: { toString: 1, valueOf: 1 },
    allocatedFromStockCompId: 'bad',
  });
  const storedGood = shareOf('good', { allocatedFromStockCompId: 'good' });
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [storedBad, storedGood] };
  const order = { id: 'o1', items: [storedLine] };

  const sentBad = shareOf('bad', {
    quantity: { toString: 1, valueOf: 1 },
    allocatedFromStockCompId: 'bad',
  });
  const sentGood = shareOf('good', { allocatedFromStockCompId: 'good' });
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sentBad, sentGood] };

  const result = nameShareSupplier(order, storedLine, line, [stock, order]);
  // the real supplierOwed reads the whole order, so the other part of it has no amount either
  assert.deepEqual(result, []);
  assert.equal('supplierId' in sentBad, false);
  assert.equal('supplierId' in sentGood, false);
});

test('both lines holding the same part objects still works', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const shared = shareOf('p1');
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [shared] };
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [shared] };
  const order = { id: 'o1', items: [storedLine] };

  const result = nameShareSupplier(order, storedLine, line, [stock, order]);
  assert.equal(result.length, 1);
  assert.equal(shared.supplierId, 's1');
  assert.equal(shared.supplierName, 'Alpha');
});

test('a line that was already a service line names the share, and a second call returns []', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const storedLine = { id: 'l1', productionType: 'OUTSOURCING', components: [shareOf('p1')] };
  const line = { id: 'l1', productionType: '  outsourcing ', components: [shareOf('p1')] };
  const order = { id: 'o1', items: [storedLine] };

  const first = nameShareSupplier(order, storedLine, line, [stock, order]);
  assert.equal(first.length, 1);
  assert.equal(line.components[0].supplierId, 's1');

  const again = nameShareSupplier(order, line, { ...line, components: [{ ...line.components[0] }] }, [stock, order]);
  assert.deepEqual(again, []);
});

test('a line that is no service line now is not changed', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 's1', supplierName: 'Alpha' }]);
  const storedLine = { id: 'l1', productionType: 'OUTSOURCING', components: [shareOf('p1')] };
  const sent = shareOf('p1');
  const line = { id: 'l1', productionType: 'TRADING', components: [sent] };
  const order = { id: 'o1', items: [storedLine] };
  assert.deepEqual(nameShareSupplier(order, storedLine, line, [stock, order]), []);
  assert.equal('supplierId' in sent, false);
});

test('a numeric zero supplier id is a value and has text', () => {
  const stock = stockOrder([{ id: 'sp', supplierId: 0 }]);
  const storedLine = { id: 'l1', productionType: 'TRADING', components: [shareOf('p1')] };
  const order = { id: 'o1', items: [storedLine] };
  const sent = shareOf('p1');
  const line = { id: 'l1', productionType: 'OUTSOURCING', components: [sent] };
  const result = nameShareSupplier(order, storedLine, line, [stock, order]);
  assert.equal(result.length, 1);
  assert.equal(sent.supplierId, 0);
  assert.equal(result[0].payee, '0');
});

test('shareSupplierText formats 0, 1, 3 and 5 parts', () => {
  assert.equal(shareSupplierText([]), '');
  assert.equal(shareSupplierText(undefined), '');
  assert.equal(shareSupplierText('nope'), '');

  const one = [{ name: 'Rope', amount: 114, payee: 'Alpha' }];
  assert.equal(
    shareSupplierText(one),
    'still owed to the supplier of the stock purchase: "Rope" (114.00, Alpha) (total 114.00).'
  );

  const three = [
    { name: 'A', amount: 1, payee: 'P1' },
    { name: 'B', amount: 2, payee: 'P2' },
    { name: 'C', amount: 3, payee: 'P3' },
  ];
  assert.equal(
    shareSupplierText(three),
    'still owed to the supplier of the stock purchase: "A" (1.00, P1), "B" (2.00, P2), "C" (3.00, P3) (total 6.00).'
  );

  const five = [
    { name: 'A', amount: 1, payee: 'P1' },
    { name: 'B', amount: 2, payee: 'P2' },
    { name: 'C', amount: 3, payee: 'P3' },
    { name: 'D', amount: 4, payee: 'P4' },
    { name: 'E', amount: 5, payee: 'P5' },
  ];
  assert.equal(
    shareSupplierText(five),
    'still owed to the supplier of the stock purchase: "A" (1.00, P1), "B" (2.00, P2), "C" (3.00, P3) and 2 more (total 15.00).'
  );
});

test('shareSupplierText replaces line breaks in names and payees with a blank', () => {
  const result = shareSupplierText([{ name: 'Ro\npe', amount: 114, payee: 'Al\r\npha' }]);
  assert.equal(
    result,
    'still owed to the supplier of the stock purchase: "Ro pe" (114.00, Al pha) (total 114.00).'
  );
  assert.equal(/[\r\n]/.test(result), false);
});
