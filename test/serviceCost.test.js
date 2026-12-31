import test from 'node:test';
import assert from 'node:assert/strict';
import { markServiceCost, serviceCostText } from '../shared/serviceCost.js';

const part = (more = {}) => ({ id: 'p1', description: 'Rope', source: 'PROCUREMENT', quantity: 2, unitCost: 50, taxPercent: 14, ...more });
const line = (type, ...components) => ({ id: 'l1', productionType: type, components });
const rounded = (left) => left.map(({ name, amount }) => [name, Math.round(amount * 100) / 100]);
// One change of a line: what it returns, the line after it, and which parts have the mark. The stored data must stay.
const change = (before, after = structuredClone(before), types = ['TRADING', 'OUTSOURCING']) => {
  const stored = line(types[0], ...before), next = line(types[1], ...after), order = { id: 'o1', items: [stored] };
  const was = structuredClone(stored), sent = structuredClone(next);
  const left = markServiceCost(order, stored, next, [order]);
  assert.deepEqual(stored, was);
  const marks = next.components.map((p) => p?.isOutsourcingRequest === true);
  sent.components.forEach((p, i) => { if (marks[i]) p.isOutsourcingRequest = true; });
  assert.deepEqual(next, sent, 'nothing but the mark');
  return { left: rounded(left), marks };
};

test('a part without a status and a supplier is marked, and its amount is returned', () => {
  for (const status of [undefined, null, '', '  ']) assert.deepEqual(change([part({ status })]), { left: [['Rope', 114]], marks: [true] });
  const { status, ...none } = part({ status: 1 });
  assert.deepEqual(change([none]), { left: [['Rope', 114]], marks: [true] });
});

test('a stored part with a status is left alone', () => {
  for (const status of ['NEW', 'ORDERED', 'new', 0, false]) assert.deepEqual(change([part({ status })], [part()]), { left: [], marks: [false] });
  assert.deepEqual(change([part()], [part({ status: 'NEW' })]), { left: [['Rope', 114]], marks: [true] }, 'the new status does not count');
});

test('a supplier id, a supplier name or a PO number on either part', () => {
  for (const named of [{ supplierId: 's1' }, { supplierId: 0 }, { supplierName: 'One' }, { poNumber: 'PO-1' }, { poNumber: 0 }]) {
    assert.deepEqual(change([part(named)]), { left: [], marks: [false] });
    assert.deepEqual(change([part(named)], [part()]), { left: [], marks: [false] }, 'taken off in the same change');
    assert.deepEqual(change([part()], [part(named)]), { left: [], marks: [false] }, 'given in the same change');
  }
  assert.deepEqual(change([part({ supplierId: null, supplierName: ' ', poNumber: '' })]).marks, [true]);
});

test('only PROCUREMENT on both sides', () => {
  for (const source of ['STOCK', 'CONSUMED', 'procurement', undefined]) {
    assert.deepEqual(change([part({ source })]).marks, [false]);
    assert.deepEqual(change([part({ source })], [part()]).marks, [false]);
    assert.deepEqual(change([part()], [part({ source })]).marks, [false]);
  }
});

test('the line has to become a service line', () => {
  for (const types of [['OUTSOURCING', 'OUTSOURCING'], [' outsourcing ', 'OUTSOURCING'], ['TRADING', 'TRADING'], ['OUTSOURCING', 'TRADING'], ['TRADING', undefined], ['TRADING', 5]]) {
    assert.deepEqual(change([part()], [part()], types), { left: [], marks: [false] });
  }
  for (const types of [['TRADING', ' Outsourcing\n'], [undefined, 'OUTSOURCING'], [null, 'outsourcing']]) assert.deepEqual(change([part()], [part()], types).marks, [true]);
  const next = line('OUTSOURCING', part());
  for (const stored of [undefined, null, 'line', [part()]]) assert.deepEqual(markServiceCost({}, stored, next, []), []);
  assert.deepEqual(next, line('OUTSOURCING', part()));
  for (const none of [undefined, null, 'line', []]) assert.deepEqual(markServiceCost({}, line('TRADING', part()), none, []), []);
});

