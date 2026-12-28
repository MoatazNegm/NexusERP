import test from 'node:test';
import assert from 'node:assert/strict';
import { buyingFieldsKeepStored, pairLinesAndParts } from '../shared/orderPermissions.js';

const base = { supplierId: 's1', taxPercent: 14 };
const forms = { missing: {}, empty: { description: '' }, null: { description: null } };

for (const [storedName, storedDesc] of Object.entries(forms)) {
    for (const [sentName, sentDesc] of Object.entries(forms)) {
        test(`rule 1: stored description ${storedName}, sent ${sentName}`, () => {
            const stored = [{ id: 'l1', components: [
                { ...base, ...storedDesc, status: 'PENDING_OFFER', unitCost: 30 },
                { ...base, ...storedDesc, status: 'AWARDED', unitCost: 50 },
            ] }];
            const sent = [{ id: 'l1', components: [{ ...base, ...sentDesc, status: 'AWARDED', unitCost: 30 }] }];
            const [part] = sent[0].components;
            assert.equal(pairLinesAndParts(stored, sent).partOf.get(part), stored[0].components[1]);
            buyingFieldsKeepStored(stored, sent);
            assert.equal(part.status, 'AWARDED');
            assert.equal(part.unitCost, 50);
            assert.equal(part.taxPercent, 14);
            assert.equal(part.supplierId, 's1');
        });

        for (const status of ['AWARDED', undefined]) {
            test(`rule 2: stored id, description ${storedName}, sent ${sentName}, status ${status ?? 'left out'}`, () => {
                const stored = [{ id: 'l1', components: [{ ...base, ...storedDesc, id: 'p1', status: 'AWARDED', unitCost: 50 }] }];
                const sent = [{ id: 'l1', components: [{ ...sentDesc, ...(status && { status }), unitCost: 30 }] }];
                buyingFieldsKeepStored(stored, sent);
                const [part] = sent[0].components;
                assert.equal(part.id, 'p1');
                assert.equal(part.status, 'AWARDED');
                assert.equal(part.unitCost, 50);
                assert.equal(part.taxPercent, 14);
                assert.equal(part.supplierId, 's1');
            });
        }
    }
}

test('no description is still another description than a named one', () => {
    const stored = [{ id: 'l1', components: [{ ...base, id: 'p1', status: 'AWARDED', unitCost: 50 }] }];
    const sent = [{ id: 'l1', components: [{ description: 'pump', status: 'AWARDED', unitCost: 30 }] }];
    buyingFieldsKeepStored(stored, sent);
    assert.equal(sent[0].components[0].id, undefined);
    assert.equal(sent[0].components[0].unitCost, 30);
});
