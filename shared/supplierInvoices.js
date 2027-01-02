// The invoices a supplier sends us for one purchase. See DEVELOPMENT.md, task t260.
// Quantities, taxes, rounding, the due date and "somebody else was faster" are the rules of orderInvoices.js: a purchase is
// handed to it in the form of an order. Nothing given to these functions is changed, and no record is ever taken out of a list.
import { issueInvoice, invoiceState, addDays, daysBetween, DEFAULT_NET_DAYS, MAX_NET_DAYS } from './orderInvoices.js';
import { lineState, orderFigures } from './invoiceParts.js';
import { lineTax } from './newOrderInput.js';

const CURRENCY = 'L.E.';
const MAX_SHOWN = 60;

// ---------- small helpers ----------
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (Array.isArray(x) ? x : []);
const given = (x) => x !== undefined && x !== null && x !== '';
const textOf = (x) => (typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : '');
const cut = (x) => textOf(x).slice(0, MAX_SHOWN);
const num = (x) => {
    const n = typeof x === 'number' || (typeof x === 'string' && x.trim()) ? Number(x) : 0;
    return Number.isFinite(n) ? n : 0;
};
const cents = (x) => Math.round(num(x) * 100);
const totalCents = (entries, key) => entries.reduce((sum, e) => sum + cents(e[key]), 0);
const amountText = (c) => `${(c / 100).toFixed(2)} ${CURRENCY}`;
const copy = (x, seen = new Map()) => {
    if (x === null || typeof x !== 'object') return x;
    if (seen.has(x)) return seen.get(x);
    if (x instanceof Date) return new Date(x.getTime());
    const out = Array.isArray(x) ? new Array(x.length) : {};
    seen.set(x, out);
    for (const k of Object.keys(x)) Object.defineProperty(out, k, { value: copy(x[k], seen), writable: true, enumerable: true, configurable: true });
    return out;
};

const refuse = (status, en, ar) => ({ ok: false, status, error: `Refused: ${en} Nothing was changed.`, errorAr: `مرفوض: ${ar} لم يتغير شيء.` });
const unreadable = () => refuse(400, 'the PO or the request cannot be read.', 'تعذرت قراءة الطلب أو أمر الشراء.');

export const isLive = (record) => {
    try { return isObj(record) && !record.cancelled; } catch { return false; }
};

// ---------- the purchase as an order ----------
const sameSupplier = (a, b) => textOf(a?.supplierId) === textOf(b?.supplierId);
const samePurchase = (a, b) => sameSupplier(a, b) && textOf(a?.poNumber) === textOf(b?.poNumber);

// A line without a tax percent is taxed as a new line is. It is filled in here, as there is no stored order to write it into.
const itemOf = (line) => {
    if (!isObj(line)) return null;
    const qty = Math.max(0, num(line.qty));
    const missing = !given(line.taxPercent) || (typeof line.taxPercent === 'string' && !line.taxPercent.trim());
    return {
        id: textOf(line.lineId), description: textOf(line.description), unit: textOf(line.unit),
        quantity: qty, alteredQty: qty, pricePerUnit: line.price, taxPercent: missing ? lineTax(undefined).taxPercent : line.taxPercent,
    };
};
const orderOf = (purchase) => ({ currency: CURRENCY, supplierPo: true, items: list(purchase?.lines).map(itemOf) });

// the lines under the ids they have today
const linesOf = (purchase) => lineState(orderOf(purchase), []).map((l) => {
    const raw = purchase.lines[l.at];
    return { ...l, like: textOf(raw.like), realId: textOf(raw.lineId) === l.lineId && l.lineId !== '' };
});

// The line a part belongs to: the one with its id, else the first one with the same `like`.
// A place number ("#2", a line without an id) only counts while the `like` agrees.
const lineOfPart = (lines, part) => {
    const id = textOf(part?.lineId), like = textOf(part?.like);
    const byId = lines.find((l) => l.lineId === id && (l.realId || !like || l.like === like));
    return byId || (like ? lines.find((l) => l.like === like) : undefined);
};

// copies of the live records of this purchase, their parts on the line ids of today
const recordsOf = (purchase, records) => {
    if (!isObj(purchase)) return [];
    const lines = linesOf(purchase);
    return list(records).filter((r) => isLive(r) && samePurchase(r, purchase)).map((r) => {
        const out = copy(r);
        for (const part of list(out.parts)) {
            if (!isObj(part)) continue;
            const line = lineOfPart(lines, part);
            if (line) part.lineId = line.lineId;
            // an id that now stands for another line must not be counted for it
            else if (lines.some((l) => l.lineId === textOf(part.lineId))) part.lineId = '';
        }
        return out;
    });
};

