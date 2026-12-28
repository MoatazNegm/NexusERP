// Run: node test/lotView.test.mjs (Node 20 or newer). Made-up data only.
import assert from 'node:assert/strict';
import './register-ts.mjs';

const {
  NO_SUPPLIER, lotsOf, lotsForView, viewForSupplier, matchesSearch, orderItemLots, supplierStock, partLots, partShare, partReceived, partConsumed, partInView, lineBelongsTo, intakeView,
  showOpeningFallback, openingLineFor, isolate, SHOWN_LABELS, numberForms, qtyForms, amountForms, matchesShown,
} = await import('../utils/lotView.ts');

let count = 0;
const scenario = (name, fn) => { fn(); count++; console.log('ok - ' + name); };

const bolt = {
  id: '1', sku: 'BLT-10', description: 'Hex bolt', category: 'Mechanical', unit: 'pcs', location: 'Rack A', poNumber: 'PO-77', orderRef: 'STOCK',
  quantityInStock: 10, quantityReserved: 3,
  supplierLots: [
    { supplierId: 's1', supplierName: 'Alpha Trading', quantity: 6, reserved: 2 },
    { supplierId: 's2', supplierName: 'Beta Metals', quantity: 4, reserved: 1 },
  ],
};
const old = { id: '2', sku: 'OLD-1', description: 'Old cable', category: 'Electrical', unit: 'm', quantityInStock: 5 };
const empty = { id: '3', sku: 'EMP-1', description: 'Empty shelf', category: 'Other', unit: 'pcs', quantityInStock: 0 };
const items = [bolt, old, empty];

scenario('normal: no filter returns all items unchanged', () => {
  assert.equal(viewForSupplier(items, ''), items);
  assert.equal(lotsOf(bolt).length, 2);
});

scenario('two suppliers of one part: quantities and reserved follow the filter, input untouched', () => {
  const before = JSON.stringify(items);
  assert.deepEqual(viewForSupplier(items, 's1').map(i => [i.sku, i.quantityInStock, i.quantityReserved]), [['BLT-10', 6, 2]]);
  assert.deepEqual(viewForSupplier(items, 's2').map(i => [i.sku, i.quantityInStock, i.quantityReserved]), [['BLT-10', 4, 1]]);
  assert.deepEqual(viewForSupplier(items, 'nobody'), []);
  assert.equal(JSON.stringify(items), before);
});

scenario('old stock without supplier belongs to "No supplier recorded"', () => {
  assert.deepEqual(lotsOf(old), [{ supplierId: null, supplierName: '', quantity: 5, reserved: 0 }]);
  assert.deepEqual(viewForSupplier(items, NO_SUPPLIER).map(i => [i.sku, i.quantityInStock]), [['OLD-1', 5]]);
});

scenario('missing fields never crash', () => {
  assert.deepEqual(lotsOf(empty), []);
  assert.deepEqual(lotsOf({}), []);
  assert.deepEqual(lotsOf(undefined), []);
  assert.deepEqual(lotsOf({ supplierLots: [null] }), []);
  assert.deepEqual(viewForSupplier([{}, null], NO_SUPPLIER), []);
  assert.equal(matchesSearch({}, 'x'), false);
  assert.equal(matchesSearch({ description: 12 }, '1'), true);
});

scenario('search: every listed field and every supplier name, any letter case', () => {
  for (const q of ['', '   ', 'blt-10', 'HEX', 'mechan', 'pcs', 'rack a', 'po-77', 'stock', 'alpha', 'BETA']) assert.equal(matchesSearch(bolt, q), true, q);
  assert.equal(matchesSearch(bolt, 'gamma'), false);
  assert.equal(matchesSearch(old, 'alpha'), false);
});

