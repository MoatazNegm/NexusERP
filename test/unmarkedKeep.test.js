// t199: a bought part stored without a status, or with an odd spelling of a not-yet-bought word, keeps what it owes. node --test test/unmarkedKeep.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { owedPartsRefusal } from '../shared/owedKeep.js';
import { unmarkedNotKept } from '../shared/unmarkedParts.js';
import { harmfulFirstParts } from '../shared/unmarkedMirror.js';
import { leftWithout } from '../shared/coverRule.js';

const ODD = [undefined, null, '', ' ', 'new', ' New ', 'pending offer', 'rfp sent', 'Awarded', 'cancelled'];
const FREE = ['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];
const part = (x = {}) => ({ id: 'p1', description: 'A', source: 'PROCUREMENT', quantity: 2, unitCost: 50, taxPercent: 14, supplierId: 's1', ...x });
const order = (parts, x = {}, line = {}) => ({ id: 'o1', internalOrderNumber: 'N-1', status: 'WAITING_SUPPLIERS', items: [{ id: 'L1', productionType: 'TRADING', quantity: 2, components: parts, ...line }], ...x });
const refusal = (o, parts) => owedPartsRefusal(o, order(parts).items, [o]);
const LOW = [{ unitCost: 0 }, { unitCost: 49 }, { quantity: 1 }, { taxPercent: 0 }];

test('unit cost, quantity and tax of an unmarked part are not lowered, whatever status is sent', () => {
    for (const status of ODD) for (const low of LOW) for (const sent of [status, 'ORDERED']) {
        const r = refusal(order([part({ status })]), [part({ status: sent, ...low })]);
        assert.ok(r, JSON.stringify([status, low, sent]));
        assert.match(r.error, /N-1.*\(A\)/); assert.doesNotMatch(r.error + r.errorAr, /undefined|null/);
    }
});
test('unchanged, higher, not yet bought, and records that are not judged stay as they were', () => {
    for (const status of ODD) {
        for (const x of [{}, { unitCost: 60 }, { quantity: 3 }, { taxPercent: 15 }]) assert.equal(refusal(order([part({ status })]), [part({ status, ...x })]), null, JSON.stringify([status, x]));
        for (const x of [{ status: 'REJECTED' }, { rolledBackToLogged: true }, { blanketOrder: true }, { customerReferenceNumber: 'rej_2026-01-01_STOCK-1' }, { customerName: 'Internal Stock' }]) {
            assert.deepEqual(unmarkedNotKept(order([part({ status })], x), order([part({ status, unitCost: 0 })]).items, []), [], JSON.stringify([status, x]));
        }
    }
    for (const status of FREE) for (const low of LOW) assert.equal(refusal(order([part({ status })]), [part({ status, ...low })]), null);
});
test('two parts without ids: the other order is accepted, a lower figure is not', () => {
    const a = part({ id: undefined }), b = part({ id: undefined, unitCost: 20 }), o = order([a, b]);
    assert.equal(refusal(o, [{ ...b }, { ...a }]), null);
    assert.ok(refusal(o, [{ ...b }, { ...a, unitCost: 40 }]));
    const row = (x) => ({ supplier: 's', status: '', name: 'A', quantity: 1, unitCost: 1, taxPercent: 14, judged: true, ...x });
    assert.equal(leftWithout([row(), row({ unitCost: 5 })], [row({ unitCost: 5 }), row()]).length, 0);
    assert.equal(leftWithout([row(), row({ unitCost: 5 })], [row({ unitCost: 4 }), row()]).length, 1);
});
test('a trade line does not lower its first unmarked part, and nothing handed in is changed', () => {
    const units = (l) => l.quantity, ask = (o, items, after = () => false) => harmfulFirstParts(o, items, [o], after, units);
    for (const status of ODD) {
        const o = order([part({ status })]), sent = order([part({ status })], {}, { quantity: 1 }).items, copy = structuredClone(sent);
        assert.deepEqual(ask(o, sent), [{ index: 0, part: sent[0].components[0], from: 2, to: 1 }]);
        assert.deepEqual(sent, copy);
        assert.deepEqual(ask(o, sent, () => true), []);
        assert.deepEqual(ask(o, order([part({ status })], {}, { quantity: 3 }).items), []);
        assert.deepEqual(ask(o, order([part({ status })], {}, { quantity: 1, productionType: 'MANUFACTURING' }).items), []);
    }
    for (const status of FREE) assert.deepEqual(ask(order([part({ status })]), order([part({ status })], {}, { quantity: 1 }).items), []);
    assert.deepEqual(ask(null, []), []); assert.deepEqual(ask(order([part()]), undefined), []);
});
