// t260: a payment on invoices of several POs names these POs; a cancelled invoice is named by the supplier's number. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pos from '../shared/supplierPos.js';
import { registerSupplierInvoiceRoutes } from '../shared/supplierInvoiceRoutes.js';

const part = (id, poNumber) => ({ id, description: id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 0, source: 'PROCUREMENT', status: 'ORDERED', poNumber, supplierId: 's1' });
const invoice = (id, poNumber, lineId, more) => ({ id: `sinv_${id}`, supplierId: 's1', poNumber, number: `F-${id}`, issueDate: '2027-01-01', dueDate: '2027-02-01', net: 100, vat: 0, amount: 100, parts: [{ lineId, qty: 1, pricePerUnit: 100, taxPercent: 0, net: 100, vat: 0 }], ...more });
const setup = () => {
    const db = { suppliers: [{ id: 's1' }], orders: [{ id: 'O', internalOrderNumber: 'O', status: 'WAITING_SUPPLIERS', items: [{ id: 'I', components: [part('a', 'PO-1'), part('b', 'PO-2')] }] }], supplierPayments: [{ id: 'p', supplierId: 's1', amount: 50, date: '2027-01-02', unallocatedAdvance: 50, allocations: [] }],
        supplierInvoices: [invoice('A', 'PO-1', 'O::a'), invoice('B', 'PO-2', 'O::b'), invoice('C', 'PO-1', 'O::a', { cancelled: { at: 't', user: 'u', reason: 'r' } })] }, routes = {};
    const api = registerSupplierInvoiceRoutes({ get() {}, post: (path, f) => { routes[path] = f; } }, { getDb: () => db, getDbPath: () => '', writeDb: () => true, noRoleRefusal: () => null, finRolesOf: () => ['finance'] });
    return { db, plan: (amount, invoices, more) => api.plan(db, 's1', amount, { invoices, ...more }), tie: (invoices) => { let out; const res = { status: (s) => ({ json: (b) => { out = { status: s, ...b }; } }), json: (b) => { out = { status: 200, ...b }; } }; routes['/api/v1/supplierPayments/:id/invoices']({ params: { id: 'p' }, body: { invoices }, headers: {}, roles: ['finance'] }, res); return out; } };
};

test('the plan names the PO, or the POs, of the chosen invoices', () => {
    const { plan } = setup(), named = (...a) => { const r = plan(...a); assert.equal(r.ok, true, r.error); return [r.poNumber, r.poNumbers]; };
    assert.deepEqual(named(250, [{ id: 'sinv_A' }, { id: 'sinv_B' }]), [undefined, ['PO-1', 'PO-2']]);
    assert.deepEqual(named(250, [{ id: 'sinv_B' }]), ['PO-2', undefined]);
});
test('which payment names no PO', () => {
    const none = pos.namesNoPo;
    for (const sp of [{}, { poNumber: '' }, { poNumbers: [] }, { poNumbers: null }, { poNumbers: 'PO-1' }, { invoiceLinks: [{ invoiceId: 'A', poNumber: 'PO-1' }] }]) assert.equal(none(sp), true, JSON.stringify(sp));
    for (const sp of [{ poNumber: 'PO-1' }, { orderId: 'O' }, { poNumbers: ['PO-1', 'PO-2'] }]) assert.equal(none(sp), false, JSON.stringify(sp));
});
test('a cancelled invoice: by its number, in both languages, for a new payment and for an older one', () => {
    const { plan, tie } = setup();
    for (const r of [plan(100, [{ id: 'sinv_C' }]), plan(100, [{ id: 'sinv_A' }, { id: 'sinv_C' }], { poNumber: 'PO-1' }), tie([{ id: 'sinv_C' }])]) {
        assert.equal(r.status, 409); assert.match(r.error, /^Refused: .*F-C was cancelled/); assert.match(r.errorAr, /^مرفوض: .*F-C أُلغيت/); assert.ok(!/sinv_/.test(r.error + r.errorAr));
    }
});
