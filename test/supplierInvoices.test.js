// t260: shared/supplierInvoices.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { isLive, purchaseState, recordInvoice, cancelInvoice, purchaseChangeRefusal } from '../shared/supplierInvoices.js';
import { quote } from '../shared/invoiceParts.js';

const line = (lineId, qty, price, taxPercent = 14, more = {}) => ({ lineId, like: `l|${lineId}`, description: `Item ${lineId}`, unit: 'pcs', qty, price, taxPercent, ...more });
const po = (lines = [line('a', 10, 100)], more = {}) => ({ supplierId: 's1', supplierName: 'Supplier One', poNumber: 'PO-1', lines, ...more });
const ctx = (more = {}) => ({ id: 'x1', today: '2027-01-20', now: '2027-01-20T09:00:00.000Z', user: 'u', ...more });
const cents = (x) => Math.round(x * 100);
const total = (records, key) => records.reduce((s, r) => s + cents(r[key]), 0);
let ids = 0;
const add = (purchase, records, ask = {}, more = {}) => {
    const r = recordInvoice(purchase, records, { number: `F-${++ids}`, ...ask }, ctx({ id: `i${ids}`, ...more }));
    assert.equal(r.ok, true, r.error);
    return r.record;
};
const refused = (r, status, pattern) => {
    assert.equal(r.ok, false);
    assert.equal(r.status, status, r.error);
    assert.match(r.error, /^Refused: .*Nothing was changed\.$/s);
    assert.match(r.errorAr, /^مرفوض: /);
    if (pattern) assert.match(r.error, pattern);
};
const freeze = (x) => {
    if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); }
    return x;
};

test('the record has exactly the fields of the contract', () => {
    const r = add(po(), [], { number: '  F   7 ', lines: [{ lineId: 'a', qty: 4 }], file: ' scan.pdf ', requestId: ' q1 ' });
    assert.deepEqual(Object.keys(r), ['id', 'supplierId', 'supplierName', 'poNumber', 'number', 'amount', 'net', 'vat', 'parts', 'issueDate', 'netDays', 'dueDate', 'file', 'requestId', 'recordedAt', 'user']);
    assert.deepEqual([r.number, r.file, r.requestId, r.amount], ['F 7', 'scan.pdf', 'q1', 456]);
    assert.deepEqual(r.parts, [{ lineId: 'a', description: 'Item a', unit: 'pcs', qty: 4, pricePerUnit: 100, taxPercent: 14, net: 400, vat: 56, like: 'l|a' }]);
    const bare = add(po(), [], { file: '  ', requestId: '' });
    assert.equal('file' in bare, false);
    assert.equal('requestId' in bare, false);
});

test('the supplier number: required, 1 to 60 characters, taken once per supplier', () => {
    for (const number of [undefined, null, '', '   ', 'x'.repeat(61), {}, NaN]) refused(recordInvoice(po(), [], { number }, ctx()), 400, /number/);
    assert.equal(add(po(), [], { number: 'x'.repeat(60) }).number.length, 60);
    assert.equal(add(po(), [], { number: 42 }).number, '42');
    const first = add(po(), [], { number: 'AB 1', lines: [{ lineId: 'a', qty: 1 }] });
    const other = po(undefined, { poNumber: 'PO-2' });
    refused(recordInvoice(other, [first], { number: ' ab   1 ' }, ctx()), 400, /ab 1.*PO PO-1/);
    assert.equal(recordInvoice(po(undefined, { supplierId: 's2' }), [first], { number: 'AB 1' }, ctx()).ok, true);
    const cancelled = cancelInvoice([first], { invoiceId: first.id, reason: 'typo' }, ctx()).record;
    assert.equal(recordInvoice(other, [cancelled], { number: 'AB 1' }, ctx()).ok, true);
});

test('the issue date, and the days that count from it', () => {
    for (const issueDate of ['2027-01-21', '2027-02-30', '20-01-2027', 5, 'x'.repeat(200)]) {
        refused(recordInvoice(po(), [], { number: 'F', issueDate }, ctx()), 400, /issue date/);
    }
    const dated = add(po(), [], { issueDate: '2026-12-31' }, { termDays: 10 });
    assert.deepEqual([dated.issueDate, dated.netDays, dated.dueDate], ['2026-12-31', 10, '2027-01-10']);
    assert.equal(add(po(), []).issueDate, '2027-01-20');
    for (const termDays of [undefined, 0, -3, 3651, 2.5, '45']) assert.equal(add(po(), [], {}, { termDays }).netDays, 30);
    assert.equal(add(po(), [], {}, { termDays: 3650 }).netDays, 3650);
    assert.equal(add(po(), [], { netDays: 0 }, { termDays: 45 }).dueDate, '2027-01-20');
    assert.equal(add(po(), [], { issueDate: '2027-01-01', dueDate: '2027-01-05' }).netDays, 4);
    refused(recordInvoice(po(), [], { number: 'F', issueDate: '2027-01-10', dueDate: '2027-01-09' }, ctx()), 400, /before the issue date/);
    refused(recordInvoice(po(), [], { number: 'F', netDays: 3651 }, ctx()), 400, /whole number/);
});