scenario('search and filter together', () => {
  const shown = viewForSupplier(items, 's2').filter(i => matchesSearch(i, 'bolt'));
  assert.equal(shown.length, 1);
  assert.equal(shown[0].quantityInStock, 4);
  assert.equal(viewForSupplier(items, 's2').filter(i => matchesSearch(i, 'cable')).length, 0);
  assert.deepEqual(lotsForView(shown[0], 's2').map(l => l.supplierName), ['Beta Metals']);
});

const split = (line, from, to) => Object.fromEntries(orderItemLots(line, from, to).map(l => [l.supplierId ?? 'none', l.quantity]));
const s1 = (more) => ({ supplierId: 's1', supplierName: 'Alpha Trading', ...more });
const trade = (...components) => ({ productionType: 'TRADING', components });

scenario('order line mixed from stock and one supplier: the stock units are not the supplier\'s', () => {
  const mixed = trade(s1({ quantity: 6, receivedQty: 6 }), { source: 'STOCK', quantity: 4 });
  assert.deepEqual(split(mixed, 0, 10), { none: 4, s1: 6 });
  assert.deepEqual(split(mixed, 0, 3), { none: 3 });
  assert.deepEqual(split(mixed, 3, 7), { none: 4 });
  assert.deepEqual(split(mixed, 4, 10), { none: 6 });
  // the same line as a product stock row under each filter: the two views add up to the row
  const row = { quantityInStock: 10, quantityReserved: 10, supplierLots: orderItemLots(mixed, 0, 10, true) };
  assert.deepEqual(viewForSupplier([row], 's1').map(r => [r.quantityInStock, r.quantityReserved]), [[6, 6]]);
  assert.deepEqual(viewForSupplier([row], NO_SUPPLIER).map(r => [r.quantityInStock, r.quantityReserved]), [[4, 4]]);
});

scenario('order line: a supplier is never credited with more than arrived from it', () => {
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6 })), 0, 10), { none: 4, s1: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 10, receivedQty: 3 })), 0, 5), { none: 2, s1: 3 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 0, status: 'ORDERED' })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, status: 'ORDERED' })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6 })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, status: 'RECEIVED' })), 0, 6), { s1: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 0 }), { supplierId: 's2', receivedQty: 4 }), 0, 4), { s2: 4 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6, forStock: true })), 0, 6), { none: 6 });
});

scenario('order line: a name without a supplier id never names units taken from stock', () => {
  const line = trade({ source: 'STOCK', quantity: 2 }, { supplierName: 'Gamma Parts', quantity: 2, receivedQty: 2 });
  assert.deepEqual(orderItemLots(line, 0, 4), [{ supplierId: null, supplierName: '', quantity: 4, reserved: 0 }]);
});

scenario('one supplier\'s stock of a record; unknown (not the whole stock) when the record is missing', () => {
  assert.deepEqual(supplierStock(bolt, 's1'), { onHand: 6, reserved: 2 });
  assert.deepEqual(supplierStock(bolt, NO_SUPPLIER), { onHand: 0, reserved: 0 });
  assert.deepEqual(supplierStock(old, 's1'), { onHand: 0, reserved: 0 });
  assert.equal(supplierStock(undefined, 's1'), null);
});

scenario('order line: one supplier, two suppliers, none', () => {
  const one = { productionType: 'TRADING', components: [{ supplierId: 's1', supplierName: 'Alpha Trading', quantity: 8, receivedQty: 8 }] };
  assert.deepEqual(orderItemLots(one, 0, 8, true), [{ supplierId: 's1', supplierName: 'Alpha Trading', quantity: 8, reserved: 8 }]);
  const two = { productionType: 'TRADING', components: [{ supplierId: 's1', receivedQty: 3 }, { supplierId: 's2', receivedQty: 2 }] };
  assert.deepEqual(orderItemLots(two, 0, 6).map(l => [l.supplierId, l.quantity]), [['s1', 3], ['s2', 2], [null, 1]]);
  assert.deepEqual(orderItemLots(two, 2, 5).map(l => [l.supplierId, l.quantity]), [[null, 3]]);
  const made = { productionType: 'MANUFACTURING', components: [{ supplierId: 's1', quantity: 4 }] };
  assert.deepEqual(orderItemLots(made, 0, 4).map(l => l.supplierId), [null]);
  assert.deepEqual(orderItemLots(undefined, 0, 0), []);
});