// ---------- state ----------
export const purchaseState = (purchase, records) => {
    let order = { currency: CURRENCY, supplierPo: true, items: [] };
    let invoices = [];
    try {
        order = orderOf(purchase);
        invoices = recordsOf(purchase, records);
    } catch { /* what cannot be read counts as empty */ }
    const state = invoiceState({ ...order, invoices });
    return {
        currency: CURRENCY, value: state.value.gross, net: state.value.net, vat: state.value.vat,
        invoiced: state.invoiced, open: state.open, full: state.full, seen: state.seen, lines: state.lines,
        invoices,
        basis: { currency: CURRENCY, supplierPo: true, items: order.items },
    };
};

// ---------- the last cents ----------
// adds `delta` cents to the `key` of the parts; parts that have such a figure already come first. A part goes below 0 only
// when all of them together hold less than is to be taken off.
const spread = (parts, key, delta) => {
    const sorted = [...parts].sort((a, b) => cents(b[key]) - cents(a[key]));
    let left = delta;
    for (const part of sorted) {
        const step = Math.max(left, -cents(part[key]));
        part[key] = (cents(part[key]) + step) / 100;
        left -= step;
    }
    if (left) sorted[0][key] = (cents(sorted[0][key]) + left) / 100;
};

// A changed line can leave the invoices from before a cent or two off the shares quote() works with. The new invoice takes
// this up: never above the value of the purchase, and exactly the rest of it (net, VAT and amount) when it invoices the last
// quantities. As with vatLE in orderInvoices.js, a cent of VAT can then be negative, so that the sums add up.
// false: more than rounding stands above the value.
const settle = (invoice, invoices, worth, full) => {
    const slack = invoices.length + worth.lines.length + 1;
    const rest = (key, of) => cents(of) - totalCents(invoices, key);
    let net = rest('net', worth.net), vat = rest('vat', worth.vat);
    if (cents(invoice.amount) - rest('amount', worth.gross) > slack) return false;
    // before the last invoice, what one of the two holds too much already comes off the other
    if (!full) {
        if (vat < 0) { net += vat; vat = 0; }
        if (net < 0) { vat = Math.max(0, vat + net); net = 0; }
    }
    for (const [key, target] of [['net', net], ['vat', vat]]) {
        const delta = target - cents(invoice[key]);
        if (delta < 0 || (full && delta <= slack)) spread(invoice.parts, key, delta);
        invoice[key] = totalCents(invoice.parts, key) / 100;
    }
    invoice.amount = (cents(invoice.net) + cents(invoice.vat)) / 100;
    return true;
};

// ---------- record ----------
const numberKey = (x) => textOf(x).replace(/\s+/g, '').toUpperCase().toLowerCase();

// the texts of orderInvoices.js that speak of an order, in the places where they say so
const forPurchase = (answer) => ({
    ...answer,
    error: answer.error
        .replace(/^Refused: the order /, 'Refused: the PO ')
        .replace(/ is not on this order\. Nothing was changed\.$/, ' is not on this PO. Nothing was changed.'),
});

