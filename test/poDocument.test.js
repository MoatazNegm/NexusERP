// t157: the coder's own tests of shared/poDocument.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { poReceiverOf, poDocumentOf } from '../shared/poDocument.js';

const SHARED = ['ORDERED', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RECEIVED', 'STOCKED', 'RESERVED'];
const LISTED = [...SHARED, 'PARTIALLY_RECEIVED', 'DEPLETED'];
const ODD = [undefined, null, 'text', '', 5, true, [], ['x']];

const one = { id: 'o1', name: 'Supplier One' };
const suppliers = [one];
const w = { id: 'a', status: 'WAITING_CONTRACT_START', poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: 'o1' };
const t = { id: 'b', status: 'ORDERED', poNumber: 'D-2', supplierId: 'o1' };

const cardOf = (...components) => ({ id: 'c', items: [{ id: 'r', components }] });
const own = (id, more) => ({ id, status: 'ORDERED', poNumber: 'D-1', supplierId: 'o1', ...more });
const idsOf = (result) => result.entries.map((entry) => entry.part.id);
const freeze = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze);
  return Object.freeze(value);
};

test('sample 1: both components, both given to Supplier One', () => {
  const order = cardOf(w, t);
  const [line] = order.items;
  const result = poDocumentOf(order, w, suppliers);
  assert.deepEqual(result, { entries: [{ line, part: w, supplier: one }, { line, part: t, supplier: one }], ids: ['a', 'b'] });
  assert.equal(result.entries[0].line, line);
  assert.equal(result.entries[0].part, w);
  assert.equal(result.entries[0].supplier, one);
});

test('sample 2: issued to nobody', () => {
  const part = { ...w, issuedToId: undefined };
  const order = cardOf(part);
  assert.deepEqual(poDocumentOf(order, part, suppliers), {
    entries: [{ line: order.items[0], part, supplier: { id: 'none', name: '-' } }],
    ids: ['a'],
  });
});

test('sample 3: the supplier is not in the list', () => {
  const part = { ...t, supplierId: 'o9' };
  assert.deepEqual(poDocumentOf(cardOf(part), part, suppliers), { refusal: 'NO_SUPPLIER' });
});

test('sample 4: no part of the order is on the poNumber', () => {
  assert.deepEqual(poDocumentOf(cardOf(t), { ...t, poNumber: 'D-7' }, suppliers), { refusal: 'NO_PARTS' });
});

test('receiver in the list: the first such supplier, the same object', () => {
  const first = { id: 5, name: 'Five' };
  const list = [null, 'x', [], first, { id: '5', name: 'Other' }];
  assert.equal(poReceiverOf({ poNumber: 'D-1', supplierId: '5' }, list), first);
  assert.equal(poReceiverOf({ poNumber: 'D-1', issuedPoNumber: 'D-1', issuedToId: '5' }, list), first);
  assert.equal(poReceiverOf({ poNumber: 7, supplierId: 5 }, list), first);
});

test('not issued and not in the list', () => {
  assert.deepEqual(poReceiverOf({ poNumber: 'D-1', supplierId: 'o9', supplierName: 'Nine', issuedToId: 'o1' }, suppliers), { id: 'o9', name: 'Nine' });
  assert.deepEqual(poReceiverOf({ poNumber: 'D-1', supplierId: 9 }, suppliers), { id: 9, name: 'Supplier' });
  assert.deepEqual(poReceiverOf({ poNumber: 'D-1' }, suppliers), { id: 'unknown', name: 'Supplier' });
  assert.deepEqual(poReceiverOf({ poNumber: 'D-1', supplierId: ' ', supplierName: ' ' }, suppliers), { id: 'unknown', name: 'Supplier' });
  assert.deepEqual(poReceiverOf({ poNumber: 'D-1', supplierName: 7 }, suppliers), { id: 'unknown', name: 'Supplier' });
});