scenario('point 1: formatted numbers and shown labels are found, in both languages', () => {
  assert.equal(matchesShown('1,250.50', [1250.5]), true);
  assert.equal(matchesShown('1250.5', [1250.5]), true);
  assert.equal(matchesShown('35.00', [35]), true);
  assert.equal(matchesShown('35.00 l.e.', [amountForms(35)]), true);
  assert.equal(matchesShown('35.00 ج.م.', [amountForms(35)]), true);
  assert.equal(matchesShown('1,250 pcs', [qtyForms(1250, 'pcs')]), true);
  for (const q of ['Trade Received', 'stocked', 'po linked', 'component', 'product']) assert.equal(matchesShown(q, Object.values(SHOWN_LABELS)), true, q);
  for (const pair of Object.values(SHOWN_LABELS)) assert.equal(matchesShown(pair[1], pair), true);
  assert.equal(matchesShown('', []), true);
  assert.equal(matchesShown('35.01', [35, amountForms(35)]), false);
  assert.deepEqual(numberForms(undefined), []);
});

scenario('point 2: the edit advice only for the same supplier', () => {
  const lines = [{ partNumber: 'AB-1 ', supplierId: 's1' }, { partNumber: 'OLD', supplierId: '' }];
  assert.equal(openingLineFor(lines, 'ab-1', 's1'), lines[0]);
  assert.equal(openingLineFor(lines, 'ab-1', 's2'), undefined);
  assert.equal(openingLineFor(lines, 'OLD', 's1'), undefined);
  assert.equal(openingLineFor(lines, 'ab-1', ''), undefined);
});

scenario('point 3: a name is isolated from the direction around it', () => {
  assert.equal(isolate('Delta Co.'), '\u2068Delta Co.\u2069');
});

const takenPart = { source: 'STOCK', quantity: 4, takenSupplierLots: [{ supplierId: 's2', supplierName: 'Beta Metals', quantity: 3 }] };

scenario('point 4: units taken from stock are named only by takenSupplierLots', () => {
  assert.deepEqual(split(trade(takenPart), 0, 4), { s2: 3, none: 1 });
  assert.deepEqual(split(trade({ source: 'STOCK', quantity: 4 }), 0, 4), { none: 4 });
  assert.deepEqual(partLots(takenPart).map(l => [l.supplierId, l.quantity]), [['s2', 3], [null, 1]]);
  assert.equal(partShare(takenPart, 's2', 4), 3);
  assert.equal(partShare(takenPart, 's1', 4), 0);
  assert.equal(partShare(takenPart, 's2', 2), 0);
  assert.equal(partShare(takenPart, NO_SUPPLIER, 2), 2);
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6 }), takenPart), 0, 10), { s1: 6, s2: 3, none: 1 });
  assert.equal(lineBelongsTo(trade(s1({ quantity: 6 })), 's1', 6), true);
  assert.equal(lineBelongsTo(trade(s1({ quantity: 6 })), 's1', 10), false);
  assert.equal(lineBelongsTo(trade(takenPart), 's2', 4), false);
});

const twoSuppliers = trade(s1({ quantity: 6, receivedQty: 6 }), { supplierId: 's2', supplierName: 'Beta Metals', quantity: 4, receivedQty: 4 });
const boughtAndTaken = trade(s1({ quantity: 6, receivedQty: 6 }), { source: 'STOCK', quantity: 4 });

scenario('point 5: a partly sent line of two suppliers does not say whose units are left', () => {
  assert.deepEqual(split(twoSuppliers, 0, 10), { s1: 6, s2: 4 });
  assert.deepEqual(split(twoSuppliers, 3, 10), { none: 7 });
  assert.deepEqual(split(twoSuppliers, 0, 3), { none: 3 });
  assert.deepEqual(split(trade(s1({ quantity: 10, receivedQty: 10 })), 3, 10), { s1: 7 });
});

