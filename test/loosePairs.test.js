import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { pairLooseParts } from '../shared/loosePairs.js';

const part = (m) => ({ description: 'bolt', poNumber: 'PO-1', source: 'PROCUREMENT', status: 'ORDERED', quantity: 4, unitCost: 100, ...m });
const at = (...parts) => parts.map((p, place) => ({ part: p, line: 'line:1', place }));

test('a bought part alone finds itself', () => {
    const b = part();
    assert.deepEqual([...pairLooseParts(at(b), at({ ...b }), [b])], [[b, 0]]);
});
test('a part taken from stock before a bought part keeps its own partner', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    const got = pairLooseParts(at(a, b), at({ ...a }, { ...b }), [b]);
    assert.equal(got.get(b), 1);
    assert.equal(got.get(a), 0);
});

// Entries on chosen lines: each row is [line, part]; the place counts the parts of that line.
const lines = (...rows) => {
    const seen = new Map();
    return rows.map(([line, p]) => {
        const place = seen.get(line) ?? 0;
        seen.set(line, place + 1);
        return { part: p, line, place };
    });
};
// The partner index of each stored part, in the order of `stored`.
const partners = (stored, sent, checked = stored.map((e) => e.part)) => {
    const got = pairLooseParts(stored, sent, checked);
    return stored.map((e) => got.get(e.part));
};

test('the example of the contract in both orders', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    for (const checked of [[b], [a], [a, b], [b, a]]) {
        assert.deepEqual(partners(at(a, b), at({ ...a }, { ...b }), checked), [0, 1]);
        assert.deepEqual(partners(at(b, a), at({ ...b }, { ...a }), checked), [0, 1]);
        assert.deepEqual(partners(at(a, b), at({ ...b }, { ...a }), checked), [1, 0]);
    }
});
test('the example of the contract on two lines', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    const stored = lines(['line:1', a], ['line:2', b]);
    assert.deepEqual(partners(stored, lines(['line:1', { ...a }], ['line:2', { ...b }]), [b]), [0, 1]);
    assert.deepEqual(partners(stored, lines(['line:2', { ...b }], ['line:1', { ...a }]), [b]), [1, 0]);
});
test('a part without a status before an ordered one', () => {
    const a = part({ status: '' }), b = part();
    assert.deepEqual(partners(at(a, b), at({ ...a }, { ...b }), [b]), [0, 1]);
    assert.deepEqual(partners(at(a, b), at({ ...b }, { ...a }), [b]), [1, 0]);
});
test('two parts that changed lines', () => {
    const a = part({ notes: 'first' }), b = part({ notes: 'second' });
    const stored = lines(['line:1', a], ['line:2', b]);
    assert.deepEqual(partners(stored, lines(['line:1', { ...b }], ['line:2', { ...a }])), [1, 0]);
});
test('one of two parts left out', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    assert.deepEqual(partners(at(a, b), at({ ...b }), [b]), [undefined, 0]);
    assert.deepEqual(partners(at(a, b), at({ ...a }), [b]), [0, undefined]);
    // alike in everything: the one in the same place keeps its partner
    const c = part(), d = part();
    assert.deepEqual(partners(at(c, d), at({ ...c })), [0, undefined]);
});
test('a changed term on one of two look-alikes', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    assert.deepEqual(partners(at(a, b), at({ ...b, quantity: 9 }, { ...a }), [b]), [1, 0]);
    const c = part(), d = part();
    assert.deepEqual(partners(at(c, d), at({ ...c, quantity: 9 }, { ...d }), [c]), [0, 1]);
});
test('a changed server field on one of two look-alikes', () => {
    const a = part({ allocatedFromStockOrderId: 'S1' }), b = part();
    const sent = at({ ...a }, { ...b, status: 'RECEIVED' });
    assert.deepEqual(partners(at(a, b), sent, [b]), [0, 1]);
    // a part that is not checked gets no partner whose server fields differ
    assert.deepEqual(partners(at(a, b), sent, [a]), [0, undefined]);
    assert.deepEqual(partners(at(a, b), sent, []), [0, undefined]);
});
test('the more alike go first, and left-over parts follow the order of checked', () => {
    const a = part({ notes: 'x' }), b = part({ notes: 'y' });
    assert.deepEqual(partners(at(a, b), at({ ...b }, { ...a, notes: 'z' })), [1, 0]);
    const c = part(), d = part();
    const stored = lines(['line:1', c], ['line:2', d]);
    const sent = lines(['line:3', part({ status: 'RECEIVED' })]);
    assert.deepEqual(partners(stored, sent, [d, c]), [undefined, 0]);
});
test('only parts with the same key are partners', () => {
    const a = part();
    assert.deepEqual(partners(at(a), at(part({ poNumber: 'PO-2' }))), [undefined]);
    assert.deepEqual(partners(at(a), at(part({ description: 'nut' }))), [undefined]);
});
test('parts alike in everything keep their line and place', () => {
    const stored = lines(['line:1', part()], ['line:2', part()], ['line:1', part()]);
    const sent = lines(['line:2', part()], ['line:1', part()], ['line:1', part()]);
    assert.deepEqual(partners(stored, sent), [1, 0, 2]);
});
test('an empty checked still pairs the equal parts', () => {
    const a = part(), b = part({ status: 'RECEIVED' });
    assert.deepEqual(partners(at(a), at({ ...a }), []), [0]);
    assert.deepEqual(partners(at(a), at(b), []), [undefined]);
});

