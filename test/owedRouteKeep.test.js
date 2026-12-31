import test from 'node:test';
import assert from 'node:assert/strict';
import { owedRouteRefusal, keepsOwedParts } from '../shared/owedRouteKeep.js';
import { heldByPo } from '../shared/owedRouteBase.js';
import { markServiceCost } from '../shared/serviceCost.js';
import { isUnprotectedOwed } from '../shared/unprotectedOwed.js';
import { rollbackToLoggedPoRefusal } from '../shared/orderPermissions.js';

const part = (more = {}) => ({ id: 'p1', description: 'thing', source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Alpha', unitCost: 50, quantity: 2, taxPercent: 14, ...more });
const order = (productionType, components, more = {}) => ({ id: 'o1', status: 'WAITING_SUPPLIERS', items: [{ id: 'l1', productionType, quantity: 2, components }], ...more });
const to = (type) => ({ itemId: 'l1', type });
const keeps = (o, type) => keepsOwedParts(o, o.items[0], String(type).trim().toUpperCase(), [o]);
const refusal = (o, type) => owedRouteRefusal(o, 'set-production-type', to(type), [o]);
const accepted = (o, type = 'OUTSOURCING') => { assert.equal(refusal(o, type), null); assert.equal(keeps(o, type), true); };
const refused = (o, type, names = '"thing"') => {
    const r = refusal(o, type);
    assert.match(r.error, /^Refused: cannot change the production type \(set-production-type\): money is owed to the supplier on /);
    assert.ok(r.error.includes(names) && r.errorAr.includes(names));
    assert.equal(keeps(o, type), false);
};

test('TRADING to OUTSOURCING keeps an owed part with no status, in every form of "no type", "no status" and the wanted type', () => {
    for (const type of ['TRADING', undefined, null, '']) for (const status of [undefined, null, '']) accepted(order(type, [part({ status })]));
    accepted(order('TRADING', [part()]), ' outsourcing ');
    accepted(order('TRADING', [part({ poNumber: 'PO-1' })]));
    accepted(order('TRADING', [null, part(), part({ id: 'p2', status: 'NEW' })]));
});

test('an owed part with a status refuses, also beside one with no status', () => {
    for (const status of ['ORDERED', 'RECEIVED', 'other', ' ']) {
        refused(order('TRADING', [part({ status })]), 'OUTSOURCING');
        refused(order('TRADING', [part(), part({ id: 'p2', description: 'two', status })]), 'OUTSOURCING', '"thing", "two"');
    }
});

test('a PO on any part of the line, issued or consumed, refuses also when nothing is owed on that part', () => {
    for (const status of ['ORDERED', 'MANUFACTURED']) {
        const o = order('TRADING', [part(), part({ id: 'p2', status, poNumber: 'PO-7', unitCost: 0 })]);
        assert.deepEqual(heldByPo(o, o.items[0], [o]).map(p => p.id), ['p2'], status);
        refused(o, 'OUTSOURCING');
    }
});

test('the other type changes with money owed stay refused', () => {
    refused(order('TRADING', [part()]), 'MANUFACTURING');
    refused(order('TRADING', [part()]), 'TRADING');
    refused(order('MANUFACTURING', [part()]), 'TRADING');
    refused(order('OUTSOURCING', [part()]), 'TRADING');
});

test('nothing owed, a blanket order and another old type: no refusal, and not a kept TRADING line', () => {
    const none = (o) => { assert.equal(refusal(o, 'OUTSOURCING'), null); assert.equal(keeps(o, 'OUTSOURCING'), false); };
    none(order('TRADING', []));
    none(order('TRADING', [part({ status: 'NEW' })]));
    none(order('TRADING', [part({ unitCost: 0 })]));
    none(order('TRADING', [part({ source: 'STOCK' })]));
    none(order('MANUFACTURING', [part()]));
    none(order('TRADING', [part()], { blanketOrder: true }));
    assert.equal(keepsOwedParts(null, null, 'OUTSOURCING'), false);
});

test('asking for offers and choosing an offer still refuse such a part', () => {
    const o = order('TRADING', [part()]);
    assert.match(owedRouteRefusal(o, 'send-rfp-batch', { components: ['p1'] }, [o]).error, /\(send-rfp-batch\)/);
    assert.match(owedRouteRefusal(o, 'award-tender-batch', { components: [{ id: 'p1' }] }, [o]).error, /\(award-tender-batch\)/);
});

test('RUNNING_OUTSOURCING_CONTRACT with an amount owed holds the order, however it is written; with nothing owed it does not', () => {
    for (const status of ['RUNNING_OUTSOURCING_CONTRACT', ' running outsourcing-contract ']) for (const more of [{}, { receivedQty: 1 }, { poNumber: 'PO-1' }]) {
        const o = order('OUTSOURCING', [part({ status, ...more })]);
        assert.equal(isUnprotectedOwed(o, o.items[0].components[0], [o]), true);
        assert.match(rollbackToLoggedPoRefusal(o, [o]).error, /A rollback to Logged would drop it/);
    }
    for (const more of [{ unitCost: 0 }, { supplierId: undefined, supplierName: undefined }]) {
        const o = order('OUTSOURCING', [part({ status: 'RUNNING_OUTSOURCING_CONTRACT', ...more })]);
        assert.equal(rollbackToLoggedPoRefusal(o, [o]), null);
    }
});

test('a share of a stock record that names no supplier: kept when its stock part names none either, else it goes back to that record', () => {
    const stock = (more) => ({ id: 'stk', status: 'IN_HOUSE', items: [{ id: 'sl', components: [{ id: 'sp', source: 'PROCUREMENT', status: 'ORDERED', quantity: 2, unitCost: 50, ...more }, { id: 'other', supplierId: 's9' }] }] });
    const share = (more) => order('TRADING', [part({ supplierId: undefined, supplierName: undefined, allocatedFromStockOrderId: 'stk', allocatedFromStockCompId: 'sp', ...more })]);
    const ask = (o, s) => [keepsOwedParts(o, o.items[0], 'OUTSOURCING', [o, s]), markServiceCost(o, o.items[0], { ...structuredClone(o.items[0]), productionType: 'OUTSOURCING' }, [o, s]).length];
    assert.deepEqual(ask(share(), stock({})), [true, 1]);
    for (const named of [{ supplierId: 's1' }, { supplierName: 'Alpha' }, { poNumber: 'PO-S' }]) assert.deepEqual(ask(share(), stock(named)), [false, 0]);
    assert.deepEqual(ask(share({ allocatedFromStockCompId: undefined }), stock({})), [false, 0], 'no stock part named: any purchase on that record counts');
    assert.equal(ask(share({ supplierId: 's1' }), stock({}))[0], false, 'a share with a supplier, as before');
});
