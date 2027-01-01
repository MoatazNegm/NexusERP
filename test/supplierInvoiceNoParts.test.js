// t260: a stored supplier invoice without its parts (a damaged or hand-made backup) stops neither a save nor the windows nor a payment. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { supplierPurchases, invoicesFit } from '../shared/supplierPos.js';
import { registerSupplierInvoiceRoutes } from '../shared/supplierInvoiceRoutes.js';

const part = { id: 'a', description: 'a', quantity: 2, unit: 'pcs', unitCost: 100, taxPercent: 0, source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-1', supplierId: 's1' };
const bare = (parts) => ({ id: 'A', supplierId: 's1', poNumber: 'PO-1', number: 'A', issueDate: '2027-01-01', dueDate: '2027-02-01', net: 100, vat: 0, amount: 100, ...(parts === undefined ? {} : { parts }) });
for (const [name, parts] of [['no parts', undefined], ['parts null', null], ['parts no list', 'x'], ['an empty row', [null]]]) test(`a stored invoice with ${name}`, () => {
    const db = { suppliers: [{ id: 's1', name: 'S' }], orders: [{ id: 'O', internalOrderNumber: 'O', status: 'WAITING_SUPPLIERS', items: [{ id: 'I', components: [{ ...part }] }] }], supplierInvoices: [bare(parts)],
        supplierPayments: [{ id: 'p', supplierId: 's1', amount: 50, date: '2027-01-02', unallocatedAdvance: 50, allocations: [] }] };
    assert.equal(typeof invoicesFit(supplierPurchases(db.orders), db.supplierInvoices), 'boolean');
    const routes = {}, d = { getDb: () => db, getDbPath: () => '', writeDb: () => true, noRoleRefusal: () => null, finRolesOf: () => ['finance'], clock: () => ({ today: '2027-01-10' }), newId: () => 'n', recordMove: () => {}, poComponentEntries: () => [{ comp: db.orders[0].items[0].components[0] }],
        allocateToEntries: (_, s, entries, amount) => ({ allocations: [{ orderId: 'O', componentId: 'a', amount }] }) };
    const { changeRefusal } = registerSupplierInvoiceRoutes({ get: (p, f) => { routes[`GET ${p}`] = f; }, post: (p, f) => { routes[`POST ${p}`] = f; } }, d);
    const call = (route, req) => { let status = 200, body; const res = { status: (s) => { status = s; return res; }, json: (b) => { body = b; return res; } }; routes[route]({ query: {}, params: {}, headers: {}, roles: ['finance'], ...req }, res); assert.equal(status, 200, JSON.stringify(body)); return body; };
    assert.equal(changeRefusal(db, () => structuredClone(db)), null, 'a save that changes nothing on the PO');
    assert.deepEqual(call('GET /api/v1/supplier-invoices', { query: { supplierId: 's1', poNumber: 'PO-1' } }).invoices[0].parts, []);
    assert.equal(call('GET /api/v1/supplier-invoices/payment-schedule', { query: { supplierId: 's1', poNumber: 'PO-1' } }).rows[0].outstanding, 100);
    assert.equal(call('POST /api/v1/supplierPayments/:id/invoices', { params: { id: 'p' }, body: { invoices: [{ id: 'A' }] } }).invoiceLinks[0].amount, 50);
});