test('lines, amount and seen are refused as on an order, and the text says PO', () => {
    const p = po();
    refused(recordInvoice(p, [], { number: 'F', lines: [] }, ctx()), 400, /no line/);
    refused(recordInvoice(p, [], { number: 'F', lines: [{ lineId: 'zz', qty: 1 }] }, ctx()), 400, /not on this PO\./);
    refused(recordInvoice(p, [], { number: 'F', lines: [{ lineId: 'a', qty: 11 }] }, ctx()), 400, /11 units asked, only 10/);
    refused(recordInvoice(p, [], { number: 'F', amount: 1 }, ctx()), 409, /screen showed/);
    refused(recordInvoice(po([line('a', 1, 0)]), [], { number: 'F' }, ctx()), 400, /the PO is worth nothing/);
    const full = add(p, []);
    refused(recordInvoice(p, [full], { number: 'G' }, ctx()), 400, /the PO is already invoiced/);
    refused(recordInvoice(p, [full], { number: 'G', seen: 'old' }, ctx()), 409, /already invoiced/);
    const long = po([line('a', 1, 5, 14, { description: 'the order '.repeat(20) })]);
    const r = recordInvoice(long, [], { number: 'F', lines: [{ lineId: 'a', qty: 2 }] }, ctx());
    refused(r, 400, /the order the order/);
    assert.ok(!r.error.includes('the order '.repeat(7)));
    assert.equal(add(long, []).parts[0].description.length, 200);
});

test('two people at once: the second one with the same screen is refused', () => {
    const p = po();
    const seen = purchaseState(p, []).seen;
    const first = add(p, [], { lines: [{ lineId: 'a', qty: 6 }], seen });
    refused(recordInvoice(p, [first], { number: 'G', lines: [{ lineId: 'a', qty: 6 }], seen }, ctx()), 409, /the PO has changed/);
    assert.equal(add(p, [first], { seen: purchaseState(p, [first]).seen }).amount, 456);
});

test('the same request again answers the first record', () => {
    const p = po();
    const first = add(p, [], { requestId: 'q', lines: [{ lineId: 'a', qty: 1 }] });
    const again = recordInvoice(p, [first], { requestId: 'q', number: '' }, ctx());
    assert.deepEqual([again.ok, again.repeated], [true, true]);
    assert.deepEqual(again.record, first);
    assert.notEqual(again.record, first);
    assert.equal(recordInvoice(po(undefined, { supplierId: 's2' }), [first], { requestId: 'q', number: 'Z' }, ctx()).repeated, false);
    const cancelled = cancelInvoice([first], { invoiceId: first.id, reason: 'r' }, ctx()).record;
    refused(recordInvoice(p, [cancelled], { requestId: 'q', number: 'Z' }, ctx()), 409);
});

test('three portions of a price like 33.33 add up to the cent', () => {
    for (const taxPercent of [0, 5, 14, 15.5]) {
        const p = po([line('a', 3, 33.33, taxPercent), line('b', 3, 0.05, taxPercent)]);
        const records = [];
        for (let i = 0; i < 3; i++) records.push(add(p, records, { lines: [{ lineId: 'a', qty: 1 }, { lineId: 'b', qty: 1 }] }));
        const state = purchaseState(p, records);
        for (const [key, of] of [['amount', state.value], ['net', state.net], ['vat', state.vat]]) assert.equal(total(records, key), cents(of), `${key} at ${taxPercent}`);
        assert.deepEqual([state.open, state.full], [0, true]);
    }
});

test('state and basis: the screen quotes the same figures', () => {
    const p = po([line('a', 3, 33.33), line('b', 2, 10, undefined)]);
    const first = add(p, [], { lines: [{ lineId: 'a', qty: 1 }] });
    const state = purchaseState(p, [first]);
    assert.equal(state.currency, 'L.E.');
    assert.equal(cents(state.invoiced) + cents(state.open), cents(state.value));
    assert.equal(state.invoices.length, 1);
    assert.equal(state.lines[0].open, 2);
    assert.equal(quote(state.basis, state.invoices).amount, add(p, [first]).amount);
});

test('no withholding anywhere', () => {
    assert.ok(!JSON.stringify(add(po(), [])).includes('wht'));
});