const record = (purchase, records, rawAsk, rawCtx) => {
    const ask = isObj(rawAsk) ? rawAsk : {};
    const ctx = isObj(rawCtx) ? rawCtx : {};
    if (!isObj(purchase)) return refuse(400, 'there is no PO.', 'لا يوجد أمر شراء.');
    if (given(records) && !Array.isArray(records)) {
        return refuse(409, 'the stored supplier invoices cannot be read.', 'تعذرت قراءة فواتير الموردين المخزنة.');
    }
    const all = list(records).filter(isObj);

    const requestId = textOf(ask.requestId).trim();
    if (requestId) {
        const first = all.find((r) => sameSupplier(r, purchase) && textOf(r.requestId).trim() === requestId);
        if (first) {
            if (isLive(first)) return { ok: true, record: copy(first), repeated: true };
            return refuse(409, 'the invoice of this request was cancelled in the meantime.', 'فاتورة هذا الطلب أُلغيت في الأثناء.');
        }
    }

    const number = textOf(ask.number).trim().replace(/\s+/g, ' ');
    if (!number || number.length > MAX_SHOWN) {
        return refuse(400, `the supplier's invoice number is needed, 1 to ${MAX_SHOWN} characters.`, `رقم فاتورة المورد مطلوب، من 1 إلى ${MAX_SHOWN} حرفاً.`);
    }
    const taken = all.find((r) => isLive(r) && sameSupplier(r, purchase) && numberKey(r.number) === numberKey(number));
    if (taken) {
        const po = cut(taken.poNumber);
        return refuse(400, `the invoice number ${number} of this supplier is already recorded on PO ${po}.`, `رقم الفاتورة ${number} لهذا المورد مسجل بالفعل على أمر الشراء ${po}.`);
    }

    if (daysBetween(ctx.today, ctx.today) !== 0) return refuse(400, "today's date is not known.", 'تاريخ اليوم غير معروف.');
    const issueDate = given(ask.issueDate) ? ask.issueDate : ctx.today;
    if (daysBetween(issueDate, issueDate) !== 0) {
        const shown = cut(issueDate);
        return refuse(400, `the issue date ${shown} is not a real date (YYYY-MM-DD).`, `تاريخ الإصدار ${shown} ليس تاريخاً صحيحاً.`);
    }
    if (daysBetween(issueDate, ctx.today) < 0) {
        return refuse(400, `the issue date ${issueDate} is after today ${ctx.today}.`, `تاريخ الإصدار ${issueDate} بعد تاريخ اليوم ${ctx.today}.`);
    }

    let { netDays } = ask;
    if (!given(netDays) && !given(ask.dueDate)) {
        const term = ctx.termDays;
        netDays = Number.isInteger(term) && term >= 1 && term <= MAX_NET_DAYS ? term : DEFAULT_NET_DAYS;
        if (!addDays(issueDate, netDays)) return refuse(400, 'the due date is out of range.', 'تاريخ الاستحقاق خارج النطاق.');
    }

    const invoices = recordsOf(purchase, records);
    const order = orderOf(purchase);
    // names shown in a refusal are cut
    const shownOrder = { ...order, items: order.items.map((i) => (i ? { ...i, description: i.description.trim().slice(0, MAX_SHOWN) } : i)), invoices };
    const answer = issueInvoice(shownOrder,
        { lines: ask.lines, amount: ask.amount, seen: ask.seen, netDays, dueDate: ask.dueDate },
        { today: issueDate, now: ctx.now, user: ctx.user, rate: 1 });
    if (!answer.ok) return forPurchase(answer);
    const invoice = answer.invoice;

    // records that moved to another line by their `like` may leave units open that are paid for already
    const worth = orderFigures(order);
    if (!settle(invoice, invoices, worth, answer.full) || !(invoice.amount > 0)) {
        const value = amountText(cents(worth.gross)), held = amountText(totalCents(invoices, 'amount'));
        return refuse(400, `the invoices of this PO would be above its value of ${value}, ${held} are invoiced.`, `ستتجاوز فواتير أمر الشراء قيمته ${value}، والمفوتر ${held}.`);
    }

    const lines = linesOf(purchase);
    const parts = invoice.parts.map(({ wht, ...part }) => {
        const raw = purchase.lines[lines.find((l) => l.lineId === part.lineId).at];
        return { ...part, description: textOf(raw.description), like: copy(raw.like) };
    });
    const file = textOf(ask.file).trim();
    return {
        ok: true,
        repeated: false,
        record: {
            id: ctx.id, supplierId: purchase.supplierId, supplierName: purchase.supplierName, poNumber: purchase.poNumber, number,
            amount: invoice.amount, net: invoice.net, vat: invoice.vat, parts,
            issueDate, netDays: invoice.netDays, dueDate: invoice.dueDate,
            ...(file ? { file } : {}), ...(requestId ? { requestId } : {}),
            recordedAt: ctx.now, user: ctx.user,
        },
    };
};

export const recordInvoice = (purchase, records, ask, ctx) => {
    try { return record(purchase, records, ask, ctx); } catch { return unreadable(); }
};

