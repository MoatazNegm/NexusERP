// t260: money of a payment that left its PO and is then chosen for another invoice stays with the invoice it was chosen for. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as cover from '../shared/supplierCover.js';
import { registerSupplierInvoiceRoutes } from '../shared/supplierInvoiceRoutes.js';

const { scheduleInput, planNewPayment, planTie } = cover, shortTies = cover.shortTies || (() => []);
const c = (x) => Math.round(x * 100);
const own = (po) => Object.fromEntries(scheduleInput(po).invoices.map(i => [i.id, i.own]));

test('the route: 100 tied to A, 50 left the PO, the free 50 chosen for B', () => {
    const part = (id) => ({ id, description: id, quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 0, source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-1', supplierId: 's1' });
    const invoice = (id, lineId, dueDate) => ({ id, supplierId: 's1', poNumber: 'PO-1', number: id, issueDate: '2027-01-01', dueDate, net: 100, vat: 0, amount: 100, parts: [{ lineId, qty: 1, pricePerUnit: 100, taxPercent: 0, net: 100, vat: 0 }] });
    const run = (links, allocated, free, ask) => {
        const db = { suppliers: [{ id: 's1' }], orders: [{ id: 'O', internalOrderNumber: 'O', status: 'WAITING_SUPPLIERS', items: [{ id: 'I', components: [part('a'), part('b')] }] }], supplierInvoices: [invoice('A', 'O::a', '2027-02-01'), invoice('B', 'O::b', '2027-03-01')],
            supplierPayments: [{ id: 'p', supplierId: 's1', amount: allocated + free, date: '2027-01-02', unallocatedAdvance: free, allocations: [{ orderId: 'O', componentId: 'a', amount: allocated }], invoiceLinks: links }] }, routes = {};
        const d = { getDb: () => db, getDbPath: () => '', writeDb: () => true, noRoleRefusal: () => null, recordMove: () => {}, poComponentEntries: () => db.orders[0].items[0].components.map(comp => ({ comp })),
            allocateToEntries: (_, s, entries, amount) => ({ allocations: [{ orderId: 'O', componentId: 'b', amount }] }) };
        registerSupplierInvoiceRoutes({ get() {}, post: (path, f) => { routes[path] = f; } }, d);
        let status = 200; const res = { status: (s) => { status = s; return res; }, json: () => res };
        routes['/api/v1/supplierPayments/:id/invoices']({ params: { id: 'p' }, body: { invoices: ask }, headers: { 'x-user': 'u' }, roles: ['finance'] }, res);
        assert.equal(status, 200); return db.supplierPayments[0];
    };
    let p = run([{ invoiceId: 'A', poNumber: 'PO-1', amount: 100, at: 't', user: 'u' }], 50, 50, [{ id: 'B', amount: 50 }]);
    assert.deepEqual(p.invoiceLinks.map(l => [l.invoiceId, l.amount, l.was]), [['A', 50, 100], ['B', 50, undefined]]);
    assert.equal(p.amount, 100);
    // nothing left the PO: the older tie is not touched
    const old = { invoiceId: 'A', poNumber: 'PO-1', amount: 50, at: 't', user: 'u' };
    p = run([{ ...old }], 50, 50, [{ id: 'B', amount: 50 }]); assert.deepEqual(p.invoiceLinks[0], old);
});

test('random lives of a PO: what is chosen goes to the invoice it was chosen for, no other invoice moves, and payments whole on the PO keep their ties', () => {
    let seed = 5, cut = 0, chosen = 0; const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k;
    for (let t = 0; t < 3000; t++) {
        const po = { key: 'k', poNumber: 'PO', committed: 0, received: 0, payments: [], invoices: Array.from({ length: 1 + rnd(4) }, (_, i) => ({ id: `i${i}`, number: `${i}`, issueDate: '2027-01-01', dueDate: `2027-02-0${1 + rnd(9)}`, amount: (1 + rnd(20000)) / 100 })) };
        po.committed = (po.invoices.reduce((s, i) => s + c(i.amount), 0) + rnd(5000)) / 100; const free = new Map();
        for (let step = 0; step < 8; step++) {
            const what = rnd(4), ask = po.invoices.filter(() => rnd(2)).map(i => ({ id: i.id })), before = own(po), p = po.payments[rnd(po.payments.length || 1)];
            if (what === 0 || !p) {
                const amount = Math.min(1 + rnd(15000), c(po.committed) - c(po.received)) / 100; if (amount <= 0) continue;
                const r = planNewPayment([po], { amount, invoices: ask }), q = { id: `p${step}`, date: `2027-01-0${1 + rnd(9)}`, amount, links: r.ok ? r.links.map(l => ({ invoiceId: l.invoiceId, amount: l.amount })) : [] };
                po.payments.push(q); free.set(q.id, 0); po.received = (c(po.received) + c(amount)) / 100;
            } else if (what === 1) { // a part of the payment leaves the PO
                const out = rnd(c(p.amount) + 1); p.amount = (c(p.amount) - out) / 100; po.received = (c(po.received) - out) / 100; free.set(p.id, free.get(p.id) + out);
            } else {
                const r = planTie([po], { id: p.id, free: free.get(p.id) / 100 }, { invoices: ask }); if (!r.ok) continue;
                const links = structuredClone(p.links), whole = p.links.filter(l => !l.freedAt).reduce((s, l) => s + c(l.amount), 0) <= c(p.amount), short = shortTies(po, p.id);
                if (whole) assert.deepEqual([short, p.links], [[], links]); if (short.length) cut++; chosen++;
                short.forEach(({ link, holds }) => Object.assign(link, holds > 0 ? { amount: holds } : { freedAt: 'x' })); assert.deepEqual(own(po), before, 'cutting moves no figure');
                r.links.forEach(l => { p.links.push({ invoiceId: l.invoiceId, amount: l.amount }); p.amount = (c(p.amount) + c(l.fromFree)) / 100; po.received = (c(po.received) + c(l.fromFree)) / 100; free.set(p.id, free.get(p.id) - c(l.fromFree)); });
                const now = own(po); po.invoices.forEach(i => assert.equal(c(now[i.id]), c(before[i.id]) + c(r.links.find(l => l.invoiceId === i.id)?.amount || 0)));
            }
        }
    }
    assert.ok(cut > 200 && chosen > 1000, `${cut} of ${chosen}`);
});
