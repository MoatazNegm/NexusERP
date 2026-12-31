// t210 g1-g1: the way out in the unnamed-money refusal text (shared/unnamedMoney.js).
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
const pay = [{ id: 'p', supplierId: 's1', allocations: [{ componentId: 'c1', orderId: 'O1', amount: 114 }] }];
const run = (holder, target, kind = 'MANUFACTURING') => {
    const order = { id: 'O1', internalOrderNumber: 'INT-1', items: [holder, target].map((p) => ({ productionType: kind, components: [p] })) };
    return unnamedMoneyRefusal(order, [target], 'Cancel PO', makeFacts(pay));
};

test('both parts are named with their PO, in both languages', () => {
    const r = run(part('PO-1', { shownPaid: 114 }), part('PO-2'));
    assert.ok(r.error.includes('use revert-po on Widget (PO PO-2)') && r.error.includes('use revert-po on Widget (PO PO-1)'), r.error);
    assert.ok(r.errorAr.includes('استخدم revert-po على القطعة Widget (أمر الشراء PO-2)') && r.errorAr.includes('استخدم revert-po على القطعة Widget (أمر الشراء PO-1)'), r.errorAr);
});
test('a delivered service cannot be reverted: only the delivery is left for a part without a PO number', () => {
    const m = { status: 'RUNNING_CONTRACT' };
    const r = run(part('PO-1', { ...m, shownPaid: 114, receivedQty: 1 }), part('', m), 'OUTSOURCING');
    assert.ok(!r.error.includes('use revert-po on') && r.error.includes('revert-po cannot be used on Widget (PO PO-1)') && r.error.includes('receive-component'), r.error);
    assert.ok(!r.errorAr.includes('استخدم revert-po') && r.errorAr.includes('receive-component'), r.errorAr);
});

test('no holder: none offered, only the delivery is left', () => {
    const r = run(part('PO-1'), part('PO-2'));
    assert.ok(r.error.includes('shown on none of the other parts') && !r.error.includes('use revert-po on Widget (PO PO-1)'), r.error);
    assert.ok(r.error.includes('receive-component') && r.errorAr.includes('receive-component'), r.errorAr);
});
test('delivered units keep their money on the holder', () => {
    const r = run(part('PO-1', { shownPaid: 114, receivedQty: 1 }), part('PO-2'));
    assert.ok(r.error.includes('money for units already delivered on Widget (PO PO-1) stays on it'), r.error);
    assert.ok(r.errorAr.includes('يبقى مبلغ الوحدات المسلّمة على القطعة Widget (أمر الشراء PO-1)'), r.errorAr);
    assert.ok(!r.error.includes('receive-component'), r.error);
});
test('a trading part bought for stock can be reverted after units left the hub (t189); one bought for the line cannot', () => {
    const offered = (mark) => {
        const holder = part('PO-1', { shownPaid: 114, receivedQty: 1, viaWarehouse: true, status: 'RECEIVED', ...mark });
        const target = part('PO-2');
        const items = [holder, target].map((p) => ({ productionType: 'TRADING', hubReceivedQty: 1, dispatchedQty: 1, components: [p] }));
        const r = unnamedMoneyRefusal({ id: 'O1', items }, [target], 'Cancel PO', makeFacts(pay));
        return r.error.includes('use revert-po on Widget (PO PO-1)');
    };
    assert.equal(offered({ status: 'STOCKED' }), true);
    assert.equal(offered({ forStock: true }), true);
    assert.equal(offered({}), false);
});
