// t184: removedPartRefusal (shared/deadStock.js) refuses the removal of a taken part only when its money would be lost.
import test from 'node:test'; import assert from 'node:assert/strict';
import { removedPartRefusal } from '../shared/deadStock.js';
const part = (m) => ({ id: 'e1', description: 'Widget', quantity: 4, unitCost: 100, source: 'PROCUREMENT', status: 'RECEIVED', poNumber: 'PO-1', allocatedFromStockOrderId: 'S1', allocatedFromStockCompId: 'sp', ...m });
const order = (...parts) => ({ id: 'T1', internalOrderNumber: 'INT-1', status: 'WAITING_SUPPLIERS', items: [{ id: 'l1', components: parts }] });
const ask = (o, next, source = 'kept', carried = false) => removedPartRefusal(o, next, () => source, () => carried);

test('money lost: refused in both languages, the whole-record cancel is named', () => {
    const r = ask(order(part()), []);
    assert.match(r.error, /Record INT-1, part "Widget".*Cancel this whole record.*Nothing was changed/);
    assert.match(r.errorAr, /INT-1.*Widget/);
});
test('money carried elsewhere, or a live source: allowed', () => {
    assert.equal(ask(order(part()), [], 'kept', true), null);
    assert.equal(ask(order(part()), [], 'live'), null);
});
test('the part stays on another line: allowed', () => assert.equal(ask(order(part()), [{ id: 'l2', components: [part()] }]), null));
test('a cancelled order, a part with nothing owed: allowed', () => {
    assert.equal(ask({ ...order(part()), status: 'REJECTED' }, []), null);
    assert.equal(ask(order(part({ status: 'AWARDED' })), []), null);
});
test('no id: one sent part does not stand for two stored ones', () => {
    const p = part({ id: undefined });
    assert.ok(ask(order(p, { ...p }), [{ id: 'l1', components: [{ ...p }] }]));
    assert.equal(ask(order(p, { ...p }), [{ id: 'l1', components: [{ ...p }, { ...p }] }]), null);
});
test('an id used twice: the message names the rollback', () => assert.match(ask(order(part(), { id: 'e1', source: 'STOCK' }), []).error, /same id.*roll the record back to Logged/));
