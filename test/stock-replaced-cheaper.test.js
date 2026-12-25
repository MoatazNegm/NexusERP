import { test } from 'node:test';
import assert from 'node:assert/strict';
import { putBackLinks, settle } from '../shared/stockLinks.js';
import { owedPartsRefusal } from '../shared/owedKeep.js';

const FREE = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const LINK = { allocatedFromStockOrderId: 'S', allocatedFromStockCompId: 'k' };
const plain = (more) => ({ description: 'bolt', componentNumber: 'B1', quantity: 4, unitCost: 100, taxPercent: 14, supplierId: 's1',
    poNumber: 'N1', source: 'PROCUREMENT', status: 'ORDERED', ...more });
const stock = (more) => plain({ ...LINK, ...more });
const without = (part, ...fields) => Object.fromEntries(Object.entries(part).filter(([f]) => !fields.includes(f)));
const other = (more) => without(plain({ description: 'nut', componentNumber: 'C7', ...more }), 'poNumber');
const noStatus = (part) => without(part, 'status');

const copy = (v) => JSON.parse(JSON.stringify(v));
const save = (storedLines, sentLines, status = 'OPEN') => {
    const order = { id: 'A', status, items: storedLines.map((components, i) => ({ id: 'L' + i, components: copy(components) })) };
    const sent = sentLines.map((components, i) => ({ id: 'L' + i, components: copy(components) }));
    const before = copy(order);
    putBackLinks(order.items, sent);
    const result = owedPartsRefusal(order, sent);
    assert.deepEqual(copy(order), before, 'stored input is never changed');
    return { result, sent };
};
const judge = (was, sent, status) => save([was], [sent], status).result;
const refused = (was, sent, note) => {
    const r = judge(was, sent);
    assert.ok(r && r.error && r.errorAr, note);
    return r;
};
const accepted = (was, sent, note) => assert.equal(judge(was, sent), null, note);

const CHEAPER = [{ unitCost: 10 }, { taxPercent: 0 }, { unitCost: 99.99 }, { unitCost: 500, taxPercent: 13 }];
const NAMES = [{}, { description: 'nut' }, { componentNumber: 'C7' }, { componentNumber: '' }, { description: ' BOLT ' }];
const SUPPLIERS = [{}, { supplierId: 's2' }, { supplierId: '' }];

test('fault 1: a cheaper part that would no longer count as owed is refused', () => {
    const away = [
        ...['OUTSOURCING', 'WAREHOUSE', '', null].map((source) => plain({ source })),
        without(plain(), 'source'),
        plain({ source: 'CONSUMED', poNumber: '' }),
        plain({ supplierId: '', supplierName: '', poNumber: '', noRfpNeeded: true }),
        ...FREE.map((status) => plain({ status })),
        plain({ status: 'cancelled' }),
        noStatus(plain()), plain({ status: '' }), plain({ status: null }),
    ];
    for (const was of [stock(), stock({ poNumber: '' })]) {
        for (const now of away) for (const name of NAMES) for (const money of CHEAPER) for (const supplier of SUPPLIERS) {
            const sent = { ...now, ...name, ...money, ...(now.noRfpNeeded ? {} : supplier) };
            refused([was], [sent], JSON.stringify([was.poNumber, sent]));
            if (!name.description || was.poNumber) refused([was], [without(sent, 'poNumber')], JSON.stringify(sent));
        }
    }
    assert.match(refused([stock()], [plain({ source: 'OUTSOURCING', unitCost: 10 })]).error, /bolt/);
});

test('fault 2: another cheaper part in place of a part with a PO number is refused unless its status owes nothing', () => {
    for (const source of ['PROCUREMENT', 'OUTSOURCING', 'CONSUMED', undefined]) for (const supplier of SUPPLIERS) for (const money of CHEAPER) {
        for (const componentNumber of ['C7', '']) {
            const sent = other({ source, componentNumber, ...supplier, ...money });
            for (const status of ['ORDERED', 'RECEIVED', 'SOMETHING']) refused([stock()], [{ ...sent, status }], JSON.stringify(sent));
            refused([stock()], [noStatus(sent)], 'no status');
            for (const status of FREE) accepted([stock()], [{ ...sent, status }], status);
            accepted([stock({ poNumber: '' })], [sent], 'the stored part had no PO number');
        }
    }
});

test('a missing tax reads 14', () => {
    const away = plain({ source: 'OUTSOURCING' });
    accepted([stock()], [without(away, 'taxPercent')]);
    refused([stock({ taxPercent: 15 })], [without(away, 'taxPercent')]);
    refused([without(stock(), 'taxPercent')], [{ ...away, taxPercent: 13 }]);
});

test('a move that is not cheaper stays accepted', () => {
    for (const money of [{}, { unitCost: 120 }, { taxPercent: 15 }, { quantity: 1 }]) {
        accepted([stock()], [plain({ source: 'OUTSOURCING', ...money })]);
        accepted([stock()], [plain({ status: 'CANCELLED', supplierId: 's2', ...money })]);
        accepted([stock()], [noStatus(plain(money))]);
        accepted([stock()], [other(money)]);
    }
});

