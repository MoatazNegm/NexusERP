// t193: a reference counts only when it names a stored contract or blanket order. The server and the screens: scripts/fb12500
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namesContract, marginBlanket, reopenIsBlanket } from '../shared/contractLink.js';

const root = { id: 'a', internalOrderNumber: 'N1', customerReferenceNumber: 'CR1', customerName: 'C', blanketOrder: true, status: 'LOGGED' };
const mkStore = (extra = {}) => ({
    orders: [root], contracts: [{ id: ' K1 ', customerName: 'C' }], customers: [], settings: [{ minimumMarginPct: 15 }], ...extra
});
// cost 100, revenue 105: markup 5% < 15
const mkOrder = (extra = {}) => ({
    id: 'o1', internalOrderNumber: 'N9', customerName: 'C', customerReferenceNumber: 'X', status: 'WAITING_SUPPLIERS',
    items: [{ quantity: 1, pricePerUnit: 105, productionType: 'X', components: [{ quantity: 1, unitCost: 100, source: 'PROCUREMENT', status: 'ORDERED' }] }],
    ...extra
});

test('namesContract: stored contract id (trimmed) in either field', () => {
    const s = mkStore();
    assert.equal(namesContract({ contractId: 'K1' }, s), true);
    assert.equal(namesContract({ contractId: '  K1  ' }, s), true);
    assert.equal(namesContract({ blanketContractId: 'K1' }, s), true);
    assert.equal(namesContract({ contractId: 'K2' }, s), false);
    assert.equal(namesContract({}, s), false);
    assert.equal(namesContract({ contractId: '   ' }, s), false);
});

test('namesContract: blanket lookup by id, number, customer reference, in both fields', () => {
    const s = mkStore();
    for (const ref of ['a', 'N1', 'CR1', ' N1 ']) {
        assert.equal(namesContract(mkOrder({ blanketContractId: ref }), s), true, ref);
        assert.equal(namesContract(mkOrder({ contractId: ref }), s), true, ref);
    }
    assert.equal(namesContract(mkOrder({ contractId: 'nothing' }), s), false);
    assert.equal(namesContract(mkOrder({ blanketContractId: 'nothing' }), s), false);
});

test('namesContract: other customer, rejected blanket, non-blanket, self do not count', () => {
    assert.equal(namesContract(mkOrder({ customerName: 'D', contractId: 'N1' }), mkStore()), false);
    assert.equal(namesContract(mkOrder({ contractId: 'N1' }), mkStore({ orders: [{ ...root, status: 'REJECTED' }] })), false);
    assert.equal(namesContract(mkOrder({ contractId: 'N1' }), mkStore({ orders: [{ ...root, blanketOrder: false }] })), false);
    assert.equal(namesContract(mkOrder({ id: 'a', contractId: 'N1' }), mkStore()), false);
    assert.equal(namesContract(mkOrder({ contractId: 'N1' }), mkStore({ orders: [{ ...root, blanketContractId: 'Z' }] })), false);
});

test('namesContract: malformed store never throws and names nothing', () => {
    const o = mkOrder({ contractId: 'K1', blanketContractId: 'N1' });
    for (const s of [undefined, null, {}, { contracts: 'x', orders: 5 }, { contracts: [null, 3, 'K1', {}], orders: [null, undefined, 7] }, { contracts: { id: 'K1' }, orders: {} }]) {
        assert.equal(namesContract(o, s), false);
    }
    assert.equal(namesContract(null, mkStore()), false);
    assert.equal(namesContract(undefined, mkStore()), false);
    assert.equal(namesContract(o, { contracts: [null, { id: 'K1' }] }), true);
    assert.equal(namesContract(o, { orders: [null, root] }), true);
    assert.equal(typeof namesContract(o, mkStore()), 'boolean');
});

test('marginBlanket: the screens, free text is none, a real reference or the flag counts', () => {
    const s = mkStore();
    for (const f of [{}, { contractId: 'free text' }, { blanketContractId: 'free text' }]) assert.equal(marginBlanket(mkOrder(f), s), false);
    for (const f of [{ contractId: 'K1' }, { blanketContractId: 'N1' }, { blanketOrder: true }]) assert.equal(marginBlanket(mkOrder(f), s), true);
});

test('marginBlanket: while the contracts are not loaded any reference counts', () => {
    for (const contracts of [null, undefined]) {
        const s = { contracts, orders: [root] };
        assert.equal(marginBlanket(mkOrder({ contractId: 'K1' }), s), true);
        assert.equal(marginBlanket(mkOrder({ blanketContractId: 'free text' }), s), true);
        assert.equal(marginBlanket(mkOrder(), s), false);
        assert.equal(reopenIsBlanket(mkOrder({ blanketContractId: 'K1' }), s), false);
    }
});

test('reopenIsBlanket: the stored flag decides, else only contractId, never a call-off link', () => {
    const s = mkStore();
    assert.equal(reopenIsBlanket(mkOrder({ contractId: 'K1' }), s), true);
    assert.equal(reopenIsBlanket(mkOrder({ contractId: 'free text' }), s), false);
    assert.equal(reopenIsBlanket(mkOrder({ blanketContractId: 'N1' }), s), false);
    assert.equal(reopenIsBlanket(mkOrder({ blanketOrder: false, contractId: 'K1' }), s), false);
    assert.equal(reopenIsBlanket(mkOrder({ blanketOrder: true }), s), true);
});