test('issued and not in the list', () => {
  const part = { poNumber: 'D-1', issuedPoNumber: 'D-1' };
  assert.deepEqual(poReceiverOf({ ...part, issuedToId: 'o9', issuedToName: 'Nine' }, suppliers), { id: 'o9', name: 'Nine' });
  assert.deepEqual(poReceiverOf({ ...part, issuedToId: 'o9' }, suppliers), { id: 'o9', name: 'Supplier' });
  assert.deepEqual(poReceiverOf({ ...part, issuedToName: 'Nine' }, suppliers), { id: 'unknown', name: 'Nine' });
  assert.deepEqual(poReceiverOf(part, suppliers), { id: 'none', name: '-' });
  assert.deepEqual(poReceiverOf({ ...part, issuedToId: ' ', issuedToName: null }, suppliers), { id: 'none', name: '-' });
});

test('no filled poNumber, or no real part: no receiver', () => {
  for (const poNumber of [undefined, null, '', '  ', NaN, Infinity, {}, ['D-1']]) {
    assert.equal(poReceiverOf({ poNumber, supplierId: 'o1' }, suppliers), null);
  }
  for (const odd of ODD) assert.equal(poReceiverOf(odd, suppliers), null);
});

test('NO_SUPPLIER comes before NO_PARTS; an issued part is never refused for its receiver', () => {
  assert.deepEqual(poDocumentOf(cardOf(), { ...t, supplierId: 'o9' }, suppliers), { refusal: 'NO_SUPPLIER' });
  for (const list of [[], ...ODD]) assert.deepEqual(poDocumentOf(cardOf(t), t, list), { refusal: 'NO_SUPPLIER' });
  const part = { ...w, issuedToId: 'o9' };
  assert.deepEqual(idsOf(poDocumentOf(cardOf(part), part, null)), ['a']);
});

test('same poNumber: the receiver id must be the same', () => {
  const list = [one, { id: 'o2', name: 'Two' }];
  const other = own('b', { supplierId: 'o2' });
  assert.deepEqual(poDocumentOf(cardOf(other), own('a'), list), { refusal: 'NO_PARTS' });
  const nobody = { ...w, issuedToId: undefined };
  assert.deepEqual(idsOf(poDocumentOf(cardOf(nobody), { ...nobody, issuedToId: ' ' }, list)), ['a']);
  assert.deepEqual(poDocumentOf(cardOf(w), nobody, list), { refusal: 'NO_PARTS' });
  const five = own('n', { supplierId: 5 });
  assert.deepEqual(idsOf(poDocumentOf(cardOf(five), { ...five, supplierId: '5' }, [{ id: 5 }])), ['n']);
});

test('same poNumber: by the poNumber at any status, or by the award at one of the six statuses', () => {
  const clicked = own('k', { poNumber: 'D-9', awardId: 1 });
  for (const status of LISTED.concat('P_OTHER', undefined)) {
    const byPaper = poDocumentOf(cardOf(own('p', { poNumber: 'D-9', status })), clicked, suppliers);
    assert.deepEqual(idsOf(byPaper), ['p'], `poNumber ${status}`);
    const byAward = poDocumentOf(cardOf(own('q', { awardId: '1', status })), clicked, suppliers);
    if (SHARED.includes(status)) assert.deepEqual(idsOf(byAward), ['q'], `award ${status}`);
    else assert.deepEqual(byAward, { refusal: 'NO_PARTS' }, `award ${status}`);
  }
  const bare = own('z', { poNumber: '' });
  assert.deepEqual(poDocumentOf(cardOf(bare), bare, suppliers), { refusal: 'NO_PARTS' });
  assert.deepEqual(poDocumentOf(cardOf(own('q')), own('k', { poNumber: 'D-9' }), suppliers), { refusal: 'NO_PARTS' });
});

