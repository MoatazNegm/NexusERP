// t224: shared/orderInvoices.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { issueInvoice, voidInvoice, correctInvoice, valueRefusal, keepOldInvoice, invoicesOf, invoiceState, dueOf, isServiceOnly, addDays, daysBetween, DEFAULT_NET_DAYS, MAX_NET_DAYS } from '../shared/orderInvoices.js';
import { orderFigures } from '../shared/invoiceParts.js';

const line = (more) => ({ id: 'l1', description: 'Pump', unit: 'pcs', quantity: 10, pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', ...more });
const order = (more = {}) => ({ id: 'o1', status: 'WAITING_SUPPLIERS', currency: 'L.E.', orderDate: '2026-12-01', logs: [], items: [line()], ...more });
const two = (more) => order({ items: [line(), line({ id: 'l2', description: 'Service kit', taxPercent: 0 })], ...more });
let n = 0;
const ctx = (more = {}) => ({ today: '2027-01-04', now: '2027-01-04T09:00:00.000Z', user: 'fin1', rate: 1, status: 'WAITING_SUPPLIERS', single: false, locked: false, random: () => ((n = (n + 7) % 1000) + 0.5) / 1000, ...more });
const u = (qty, lineId = 'l1') => ({ lines: [{ lineId, qty }] });
const good = (r) => { assert.equal(r.ok, true, r.error); return r; };
const same = (o, fn, status = 400, ...words) => {
    const before = structuredClone(o), r = fn(o);
    assert.equal(r.ok, false); assert.equal(r.status, status, r.error);
    assert.match(r.error, /^Refused: [^]*Nothing was changed\.$/); assert.match(r.errorAr, /^مرفوض: /); assert.match(r.errorAr, /[\u0600-\u06ff]{3}/);
    for (const w of words) { assert.ok(r.error.includes(w), `${w}: ${r.error}`); assert.ok(r.errorAr.includes(w), `${w}: ${r.errorAr}`); }
    assert.deepEqual(o, before); return r;
};
const c = (x) => Math.round(x * 100), sum = (o, k) => o.invoices.reduce((s, i) => s + c(i[k]), 0);

test('A1 three parts, then nothing is left', () => {
    const o = order(), a = good(issueInvoice(o, u(5), ctx())), b = good(issueInvoice(o, u('3'), ctx())), d = good(issueInvoice(o, {}, ctx()));
    assert.deepEqual([a, b, d].map(x => [x.invoice.amount, x.full]), [[570, false], [342, false], [228, true]]);
    assert.deepEqual([a.invoice.net, a.invoice.vat, a.invoice.wht], [500, 70, 5]); assert.deepEqual(a.invoice.parts, [{ lineId: 'l1', description: 'Pump', unit: 'pcs', qty: 5, pricePerUnit: 100, taxPercent: 14, net: 500, vat: 70, wht: 5 }]);
    for (const k of ['id', 'number', 'amount', 'net', 'vat', 'wht', 'parts', 'rate', 'netLE', 'vatLE', 'grossLE', 'issueDate', 'netDays', 'dueDate', 'issuedAt', 'user']) assert.ok(k in a.invoice, k);
    same(o, x => issueInvoice(x, {}, ctx()), 400, a.invoice.number, d.invoice.number); same(o, x => issueInvoice(x, u(1), ctx()));
    assert.equal(o.invoiceNumber, o.invoices.map(i => i.number).join(', ')); assert.deepEqual([o.invoiceCurrency, o.invoiceRate, o.invoiceNetLE, o.invoiceVatLE, o.invoiceGrossLE], ['L.E.', 1, 1000, 140, 1140]);
    assert.equal(o.status, 'WAITING_SUPPLIERS'); assert.deepEqual(o.logs, []);
});
test('A2 mixed tax: each invoice has the tax of its own lines; what the customer keeps back', () => {
    const o = two({ appliesWithholdingTax: true }), a = good(issueInvoice(o, u(10), ctx())).invoice; assert.deepEqual([a.amount, a.net, a.vat, a.wht], [1140, 1000, 140, 10]); assert.deepEqual(dueOf(o, a), { wht: 10, toPay: 1130 }); assert.deepEqual(dueOf({ ...o, appliesWithholdingTax: false }, a), { wht: 0, toPay: 1140 });
    const s = invoiceState(o); assert.deepEqual([s.value.gross, s.value.wht, s.invoiced, s.open, s.full], [2140, 20, 1140, 1000, false]); assert.deepEqual(s.lines.map(l => [l.lineId, l.invoiced, l.open]), [['l1', 10, 0], ['l2', 0, 10]]); assert.deepEqual(Object.keys(s.value).sort(), ['currency', 'gross', 'net', 'vat', 'wht']);
    const b = good(issueInvoice(o, null, ctx())).invoice; assert.deepEqual([b.amount, b.vat, b.wht], [1000, 0, 10]); assert.equal(invoiceState(o).full, true);
});
test('A3 quantities that are not allowed', () => {
    const o = two(); good(issueInvoice(o, u(4), ctx())); same(o, x => issueInvoice(x, u(7), ctx()), 400, 'Pump', '7', '6'); const seen = new Set();
    for (const lines of [u(7).lines, u(1.5).lines, u(-1).lines, u('x').lines, u(1, 'zz').lines, [...u(1).lines, ...u(1).lines], u(0).lines, 'all', [null], 5]) seen.add(same(o, x => issueInvoice(x, { lines }, ctx())).error); assert.ok(seen.size >= 6, 'own words for each');
    same(order({ items: [line({ description: undefined })] }), x => issueInvoice(x, u(11), ctx()), 400, 'l1', '11', '10'); same(order(), x => issueInvoice(x, { lines: [] }, ctx()), 400); for (const lines of [undefined, null]) assert.equal(good(issueInvoice(order(), { lines }, ctx())).invoice.amount, 1140);
    same(order({ items: [] }), x => issueInvoice(x, {}, ctx())); same(order({ items: [line({ alteredQty: 0 })] }), x => issueInvoice(x, {}, ctx())); same(order({ items: [line({ pricePerUnit: 0 })] }), x => issueInvoice(x, {}, ctx()));
});
test('A4 the amount is a check', () => {
    const o = order(); same(o, x => issueInvoice(x, { ...u(5), amount: 571 }, ctx()), 409, '570.00', '571.00'); same(o, x => issueInvoice(x, { amount: 570 }, ctx()), 409); good(issueInvoice(o, { ...u(5), amount: 570 }, ctx())); good(issueInvoice(o, { amount: '570.00' }, ctx())); assert.equal(o.invoices.length, 2);
});
test('A5 other currency: L.E. at the rate of the day; with one rate the L.E. sums tie', () => {
    const o = order({ currency: 'USD' }), a = good(issueInvoice(o, u(1), ctx({ rate: 47.3 }))).invoice; good(issueInvoice(o, {}, ctx({ rate: 50 }))); assert.equal(a.grossLE, 5392.2); assert.equal(c(a.vatLE), c(a.grossLE) - c(a.netLE)); assert.equal(o.invoices[1].grossLE, 51300); assert.equal(o.invoiceRate, 50); assert.equal(o.invoiceGrossLE, 56692.2); assert.equal(o.invoiceCurrency, 'L.E.');
    const p = order({ currency: 'USD', items: [line({ quantity: 7, pricePerUnit: 3.33 })] }), at = () => ctx({ rate: 47.337 }); for (const q of [1, 2, 1, 1]) good(issueInvoice(p, u(q), at())); good(issueInvoice(p, {}, at())); const v = orderFigures(p);
    assert.equal(sum(p, 'grossLE'), Math.round(v.gross * 47.337 * 100)); assert.equal(sum(p, 'netLE'), Math.round(v.net * 47.337 * 100)); assert.equal(c(p.invoiceGrossLE), sum(p, 'grossLE'));
});
test('B1 due date: default, days, date, the issue day itself', () => {
    const i = good(issueInvoice(order(), {}, ctx())).invoice; assert.deepEqual([i.issueDate, i.netDays, i.dueDate], ['2027-01-04', 30, '2027-02-03']); assert.deepEqual([DEFAULT_NET_DAYS, MAX_NET_DAYS], [30, 3650]);
    const f = (ask, day) => good(issueInvoice(order(), ask, ctx(day ? { today: day } : {}))).invoice;
    assert.equal(f({ netDays: 45 }).dueDate, '2027-02-18'); assert.equal(f({ netDays: '0' }).dueDate, '2027-01-04'); assert.equal(f({ dueDate: '2027-01-04' }).netDays, 0);
    assert.equal(f({ dueDate: '2027-04-04' }).netDays, 90); assert.equal(f({ netDays: 90, dueDate: '2027-04-04' }).netDays, 90);
    assert.equal(f({ netDays: 1 }, '2028-02-28').dueDate, '2028-02-29'); assert.equal(f({ netDays: 3650 }).netDays, 3650); assert.equal(f({ netDays: null, dueDate: '' }).netDays, 30);
});
test('B2 due date: refused ones', () => {
    for (const ask of [{ dueDate: '2027-01-03' }, { dueDate: '2027-02-30' }, { dueDate: '03/02/2027' }, { dueDate: 20270203 }, { netDays: -1 }, { netDays: 1.5 }, { netDays: 'soon' }, { netDays: 3651 }, { dueDate: '2099-01-01' }, { netDays: 30, dueDate: '2027-04-04' }, { netDays: {} }]) same(order(), x => issueInvoice(x, ask, ctx()));
    assert.equal(addDays('2027-03-27', 2), '2027-03-29'); assert.equal(daysBetween('2027-10-30', '2027-11-01'), 2);
});
test('B3 any status but cancelled; the next status', () => {
    for (const status of ['LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN', 'IN_HOLD', 'WAITING_SUPPLIERS', 'MANUFACTURING', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED', 'INVOICED']) assert.equal(good(issueInvoice(order({ status }), {}, ctx({ status }))).nextStatus, null, status);
    for (const status of ['IN_PRODUCT_HUB', 'ISSUE_INVOICE']) {
        const o = order({ status }); assert.equal(good(issueInvoice(o, u(1), ctx({ status }))).nextStatus, null); assert.equal(o.invoiceNumber, undefined); assert.equal('invoiceGrossLE' in o, false);
        assert.equal(good(issueInvoice(o, {}, ctx({ status }))).nextStatus, 'INVOICED'); assert.equal(o.status, status);
    }
    same(order({ status: 'REJECTED' }), x => issueInvoice(x, {}, ctx({ status: 'REJECTED' })));
});
test('C1 two people: the second one sees that the order changed', () => {
    const o = order(), seen = invoiceState(o).seen; assert.equal(typeof seen, 'string'); assert.equal(invoiceState(structuredClone(o)).seen, seen); good(issueInvoice(o, { ...u(6), seen }, ctx({ user: 'a' })));
    same(o, x => issueInvoice(x, { ...u(6), seen }, ctx({ user: 'b' })), 409, '456.00'); same(o, x => issueInvoice(x, { ...u(1), seen }, ctx()), 409); same(o, x => issueInvoice(x, { seen }, ctx()), 409); same(o, x => issueInvoice(x, u(6), ctx()));
    good(issueInvoice(o, { ...u(4), seen: invoiceState(o).seen }, ctx())); assert.equal(o.invoices.length, 2);
    const p = order(), s = invoiceState(p).seen; for (const m of [{ pricePerUnit: 101 }, { taxPercent: 5 }, { quantity: 11 }]) assert.notEqual(invoiceState(order({ items: [line(m)] })).seen, s);
});
test('C2 the same request twice', () => {
    const o = order({ status: 'ISSUE_INVOICE' }), cx = () => ctx({ status: 'ISSUE_INVOICE' }), a = good(issueInvoice(o, { requestId: 'r1' }, cx())), snap = structuredClone(o);
    const b = good(issueInvoice(o, { requestId: 'r1', lines: 'x', amount: 5, seen: 'old' }, cx())); assert.equal(b.repeated, true); assert.equal(b.invoice.number, a.invoice.number); assert.equal(b.nextStatus, null); assert.deepEqual(o, snap);
    good(voidInvoice(o, { reason: 'wrong' }, cx())); same(o, x => issueInvoice(x, { requestId: 'r1' }, cx()), 409); good(issueInvoice(o, { requestId: 'r2' }, cx()));
});
test('C3 numbers are never used twice', () => {
    const fixed = (more) => ctx({ random: () => 0.0071, ...more }), o = order(), seen = new Set(['INV-270104-000']);
    const nums = [1, 2, 3].map(() => good(issueInvoice(o, u(1), fixed({ isTaken: x => seen.has(x) }))).invoice.number); assert.deepEqual(nums, ['INV-270104-007', 'INV-270104-001', 'INV-270104-002']);
    good(voidInvoice(o, { invoiceId: nums[0], reason: 'x' }, fixed())); assert.notEqual(good(issueInvoice(o, u(1), fixed())).invoice.number, nums[0]);
    assert.match(good(issueInvoice(order(), {}, fixed({ isTaken: x => /^INV-270104-\d{3}$/.test(x) }))).invoice.number, /^INV-270104-\d{4,}$/); const ids = good(issueInvoice(order(), {}, fixed())).invoice; assert.equal(ids.id, 'inv_' + ids.number);
});
const old = (more) => order({ invoiceNumber: 'INV-261115-321', invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: 1000, invoiceVatLE: 140, invoiceGrossLE: 1140, ...more });
test('D1 an order from before', () => {
    const o = old({ logs: [{ timestamp: '2026-11-16T23:30:00.000Z', message: 'Official Tax Invoice Generated: INV-261115-321 (x)' }, null] }), snap = structuredClone(o), [i] = invoicesOf(o); assert.deepEqual(o, snap);
    assert.deepEqual([i.id, i.number, i.amount, i.net, i.vat, i.wht, i.issueDate, i.netDays, i.dueDate], ['old-INV-261115-321', 'INV-261115-321', 1140, 1000, 140, 10, '2026-11-16', 30, '2026-12-16']); assert.deepEqual(i.parts.map(p => [p.lineId, p.qty, p.net, p.vat, p.wht]), [['l1', 10, 1000, 140, 10]]);
    assert.equal(invoicesOf(o, () => '2026-11-17')[0].issueDate, '2026-11-17'); assert.equal(invoicesOf(old())[0].issueDate, '2026-11-15'); assert.equal(invoicesOf(old({ invoiceNumber: 'A-1' }))[0].issueDate, '2026-12-01');
    assert.equal(invoicesOf(old({ invoiceNumber: 'A-1', orderDate: 'x', dataEntryTimestamp: '2026-12-05T10:00:00Z' }))[0].issueDate, '2026-12-05'); assert.equal(invoicesOf(order({ invoiceNumber: 'A-1' }))[0].amount, 1140);
    const usd = invoicesOf(old({ currency: 'USD', invoiceRate: 50, invoiceNetLE: 50000, invoiceVatLE: 7000, invoiceGrossLE: 57000 }))[0]; assert.equal(usd.amount, 1140); assert.equal(usd.grossLE, 57000); assert.equal(invoiceState(o).full, true); same(o, x => issueInvoice(x, {}, ctx()));
});
test('D2 stored figures of an old invoice stay when the lines are worth something else', () => {
    const o = old({ items: [line({ quantity: 20 }), line({ id: 'l2', quantity: 10, taxPercent: 0 }), line({ id: 'l3', alteredQty: 0 })] }), s = invoiceState(o), [i] = s.invoices; assert.deepEqual([i.amount, i.net, i.vat, i.wht], [1140, 1000, 140, 10]); assert.deepEqual(i.parts.map(p => [p.lineId, p.qty, p.net, p.vat]), [['l1', 20, 666.67, 140], ['l2', 10, 333.33, 0]]);
    assert.deepEqual([s.full, s.open, s.value.gross], [true, 2140, 3280]); const z = invoicesOf(old({ items: [line({ taxPercent: 0 })] }))[0]; assert.equal(z.parts[0].vat, 140);
});
test('D3 an order from before that grows: the old invoice keeps its lines, the new ones can be invoiced', () => {
    const b = old(), a = structuredClone(b); assert.equal(keepOldInvoice(b, a), false); assert.equal('invoices' in a, false); a.items[0].quantity = 12; a.items.push(line({ id: 'l2', taxPercent: 0 })); const bs = structuredClone(b); assert.equal(keepOldInvoice(b, a), true); assert.deepEqual(b, bs); assert.equal(a.invoices[0].number, 'INV-261115-321');
    assert.deepEqual(invoiceState(a).lines.map(l => l.open), [2, 10]); good(issueInvoice(a, u(2), ctx())); assert.equal(a.invoiceNumber, a.invoices.map(i => i.number).join(', '), 'a header that was there stays'); assert.equal(a.invoiceGrossLE, 1368); assert.equal(keepOldInvoice(a, order()), false);
    good(voidInvoice(a, { invoiceId: a.invoices[1].id, reason: 'x' }, ctx())); assert.equal(a.invoiceNumber, undefined); assert.equal(invoicesOf(a).length, 1);
    const s = old({ items: [line({ productionType: 'OUTSOURCING' })] }), t = structuredClone(s); t.items[0].quantity = 3; assert.equal(keepOldInvoice(s, t), false); assert.equal(keepOldInvoice(order(), a), false); for (const [x, y] of [[null, a], [b, null]]) assert.equal(keepOldInvoice(x, y), false);
    for (const m of [{ pricePerUnit: 90 }, { taxPercent: 0 }]) { const y = old({ items: [line(m)] }); assert.equal(keepOldInvoice(old(), y), true); } const w = old({ items: [line({ description: 'Other', productionType: 'MANUFACTURING' })] }); assert.equal(keepOldInvoice(old(), w), false);
});
test('D4 list entries without a due date', () => { const o = order({ invoices: [{ id: 'a', number: 'INV-1', amount: 10, issueDate: '2027-01-01' }, null] }); assert.deepEqual(invoicesOf(o).map(i => [i.issueDate, i.dueDate, i.netDays]), [['2027-01-01', '2027-01-31', 30]]); });
test('E1 void: which one, why, open again, kept whole', () => {
    const o = order({ voidedInvoices: [{ invoiceNumber: 'INV-0' }] }), a = good(issueInvoice(o, { ...u(6), netDays: 10, requestId: 'q' }, ctx())).invoice, whole = structuredClone(a); good(issueInvoice(o, {}, ctx()));
    for (const ask of [undefined, {}, { invoiceId: a.id }, { invoiceId: a.id, reason: '  ' }, { invoiceId: a.id, reason: 'x'.repeat(501) }, { reason: 'why' }]) same(o, x => voidInvoice(x, ask, ctx()));
    same(o, x => voidInvoice(x, { invoiceId: 'nope', reason: 'why' }, ctx()), 409); same(o, x => voidInvoice(x, { invoiceId: a.id, reason: 'why' }, ctx({ locked: true })));
    for (const status of ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']) same(o, x => voidInvoice(x, { invoiceId: a.id, reason: 'why' }, ctx({ status })));
    const r = good(voidInvoice(o, { invoiceId: a.number, reason: ' why ' }, ctx({ status: 'INVOICED' }))); assert.equal(r.nextStatus, 'ISSUE_INVOICE'); assert.equal(r.invoice.id, a.id);
    assert.deepEqual(o.voidedInvoices, [{ invoiceNumber: 'INV-0' }, { invoiceNumber: a.number, id: a.id, amount: 684, invoiceNetLE: 600, invoiceVatLE: 84, invoiceGrossLE: 684, issueDate: '2027-01-04', dueDate: '2027-01-14', requestId: 'q', voidedAt: ctx().now, user: 'fin1', reason: 'why', invoice: whole }]);
    assert.equal(o.invoiceNumber, undefined); assert.equal(invoiceState(o).lines[0].open, 6); assert.equal(good(voidInvoice(o, { reason: 'too' }, ctx())).nextStatus, null); assert.equal('invoices' in o, false); assert.equal(invoicesOf(o).length, 0); assert.equal(o.voidedInvoices.length, 3);
    same(o, x => voidInvoice(x, { reason: 'why' }, ctx())); assert.equal(good(issueInvoice(o, {}, ctx())).invoice.amount, 1140);
    const p = old(); good(voidInvoice(p, { reason: 'r' }, ctx({ status: 'INVOICED' }))); assert.equal(p.voidedInvoices[0].invoice.grossLE, 1140); assert.equal(p.voidedInvoices[0].invoice.parts[0].qty, 10); assert.equal(invoicesOf(p).length, 0);
});
test('E2 correct: only after the goods left, credit note, same place, quantities', () => {
    const o = order({ status: 'DELIVERED', creditNotes: [{ creditNoteNumber: 'CN-0' }] }), late = (m) => ctx({ status: 'DELIVERED', today: '2027-01-20', now: '2027-01-20T08:00:00.000Z', ...m });
    const a = good(issueInvoice(o, u(5), ctx())).invoice, b = good(issueInvoice(o, u(3), ctx())).invoice, whole = structuredClone(a), ask = (m) => ({ invoiceId: a.id, reason: 'r', ...m });
    same(o, x => correctInvoice(x, ask(), ctx())); same(o, x => correctInvoice(x, ask(u(8)), late()), 400, 'Pump', '8', '7'); same(o, x => correctInvoice(x, ask({ dueDate: '2027-01-19' }), late())); same(o, x => correctInvoice(x, ask({ ...u(4), amount: 1 }), late()), 409);
    same(o, x => correctInvoice(x, { invoiceId: a.id }, late())); same(o, x => correctInvoice(x, { reason: 'r' }, late())); same(o, x => correctInvoice(x, ask(), late({ locked: true }))); same(o, x => correctInvoice(x, ask({ invoiceId: 'gone' }), late()), 409);
    const r = good(correctInvoice(o, ask({ ...u(4), amount: 456 }), late())); assert.deepEqual([r.invoice.amount, r.invoice.issueDate, r.invoice.dueDate, r.replaced.id, r.nextStatus], [456, '2027-01-20', '2027-02-03', a.id, null]);
    assert.deepEqual(o.invoices.map(i => i.id), [r.invoice.id, b.id]); assert.match(r.creditNoteNumber, /^CN-270120-\d{3}$/);
    assert.deepEqual(o.creditNotes, [{ creditNoteNumber: 'CN-0' }, { creditNoteNumber: r.creditNoteNumber, invoiceNumber: a.number, invoiceCurrency: 'L.E.', invoiceRate: 1, netLE: 500, vatLE: 70, grossLE: 570, parts: whole.parts, issuedAt: late().now, user: 'fin1', reason: 'r', correctedInvoiceNumber: r.invoice.number }]);
    assert.equal(o.voidedInvoices[0].creditNoteNumber, r.creditNoteNumber); assert.equal(o.voidedInvoices[0].correctedBy, r.invoice.number); assert.deepEqual(o.voidedInvoices[0].invoice, whole);
    const l2 = good(correctInvoice(o, { invoiceId: b.id, reason: 'r' }, late({ today: '2027-03-01' }))).invoice; assert.equal(l2.parts[0].qty, 3, 'the same units'); assert.equal(l2.dueDate, '2027-03-31');
});
test('E3 prices set right after delivery: corrected one after the other, all adds up again', () => {
    const late = (m) => ctx({ status: 'DELIVERED', ...m }), o = order({ status: 'DELIVERED' }); good(issueInvoice(o, u(5), late())); good(issueInvoice(o, {}, late())); o.items[0].pricePerUnit = 120.01; assert.ok(o.invoiceNumber);
    good(correctInvoice(o, { invoiceId: o.invoices[0].id, reason: 'r' }, late())); assert.equal(o.invoices[0].net, 600.05); good(correctInvoice(o, { invoiceId: o.invoices[1].id, reason: 'r' }, late())); const v = orderFigures(o); for (const [k, w] of [['net', 'net'], ['vat', 'vat'], ['wht', 'wht'], ['amount', 'gross']]) assert.equal(sum(o, k), c(v[w])); assert.equal(c(o.invoiceGrossLE), c(v.gross));
    const p = order({ status: 'DELIVERED' }); good(issueInvoice(p, u(5), late())); assert.equal(good(correctInvoice(p, { reason: 'r' }, late())).invoice.amount, 1140, 'the only invoice: everything');
    const s = order({ items: [line({ productionType: 'OUTSOURCING' })] }); good(issueInvoice(s, {}, late({ single: true }))); s.items[0].quantity = 5; assert.equal(good(correctInvoice(s, { reason: 'r', ...u(1), amount: 5 }, late({ single: true }))).invoice.amount, 570); assert.equal(s.invoiceGrossLE, 570);
});
test('F1 service orders: one invoice for everything', () => {
    const o = order({ items: [line({ productionType: 'OUTSOURCING' })] }), one = (m) => ctx({ single: true, ...m }); assert.equal(isServiceOnly(o), true); assert.equal(isServiceOnly(order({ items: [line({ productionType: 'OUTSOURCING' }), line()] })), false); assert.equal(isServiceOnly(order({ items: [] })), false);
    const g = order({ items: [line({ productionType: 'OUTSOURCING' })] }); good(issueInvoice(g, {}, one())); g.items.push(line({ id: 'l2', productionType: 'OUTSOURCING' })); same(g, x => issueInvoice(x, {}, one())); assert.equal(g.invoices.length, 1); // grown later: still one invoice
    same(o, x => issueInvoice(x, u(1), one())); const r = good(issueInvoice(o, { ...u(10), netDays: 60 }, one({ status: 'RUNNING_OUTSOURCING_CONTRACT' }))); assert.equal(r.nextStatus, 'INVOICED'); assert.equal(r.invoice.netDays, 60);
    same(o, x => issueInvoice(x, {}, one())); const grown = structuredClone(o); grown.items[0].quantity = 20; same(grown, x => issueInvoice(x, {}, one())); assert.equal(good(issueInvoice(order(), {}, one({ status: 'DELIVERED' }))).nextStatus, null);
});
test('G1 what an invoiced order may become', () => {
    const b = two(); good(issueInvoice(b, u(5), ctx())); const as = (...items) => ({ ...structuredClone(b), items }), l2 = b.items[1], no = (r, ...w) => { assert.equal(r?.ok, false); assert.equal(r.status, 400); for (const x of w) { assert.ok(r.error.includes(x), r.error); assert.ok(r.errorAr.includes(x), r.errorAr); } assert.match(r.error, /[Vv]oid/); };
    assert.equal(valueRefusal(b, as(line({ quantity: 5 }), l2)), null); assert.equal(valueRefusal(b, as(line({ alteredQty: 5 }))), null, 'a line without invoices may go'); no(valueRefusal(b, as(line({ quantity: 4 }), l2)), 'Pump', '4', '5'); no(valueRefusal(b, as(l2)), 'Pump', '5'); no(valueRefusal(b, as()), 'Pump');
    no(valueRefusal(b, as(line({ pricePerUnit: 101 }), l2)), 'Pump'); no(valueRefusal(b, as(line({ taxPercent: 5 }), l2)), 'Pump'); assert.equal(valueRefusal(b, as(line(), { ...l2, pricePerUnit: 1, taxPercent: 5 })), null); assert.equal(valueRefusal(b, as(line({ quantity: 50, description: 'x' }))), null);
    assert.equal(valueRefusal(b, { ...as(line(), l2), currency: 'USD' })?.ok, false); assert.equal(valueRefusal(b, { ...as(line(), l2), currency: undefined }), null); assert.ok(valueRefusal(b, { items: [line({ quantity: 1 }), l2] }), 'the invoices of the stored order count');
    assert.equal(valueRefusal(order(), order({ items: [] })), null); assert.equal(valueRefusal(null, order()), null); assert.equal(valueRefusal(order(), null), null);
    const s = old({ items: [line({ productionType: 'OUTSOURCING' })] }); assert.equal(valueRefusal(s, { ...s, items: [] }), null); assert.ok(valueRefusal(old(), old({ items: [line({ quantity: 9 })] })), 'an invoice from before counts too');
});
test('G2 after the goods left the price may be set right, but not below what is invoiced', () => {
    const b = order(); good(issueInvoice(b, u(5), ctx())); const as = (m) => ({ ...structuredClone(b), items: [line(m)] });
    for (const status of ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']) { assert.equal(valueRefusal(b, as({ pricePerUnit: 120 }), { status }), null); assert.equal(valueRefusal(b, as({ pricePerUnit: 50 }), { status }), null); const r = valueRefusal(b, as({ pricePerUnit: 49 }), { status }); assert.ok(r.error.includes('558.60') && r.error.includes('570.00'), r.error); assert.ok(r.errorAr.includes('570.00')); assert.ok(valueRefusal(b, as({ quantity: 4, pricePerUnit: 200 }), { status })); }
    assert.ok(valueRefusal(b, as({ pricePerUnit: 120 }), { status: 'INVOICED' })); const wrong = as({ quantity: 2 }); assert.equal(valueRefusal(wrong, { ...wrong, items: [line({ quantity: 3 })] }), null); assert.equal(valueRefusal(wrong, structuredClone(wrong)), null); assert.ok(valueRefusal(wrong, { ...wrong, items: [line({ quantity: 1 })] }));
});
test('H1 odd data never throws', () => {
    for (const o of [{}, { items: 'x', invoices: 'y', logs: 5, invoiceNumber: 7 }, { items: [{}], invoices: [{}, 1], voidedInvoices: [null], creditNotes: {} }]) {
        for (const f of [issueInvoice, voidInvoice, correctInvoice]) for (const ask of [undefined, null, {}, { reason: 5, amount: [], lines: {}, invoiceId: {}, seen: 4 }]) for (const status of ['DELIVERED', 'LOGGED', undefined]) assert.equal(typeof f(structuredClone(o), ask, ctx({ status })).ok, 'boolean');
        valueRefusal(o, {}); keepOldInvoice(structuredClone(o), {}); }
});
test('Z1 random orders: never more than ordered, a full order ties to the cent', () => {
    let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let k = 0; k < 400; k++) {
        const o = order({ items: Array.from({ length: 1 + rnd() * 4 | 0 }, (_, i) => line({ id: 'x' + i, quantity: 1 + rnd() * 9 | 0, pricePerUnit: 1 + Math.round(rnd() * 1e5) / 1000, taxPercent: [0, 5, 14][rnd() * 3 | 0] })) });
        for (let s = 0; s < 12; s++) {
            const w = rnd(), live = invoicesOf(o); if (w < 0.7) issueInvoice(o, { lines: o.items.map(l => ({ lineId: l.id, qty: rnd() * 5 | 0 })) }, ctx()); else if (w < 0.85 && live.length) good(voidInvoice(o, { invoiceId: live[rnd() * live.length | 0].id, reason: 'r' }, ctx())); else issueInvoice(o, {}, ctx());
            const v = orderFigures(o), st = invoiceState(o); for (const l of st.lines) assert.ok(l.invoiced <= l.qty); assert.ok(c(st.invoiced) <= c(v.gross)); for (const i of st.invoices) assert.equal(c(i.net) + c(i.vat), c(i.amount));
            if (st.full) { for (const [a, b] of [['net', 'net'], ['vat', 'vat'], ['wht', 'wht'], ['amount', 'gross']]) assert.equal(sum(o, a), c(v[b])); assert.deepEqual([c(o.invoiceNetLE), c(o.invoiceVatLE), c(o.invoiceGrossLE)], [c(v.net), c(v.vat), c(v.gross)]); } else assert.equal(o.invoiceNumber, undefined);
        }
    }
});

test('valueRefusal: an order invoiced in parts does not become an outsourcing order, one invoice for everything or none does not stop it', () => {
    const out = (o) => ({ ...o, items: o.items.map((l) => ({ ...l, productionType: 'OUTSOURCING' })) }), stop = (r) => { assert.equal(r.status, 400); assert.match(r.error, /^Refused: an outsourcing order has one invoice for everything.*Nothing was changed\.$/); assert.match(r.errorAr, /^مرفوض: /); };
    const o = order(); assert.equal(valueRefusal(o, out(o)), null, 'no invoice');
    const part = order(); good(issueInvoice(part, u(3), ctx())); stop(valueRefusal(part, out(part))); good(issueInvoice(part, u(7), ctx())); stop(valueRefusal(part, out(part)));
    const all = order(); good(issueInvoice(all, {}, ctx())); assert.equal(valueRefusal(all, out(all)), null, 'one for everything');
    const t = two(); good(issueInvoice(t, u(3), ctx())); assert.equal(valueRefusal(t, { ...t, items: [t.items[0], out(t).items[1]] }), null, 'one line of two'); stop(valueRefusal(t, out(t)));
});
test('an invoice from before is due after the payment days of its order, 30 when it has none; stored the same way', () => {
    const due = (extra) => { const i = invoicesOf(order({ status: 'INVOICED', invoiceNumber: 'INV-261201-777', ...extra }))[0]; return [i.netDays, i.dueDate]; };
    assert.deepEqual([due({ paymentSlaDays: 60 }), due({ paymentSlaDays: '45' }), due({ paymentSlaDays: 7 })], [[60, '2027-01-30'], [45, '2027-01-15'], [7, '2026-12-08']]);
    for (const none of [undefined, null, 0, '', -5, 1.5, 99999, 'soon', {}]) assert.deepEqual(due({ paymentSlaDays: none }), [30, '2026-12-31'], String(none));
    const o = order({ status: 'INVOICED', invoiceNumber: 'INV-261201-777', paymentSlaDays: 60 }), more = structuredClone(o); more.items.push({ ...more.items[0], id: 'new' }); keepOldInvoice(o, more);
    assert.deepEqual([more.invoices[0].id, more.invoices[0].netDays, more.invoices[0].dueDate], ['old-INV-261201-777', 60, '2027-01-30']);
    assert.equal(good(issueInvoice(order({ paymentSlaDays: 60 }), {}, ctx())).invoice.netDays, 30); // a new invoice: as before
});