// ---------- cancel ----------
export const cancelInvoice = (records, ask, ctx) => {
    try {
        const reason = typeof ask?.reason === 'string' ? ask.reason.trim() : '';
        if (!reason || reason.length > 500) return refuse(400, 'a reason of 1 to 500 characters is needed.', 'يلزم ذكر سبب من 1 إلى 500 حرف.');
        const id = textOf(ask.invoiceId);
        const found = id ? list(records).filter((r) => isObj(r) && textOf(r.id) === id) : [];
        if (!found.length) {
            const shown = cut(id);
            return refuse(404, `the supplier invoice ${shown} is not known.`, `فاتورة المورد ${shown} غير معروفة.`);
        }
        const target = found.find(isLive);
        if (!target) return refuse(409, 'this supplier invoice is cancelled already.', 'فاتورة المورد هذه ملغاة بالفعل.');
        return { ok: true, record: { ...copy(target), cancelled: { at: ctx?.now, user: ctx?.user, reason } } };
    } catch { return unreadable(); }
};

// ---------- changed purchases ----------
// what would happen to one purchase that has live records; null when nothing stands in the way
const harm = (before, after, records) => {
    if (!after) return { en: 'the PO would be gone, it has supplier invoices', ar: 'سيختفي أمر الشراء وله فواتير مورد' };
    const was = linesOf(before), is = linesOf(after);
    const keptIds = new Set(was.filter((l) => l.realId).map((l) => l.lineId));
    // for every line of `after` with invoiced units: how many, and the fewest units the lines had that they were on
    const held = new Map();
    for (const r of records) {
        for (const part of list(r.parts)) {
            const units = num(part?.qty);
            const a = units > 0 ? lineOfPart(was, part) : undefined;
            if (!a) continue;
            const name = a.description.trim().slice(0, MAX_SHOWN) || cut(a.lineId);
            const like = textOf(part.like) || a.like;
            let b = lineOfPart(is, { lineId: a.realId ? a.lineId : part.lineId, like });
            // another line that was there before does not stand in for a line that was removed
            if (b && a.realId && b.lineId !== a.lineId && b.realId && keptIds.has(b.lineId)) b = undefined;
            if (!b) return { en: `the line ${name} would be gone, ${units} units are invoiced`, ar: `سيختفي البند ${name} والمفوتر منه ${units}` };
            if (b.pricePerUnit !== a.pricePerUnit || b.taxPercent !== a.taxPercent) {
                return {
                    en: `the price or tax percent of the line ${name} would change, ${units} units are invoiced`,
                    ar: `سيتغير سعر أو ضريبة البند ${name} والمفوتر منه ${units}`,
                };
            }
            const entry = held.get(b) || { units: 0, had: a.qty, name };
            entry.units += units;
            entry.had = Math.min(entry.had, a.qty);
            held.set(b, entry);
        }
    }
    for (const [line, { units, had, name }] of held) {
        if (line.qty < units - 1e-9 && line.qty < had - 1e-9) {
            const invoiced = Math.round(units * 1e9) / 1e9;
            return { en: `the line ${name} would have ${line.qty} units, ${invoiced} are invoiced`, ar: `البند ${name} سيصبح ${line.qty} والمفوتر منه ${invoiced}` };
        }
    }
    const worthWas = cents(orderFigures(orderOf(before)).gross), worthIs = cents(orderFigures(orderOf(after)).gross);
    const invoiced = totalCents(records, 'amount');
    if (worthIs < worthWas && worthIs < invoiced) {
        return {
            en: `the PO would be worth ${amountText(worthIs)}, its supplier invoices are ${amountText(invoiced)}`,
            ar: `قيمة أمر الشراء ستصبح ${amountText(worthIs)} وفواتير المورد ${amountText(invoiced)}`,
        };
    }
    return null;
};

const sentence = (text) => (text.endsWith('.') ? text : `${text}.`);

export const purchaseChangeRefusal = (before, after, records) => {
    try {
        const next = list(after).filter(isObj);
        for (const purchase of list(before)) {
            try {
                if (!isObj(purchase)) continue;
                const live = list(records).filter((r) => isLive(r) && samePurchase(r, purchase));
                if (!live.length) continue;
                const found = harm(purchase, next.find((p) => samePurchase(p, purchase)), live);
                if (!found) continue;
                const po = cut(purchase.poNumber);
                const { status, error, errorAr } = refuse(400,
                    `PO ${po}: ${sentence(found.en)} Finance must cancel the supplier invoice first.`,
                    `أمر الشراء ${po}: ${sentence(found.ar)} يجب أن تلغي المالية فاتورة المورد أولاً.`);
                return { status, error, errorAr };
            } catch {
                const { status, error, errorAr } = unreadable();
                return { status, error, errorAr };
            }
        }
        return null;
    } catch {
        const { status, error, errorAr } = unreadable();
        return { status, error, errorAr };
    }
};