test('entries: every listed status, any receiver, order order; ids: every status', () => {
  const components = LISTED.map((status, index) => own(index, { status, supplierId: index ? 'o9' : 'o1' }));
  const extra = [
    own('x', { status: 'P_OTHER' }),
    own('y', { status: 'p_taken' }),
    own('v', { status: 'ORDERED ' }),
    own('', { status: 'P_OTHER' }),
    own('nopaper', { poNumber: ' ' }),
  ];
  const order = { items: [{ id: 'r1', components: components.slice(0, 3) }, { id: 'r2', components: [...extra, ...components.slice(3)] }] };
  const result = poDocumentOf(order, components[0], suppliers);
  assert.deepEqual(idsOf(result), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(result.ids, [0, 1, 2, 'x', 'y', 'v', 3, 4, 5, 6, 7]);
  assert.equal(result.entries[0].line, order.items[0]);
  assert.equal(result.entries[3].line, order.items[1]);
  assert.equal(result.entries[0].supplier, one);
  assert.deepEqual(result.entries[1].supplier, { id: 'o9', name: 'Supplier' });
});

test('no listed status: the components of the same poNumber, with the receiver of the clicked part', () => {
  const a = own('a', { status: 'P_OTHER', supplierName: 'stored name' });
  const b = own('b', { status: 'P_OTHER', poNumber: 'D-2' });
  const c = own('c', { status: 'P_OTHER' });
  const result = poDocumentOf(cardOf(a, b, c), c, suppliers);
  assert.deepEqual(idsOf(result), ['a', 'c']);
  for (const entry of result.entries) assert.equal(entry.supplier, one);
  assert.deepEqual(result.ids, ['a', 'b', 'c']);
});

test('odd data is passed over', () => {
  const good = own('g');
  const order = { items: [...ODD, { components: 'x' }, {}, { components: [...ODD, {}, good] }] };
  const result = poDocumentOf(order, good, [...ODD, one]);
  assert.deepEqual(idsOf(result), ['g']);
  assert.deepEqual(result.ids, ['g']);
  for (const odd of ODD) {
    assert.deepEqual(poDocumentOf(odd, good, suppliers), { refusal: 'NO_PARTS' });
    assert.deepEqual(poDocumentOf({ items: odd }, good, suppliers), { refusal: 'NO_PARTS' });
    assert.deepEqual(poDocumentOf(order, odd, suppliers), { refusal: 'NO_SUPPLIER' });
  }
});

test('nothing given is changed', () => {
  const order = freeze(cardOf({ ...w }, { ...t }, own('c', { status: 'P_OTHER' })));
  const list = freeze([{ ...one }]);
  assert.equal(poDocumentOf(order, order.items[0].components[0], list).entries.length, 2);
  assert.equal(poReceiverOf(order.items[0].components[1], list), list[0]);
});

test('whether a part is issued is asked of isPoWithoutSupplier only', async () => {
  // The module is loaded a second time with another meaning of "issued" in place of the import.
  const source = readFileSync(new URL('../shared/poDocument.js', import.meta.url), 'utf8');
  const importLine = /^import \{ isPoWithoutSupplier \} from '\.\/issuedPo\.js';/m;
  assert.match(source, importLine);
  const asked = [];
  globalThis.otherIsIssued = (part) => {
    asked.push(part);
    return part.mark === 'yes';
  };
  const swapped = source.replace(importLine, 'const isPoWithoutSupplier = globalThis.otherIsIssued;');
  const other = await import(`data:text/javascript,${encodeURIComponent(swapped)}`);
  delete globalThis.otherIsIssued;

  const list = [one, { id: 'o2', name: 'Two' }];
  // Issued by the mark, although an supplier stands on it.
  const marked = own('m', { mark: 'yes', supplierId: 'o9', issuedToId: 'o2' });
  // Not issued, although the fields look like it.
  const plain = { ...w, id: 'p', issuedToId: 'o2', supplierId: 'o1', supplierName: undefined };
  assert.equal(other.poReceiverOf(marked, list), list[1]);
  assert.equal(other.poReceiverOf(plain, list), one);
  assert.deepEqual(other.poDocumentOf(cardOf(w), w, list), { refusal: 'NO_SUPPLIER' });

  const order = { items: [...ODD, { components: [...ODD, marked, plain] }] };
  const result = other.poDocumentOf(order, marked, list);
  assert.deepEqual(idsOf(result), ['m', 'p']);
  assert.equal(result.entries[0].supplier, list[1]);
  assert.equal(result.entries[1].supplier, one);
  for (const odd of ODD) other.poDocumentOf(order, odd, list);
  assert.ok(asked.every((part) => part !== null && typeof part === 'object' && !Array.isArray(part)));
});
