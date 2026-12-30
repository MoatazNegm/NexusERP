// t210 g1: money that names a part id but no PO (shared/unnamedMoney.js); the server: sheet FB12300
import test from 'node:test';
import assert from 'node:assert/strict';
import { unnamedMoneyRefusal } from '../shared/unnamedMoney.js';

// what server.js hands over, in small
const OPEN = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const partsOf = (order) => (order.items || []).flatMap((line) => (line && line.components) || []).filter((p) => p && typeof p === 'object');

const makeFacts = (payments) => ({
    payments,
    // the parts of the order that hold a supplier PO now (the same objects as in the order)
    poParts: (order) => partsOf(order).filter((p) => p.source === 'PROCUREMENT' && !OPEN.includes(p.status)),
    // the money the amounts report shows on this part (here simply stored on the part)
    paidOn: (part) => Number(part.shownPaid) || 0,
    // the units the supplier delivered on this part
    deliveredOn: (part) => Number(part.receivedQty) || 0,
});

const part = (poNumber, more) => ({ id: 'c1', description: 'Widget', source: 'PROCUREMENT', status: 'ORDERED', supplierId: 's1', poNumber, ...more });
const order = (...parts) => ({ id: 'O1', internalOrderNumber: 'INT-1', items: [null, ...parts.map((p) => ({ components: [p, null] }))] });
const pay = (more, pm) => [null, { id: 'p', supplierId: 's1', ...pm, allocations: [null, { componentId: 'c1', amount: 50, ...more }] }];
const run = (o, t, payments) => unnamedMoneyRefusal(o, t, 'Cancel PO', makeFacts(payments));

test('refuses once, names both parts, English and Arabic', () => {
    const a = part('PO-1', { shownPaid: 50 }), b = part('PO-2');
    const r = run(order(a, b), [b], pay());
    for (const t of [r.error, r.errorAr]) for (const w of ['Cancel PO', 'INT-1', '50.00', 'c1', 'PO-1', 'PO-2', 'Widget', 'revert-po']) assert.ok(t.includes(w), w);
    assert.equal(run(order(a, b), [a], pay()), null);
});
test('same PO, other supplier, other id, other order, named PO: no refusal', () => {
    const a = part('PO-1', { shownPaid: 50 });
    const a2 = part('PO-1');
    assert.equal(run(order(a, a2), [a2], pay()), null);
    const b = part('PO-2', { supplierId: 's2' }), c = part('PO-2', { id: 'c2' });
    assert.equal(run(order(a, b, c), [b, c], pay()), null);
    const d = part('PO-2');
    assert.equal(run(order(a, d), [d], pay({ orderId: 'O2' })), null);
    assert.equal(run(order(a, d), [d], pay({ poNumber: 'PO-1' })), null);
    assert.equal(run(order(a, d), [d], pay({}, { supplierId: 's2' })), null);
    assert.equal(run(order(a, d), [d], pay({ amount: 0.01 })), null);
});
test('blank PO numbers are their own; ids are trimmed and case sensitive; names match trimmed, any case', () => {
    const a = part('', { shownPaid: 50 }), b = part('  ');
    assert.ok(run(order(a, b), [b], pay()));
    const c = part('PO-2', { id: ' c1 ' });
    assert.ok(run(order(a, c), [c], pay({ componentId: 'c1 ', orderId: ' O1', amount: '50' })));
    const d = part('PO-2', { id: 'C1' });
    assert.equal(run(order(a, d), [d], pay()), null);
    const n = { supplierId: undefined };
    const e = part('PO-1', { ...n, supplierName: ' ACME ', shownPaid: 50 }), f = part('PO-2', { ...n, supplierName: 'acme' });
    assert.ok(run(order(e, f), [f], pay({}, { supplierId: undefined, supplierName: 'Acme ' })));
    const g = part('PO-2', { ...n, supplierName: ' ' }), h = part('PO-1', { ...n, supplierName: '' });
    assert.equal(run(order(h, g), [g], pay({}, { supplierId: undefined, supplierName: '' })), null);
});
test('null entries, missing lists and bad amounts do not throw; inputs unchanged', () => {
    const a = part('PO-1', { shownPaid: 50 }), b = part('PO-2');
    const o = order(a, b);
    assert.equal(unnamedMoneyRefusal(o, undefined, 'x', makeFacts([])), null);
    assert.equal(unnamedMoneyRefusal(o, [null, b], 'x', { ...makeFacts(undefined) }), null);
    assert.equal(run(o, [b], [{ supplierId: 's1' }, { supplierId: 's1', allocations: [{ componentId: 'c1', amount: 'abc' }] }]), null);
    const payments = pay(), before = JSON.stringify([o, payments]);
    assert.ok(run(o, [null, b], payments));
    assert.equal(JSON.stringify([o, payments]), before);
});
