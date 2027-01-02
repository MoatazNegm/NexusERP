import test from 'node:test';
import assert from 'node:assert/strict';
import { poPartsDropRefusal, poPartTermsRefusal, stockPartsStatusRefusal } from '../shared/orderPermissions.js';

// t251: an unchanged save of parts without ids that share a PO number and a description, through the order rules themselves.
const P = (m) => ({ description: 'bolt', poNumber: 'PO-E', source: 'PROCUREMENT', status: 'ORDERED', quantity: 4, unitCost: 100, supplierId: 's1', ...m });
const S = (m) => P({ allocatedFromStockOrderId: 'SO', allocatedFromStockCompId: 'a', ...m });
const order = (...lines) => ({ id: 'O', status: 'WAITING_SUPPLIERS', items: lines.map((components, i) => ({ id: 'L' + i, components })) });
const stock = { id: 'SO', isStockOrder: true, items: [{ id: 'SL', components: [P({ id: 'a' })] }] };
const refusal = (was, items) => poPartsDropRefusal(was, items, [was, stock]) || poPartTermsRefusal(was, items, [was, stock]) || stockPartsStatusRefusal(was.items, items);
const copy = (v) => structuredClone(v);
const USED = P({ source: 'CONSUMED', status: 'RECEIVED', receivedQty: 4 });

test('an unchanged save passes, whichever part comes first', () => {
    for (const other of [S(), S({ quantity: 9 }), P({ status: undefined }), P({ status: 'NEW' }), P({ status: 'CANCELLED' }), USED, P({ sendPoId: 'g', quantity: 9 })]) {
        for (const o of [order([other, P()]), order([P(), other]), order([other], [P()]), order([P()], [other])]) assert.equal(refusal(o, copy(o.items)), null);
    }
});
test('real changes of one of the two are refused in both languages', () => {
    const o = order([S(), P()]);
    for (const sent of [[S()], [S(), S()], [S(), P({ status: 'NEW' })], [S(), P({ unitCost: 1 })], [S(), P({ quantity: 3 })], []]) {
        const r = refusal(o, order(sent).items); assert.ok(r && r.error && r.errorAr, JSON.stringify(sent));
    }
});
test('a used-up part that is not stored is still refused, also as a second copy', () => {
    assert.ok(stockPartsStatusRefusal(order([P()]).items, order([P(), USED]).items));
    assert.ok(stockPartsStatusRefusal(order([USED]).items, order([USED, { ...USED }]).items));
    assert.ok(stockPartsStatusRefusal(order([{ ...USED, source: 'PROCUREMENT' }]).items, order([USED]).items));
});