test('a mixed line, in the order of the new parts; a part that owes nothing is marked but not returned', () => {
  const before = [part(), part({ id: 'p2', status: 'ORDERED' }), part({ id: 'p3', description: ' Wire ', unitCost: 10 }), part({ id: 'p4', quantity: 0 }), part({ id: 'p5', source: 'STOCK' })];
  assert.deepEqual(change(before, [before[3], before[2], before[1], part({ id: 'new' }), before[4], before[0]].map((p) => ({ ...p }))),
    { left: [['Wire', 22.8], ['Rope', 114]], marks: [true, true, false, false, false, true] });
  assert.deepEqual(change([part({ noRfpNeeded: true })]), { left: [], marks: [true] });
});

test('two parts without ids sent in another order, and a price changed in the same change', () => {
  const before = [part({ id: undefined }), part({ id: undefined, description: 'Wire', unitCost: 10, status: 'ORDERED' })];
  assert.deepEqual(change(before, [{ ...before[1] }, { ...before[0] }]), { left: [['Rope', 114]], marks: [false, true] });
  assert.deepEqual(change([part()], [part({ unitCost: 1, quantity: 9, description: 'Rope 2' })]).left, [['Rope 2', 114]]);
  assert.deepEqual(change([part({ id: ' 7 ' })], [part({ id: 7 })]).marks, [true]);
});

test('the name: description, else id, else part', () => {
  assert.deepEqual(change([part({ description: ' ' })]).left, [['p1', 114]]);
  assert.deepEqual(change([part({ description: null, id: 7 })]).left, [['7', 114]]);
  assert.deepEqual(change([part({ description: undefined, id: undefined })]).left, [['part', 114]]);
});

test('odd list entries, missing lists and amounts that are no number', () => {
  assert.deepEqual(change([null, 'x', [part()], part()], [part(), null, 'x', [part()]]), { left: [['Rope', 114]], marks: [true, false, false, false] });
  for (const components of [undefined, null, 'x', {}]) {
    const next = { ...line('OUTSOURCING'), components };
    assert.deepEqual(markServiceCost({}, line('TRADING', part()), next, []), []);
    assert.deepEqual(markServiceCost({}, { ...line('TRADING'), components }, line('OUTSOURCING', part()), []), []);
  }
  for (const quantity of ['many', {}, null, -2, Infinity]) assert.deepEqual(change([part({ quantity })]), { left: [], marks: [true] });
});

test('a throwing amount: marked, not returned', () => {
  const bad = () => Object.defineProperty(part(), 'quantity', { enumerable: true, get() { throw new Error('no quantity'); } });
  for (const next of [part(), bad()]) {
    const lineNow = line('OUTSOURCING', next, part({ id: 'p2', description: 'Wire' }));
    const stored = line('TRADING', bad(), part({ id: 'p2' }));
    assert.deepEqual(rounded(markServiceCost({ items: [stored] }, stored, lineNow, [])), [['Wire', 114]]);
    assert.deepEqual(lineNow.components.map((p) => p.isOutsourcingRequest), [true, true]);
  }
});

test('the same parts in both lines: the amount is the one before the mark', () => {
  const components = [part(), part({ id: 'p2' })];
  const stored = line('TRADING'), next = line('OUTSOURCING');
  stored.components = next.components = components;
  assert.deepEqual(rounded(markServiceCost({ items: [stored] }, stored, next, [])), [['Rope', 114], ['Rope', 114]]);
});

test('the text for 0, 1, 2, 3 and 5 parts', () => {
  for (const none of [[], undefined, null, 'x', {}]) assert.equal(serviceCostText(none), '');
  const costs = ['Rope', 'Wire', 'Nut', 'Bolt', 'Pin'].map((name, i) => ({ name, amount: [114, 22.8, 1, 0.5, 1000.123][i] }));
  const end = (total) => `: a contract cost, no longer a supplier payable (total ${total}).`;
  assert.equal(serviceCostText(costs.slice(0, 1)), `no supplier on "Rope" (114.00)${end('114.00')}`);
  assert.equal(serviceCostText(costs.slice(0, 2)), `no supplier on "Rope" (114.00), "Wire" (22.80)${end('136.80')}`);
  assert.equal(serviceCostText(costs.slice(0, 3)), `no supplier on "Rope" (114.00), "Wire" (22.80), "Nut" (1.00)${end('137.80')}`);
  assert.equal(serviceCostText(costs), `no supplier on "Rope" (114.00), "Wire" (22.80), "Nut" (1.00) and 2 more${end('1138.42')}`);
  assert.doesNotMatch(serviceCostText([{ name: 'Rope\nM8', amount: 1 }]), /\n/);
});
