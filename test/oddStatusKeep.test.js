// t190: a stored status in another letter case ("new") is owed by the payables, so the guards must keep that debt. node --test test/oddStatusKeep.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { owedPartsRefusal } from '../shared/owedKeep.js';
import { keptDeliveredPart } from '../shared/cancelKeep.js';
import { computePayables } from '../shared/arap.js';

const WORDS = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const ODD = ['new', 'New', 'pending_offer', 'Cancelled', 'rfp_sent', 'awarded'];
const part = (status, extra = {}) => ({ id: 'c1', description: 'p', source: 'PROCUREMENT', quantity: 2, unitCost: 50, taxPercent: 14, supplierId: 's1', ...(status === undefined ? {} : { status }), ...extra });
const order = (...parts) => ({ id: 'A', status: 'WAITING_SUPPLIERS', items: [{ id: 'L1', components: parts }] });
const refused = (stored, sent) => { const o = order(...stored); return owedPartsRefusal(o, order(...sent).items, [o]) !== null; };
const owes = (o) => JSON.stringify(computePayables({ orders: [o], suppliers: [{ id: 's1', name: 'S' }] })).includes('114');

test('the guard protects exactly what the payables owe', () => {
    for (const s of [...WORDS, ...ODD, undefined, '', 'ORDERED', ' NEW ']) {
        assert.equal(refused([part(s)], []), owes(order(part(s))), `${s} left out`);
        assert.equal(refused([part(s)], [part('NEW')]), owes(order(part(s))), `${s} -> NEW`);
        assert.equal(refused([part(s)], [part(s)]), false, `${s} unchanged`);
    }
});
test('a stored odd spelling is kept only by its own text or by a bought status', () => {
    for (const s of ODD) {
        for (const t of [...WORDS, undefined, '', null]) assert.ok(refused([part(s)], [part(t)]), `${s} -> ${t}`);
        assert.ok(!refused([part(s)], [part('ORDERED')]), `${s} -> ORDERED`);
    }
    assert.ok(refused([part('new')], [part('New')]));
});
test('a sent odd spelling never stands for another part', () => {
    assert.ok(refused([part('ORDERED')], [part('new')]));
    for (const x of [{}, { id: undefined }]) {
        assert.ok(refused([part('new', x), part('ORDERED', x)], [part('new', x), part('new', x)]));
        assert.ok(!refused([part('new', x), part('ORDERED', x)], [part('ORDERED', x), part('new', x)]));
    }
});
test('a cancelled order: a kept odd spelling stays owed, its price cannot go down', () => {
    const kept = (s) => part(s, { poNumber: 'P1', keptOnOrderCancel: true });
    for (const s of [...ODD, ...WORDS, undefined, 'ORDERED']) {
        const o = { ...order(kept(s)), status: 'REJECTED' };
        assert.equal(keptDeliveredPart(kept(s)), !WORDS.includes(s), String(s));
        assert.equal(owes(o), !WORDS.includes(s), `payables ${s}`);
        assert.equal(owedPartsRefusal(o, order({ ...kept(s), unitCost: 10 }).items, [o]) !== null, !WORDS.includes(s), `cheaper ${s}`);
        assert.equal(owedPartsRefusal(o, order(kept(s)).items, [o]), null, `unchanged ${s}`);
    }
});
