import test from 'node:test';
import assert from 'node:assert/strict';
import { markOffRefusal } from '../shared/markOffKeep.js';
import { NOT_OWED_STATUSES } from '../shared/markOffKeepBase.js';

const part = (extra) => ({ id: 'c1', description: 'Part one', quantity: 1, unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', noRfpNeeded: true, ...extra });
const bare = (extra) => part({ noRfpNeeded: undefined, ...extra }); // a part with no mark, open unless changed
const items = (...parts) => [{ id: 'i1', components: parts }];
const record = (...parts) => ({ id: 'o1', internalOrderNumber: 'ORD-1', status: 'WAITING_SUPPLIERS', items: items(...parts) });
const order = record(part());
const SUPPLIER = { supplierId: 's1', supplierName: 'Supplier one' };
const RUNNING = 'RUNNING_OUTSOURCING_CONTRACT';

const refused = (stored, next, msg) => {
    const r = markOffRefusal(stored, next);
    assert.ok(r, `should be refused: ${msg ?? ''}`);
    assert.deepEqual(Object.keys(r), ['error', 'errorAr']);
    assert.match(r.error, /no supplier purchase order.*cannot be removed.*Nothing was changed\.$/);
    assert.match(r.errorAr, /لا يمكن إزالة.*لم يتم تغيير أي شيء\.$/);
    return r;
};
const allowed = (stored, next, msg) => assert.equal(markOffRefusal(stored, next), null, `should be allowed: ${msg ?? ''}`);

test('the same parts sent back pass', () => allowed(order, items(part())));

test('turning the mark off is refused: false, left out, or not exactly true', () => {
    const { noRfpNeeded, ...without } = part();
    refused(order, items(without));
    for (const v of [false, undefined, null, 'true', 1]) refused(order, items(part({ noRfpNeeded: v })), String(v));
});

test('clearing each of the four marks is refused', () => {
    refused(record(bare({ isOutsourcingRequest: true })), items(bare({ isOutsourcingRequest: false })));
    for (const v of ['', '  ', null, undefined, {}]) refused(record(bare({ contractNumber: 'K-1' })), items(bare({ contractNumber: v })), String(v));
    refused(record(bare({ contractNumber: 77 })), items(bare()));
    refused(record(bare({ status: RUNNING })), items(bare()));
});

test('a mark cleared together with other changes is refused', () => {
    refused(order, items(part({ noRfpNeeded: false, ...SUPPLIER, unitCost: 5, description: 'Renamed' })));
    refused(record(part({ status: 'NEW' })), items(part({ noRfpNeeded: false })), 'not-owed status becomes owed');
    refused(record(part({ poNumber: 'PO-1' })), items(part({ noRfpNeeded: false, poNumber: ' ' })), 'PO number cleared too');
});

test('one mark of two gone: refused only when the part becomes open', () => {
    const two = record(part({ contractNumber: 'K-1' }));
    allowed(two, items(part({ noRfpNeeded: false, contractNumber: 'K-1' })), 'the contract still covers it');
    refused(two, items(part({ noRfpNeeded: false, contractNumber: 'K-1', ...SUPPLIER })), 'a supplier makes it open');
    refused(two, items(part({ noRfpNeeded: false, contractNumber: '' })));
});

test('all marks kept is allowed, also with a supplier or another contract number', () => {
    allowed(order, items(part(SUPPLIER)));
    allowed(record(bare({ contractNumber: 'K-1' })), items(bare({ contractNumber: 'K-2', ...SUPPLIER })));
});

test('mark off but not open afterwards is allowed', () => {
    for (const status of [...NOT_OWED_STATUSES, undefined]) allowed(order, items(part({ noRfpNeeded: false, status })), status);
    for (const poNumber of ['PO-9', 12]) allowed(order, items(part({ noRfpNeeded: false, poNumber })));
    for (const source of ['STOCK', 'CONSUMED', undefined]) allowed(order, items(part({ noRfpNeeded: false, source })), source);
    allowed(order, items(part({ noRfpNeeded: false, source: 'STOCK', allocatedFromStockOrderId: 'o9' })), 'taken from received stock');
});

test('every other status is owed, so the removal is refused', () => {
    for (const status of ['ORDERED', 'RECEIVED', 'RESERVED', 'STOCKED', 'DELIVERED']) refused(order, items(part({ noRfpNeeded: false, status })), status);
});

test('a part allocated from stock still in transit is owed as its own row, so the removal is refused', () => {
    refused(order, items(part({ noRfpNeeded: false, allocatedFromStockOrderId: 'o9' })));
});

test('a field the payables rules cannot read never throws', () => {
    const odd = { toString: 1, valueOf: 1 };
    for (const key of ['poNumber', 'supplierId', 'receivedQty', 'allocatedFromStockOrderId', 'source', 'status', 'id', 'description']) {
        for (const source of ['PROCUREMENT', 'CONSUMED']) {
            const p = bare({ source, poNumber: {}, allocatedFromStockOrderId: 'o9', [key]: odd });
            markOffRefusal(order, items(p)); markOffRefusal(record(p), items(bare()));
        }
    }
});

test('already open, or no mark stored, is allowed', () => {
    allowed(record(part(SUPPLIER)), items(part({ ...SUPPLIER, noRfpNeeded: false })), 'open before');
    allowed(record(bare({ status: 'NEW' })), items(bare()), 'never had a mark');
    allowed(record(bare({ poNumber: 'PO-1' })), items(bare()), 'never had a mark');
});

test('parts only in the save or only in the record are allowed', () => {
    allowed(order, items(part(), bare({ id: 'c2' })));
    allowed(order, items(bare({ id: 'c2' })));
    allowed(order, items());
    allowed(record(), items(bare({ id: undefined })), 'a new part without an id');
});

test('a part moved to another line is still paired', () => {
    const stored = { ...order, items: [{ id: 'i1', components: [part()] }, { id: 'i2', components: [] }] };
    const moved = (p) => [{ id: 'i1', components: [] }, { id: 'i2', components: [p] }];
    allowed(stored, moved(part()));
    refused(stored, moved(part({ noRfpNeeded: false })));
});

test('the second part of a later line is found, and named', () => {
    const second = { id: 'c2', description: 'Part two' };
    const stored = { ...order, items: [...items(part()), ...items(part({ id: 'c0' }), part(second))] };
    const next = [...items(part()), ...items(part({ id: 'c0' }), bare(second))];
    assert.match(refused(stored, next).error, /Part two/);
});

test('a number id and the same id as text are one part', () => {
    refused(record(part({ id: 5 })), items(bare({ id: '5' })));
    refused(record(part({ id: '__proto__' })), items(bare({ id: '__proto__' })));
});

test('repeated or missing ids: no more open parts without the mark than there were open parts', () => {
    for (const id of ['c1', undefined, null, '', ' ', {}]) {
        const m = (extra) => part({ id, description: 'Marked', ...extra });
        const open = (extra) => bare({ id, description: 'Open', ...extra });
        const label = `id ${JSON.stringify(id)}`;
        const mixed = record(open(), m());
        allowed(mixed, items(open(), m()), label);
        allowed(mixed, items(m(), open()), `${label}, other order`);
        allowed(mixed, items(m()), label);
        assert.match(refused(mixed, items(open(), m({ noRfpNeeded: false })), label).error, /"Marked"/);
        refused(record(m(), m()), items(m(), m({ noRfpNeeded: false })), label);
        refused(record(m()), items(m(), open()), `${label}, a copy without the mark`);
        allowed(record(m(), m()), items(m(SUPPLIER), m(SUPPLIER)), `${label}, marks kept`);
        allowed(record(m(), m()), items(m({ noRfpNeeded: false, status: 'NEW' }), m()), label);
        refused(record(m({ contractNumber: 'K' }), m({ contractNumber: 'K' })),
            items(m({ contractNumber: 'K' }), open({ contractNumber: 'K', ...SUPPLIER })), `${label}, one mark of two gone`);
        allowed(record(open({ status: 'NEW' }), open({ status: 'NEW' })), items(open(), open()), `${label}, no mark stored`);
    }
});

test('the message names the record and the part, with fallbacks', () => {
    const say = (o, p) => { const r = refused({ ...order, ...o, items: items(part(p)) }, items(part({ ...p, noRfpNeeded: false }))); return [r.error, r.errorAr]; };
    for (const m of say({ customerReferenceNumber: 'REF-1' }, {})) { assert.match(m, /ORD-1/); assert.match(m, /Part one/); assert.doesNotMatch(m, /REF-1/); }
    for (const m of say({ internalOrderNumber: ' ', customerReferenceNumber: 'REF-1' }, { description: '' })) { assert.match(m, /REF-1/); assert.match(m, /c1/); }
    for (const m of say({ internalOrderNumber: undefined }, { description: { a: 1 } })) { assert.match(m, /o1/); assert.match(m, /c1/); }
    for (const m of say({ internalOrderNumber: undefined, id: null }, { description: null, id: null })) assert.doesNotMatch(m, /undefined|null|object/);
});

test('bad input never throws', () => {
    const bad = [undefined, null, 0, 1, '', 'x', true, [], {}, [null], [[]], ['x'], [{}], [{ components: null }], [{ components: {} }],
        [{ components: 'abc' }], [{ components: [null, undefined, 3, 'x', [], {}] }]];
    for (const a of bad) {
        for (const b of bad) allowed({ id: 'o1', items: a }, b);
        allowed(a, items(bare()));
        allowed(order, a);
    }
    const odd = [undefined, null, 0, NaN, '', 'x', true, [], {}];
    for (const key of Object.keys(part({ ...SUPPLIER, poNumber: '', contractNumber: '', isOutsourcingRequest: false }))) {
        for (const v of odd) { markOffRefusal(order, items(part({ [key]: v }))); markOffRefusal(record(part({ [key]: v })), items(bare())); }
    }
    refused(order, [null, 'x', { components: {} }, ...items(null, 4, bare())], 'bad entries do not hide the part');
});

test('the arguments are not modified', () => {
    const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
    refused(freeze(record(part(), part({ id: 'c2' }))), freeze(items(part(), bare({ id: 'c2' }))));
});