scenario('point 6: manufactured = in hub + ready for intake, for every filter', () => {
  const view = (line, hub, mfd, f) => { const v = intakeView(line, hub, mfd, f); return [v.manufactured, v.inHub, v.ready]; };
  assert.deepEqual(view(twoSuppliers, 5, 10, NO_SUPPLIER), [10, 5, 5]);
  assert.deepEqual(view(twoSuppliers, 5, 10, 's1'), [0, 0, 0]);
  assert.deepEqual(view(twoSuppliers, 5, 10, 's2'), [0, 0, 0]);
  assert.deepEqual(view(twoSuppliers, 0, 10, 's1'), [6, 0, 6]);
  const partlySent = { ...twoSuppliers, dispatchedQty: 3 };
  for (const line of [twoSuppliers, boughtAndTaken, partlySent, trade(takenPart, s1({ quantity: 6, receivedQty: 2 }))]) {
    for (const hub of [0, 1, 4, 5, 6, 9]) for (const mfd of [hub + 1, 10]) {
      let total = 0;
      for (const f of ['', 's1', 's2', NO_SUPPLIER]) {
        const [m, h, r] = view(line, hub, mfd, f);
        assert.equal(m, h + r, `${hub}/${mfd}/${f}`);
        if (f) total += m; else assert.equal(m, mfd);
      }
      assert.equal(total, mfd);
    }
  }
});

scenario('point 7: no invented opening balance entry under a filter', () => {
  const logged = { logs: [{ message: 'Received 5' }] };
  assert.equal(showOpeningFallback(0, 5, logged, 's1'), false);
  assert.equal(showOpeningFallback(0, 5, {}, 's1'), true);
  assert.equal(showOpeningFallback(0, 5, logged, ''), true);
  assert.equal(showOpeningFallback(1, 5, {}, ''), false);
  assert.equal(showOpeningFallback(0, 0, {}, ''), false);
});

