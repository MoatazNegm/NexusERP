import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { partRules } from '../shared/partFacts.js';

const LINK = { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'k', allocatedFromStockOrderRef: 'R', allocatedFromStockItemId: 'i' };
const plain = { description: 'Bolt', componentNumber: 'B1', poNumber: 'N1', source: 'PROCUREMENT', status: 'ORDERED', quantity: 4, unitCost: 100,
    taxPercent: 14, supplierId: 's1', extra: { a: 1, b: [1, { c: 2, d: 3 }] } };
const stock = { ...plain, ...LINK };
const without = (part, ...fields) => Object.fromEntries(Object.entries(part).filter(([f]) => !fields.includes(f)));
const bare = without(stock, ...Object.keys(LINK));
const NAMES = ['copy', 'carried', 'continues', 'keeps', 'owns', 'replaces'];
const NONE = { copy: false, carried: false, continues: false, keeps: false, owns: false, replaces: false };
// All the pair answers for one stored part, with `others` stored beside it.
const judge = (was, now, ...others) => {
    const rules = partRules([was, ...others]);
    return Object.fromEntries(NAMES.map((name) => [name, rules[name](was, now)]));
};
const is = (was, now, wanted, others = []) => {
    const got = judge(was, now, ...others);
    for (const [name, value] of Object.entries(wanted)) assert.equal(got[name], value, `${name}: ${inspect(now)}`);
};

test('guarded: a stock part that is owed; owing: any part that is owed', () => {
    const facts = (part) => { const rules = partRules([part]); return [rules.guarded(part), rules.owing(part)]; };
    assert.deepEqual(facts(stock), [true, true]);
    assert.deepEqual(facts(plain), [false, true]);
    for (const status of [undefined, null, '', 'ORDERED', 'RECEIVED', 0, {}]) assert.deepEqual(facts({ ...stock, status }), [true, true]);
    assert.deepEqual(facts(without(stock, 'status')), [true, true]);
    for (const status of ['CANCELLED', 'new', 'Pending_Offer', 'RFP_SENT', 'awarded', Object.create(null)]) {
        assert.deepEqual(facts({ ...stock, status }), [false, false]);
        assert.deepEqual(facts({ ...plain, status }), [false, false]);
    }
    for (const source of ['OUTSOURCING', 'WAREHOUSE', undefined]) assert.deepEqual(facts({ ...stock, source }), [false, false]);
    for (const id of ['', 0, null, false]) assert.deepEqual(facts({ ...stock, allocatedFromStockOrderId: id }), [false, true]);
});

test('copy: every field but the link counts, in any key order', () => {
    const turned = Object.fromEntries(Object.entries({ ...bare, extra: { b: [1, { d: 3, c: 2 }], a: 1 } }).reverse());
    is(stock, { ...stock }, { copy: true, continues: true });
    is(stock, turned, { copy: true, continues: true });
    is(stock, { ...bare, gone: undefined }, { copy: true });
    is(stock, { ...bare, allocatedFromStockOrderRef: 'other' }, { copy: true });
    is(stock, { ...bare, extra: { a: 1, b: [{ c: 2, d: 3 }, 1] } }, { copy: false, continues: false });
    for (const [field, value] of [['id', 'x'], ['description', 'bolt'], ['quantity', '4'], ['unitCost', 100.5], ['note', null], ['status', 'RECEIVED']]) {
        is(stock, { ...bare, [field]: value }, { copy: false });
    }
    is({ ...plain, id: 1 }, { ...plain, id: '1' }, { copy: false, owns: true });
    is({ ...plain, extra: JSON.parse('{"__proto__":1,"2":0,"a":3}') }, { ...plain, extra: JSON.parse('{"a":3,"__proto__":1,"2":0}') }, { copy: true });
    is({ ...plain, extra: JSON.parse('{"__proto__":1}') }, { ...plain, extra: {} }, { copy: false });
    let deep = { x: 1, y: 2 }, turnedDeep = { y: 2, x: 1 };
    for (let i = 0; i < 1500; i += 1) [deep, turnedDeep] = [{ deep }, { deep: turnedDeep }];
    is({ ...plain, extra: deep }, { ...plain, extra: turnedDeep }, { copy: true });
    // an object is not mistaken for a list with the same content
    is({ ...plain, extra: { a: 1 } }, { ...plain, extra: [['a', 1]] }, { copy: false });
    is({ ...plain, extra: { a: 1 } }, { ...plain, extra: { o: [['a', 1]] } }, { copy: false });
});

test('copy: the three forms of no status are equal, and no other', () => {
    const forms = [without(stock, 'status'), { ...stock, status: '' }, { ...stock, status: null }];
    for (const was of forms) {
        for (const now of forms) is(was, without(now, ...Object.keys(LINK)), { copy: true, continues: true });
        for (const status of ['NEW', ' ', 0, false]) is(was, { ...bare, status }, { copy: false, continues: false });
    }
});

