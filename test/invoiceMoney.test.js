// t224: shared/invoiceMoney.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../shared/invoiceMoney.js';

const v = (o) => m.vatOwed({ rate: 1, full: false, ...o });
test('not sold: nothing owed', () => { for (const state of ['none', undefined, null, 'ALL', 1]) assert.equal(v({ state, invoices: [{ vat: 1, vatLE: 5 }], vat: 9, whole: 9 }), 0); });
test('no invoices: the whole as it is, or 0', () => { for (const invoices of [[], undefined, 'x', [null, 5, 'a']]) { assert.equal(v({ state: 'all', full: true, invoices, vat: 2, whole: 40.2366 }), 40.2366); assert.equal(v({ state: 'part', invoices, vat: 2, whole: 40.2366 }), 0); } assert.equal(v({ state: 'all', whole: '7.5' }), 7.5); assert.equal(v({ state: 'all', whole: 'x' }), 0); });
test('part: the invoices only', () => { assert.equal(v({ state: 'part', invoices: [{ vat: 1, vatLE: 0.1 }, { vat: 1, vatLE: 0.2 }], vat: 90, rate: 50 }), 0.3); assert.equal(v({ state: 'part', full: true, invoices: [{ vatLE: '5' }], vat: 90 }), 5); });
test('full: the invoices, a cent left over in the currency adds nothing', () => { assert.equal(v({ state: 'all', full: true, invoices: [{ vat: 0.84, vatLE: 39.58 }], vat: 0.85, rate: 47.123, whole: 40.24 }), 39.58); });
test('full must be exactly true', () => { for (const full of [1, 'true', undefined]) assert.equal(v({ state: 'all', full, invoices: [{ vat: 1, vatLE: 50 }], vat: 3, rate: 50 }), 150); });
test('goods gone, rest not invoiced: invoices and the rest at the rate of the order', () => { assert.equal(v({ state: 'all', invoices: [{ vat: 0.28, vatLE: 13.19 }], vat: 0.85, rate: 47.123 }), 40.05); assert.equal(v({ state: 'all', invoices: [{ vat: 5, vatLE: 250 }], vat: 3, rate: 50 }), 150); });
test('the rest is rounded in the currency first', () => { assert.equal(v({ state: 'all', invoices: [{ vat: 0.85, vatLE: 40.05 }], vat: 0.8539, rate: 47.123 }), 40.05); });
test('an invoice without vatLE: its own rate, else the rate of the order', () => { assert.equal(v({ state: 'part', rate: 50, invoices: [{ vat: 2, rate: 10 }] }), 20); assert.equal(v({ state: 'part', rate: 50, invoices: [{ vat: 2 }, { vat: 1, rate: null, vatLE: 'x' }] }), 150); assert.equal(v({ state: 'part', rate: 50, invoices: [{ vat: 2, rate: 0 }] }), 2); });
test('a stored 0 is a figure', () => { assert.equal(v({ state: 'part', rate: 50, invoices: [{ vat: 2, vatLE: 0 }] }), 0); });
test('claim: sum, rate, rounding', () => { assert.deepEqual(m.contractClaim({ invoices: [{ toPay: 0.1 }, { toPay: 0.2 }], rate: 47.123 }), { amount: 0.3, amountLE: 14.14 }); assert.deepEqual(m.contractClaim({ invoices: [{ toPay: 1.005 }] }), { amount: 1.01, amountLE: 1.01 }); assert.deepEqual(m.contractClaim({ invoices: [{ toPay: -1.005 }] }), { amount: -1.01, amountLE: -1.01 }); });
test('claim: closed or nothing', () => { for (const q of [{ closed: true, invoices: [{ toPay: 5 }], rate: 2 }, { invoices: [], rate: 2 }, {}, null, undefined, 'x', { invoices: [null, 'a', {}] }]) { const r = m.contractClaim(q); assert.deepEqual(r, { amount: 0, amountLE: 0 }); assert.ok(Object.is(r.amount, 0) && Object.is(r.amountLE, 0)); } assert.deepEqual(m.contractClaim({ closed: 'yes', invoices: [{ toPay: 5 }], rate: -3 }), { amount: 5, amountLE: 5 }); });
test('odd input never throws, nothing is changed', () => { for (const q of [null, undefined, 5, 'x', []]) assert.equal(m.vatOwed(q), 0); const q = { state: 'all', invoices: [{ vat: '1', vatLE: '50' }, null], vat: '3', rate: '50', whole: 1 }, was = structuredClone(q); assert.equal(m.vatOwed(q), 150); assert.deepEqual(q, was); });