test('a cancelled record stays as it was', () => {
    assert.equal(judge([stock()], [plain({ source: 'OUTSOURCING', unitCost: 10 })], 'REJECTED'), null);
    assert.equal(judge([stock()], [other({ unitCost: 10 })], 'REJECTED'), null);
});

test('unchanged saves and removals stay accepted next to a cheaper part of the same name', () => {
    const cheap = [plain({ unitCost: 10 }), plain({ unitCost: 10, source: 'OUTSOURCING' }), stock({ unitCost: 10, status: 'CANCELLED' }),
        plain({ unitCost: 10, status: 'NEW' }), plain({ unitCost: 10, poNumber: '', source: 'OUTSOURCING' })];
    for (const c of cheap) {
        const bare = without(c, ...Object.keys(LINK));
        for (const s of [stock(), plain()]) for (const e of [c, bare]) {
            accepted([stock(), c], [s, e]);
            accepted([stock(), c], [e, s]);
            accepted([c, stock()], [s, e]);
        }
        accepted([stock(), c], [bare], 'the stock part removed');
    }
    accepted([stock()], []);
    accepted([stock(), stock({ description: 'nut', componentNumber: 'C7', unitCost: 10 })], [other({ unitCost: 10, poNumber: 'N1' })]);
});

test('a stored part sent as it is, or moved without getting cheaper, leaves room for any added part', () => {
    const added = [other({ unitCost: 1 }), other({ unitCost: 1, status: 'NEW' }), plain({ unitCost: 1, source: 'OUTSOURCING' }),
        plain({ unitCost: 1, status: 'CANCELLED' }), noStatus(plain({ unitCost: 1, poNumber: '' }))];
    for (const own of [stock(), plain(), plain({ source: 'OUTSOURCING' })]) for (const a of added) {
        accepted([stock()], [own, a]);
        accepted([stock()], [a, own]);
    }
    assert.equal(save([[stock()], []], [[other({ unitCost: 1 })], [stock()]]).result, null, 'moved to another line as it is');
});

test('a part that owes nothing is not protected, nor is a part without a stock link by this rule', () => {
    const cheap = [plain({ source: 'OUTSOURCING', unitCost: 10, status: 'NEW' }), other({ unitCost: 10 })];
    for (const status of FREE) for (const sent of cheap) accepted([stock({ status })], [sent]);
    for (const sent of cheap) accepted([stock({ source: 'OUTSOURCING' })], [sent]);
    accepted([plain()], [other({ unitCost: 10 })]);
});

test('several parts: each cheaper part must have a stored part of its own', () => {
    const dear = stock();
    const low = stock({ unitCost: 50, allocatedFromStockCompId: 'm' });
    const away = (unitCost) => plain({ source: 'OUTSOURCING', unitCost });
    accepted([dear, low], [away(50)]);
    accepted([dear, low], [away(50), away(100)]);
    refused([dear, low], [away(50), away(50)]);
    refused([dear, low], [plain({ unitCost: 50 }), away(50)], 'the lower one is there as it is');
    accepted([dear, low], [other({ unitCost: 50 })]);
    refused([dear, low], [other({ unitCost: 50 }), other({ unitCost: 50, description: 'pin' })]);
});

test('other stored or sent parts do not hide a cheaper replacement', () => {
    const away = plain({ source: 'OUTSOURCING', unitCost: 10 });
    refused([stock(), plain({ unitCost: 10 })], [away, plain({ unitCost: 10 })]);
    refused([stock(), stock({ unitCost: 10, status: 'CANCELLED' })], [away]);
    refused([stock(), plain({ unitCost: 10, status: 'NEW', poNumber: '' })], [{ ...away, poNumber: '' }]);
    refused([stock()], [other({ status: 'CANCELLED' }), other({ unitCost: 10, description: 'pin' })]);
    // the name tells which part a sent one stands for, also when another part of the order was cheaper
    const nut = stock({ description: 'nut', componentNumber: 'C7', poNumber: 'N2', allocatedFromStockCompId: 'm' });
    refused([stock({ unitCost: 5 }), nut], [{ ...away, description: 'nut', componentNumber: 'C7', poNumber: 'N2' }]);
    refused([stock({ unitCost: 5 }), nut], [{ ...away, description: 'nut', componentNumber: 'C7', poNumber: '' }]);
});

test('another stored part that was edited is not taken for the replacement', () => {
    const own = plain({ description: 'pin', componentNumber: 'P1', source: 'OUTSOURCING', unitCost: 10, poNumber: '' });
    accepted([stock(), own], [{ ...own, unitCost: 5 }]);
    accepted([stock(), own], [{ ...own, description: 'long pin', componentNumber: 'P2' }]);
    accepted([stock(), { ...own, description: 'bolt', componentNumber: 'B1' }], [{ ...own, description: 'bolt', componentNumber: 'B1', unitCost: 5 }]);
});

