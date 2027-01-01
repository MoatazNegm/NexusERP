// t224: an invoice on a contract order itself in the receivables (shared/arap.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReceivables, orderCommittedLE } from '../shared/arap.js';

const con = (more = {}) => ({ id: 'c', internalOrderNumber: 'C', customerName: 'K', status: 'LOGGED', blanketOrder: true, items: [{ id: 'l', quantity: 10, pricePerUnit: 100, taxPercent: 14, components: [] }], ...more });
const inv = (more = {}) => ({ id: 'inv_A', number: 'A', amount: 228, net: 200, vat: 28, wht: 2, parts: [], rate: 1, netLE: 200, vatLE: 28, grossLE: 228, issueDate: '2027-01-01', ...more });
const call = { id: 'd', internalOrderNumber: 'D', customerName: 'K', status: 'DELIVERED', blanketContractId: 'c', items: [{ id: 'm', quantity: 3, pricePerUnit: 100, taxPercent: 14, components: [] }] };
const owed = (...orders) => computeReceivables(orders, [], []).total;
test('open contract: its invoice and the call-off, each once', () => { assert.equal(owed(con(), call), 342); assert.equal(owed(con({ invoices: [inv()] }), call), 570); assert.equal(orderCommittedLE(con({ invoices: [inv()], appliesWithholdingTax: true })), 226); });
test('closed contract: the call-off only', () => assert.equal(owed(con({ invoices: [inv()], contractClosed: true, status: 'FULFILLED' }), call), 342));
test('a contract invoiced before there was a list: as before', () => { const old = { status: 'INVOICED', invoiceNumber: 'INV-261201-111', invoiceNetLE: 1000, invoiceVatLE: 140, invoiceGrossLE: 1140 }; assert.equal(owed(con(old), call), 342); assert.equal(owed(con({ ...old, invoices: [inv({ id: 'old-INV-261201-111', amount: 1140 }), inv()] }), call), 570); });