test('lines that got an id later: a record counts for the first line with the same like', () => {
    const old = po([line(undefined, 10, 100, 14, { like: 'm' })]);
    const first = add(old, [], { lines: [{ lineId: '#1', qty: 4 }] });
    const now = po([line('new', 10, 100, 14, { like: 'm' }), line('other', 2, 100, 14, { like: 'm' })]);
    const state = purchaseState(now, [first]);
    assert.equal(state.invoices[0].parts[0].lineId, 'new');
    assert.deepEqual([state.lines[0].open, state.lines[1].open], [6, 2]);
    assert.equal(first.parts[0].lineId, '#1');
    assert.equal(purchaseChangeRefusal([old], [now], [first]), null);
});

test('two old lines with one like never give more than the value', () => {
    const old = po([line(undefined, 5, 100, 14, { like: 'm' }), line(undefined, 5, 100, 14, { like: 'm' })]);
    const first = add(old, []);
    const now = po([line('x', 5, 100, 14, { like: 'm' }), line('y', 5, 100, 14, { like: 'm' })]);
    const gone = po([line('x', 5, 100, 14, { like: 'm' })], {});
    assert.equal(purchaseState(now, [first]).open, 0);
    const r = recordInvoice(po([...gone.lines, line('z', 5, 100, 14, { like: 'q' })]), [first], { number: 'G' }, ctx());
    refused(r, 400, /above its value/);
});

test('cancel keeps everything and counts nowhere', () => {
    const p = po();
    const first = freeze(add(p, [], { file: 'f' }));
    const r = cancelInvoice([first], { invoiceId: first.id, reason: '  wrong  ' }, ctx());
    assert.deepEqual(r.record, { ...first, cancelled: { at: '2027-01-20T09:00:00.000Z', user: 'u', reason: 'wrong' } });
    assert.deepEqual([isLive(first), isLive(r.record), isLive(null), isLive('x')], [true, false, false, false]);
    assert.equal(purchaseState(p, [r.record]).invoiced, 0);
    for (const reason of [undefined, '', '  ', 'x'.repeat(501), 5]) refused(cancelInvoice([first], { invoiceId: first.id, reason }, ctx()), 400);
    refused(cancelInvoice([first], { invoiceId: 'no', reason: 'r' }, ctx()), 404);
    refused(cancelInvoice([r.record], { invoiceId: first.id, reason: 'r' }, ctx()), 409);
});

test('changed purchases', () => {
    const before = po([line('a', 10, 100), line('b', 2, 50)]);
    const records = [add(before, [], { lines: [{ lineId: 'a', qty: 4 }] })];
    const change = (a, b = before.lines[1]) => purchaseChangeRefusal([before], [po([a, b].filter(Boolean))], records);
    const no = (answer, pattern) => {
        assert.deepEqual(Object.keys(answer), ['status', 'error', 'errorAr']);
        assert.equal(answer.status, 400);
        assert.match(answer.error, /^Refused: PO PO-1: .+\. Finance must cancel the supplier invoice first\. Nothing was changed\.$/);
        assert.match(answer.errorAr, /^مرفوض: /);
        assert.match(answer.error, pattern);
    };
    assert.equal(change(line('a', 4, 100)), null);
    assert.equal(change(line('a', 20, 100), null), null);
    assert.equal(change(line('a', 10, 100), line('b', 1, 999, 0)), null);
    no(change(line('a', 3, 100)), /Item a would have 3 units, 4 are invoiced/);
    no(change(null), /Item a would be gone/);
    no(change(line('a', 10, 101)), /price or tax/);
    no(change(line('a', 10, 100, 5)), /price or tax/);
    no(purchaseChangeRefusal([before], [], records), /PO would be gone/);
    no(purchaseChangeRefusal([before], [{ ...before, poNumber: 'PO-9' }], records), /PO would be gone/);
    no(purchaseChangeRefusal([before], [{ ...before, supplierId: 's9' }], records), /PO would be gone/);
    assert.equal(purchaseChangeRefusal([], [], records), null);
    const cancelled = cancelInvoice(records, { invoiceId: records[0].id, reason: 'r' }, ctx()).record;
    assert.equal(purchaseChangeRefusal([before], [], [cancelled]), null);
});

test('a removed line is not replaced by another line that was there', () => {
    const before = po([line('a', 10, 100, 14, { like: 'm' }), line('b', 10, 100, 14, { like: 'm' })]);
    const records = [add(before, [], { lines: [{ lineId: 'a', qty: 4 }] })];
    assert.match(purchaseChangeRefusal([before], [po([before.lines[1]])], records).error, /would be gone/);
});