// Each stored part has a look-alike standing before its own sent part: only a true equality finds the second one.
const equal = (name, one, other) => test(`equal: ${name}`, () => {
    const a = part(one);
    assert.deepEqual(partners(lines(['line:1', a]), lines(['line:2', part({ ...other, notes: 'other' })], ['line:3', part(other)])), [1]);
});
equal('a missing field and an empty text', {}, { notes: '' });
equal('a missing field and null', {}, { sendPoId: null });
equal('undefined and null', { supplierId: undefined }, { supplierId: null });
equal('a number and its text', { quantity: 4 }, { quantity: '4' });
equal('source and status without capitals and outer spaces', {}, { source: ' procurement ', status: 'Ordered ' });
equal('objects and lists by content', { dates: [{ a: 1, b: 2 }] }, { dates: [{ b: '2', a: 1, c: null }] });

test('different contents of a list are not equal', () => {
    const a = part({ dates: [1, 2] });
    assert.deepEqual(partners(at(a), at(part({ dates: [2, 1] }), part({ dates: [1, 2] }))), [1]);
});
test('the order of the fields does not matter', () => {
    const a = part({ notes: 'n' });
    const turned = Object.fromEntries(Object.entries(a).reverse());
    assert.deepEqual(partners(at(a), lines(['line:2', part()], ['line:3', turned])), [1]);
});
test('odd values do not throw', () => {
    const loop = { n: 1 };
    loop.self = loop;
    const a = part({ notes: loop, receivedQty: Symbol('q'), description: ['bolt'], status: ['x'], dates: Object.create(null) });
    assert.deepEqual(partners(at(a), at({ ...a })), [0]);
});
test('nothing that is handed in is changed', () => {
    const freeze = (v) => {
        Object.values(v).filter((x) => x && typeof x === 'object').forEach(freeze);
        return Object.freeze(v);
    };
    const a = part({ status: ' Ordered ', dates: [2, 1] }), b = part();
    const stored = freeze(at(a, b)), sent = freeze(at(part(), part({ status: 'ordered', dates: [2, 1] })));
    const checked = Object.freeze([b, a]);
    const before = JSON.stringify([stored, sent, checked]);
    assert.deepEqual(partners(stored, sent, checked), [1, 0]);
    assert.equal(JSON.stringify([stored, sent, checked]), before);
});
test('2000 parts with one key take well under 2 seconds', { timeout: 2000 }, () => {
    const many = (status) => at(...Array.from({ length: 2000 }, (_, i) => part({ status, notes: `n${i % 7}` })));
    for (const status of ['ORDERED', 'RECEIVED']) {
        const got = pairLooseParts(many('ORDERED'), many(status), []);
        assert.equal(got.size, status === 'ORDERED' ? 2000 : 0);
    }
    const stored = many('ORDERED');
    const started = process.hrtime.bigint();
    assert.equal(pairLooseParts(stored, many('RECEIVED'), stored.map((e) => e.part)).size, 2000);
    assert.ok(process.hrtime.bigint() - started < 2_000_000_000n);
});