test('a part without a JSON form is a copy of nothing', () => {
    const ring = { ...stock };
    ring.self = ring;
    for (const odd of [ring, { ...stock, extra: 5n }]) {
        is(odd, odd, { copy: false, continues: false, carried: true });
        is(stock, odd, { copy: false, continues: false });
    }
});

test('continues: sent again or raised, whatever the status and the link', () => {
    for (const status of ['ORDERED', undefined, null, '']) {
        for (const id of [undefined, 'a']) {
            const was = { ...stock, status, id }, now = { ...bare, status, id };
            is(was, now, { copy: true, continues: true });
            for (const more of [{ unitCost: 120 }, { taxPercent: 15 }, { quantity: 5 }]) is(was, { ...now, ...more }, { copy: false, continues: true });
            for (const less of [{ unitCost: 99 }, { taxPercent: 13 }, { quantity: 3 }]) is(was, { ...now, ...less }, { copy: false, continues: false });
            is(was, { ...now, unitCost: 120, supplierId: 's2' }, { continues: false });
        }
    }
    is(without(stock, 'taxPercent'), { ...bare, taxPercent: 14 }, { copy: false, continues: true });
    is(without(stock, 'taxPercent'), { ...bare, taxPercent: 13 }, { continues: false });
    // equal as JSON, though the helpers read null as 14 and NaN as 0
    is({ ...stock, taxPercent: null }, { ...bare, taxPercent: NaN }, { copy: true, continues: true });
});

test('carried: exactly the stored link', () => {
    is(stock, { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'k' }, { ...NONE, carried: true, keeps: true });
    const half = without(stock, 'allocatedFromStockCompId');
    is(half, { allocatedFromStockOrderId: 'S' }, { carried: true });
    is(half, { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: null }, { carried: true });
    for (const value of ['', ' ', 0, false, 'x', [], {}]) {
        is(half, { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: value }, { carried: false });
        is(stock, { allocatedFromStockOrderId: value, allocatedFromStockCompId: 'k' }, { carried: false });
    }
    is({ ...stock, allocatedFromStockOrderId: 1 }, { ...stock, allocatedFromStockOrderId: '1' }, { carried: false });
    is(stock, bare, { carried: false });
});

test('keeps: the same part, still owing, on terms that are not worse', () => {
    is(stock, bare, { keeps: true, replaces: false });
    is(stock, { ...bare, quantity: 1 }, { keeps: true });
    for (const worse of [{ unitCost: 99 }, { taxPercent: 13 }, { supplierId: 's2' }, { quantity: 0 }, { quantity: -1 }, { source: 'OUTSOURCING' },
        { status: 'NEW' }, { status: '' }, { status: undefined }, { status: null }]) {
        is(stock, { ...bare, ...worse }, { keeps: false, replaces: true });
        is(stock, { ...stock, ...worse }, { keeps: true, replaces: false }); // it carries the link
    }
    is({ ...stock, quantity: 0 }, { ...bare, quantity: 0 }, { keeps: true });
    is({ ...stock, quantity: -2 }, { ...bare, quantity: -3 }, { keeps: false });
    is({ ...stock, supplierId: 7 }, { ...bare, supplierId: '7' }, { keeps: true });
    is(without({ ...stock, supplierName: 's1' }, 'supplierId'), bare, { keeps: true });
    is(stock, { ...bare, description: 'Nut', componentNumber: '', poNumber: '' }, { keeps: false, replaces: false });
});

test('names: description, or a number or PO number that is not blank; trimmed, any case', () => {
    const cheap = { ...bare, unitCost: 1 };
    const other = { description: 'Nut', componentNumber: 'X', poNumber: 'X' };
    is(stock, { ...cheap, ...other }, { replaces: false });
    is(stock, { ...cheap, ...other, description: ' BOLT ' }, { replaces: true });
    is(stock, { ...cheap, ...other, componentNumber: 'b1 ' }, { replaces: true });
    is(stock, { ...cheap, ...other, poNumber: ' n1' }, { replaces: true });
    const nameless = without(stock, 'description', 'componentNumber', 'poNumber');
    is(nameless, { ...cheap, ...other, description: '  ' }, { replaces: true });
    is(nameless, { ...cheap, ...other, componentNumber: '', poNumber: null }, { replaces: false });
    is({ ...stock, description: 5 }, { ...cheap, ...other, description: '5' }, { replaces: true });
});

test('ids: the same id is the same part, the id of another stored part is that part, any other goes by name', () => {
    const was = { ...stock, id: 'a' }, other = { ...plain, id: 2 };
    const cheap = { ...bare, unitCost: 1 };
    is(was, { ...cheap, id: 'a', description: 'Nut', componentNumber: '', poNumber: '' }, { replaces: true, owns: true }, [other]);
    is(was, { ...cheap, id: '2' }, { replaces: false, keeps: false, owns: false }, [other]);
    is(was, { ...bare, id: 2 }, { keeps: false }, [other]);
    for (const id of [undefined, null, '', NaN, Infinity, {}, ['a'], true, 'new']) {
        is(was, { ...cheap, id }, { replaces: true, owns: false }, [other]);
        is(was, { ...bare, id }, { keeps: true }, [other]);
    }
    is(stock, { ...cheap, id: 'new' }, { replaces: true, owns: false });
    is(stock, { ...cheap, id: 2 }, { replaces: false }, [other]);
});

