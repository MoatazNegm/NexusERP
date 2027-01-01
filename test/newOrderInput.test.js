// t224: shared/newOrderInput.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../shared/newOrderInput.js';

const NO = { ok: false, status: 400, error: 'Refused: the tax percent must be a number from 0 to 100. Nothing was changed.', errorAr: 'مرفوض: نسبة الضريبة يجب أن تكون رقماً من 0 إلى 100. لم يتغير شيء.' };
const NAMES = ['invoices', 'voidedInvoices', 'creditNotes', 'invoiceNumber', 'invoiceCurrency', 'invoiceRate', 'invoiceNetLE', 'invoiceVatLE', 'invoiceGrossLE'];
test('missing is 14', () => { for (const v of [undefined, null, '', '  ']) assert.deepEqual(m.lineTax(v), { ok: true, taxPercent: 14 }); });
test('numbers from 0 to 100, 0 stays 0', () => { for (const v of [0, 5, 12.5, 14, 100]) assert.deepEqual(m.lineTax(v), { ok: true, taxPercent: v }); assert.ok(Object.is(m.lineTax(-0).taxPercent, 0)); });
test('texts of digits', () => { for (const [v, n] of [['5', 5], [' 12.5 ', 12.5], ['0', 0], ['100', 100], ['007', 7]]) assert.deepEqual(m.lineTax(v), { ok: true, taxPercent: n }); });
test('everything else is refused with both texts', () => { for (const v of [-1, 100.01, 101, NaN, Infinity, true, false, [], [5], {}, 'abc', '5%', '1e1', '0x10', '-1', '.5', '5.', '101', '5 5', 5n, () => 5, Symbol('x')]) assert.deepEqual(m.lineTax(v), NO); });
test('the nine fields go, whatever they hold, in the order of the task', () => { const o = { a: 1 }; for (const n of [...NAMES].reverse()) o[n] = n.length % 2 ? null : undefined; assert.deepEqual(m.withoutInvoiceData(o), NAMES); assert.deepEqual(Object.keys(o), ['a']); });
test('everything else stays', () => { const items = [{ invoiceNumber: 'line' }], o = { items, invoiceNumbers: 1, invoice: 2, currency: 'USD' }; assert.deepEqual(m.withoutInvoiceData(o), []); assert.equal(o.items, items); assert.deepEqual(o, { items: [{ invoiceNumber: 'line' }], invoiceNumbers: 1, invoice: 2, currency: 'USD' }); });
test('no order: nothing, no throw', () => { for (const v of [undefined, null, 'x', 5, [], [{ invoices: [] }]]) assert.deepEqual(m.withoutInvoiceData(v), []); });