// Rule 8 with long fields: texts over 16383 characters that have one length and differ only at their end.
const long = (i) => 'x'.repeat(17000) + String(i).padStart(4, '0');
for (const name of ['notes', 'poNumber']) {
    test(`2000 parts with a long ${name} take well under 2 seconds`, () => {
        const many = (status) => at(...Array.from({ length: 2000 }, (_, i) => part({ status, [name]: long(i) })));
        const stored = many('ORDERED'), sent = at(...many('RECEIVED').map((e) => e.part).reverse());
        const started = process.hrtime.bigint();
        const got = pairLooseParts(stored, sent, stored.map((e) => e.part));
        assert.ok(process.hrtime.bigint() - started < 2_000_000_000n);
        // `notes` is not in the key, so its parts go by line and place; a `poNumber` of its own finds its one partner
        assert.deepEqual(stored.map((e) => got.get(e.part)), stored.map((_, i) => (name === 'notes' ? i : 1999 - i)));
    });
}
test('long fields that differ only at their end are not equal', () => {
    for (const name of ['notes', 'sendPoId', 'quantity', 'description']) {
        const a = part({ [name]: long(1) });
        assert.deepEqual(partners(at(a), lines(['line:2', part({ [name]: long(2) })], ['line:3', part({ [name]: long(1) })])), [1]);
    }
});
test('deeply nested values do not throw and are compared by content', () => {
    // lists and objects in turns, 10000 deep
    const deep = (end) => {
        let v = end;
        for (let i = 0; i < 10000; i++) v = i % 2 ? [v] : { in: v };
        return v;
    };
    for (const name of ['notes', 'status', 'quantity', 'description']) {
        const a = part({ [name]: deep(1) });
        assert.deepEqual(partners(at(a), lines(['line:2', part({ [name]: deep(2) })], ['line:3', part({ [name]: deep('1') })])), [1]);
    }
});
test('2000 parts with long notes that changed places find their own in well under 2 seconds', () => {
    const many = () => at(...Array.from({ length: 2000 }, (_, i) => part({ notes: long(i) })));
    const stored = many(), sent = at(...many().map((e) => e.part).reverse());
    const started = process.hrtime.bigint();
    const got = pairLooseParts(stored, sent, []);
    assert.ok(process.hrtime.bigint() - started < 2_000_000_000n);
    assert.deepEqual(stored.map((e) => got.get(e.part)), stored.map((_, i) => 1999 - i));
});
test('a list nested 3000 deep does not throw', () => {
    let list = ['end'];
    for (let i = 0; i < 3000; i++) list = [list];
    const a = part({ dates: list });
    assert.deepEqual(partners(at(a), at({ ...a })), [0]);
});
// The two order numbers have one 32-bit FNV-1a hash, quoted as the function writes them: equal hashes are not enough.
test('two texts with one hash are not equal', () => {
    const a = part({ sendPoId: 'order-062vu' }), other = part({ sendPoId: 'order-0duea' });
    assert.deepEqual(partners(at(a), at(other), []), [undefined]);
    assert.deepEqual(partners(at(a), lines(['line:2', other], ['line:3', { ...a }])), [1]);
});

// Made-up notes: long, and all whole-part texts have one 32-bit FNV-1a hash. Each of 11 places takes one of two words that
// lead the hash to the same state (found once by search), so there are 2048 such notes.
const WORDS = [
    ['0sfz5ih', '1in9gji'], ['0s032jy', '1k75hi2'], ['0jd2dfz', '06y49ww'], ['1uqbcpc', '19hy52k'],
    ['0rdksm1', '0zxfy18'], ['1ty2dpc', '0isirhh'], ['1dmwfn0', '1o49xe1'], ['04ydyw0', '1inhcbl'],
    ['187mcyq', '0bo9ywf'], ['0cvbfia', '0x6p2fo'], ['1dwnzxd', '1ae8jna'],
];
const oneHashNote = (i) => 'x'.repeat(17000) + WORDS.map((two, k) => two[(i >> k) & 1]).join('');
test('2000 parts with long notes made to share one hash take well under 2 seconds', () => {
    const many = () => at(...Array.from({ length: 2000 }, (_, i) => part({ notes: oneHashNote(i) })));
    const stored = many(), sent = at(...many().map((e) => e.part).reverse());
    const started = process.hrtime.bigint();
    const got = pairLooseParts(stored, sent, stored.map((e) => e.part));
    assert.ok(process.hrtime.bigint() - started < 2_000_000_000n);
    assert.deepEqual(stored.map((e) => got.get(e.part)), stored.map((_, i) => 1999 - i));
});
test('2000 parts that differ in every field, in mixed order, take well under 2 seconds', () => {
    const names = ['source', 'status', 'sendPoId', 'allocatedFromStockOrderId', 'allocatedFromStockCompId',
        'quantity', 'unitCost', 'taxPercent', 'supplierId'];
    const own = (i) => part(Object.fromEntries(names.map((name) => [name, `${name}-${i}`])));
    const stored = at(...Array.from({ length: 2000 }, (_, i) => own(i)));
    const mixed = (k) => (k * 7919) % 2000; // each of 0..1999 once
    const sent = at(...Array.from({ length: 2000 }, (_, k) => own(mixed(k))));
    const started = process.hrtime.bigint();
    const got = pairLooseParts(stored, sent, stored.map((e) => e.part));
    assert.ok(process.hrtime.bigint() - started < 2_000_000_000n);
    assert.equal(got.size, 2000);
    assert.ok(sent.every((_, k) => got.get(stored[mixed(k)].part) === k));
});

// The function also runs in a browser.
const source = readFileSync(new URL('../shared/loosePairs.js', import.meta.url), 'utf8');
test('lib/loosePairs.js imports nothing and names no global of Node', () => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b(import|require)\b/);
    assert.doesNotMatch(code, /\bfrom\s*['"`]/); // export ... from
    assert.doesNotMatch(code, /\b(Buffer|process|global|setImmediate|__dirname|__filename)\b/);
});
test('lib/loosePairs.js runs with nothing but plain JavaScript', () => {
    // as a script in an empty context: an import is a syntax error there, and nothing of Node exists
    const pair = runInNewContext(`${source.replace('export const', 'const')}\npairLooseParts;`);
    const a = part({ notes: long(1), dates: [new Date(0), { n: 1 }] }), b = part();
    assert.deepEqual([...pair(at(a, b), at({ ...b }, { ...a }), [a]).values()].sort(), [0, 1]);
});