test('what was wrong before is no reason to refuse, losing more units is', () => {
    const records = [add(po(), [], { lines: [{ lineId: 'a', qty: 8 }] })];
    const short = po([line('a', 5, 100)]);
    assert.equal(purchaseChangeRefusal([short], [short], records), null);
    assert.equal(purchaseChangeRefusal([short], [po([line('a', 6, 100)])], records), null);
    assert.match(purchaseChangeRefusal([short], [po([line('a', 4, 100)])], records).error, /would have 4 units, 8/);
});

test('a value below the invoices is refused', () => {
    const before = po();
    const records = [{ ...add(before, [], { lines: [{ lineId: 'a', qty: 1 }] }), amount: 5000 }];
    assert.match(purchaseChangeRefusal([before], [po([line('a', 2, 100)])], records).error, /would be worth 228\.00 L\.E\., its supplier invoices are 5000\.00 L\.E\. Finance/);
});

test('no input is changed and nothing throws', () => {
    const p = freeze(po());
    const records = freeze([add(p, [], { lines: [{ lineId: 'a', qty: 1 }] })]);
    const ask = freeze({ number: 'G', lines: [{ lineId: 'a', qty: 1 }] });
    assert.equal(recordInvoice(p, records, ask, freeze(ctx())).ok, true);
    purchaseState(p, records);
    purchaseChangeRefusal(freeze([p]), freeze([p]), records);
    const junk = [undefined, null, '', 'text', 0, 7, true, [], [null, 1, 'x'], {}, { lines: 'x' }, { lines: [null, {}, 3] }, { parts: [null, {}] }];
    for (const a of junk) {
        isLive(a);
        for (const b of junk) {
            purchaseState(a, b);
            cancelInvoice(a, b, b);
            purchaseChangeRefusal(a, b, a);
            purchaseChangeRefusal([p], a, b);
            for (const c of junk) {
                recordInvoice(a, b, c, c);
                recordInvoice(p, a, { number: 'Z', lines: b }, ctx());
            }
        }
    }
});

test('after a line got more units the last invoice still adds up to the cent', () => {
    const lines = [line('a', 1, 0.05, 5), line('b', 3, 1.005, 14)];
    const records = [add(po(lines), [])];
    const more = po([line('a', 2, 0.05, 5), lines[1]]);
    assert.equal(purchaseChangeRefusal([po(lines)], [more], records), null);
    records.push(add(more, records));
    const state = purchaseState(more, records);
    assert.equal(state.full, true);
    for (const [key, of] of [['amount', state.value], ['net', state.net], ['vat', state.vat]]) assert.equal(total(records, key), cents(of), key);
    assert.equal(cents(records[1].amount), records[1].parts.reduce((s, x) => s + cents(x.net) + cents(x.vat), 0));
});

test('random purchases:the invoices never go above the purchase, and full ones add up', () => {
    let seed = 20270101;
    const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const prices = [33.33, 0.01, 0.05, 1.005, 19.99, 100, 7.77, 0];
    for (let run = 0; run < 1500; run++) {
        const lines = Array.from({ length: 1 + random(4) }, (_, i) => line(`l${i}`, 1 + random(7), prices[random(prices.length)] || (i ? 0 : 3.33), [0, 5, 14, 15.5][random(4)]));
        const p = po(lines);
        const records = [];
        const check = () => {
            const state = purchaseState(p, records);
            const live = records.filter(isLive);
            for (const [key, of] of [['amount', state.value], ['net', state.net], ['vat', state.vat]]) {
                assert.ok(total(live, key) <= cents(of), `run ${run}: ${key} above`);
                if (state.full) assert.equal(total(live, key), cents(of), `run ${run}: ${key} does not add up`);
            }
        };
        for (let step = 0; step < 8; step++) {
            const live = records.filter(isLive);
            if (live.length && random(4) === 0) {
                const target = live[random(live.length)];
                records[records.indexOf(target)] = cancelInvoice(records, { invoiceId: target.id, reason: 'r' }, ctx()).record;
            } else {
                const open = purchaseState(p, records).lines.filter((l) => l.open > 0);
                const ask = open.filter(() => random(2)).map((l) => ({ lineId: l.lineId, qty: 1 + random(l.open) }));
                const r = recordInvoice(p, records, { number: `R-${step}`, ...(ask.length ? { lines: ask } : {}) }, ctx({ id: `r${step}` }));
                if (r.ok) records.push(r.record);
                else assert.doesNotMatch(r.error, /above its value/, `run ${run}`);
            }
            check();
        }
        const rest = recordInvoice(p, records, { number: 'LAST' }, ctx({ id: 'last' }));
        if (rest.ok) records.push(rest.record);
        else assert.doesNotMatch(rest.error, /above its value/, `run ${run}`);
        check();
    }
});