// bought parts and parts from stock (TASK.md)
const FILTERS = ['s1', 's2', 's4', NO_SUPPLIER];
const lot = (supplierId, supplierName, quantity) => ({ supplierId, supplierName, quantity });
const alpha = (n) => lot('s1', 'Alpha', n);
const beta = (n) => lot('s2', 'Beta', n);
const bought = (more) => ({ source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', quantity: 10, receivedQty: 10, ...more });
const lotPairs = (lots) => lots.map(l => [l.supplierId, l.quantity]);
const figures = (part) => ['s1', 's2'].map(f => [partShare(part, f, part.quantity), partReceived(part, f, part.receivedQty), partConsumed(part, f, part.consumedQty)]);
const addsUp = (part, units) => {
  for (const fn of [partShare, partReceived, partConsumed]) {
    const total = Math.round(FILTERS.reduce((n, f) => n + fn(part, f, units), 0) * 1000) / 1000;
    assert.equal(total, fn(part, '', units), `${fn.name} of ${units}`);
  }
};

scenario('bought part: the table, before and after use', () => {
  const table = [
    [3, [alpha(3)], 3, 0], [3, [beta(3)], 0, 3], [10, [alpha(10)], 10, 0], [10, [beta(10)], 0, 10],
  ];
  for (const source of ['PROCUREMENT', 'CONSUMED']) for (const [consumedQty, takenSupplierLots, a, b] of table) {
    const part = bought({ source, consumedQty, takenSupplierLots });
    const before = JSON.stringify(part);
    assert.deepEqual(figures(part), [[10, 10, a], [0, 0, b]]);
    assert.deepEqual(lotPairs(partLots(part)), [['s1', 10]]);
    assert.equal(partInView(part, 's1'), true);
    assert.equal(partInView(part, 's2'), b > 0);
    for (const units of [0, 1, consumedQty, 10]) addsUp(part, units);
    assert.equal(JSON.stringify(part), before);
  }
});

scenario('bought part: no list, a list too short, a list too long', () => {
  const noList = bought({ consumedQty: 4 });
  assert.deepEqual(figures(noList), [[10, 10, 0], [0, 0, 0]]);
  assert.equal(partConsumed(noList, NO_SUPPLIER, 4), 4);
  assert.equal(partInView(noList, NO_SUPPLIER), true);
  const short = bought({ consumedQty: 5, takenSupplierLots: [beta(2)] });
  assert.deepEqual([partConsumed(short, 's1', 5), partConsumed(short, 's2', 5), partConsumed(short, NO_SUPPLIER, 5)], [0, 2, 3]);
  const one = bought({ takenSupplierLots: [beta(6)] });
  assert.equal(partConsumed(one, 's2', 4), 4);
  const several = bought({ takenSupplierLots: [alpha(6), beta(4)] });
  assert.deepEqual([partConsumed(several, 's1', 4), partConsumed(several, 's2', 4), partConsumed(several, NO_SUPPLIER, 4)], [0, 0, 4]);
  for (const part of [noList, short, one, several]) for (const units of [0, 1, 5, 10, 12]) addsUp(part, units);
});

scenario('bought part: only the arrived units supply a line; without a supplier id they have no recorded supplier', () => {
  assert.deepEqual(lotPairs(orderItemLots(trade(bought({ takenSupplierLots: [beta(3)] })), 0, 10)), [['s1', 10]]);
  assert.deepEqual(lotPairs(orderItemLots(trade(bought({ receivedQty: 0, takenSupplierLots: [beta(3)] })), 0, 10)), [[null, 10]]);
  const nameless = { source: 'CONSUMED', quantity: 5, receivedQty: 5, consumedQty: 2, takenSupplierLots: [beta(2)] };
  assert.deepEqual(lotPairs(partLots(nameless)), [[null, 5]]);
  assert.equal(partShare(nameless, NO_SUPPLIER, 5), 5);
  assert.equal(partConsumed(nameless, 's2', 2), 2);
  assert.equal(partInView(nameless, 's2'), true);
});

scenario('delivered trading line: each bought part still supplies what arrived', () => {
  const line = trade(
    bought({ source: 'CONSUMED', quantity: 2, receivedQty: 2, consumedQty: 2 }),
    bought({ source: 'CONSUMED', supplierId: 's2', supplierName: 'Beta', quantity: 4, receivedQty: 4, consumedQty: 4, takenSupplierLots: [alpha(4)] }),
  );
  assert.deepEqual(lotPairs(orderItemLots(line, 0, 6)), [['s1', 2], ['s2', 4]]);
});

scenario('fully used part from stock: still from stock, whatever its status', () => {
  for (const receivedQty of [undefined, 0, '']) {
    const part = { source: 'CONSUMED', status: 'RESERVED', quantity: 4, receivedQty, consumedQty: 4, takenSupplierLots: [beta(3)] };
    assert.deepEqual(lotPairs(partLots(part)), [['s2', 3], [null, 1]]);
    assert.deepEqual(lotPairs(orderItemLots(trade(part), 0, 4)), [['s2', 3], [null, 1]]);
    assert.equal(partConsumed(part, 's2', 4), 3);
    assert.equal(partConsumed(part, NO_SUPPLIER, 4), 1);
    addsUp(part, 4);
  }
});

scenario('decimals: a line of 2.2 and 1.1', () => {
  const line = trade(bought({ quantity: 2.2, receivedQty: 2.2 }), bought({ supplierId: 's4', supplierName: 'Delta', quantity: 1.1, receivedQty: 1.1 }));
  assert.deepEqual(lotPairs(orderItemLots(line, 0, 3.3)), [['s1', 2.2], ['s4', 1.1]]);
  assert.deepEqual(intakeView(line, 0, 3.3, NO_SUPPLIER), { lots: [], inHub: 0, ready: 0, manufactured: 0 });
});

scenario('decimals: 3.3 used of a bought part', () => {
  const part = bought({ quantity: 3.3, receivedQty: 3.3, consumedQty: 3.3, takenSupplierLots: [alpha(2.2), beta(1.1)] });
  assert.deepEqual(FILTERS.map(f => partConsumed(part, f, 3.3)), [2.2, 1.1, 0, 0]);
  addsUp(part, 3.3);
});

scenario('decimals: 0.1 and 0.7', () => {
  const part = { source: 'STOCK', quantity: 0.8, takenSupplierLots: [alpha(0.1), beta(0.7)] };
  assert.deepEqual(lotPairs(partLots(part)), [['s1', 0.1], ['s2', 0.7]]);
  assert.deepEqual(lotPairs(orderItemLots(trade(part), 0, 0.8)), [['s1', 0.1], ['s2', 0.7]]);
  assert.deepEqual(lotPairs(orderItemLots(trade(part), 0.1, 0.8)), [[null, 0.7]]);
  assert.equal(lineBelongsTo(trade(bought({ quantity: 0.1 }), bought({ quantity: 0.7 })), 's1', 0.8), true);
  addsUp(part, 0.8);
});

scenario('decimals: views are rounded and hold no empty entry', () => {
  const item = { supplierLots: [{ ...alpha(0.1), reserved: 0 }, { ...alpha(0.2), reserved: 1e-16 }, { ...beta(0.1 + 0.2 - 0.3), reserved: -0 }] };
  assert.deepEqual(lotPairs(lotsForView(item, '')), [['s1', 0.1], ['s1', 0.2]]);
  assert.deepEqual(supplierStock(item, 's1'), { onHand: 0.3, reserved: 0 });
  assert.deepEqual(viewForSupplier([item], 's1').map(i => [i.quantityInStock, i.quantityReserved]), [[0.3, 0]]);
  assert.deepEqual(viewForSupplier([item], 's2'), []);
  assert.deepEqual(lotsOf({ quantityInStock: 1e-16 }), []);
  assert.equal(showOpeningFallback(0, 1e-16, {}, ''), false);
});

scenario('missing or odd part fields never crash', () => {
  for (const part of [undefined, null, {}, { takenSupplierLots: [null, 'x', {}] }, { supplierId: 's1', quantity: 'many', takenSupplierLots: 5 }]) {
    partLots(part);
    for (const f of ['', 's1', NO_SUPPLIER]) { partShare(part, f, 1); partReceived(part, f, undefined); partConsumed(part, f, 1); partInView(part, f); }
    orderItemLots(trade(part), 0, 2);
    lineBelongsTo(trade(part), 's1', 2);
  }
});

const shownRows = (rows) => rows.map(r => [r.id, r.quantityInStock, r.quantityReserved]);
const stockLot = (supplierId, quantity, reserved = 0) => ({ supplierId, supplierName: supplierId ?? '', quantity, reserved });

scenario('negative row without lots is listed under "No supplier recorded" only', () => {
  const rows = [{ id: 'n', quantityInStock: -3 }];
  const before = JSON.stringify(rows);
  assert.deepEqual(shownRows(viewForSupplier(rows, NO_SUPPLIER)), [['n', -3, 0]]);
  assert.deepEqual(viewForSupplier(rows, 's1'), []);
  assert.equal(viewForSupplier(rows, ''), rows);
  assert.equal(JSON.stringify(rows), before);
});

scenario('negative lot under a named supplier keeps its value and its reserved', () => {
  const rows = [
    { id: 'a', quantityInStock: 3, supplierLots: [stockLot('s1', -2), stockLot('s2', 5)] },
    { id: 'b', quantityInStock: -4, supplierLots: [stockLot('s1', -4, 1)] },
    { id: 'c', quantityInStock: -0.001, supplierLots: [stockLot('s1', -0.001)] },
  ];
  assert.deepEqual(shownRows(viewForSupplier(rows, 's1')), [['a', -2, 0], ['b', -4, 1], ['c', -0.001, 0]]);
  assert.deepEqual(shownRows(viewForSupplier(rows, 's2')), [['a', 5, 0]]);
});

scenario('a zero row is still left out', () => {
  const rows = [
    { id: 'z', quantityInStock: 0 },
    { id: 'y', quantityInStock: 0, supplierLots: [stockLot('s1', 0), stockLot(null, 0)] },
    { id: 'x', quantityInStock: -0.0004 },
    { id: 'w', quantityInStock: 0, supplierLots: [stockLot('s1', 0, -1)] },
  ];
  assert.deepEqual(viewForSupplier(rows, 's1'), []);
  assert.deepEqual(viewForSupplier(rows, NO_SUPPLIER), []);
});

scenario('lots that cancel to 0 are left out unless units are reserved', () => {
  const rows = [
    { id: 'c', quantityInStock: 0, supplierLots: [stockLot('s1', 3), stockLot('s1', -3)] },
    { id: 'd', quantityInStock: 0, supplierLots: [stockLot('s1', 0.1), stockLot('s1', 0.2), stockLot('s1', -0.3)] },
    { id: 'r', quantityInStock: 0, supplierLots: [stockLot('s1', 3, 2), stockLot('s1', -3)] },
    { id: 'm', quantityInStock: 0, supplierLots: [stockLot('s1', 0, 0.001)] },
  ];
  assert.deepEqual(shownRows(viewForSupplier(rows, 's1')), [['r', 0, 2], ['m', 0, 0.001]]);
});

scenario('the per-filter sums add up to the unfiltered total', () => {
  const rows = [
    { id: 'p', quantityInStock: 4, supplierLots: [stockLot('s1', -2), stockLot('s2', 6)] },
    { id: 'q', quantityInStock: -3 },
    { id: 'r', quantityInStock: -1.5, supplierLots: [stockLot('s2', -1.5)] },
    { id: 's', quantityInStock: 7 },
    { id: 't', quantityInStock: 0, supplierLots: [stockLot('s1', 5), stockLot(null, -5)] },
  ];
  const total = (list) => list.reduce((n, r) => n + r.quantityInStock, 0);
  const sums = ['s1', 's2', NO_SUPPLIER].map(f => total(viewForSupplier(rows, f)));
  assert.deepEqual(sums, [3, 4.5, -1]);
  assert.equal(sums.reduce((n, v) => n + v, 0), total(viewForSupplier(rows, '')));
});

scenario('a record below zero is listed once under "No supplier recorded", also with the empty lot list the server stores', () => {
  const rows = [
    { id: 'e', quantityInStock: -3, quantityReserved: 2, supplierLots: [] },
    { id: 'm', quantityInStock: -3, quantityReserved: 2 },
    { id: 'z', quantityInStock: 0, supplierLots: [] },
    { id: 'n', quantityInStock: -4, supplierLots: [stockLot('s1', -4)] },
    { id: 'o', quantityInStock: -1, supplierLots: [null, stockLot(null, 0)] },
    { id: 'p', quantityInStock: 5, supplierLots: [stockLot('s1', 5)] },
  ];
  const before = JSON.stringify(rows);
  assert.deepEqual(shownRows(viewForSupplier(rows, NO_SUPPLIER)), [['e', -3, 2], ['m', -3, 2], ['o', -1, 0]]);
  assert.deepEqual(shownRows(viewForSupplier(rows, 's1')), [['n', -4, 0], ['p', 5, 0]]);
  assert.deepEqual(viewForSupplier(rows, 's2'), []);
  const total = (list) => list.reduce((n, r) => n + r.quantityInStock, 0);
  assert.equal(total(viewForSupplier(rows, NO_SUPPLIER)) + total(viewForSupplier(rows, 's1')), total(rows));
  assert.equal(JSON.stringify(rows), before);
});

console.log(count + ' scenarios passed');
