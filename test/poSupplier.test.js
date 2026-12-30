import test from 'node:test';
import assert from 'node:assert/strict';
import { poSupplierRefusal } from '../shared/poSupplier.js';

const suppliers = [{ id: 's1', name: 'Alpha' }];
const part = (id, more = {}) => ({ id, description: `thing ${id}`, source: 'PROCUREMENT', status: 'AWARDED', unitCost: 50, quantity: 2, ...more });
const orderOf = (...lines) => ({ id: 'o1', items: lines.map(([productionType, ...components], i) => ({ id: `l${i}`, productionType, components })) });
const ask = (order, list = suppliers) => poSupplierRefusal(order, order.items.flatMap(l => l.components), list);

test('no supplier is refused on MANUFACTURING, TRADING and a line with no type', () => {
    for (const type of ['MANUFACTURING', 'TRADING', undefined, null, '']) {
        const r = ask(orderOf([type, part('p1')]));
        assert.match(r.error, /^Refused:.*supplier.*thing p1 \(id p1\).*Award the part again/);
        assert.match(r.errorAr, /^مرفوض.*p1/);
    }
});

test('supplier id missing, null, blank, unknown, odd or with a blank name names nobody', () => {
    for (const more of [{}, { supplierId: null }, { supplierId: '  ' }, { supplierId: 's9' }, { supplierId: {} }, { supplierId: 's9', supplierName: '  ' },
        { supplierName: {} }, { contractNumber: 'D-1', isOutsourcingRequest: true }]) assert.ok(ask(orderOf(['MANUFACTURING', part('p1', more)])), JSON.stringify(more));
    assert.ok(ask(orderOf(['MANUFACTURING', part('p1', { supplierId: '' })]), [{ id: '', name: 'x' }, { id: {}, name: 'y' }]));
    for (const list of [undefined, null, [], [null]]) assert.ok(ask(orderOf(['MANUFACTURING', part('p1', { supplierId: 's1' })]), list === undefined ? null : list));
});

test('a known id, an unknown id with a name, a name alone and number ids are accepted', () => {
    for (const [more, list] of [[{ supplierId: ' s1 ' }, suppliers], [{ supplierId: 's9', supplierName: 'Gone' }, suppliers], [{ supplierName: 7 }, null],
        [{ supplierId: 5 }, [null, { id: '5' }]], [{ supplierId: '5' }, [{ id: 5 }]], [{ supplierId: 0 }, [{ id: 0 }]]]) assert.equal(ask(orderOf(['MANUFACTURING', part('p1', more)]), list), null);
});

test('an OUTSOURCING line needs no supplier; only the part in fault is named', () => {
    assert.equal(ask(orderOf([' outsourcing ', part('p0')], ['MANUFACTURING', part('p1', { supplierId: 's1' })])), null);
    const r = ask(orderOf(['OUTSOURCING', part('p0')], ['MANUFACTURING', part('p1', { supplierId: 's1' }), part('p2')]));
    assert.match(r.error, /p2/);
    assert.doesNotMatch(r.error + r.errorAr, /p0|p1/);
});

test('a part that is not chosen is not looked at', () => {
    const o = orderOf(['MANUFACTURING', part('p1', { supplierId: 's1' }), part('p2')]);
    assert.equal(poSupplierRefusal(o, [o.items[0].components[0]], suppliers), null);
});

test('up to 3 parts are named, then the count of the rest', () => {
    const r = ask(orderOf(['MANUFACTURING', part('p1', { description: ' ' }), ...['p2', 'p3', 'p4', 'p5'].map(p => part(p))]));
    assert.match(r.error, / id p1, thing p2 \(id p2\), thing p3 \(id p3\) and 2 more\./);
    assert.doesNotMatch(r.error + r.errorAr, /p4|p5/);
});

test('reads only and does not throw on odd data', () => {
    for (const o of [undefined, null, {}, { items: null }, { items: [null, { components: null }, { productionType: 7, components: [null] }] }]) {
        assert.equal(poSupplierRefusal(o, null, null), null);
        assert.equal(poSupplierRefusal(o, [null], undefined), null);
        assert.ok(poSupplierRefusal(o, [{ id: {}, supplierId: {} }], [null, { id: {} }]));
    }
    const o = orderOf(['MANUFACTURING', part('p1')]), before = structuredClone(o);
    ask(o); assert.deepEqual(o, before);
});