test('an accepted request keeps its values, and the second call on its own is unchanged', () => {
    const sent = [plain({ source: 'OUTSOURCING' }), other({ unitCost: 1 })];
    assert.deepEqual(save([[stock()]], [sent]).sent[0].components, copy(sent));
    assert.deepEqual(save([[stock()]], [[plain({ quantity: 2 })]]).sent[0].components, [stock({ quantity: 2 })]);
    const order = { id: 'A', status: 'OPEN', items: [{ id: 'L0', components: [stock()] }] };
    const cheap = () => [{ id: 'L0', components: [plain({ source: 'OUTSOURCING', unitCost: 10 })] }];
    assert.equal(owedPartsRefusal(order, cheap()), null);
    const request = cheap();
    putBackLinks(order.items, request);
    assert.ok(owedPartsRefusal(order, request));
    request[0].components[0].unitCost = 100;
    putBackLinks(order.items, request);
    assert.equal(owedPartsRefusal(order, request), null, 'judged again after a correction');
});

test('odd values never throw', () => {
    const bare = Object.create(null);
    const odd = [bare, {}, [], null, true, NaN, { toString: null }, 'x', 0, -1];
    for (const f of ['description', 'componentNumber', 'quantity', 'unitCost', 'taxPercent', 'supplierId', 'poNumber', 'source', 'status', 'id',
        'allocatedFromStockOrderId']) {
        // An id without a text form is left out: the shared pairing rule (pairLinesAndParts) throws on it, before this fix too.
        const values = f === 'id' ? odd.filter((v) => v === null || typeof v !== 'object' || typeof v.toString === 'function') : odd;
        for (const v of values) for (const [was, now] of [[stock({ [f]: v }), other({ unitCost: 1 })], [stock(), plain({ unitCost: 1, [f]: v })]]) {
            const order = { id: 'A', status: 'OPEN', items: [null, { id: 'L', components: [null, was] }] };
            const sent = [7, { id: 'L', components: [now, 'x'] }, { id: bare, components: {} }];
            assert.doesNotThrow(() => { putBackLinks(order.items, sent); owedPartsRefusal(order, sent); }, f);
        }
    }
    for (const v of [undefined, null, 5, 'x', [null], [{}]]) assert.doesNotThrow(() => { putBackLinks(v, v); owedPartsRefusal({ items: v }, v); });
});

test('the finding counts for one request only, also on a cancelled record', () => {
    for (const status of ['REJECTED', 'OPEN']) {
        const stored = [{ id: 'L0', components: [stock()] }];
        const sent = [{ id: 'L0', components: [plain({ source: 'OUTSOURCING', unitCost: 10 })] }];
        putBackLinks(stored, sent);
        assert.equal(owedPartsRefusal({ id: 'A', status, items: stored }, sent) === null, status === 'REJECTED', status);
        // The same part objects again, now on their own for the open order, also when it holds just these values.
        assert.equal(owedPartsRefusal({ id: 'A', status: 'OPEN', items: stored }, sent), null, status + ', on its own');
        assert.equal(owedPartsRefusal({ id: 'A', status: 'OPEN', items: copy(sent) }, sent), null, status + ', nothing changed');
        putBackLinks(stored, sent);
        assert.ok(owedPartsRefusal({ id: 'A', status: 'OPEN', items: stored }, sent), status + ', judged again');
    }
});

test('a large line of parts of the same name with crossed prices and taxes is judged quickly', () => {
    const count = 900;
    const parts = (make) => Array.from({ length: count }, (_, i) => make(i));
    const was = parts((i) => stock({ unitCost: 100 + i, taxPercent: count - i }));
    const crossed = parts((i) => plain({ unitCost: 100 + ((i * 7) % count), taxPercent: (i * 13) % count, status: 'NEW' }));
    // The measure is a line of the same size with prices in one order, so a slow machine does not matter.
    const straight = parts((i) => plain({ unitCost: 99 + i, source: 'OUTSOURCING' }));
    const evenly = parts((i) => stock({ unitCost: 100 + i }));
    const time = (stored, sent) => {
        const start = process.cpuUsage();
        const result = judge(stored, sent);
        const used = process.cpuUsage(start);
        return { result, ms: (used.user + used.system) / 1000 };
    };
    time(evenly, straight);
    const simple = time(evenly, straight);
    const hard = time(was, crossed);
    assert.ok(simple.result);
    assert.ok(hard.result);
    assert.ok(hard.ms < 4 * simple.ms, `${Math.round(hard.ms)} ms against ${Math.round(simple.ms)} ms`);
});

test('a chain of 4000 parts that each have to move on by one is followed to its end', () => {
    // Asked directly: a request with that many parts of one name needs more memory than a test should take.
    const count = 4000;
    const holders = Array.from({ length: count }, (_, at) => ({ at }));
    const askers = Array.from({ length: count - 1 }, (_, at) => ({ first: at, last: at + 1 }));
    const [late, tooLate] = [{ first: 0, last: 0 }, { first: 0, last: 0 }]; // all others must move on for the first, none can for the second
    const left = settle([...askers, late, tooLate], holders, (a, h) => h.at >= a.first && h.at <= a.last);
    assert.equal(left.length, 1);
    assert.equal(left[0], tooLate);
    assert.ok([...askers, late, ...holders].every((d) => d.used));
    assert.ok(!tooLate.used);
});