test('owns: by id, or by name when neither has one', () => {
    is(plain, { ...plain, unitCost: 1, supplierId: 's9', source: 'OUTSOURCING' }, { owns: true });
    is(plain, { ...plain, description: 'Nut' }, { owns: true });
    is(plain, { description: 'Nut' }, { owns: false });
    is({ ...plain, id: '' }, { ...plain, id: null }, { owns: true });
    is({ ...plain, id: 'a' }, { ...plain }, { owns: false });
    is({ ...plain, id: 'a' }, { id: 'a' }, { owns: true });
    is(plain, { ...plain, id: 'a' }, { owns: false });
});

test('replaces: not when the sent part has the link of a stored stock part, its own or another one', () => {
    const cheap = { ...bare, id: 'a', source: 'OUTSOURCING' };
    const was = { ...stock, id: 'a' }, other = { ...stock, allocatedFromStockCompId: 'other' };
    is(was, { ...cheap, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'other' }, { replaces: false }, [other]);
    is(was, { ...cheap, allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'other' }, { replaces: true });
    is(was, { ...cheap, allocatedFromStockOrderId: 'S' }, { replaces: true }, [other]);
    // a stored part without a link does not lend its missing one
    is(was, cheap, { replaces: true }, [plain, { ...plain, allocatedFromStockOrderId: null }]);
});

test('a second stored stock part under the same link does not hide a replacement', () => {
    const was = { ...stock, id: 'p2' };
    is(was, { id: 'p2', source: 'OUTSOURCING' }, { ...NONE, owns: true, replaces: true }, [{ ...LINK }]);
});

const oddValues = () => {
    const ring = {};
    ring.ring = ring;
    return [undefined, null, '', ' ', 0, -1, NaN, Infinity, 5n, true, false, 'x', [], [Object.create(null)], {}, Object.create(null), ring, Symbol('s'),
        () => 1, new Date(NaN), { toString: null, valueOf: null }, { toJSON() { throw new Error('no'); } }];
};
test('no value of any field makes a rule throw or answer anything but true or false', () => {
    const fields = [...Object.keys(stock), 'id', 'receivedQty', 'supplierName', 'contractNumber', 'noRfpNeeded', 'other'];
    const values = oddValues();
    for (const field of fields) {
        const parts = values.map((value) => ({ ...stock, [field]: value }));
        parts.push(...values.map((value) => ({ ...bare, source: 'CONSUMED', [field]: value })), {}, Object.assign(Object.create(null), stock));
        const rules = partRules(parts);
        for (const was of parts) {
            assert.equal(typeof rules.guarded(was), 'boolean');
            assert.equal(typeof rules.owing(was), 'boolean');
            for (const now of [...parts.slice(0, values.length), { ...bare }]) {
                const got = NAMES.map((name) => rules[name](was, now));
                assert.ok(got.every((answer) => typeof answer === 'boolean'));
                const [copy, carried, continues, keeps, , replaces] = got;
                assert.ok(!(copy && !continues) && !(carried && !keeps) && !(keeps && replaces));
            }
        }
    }
});

test('an unreadable figure counts as 0', () => {
    const odd = Object.create(null);
    is(stock, { ...bare, unitCost: odd }, { keeps: false, replaces: true, continues: false });
    is({ ...stock, unitCost: odd }, { ...bare, unitCost: 1 }, { keeps: true });
    is(stock, { ...bare, quantity: odd }, { keeps: false });
});

test('nothing is changed', () => {
    const freeze = (v) => { if (v && typeof v === 'object') Object.values(Object.freeze(v)).forEach(freeze); return v; };
    const stored = freeze([structuredClone({ ...stock, id: 'a' }), structuredClone(plain)]);
    const rules = partRules(stored);
    const now = freeze(structuredClone(bare));
    for (const was of stored) for (const name of NAMES) rules[name](was, now);
    assert.equal(rules.guarded(stored[0]), true);
});

test('900 by 900 parts, all pair functions, are quick', () => {
    const make = (i, more) => ({ ...plain, id: i % 2 ? `p${i}` : undefined, description: `Part ${i % 7}`, unitCost: i % 11, ...more });
    const stored = Array.from({ length: 900 }, (_, i) => make(i, i % 3 ? { ...LINK, allocatedFromStockCompId: i } : {}));
    const sent = Array.from({ length: 900 }, (_, i) => make(i, {}));
    const start = Date.now();
    const rules = partRules(stored);
    let count = 0;
    for (const was of stored) for (const now of sent) for (const name of NAMES) count += rules[name](was, now);
    assert.ok(count > 0);
    assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});
