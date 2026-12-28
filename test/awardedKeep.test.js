import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyingFieldsKeepStored, newPartsServerFields, pairLinesAndParts } from '../shared/orderPermissions.js';

const order = (...components) => [{ id: 'l1', components }];
const part = (over) => ({ description: 'motor', status: 'AWARDED', unitCost: 50, taxPercent: 14, supplierId: 's1', ...over });
const A = part({ status: 'PENDING_OFFER', unitCost: 30 });
const B = part({});
const W = part({ id: 'p1' });

// Runs both exports on the same request and checks that they agree; returns the changed sent parts.
const save = (stored, ...sentParts) => {
    const storedItems = order(...stored), sent = order(...sentParts);
    const before = structuredClone(storedItems), sentBefore = structuredClone(sent);
    const { partOf } = pairLinesAndParts(storedItems, sent);
    assert.deepEqual(sent, sentBefore);
    const used = [...partOf.values()];
    assert.equal(new Set(used).size, used.length);
    const shown = sent[0].components.map(p => partOf.get(p));
    buyingFieldsKeepStored(storedItems, sent);
    assert.deepEqual(storedItems, before);
    sent[0].components.forEach((p, i) => {
        if (shown[i]) assert.equal(p.supplierId, shown[i].supplierId);
        else assert.equal(p.supplierId, undefined);
    });
    return sent[0].components;
};
const awarded = (p, unitCost = 50) => {
    assert.equal(p.status, 'AWARDED');
    assert.equal(p.unitCost, unitCost);
    assert.equal(p.taxPercent, 14);
    assert.equal(p.supplierId, 's1');
};

test('(a) an old copy of the awarded part is not paired to its pending twin', () => {
    const [p] = save([A, B], { ...B, unitCost: 30 });
    awarded(p);
});

test('(a) rule 1: status case and spaces, repeated fields and position do not matter', () => {
    const twin = { ...A, unitCost: 30, note: 'x', qty: 2 };
    for (const stored of [[twin, B], [B, twin]]) {
        const [p] = save(stored, { ...twin, status: ' awarded ' });
        awarded(p);
    }
});

test('(b) an awarded part sent without its id gets it back', () => {
    const sent = order(part({ unitCost: 30 }));
    assert.equal(buyingFieldsKeepStored(order(W), sent), 1);
    assert.equal(sent[0].components[0].id, 'p1');
    awarded(sent[0].components[0]);
});

test('(b) rule 2: id missing, null or empty, status left out, A-like parts in the line', () => {
    for (const id of [undefined, null, '']) {
        for (const status of [undefined, null, '', 'Awarded']) {
            const [a, p] = save([A, W], { ...A }, part({ id, status, unitCost: 30 }));
            assert.equal(a.status, 'PENDING_OFFER');
            assert.equal(p.id, 'p1');
            awarded(p);
        }
        const [only] = save([A, W], part({ id, status: undefined, unitCost: 30 }));
        assert.equal(only.id, 'p1');
        awarded(only);
    }
});

test('rule 2: a claimed id is not given to another part, wherever the claim stands', () => {
    const [copy, own] = save([W], part({ unitCost: 30 }), { ...W });
    assert.equal(copy.id, undefined);
    assert.equal(copy.status, 'NEW');
    awarded(own);
    const stored = [{ id: 'l1', components: [W] }, { id: 'l2', components: [] }];
    const sent = [{ id: 'l1', components: [part({})] }, { id: 'l2', components: [{ ...W }] }];
    buyingFieldsKeepStored(stored, sent);
    assert.equal(sent[0].components[0].id, undefined);
    awarded(sent[1].components[0]);
});

test('rule 3: several awarded parts keep their own figures; a spare copy is new', () => {
    const two = [W, part({ id: 'p2', unitCost: 70 })];
    const got = save(two, part({ unitCost: 70 }), part({ unitCost: 50 }));
    assert.deepEqual(got.map(p => [p.id, p.unitCost]), [['p2', 70], ['p1', 50]]);
    const [first, spare] = save([W], part({}), part({}));
    assert.equal(first.id, 'p1');
    assert.equal(spare.id, undefined);
    assert.equal(spare.status, 'NEW');
});

test('rule 4: both exports pair alike when only server counts tell parts apart', () => {
    const stored = [part({ consumedQty: 1, supplierId: 's1' }), part({ consumedQty: 2, supplierId: 's2' })];
    const got = save(stored, part({ consumedQty: 2 }), part({ consumedQty: 1 }));
    assert.equal(got.length, 2);
});

test('rule 5: another description or a free status without an id is still new', () => {
    for (const over of [{ description: 'belt' }, { status: 'NEW' }, { status: 'PENDING_OFFER' }, { description: undefined, status: undefined }]) {
        const [p] = save([W], part(over));
        assert.equal(p.id, undefined);
        assert.equal(p.supplierId, undefined);
    }
    assert.equal(save([W]).length, 0);
});

test('an awarded part sent without its id cannot write receipt or used figures', () => {
    const sent = order(part({ receivedQty: 2, consumedQty: 2, usedUp: true, receivedValueNet: 100 }));
    newPartsServerFields(order(W), sent);
    for (const f of ['receivedQty', 'consumedQty', 'usedUp', 'receivedValueNet']) assert.equal(sent[0].components[0][f], undefined);
});
