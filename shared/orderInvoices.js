// t224: the invoice list of an order: issue, void, correct, and what an invoiced order may become.
// An issued invoice is a record of the customer: voiding and correcting only mark it and keep it whole.
// Every call that changes an order works out everything first and writes at the end, so a refusal changes nothing.
import { orderFigures, lineState, quote, allInvoiced, shareOut } from './invoiceParts.js';
import { emptyLines, raiseRefusal } from './invoiceRules.js';
import { withOldLineTax } from './oldLineTax.js';
import { roundCents } from './halfCent.js';
import { moneyStoodAt } from './stoodAt.js';

export const DEFAULT_NET_DAYS = 30;
export const MAX_NET_DAYS = 3650;

const HEADER = ['invoiceNumber', 'invoiceCurrency', 'invoiceRate', 'invoiceNetLE', 'invoiceVatLE', 'invoiceGrossLE'];
const GOODS_LEFT = ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED'];
const READY = ['IN_PRODUCT_HUB', 'ISSUE_INVOICE'];

// ---------- small helpers ----------
const isObj = (x) => x !== null && typeof x === 'object';
const list = (x) => (Array.isArray(x) ? x : []).filter(isObj);
const given = (x) => x !== undefined && x !== null && x !== '';
const round2 = (x) => Math.round(x * 100) / 100 + 0; // + 0: never -0
const cents = (x) => Math.round(x * 100);
const same = (a, b) => Math.abs(a - b) < 0.005;
const num = (x) => {
    if (typeof x === 'number') return Number.isFinite(x) ? x : NaN;
    if (typeof x !== 'string' || !x.trim()) return NaN;
    const n = Number(x);
    return Number.isFinite(n) ? n : NaN;
};
const sumOf = (entries, key) => round2(entries.reduce((s, e) => s + (num(e[key]) || 0), 0));
const textOf = (x) => (typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : '');
const show = (x) => { try { return String(x).slice(0, 60); } catch { return '?'; } };
const copy = (x, seen = new Map()) => {
    if (!isObj(x)) return x;
    if (seen.has(x)) return seen.get(x);
    if (x instanceof Date) return new Date(x.getTime());
    const out = Array.isArray(x) ? new Array(x.length) : {};
    seen.set(x, out);
    for (const k of Object.keys(x)) Object.defineProperty(out, k, { value: copy(x[k], seen), writable: true, enumerable: true, configurable: true });
    return out;
};
const currencyOf = (order) => textOf(order?.currency) || 'L.E.';
const money = (x, currency) => `${Number.isFinite(x) ? x.toFixed(2) : show(x)} ${currency}`;
// the full stop of a sentence that ends on an amount: "L.E." brings its own
const sentence = (text) => (text.endsWith('.') ? text : `${text}.`);

// ---------- days ----------
const dayText = (date) => {
    const y = date.getUTCFullYear();
    return y >= 0 && y <= 9999 ? date.toISOString().slice(0, 10) : null;
};
const dayDate = (day) => {
    const m = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
    if (!m) return null;
    const date = new Date(0);
    date.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return dayText(date) === day ? date : null;
};
export const addDays = (day, n) => {
    const date = dayDate(day);
    if (!date || !Number.isInteger(n)) return null;
    date.setUTCDate(date.getUTCDate() + n);
    return Number.isNaN(date.getTime()) ? null : dayText(date);
};
export const daysBetween = (from, to) => {
    const a = dayDate(from), b = dayDate(to);
    return a && b ? Math.round((b - a) / 86400000) : NaN;
};
// the day of a stored date or time, null when unreadable
const toDay = (value, dayOf) => {
    try {
        if (dayDate(value)) return value;
        if (typeof value !== 'number' && !(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(value)) && !(value instanceof Date)) return null;
        const time = new Date(value);
        if (Number.isNaN(time.getTime())) return null;
        const day = typeof dayOf === 'function' ? dayOf(time.toISOString()) : dayText(time);
        return dayDate(day) ? day : null;
    } catch { return null; }
};

// ---------- refusals ----------
const refuse = (status, en, ar) => ({ ok: false, status, error: `Refused: ${en} Nothing was changed.`, errorAr: `مرفوض: ${ar} لم يتغير شيء.` });
class Refusal extends Error {
    constructor(status, en, ar) { super(en); this.answer = refuse(status, en, ar); }
}
const stop = (status, en, ar) => { throw new Refusal(status, en, ar); };
const guarded = (fn) => {
    try { return fn(); }
    catch (e) {
        return e instanceof Refusal ? e.answer : refuse(400, 'the order or the request cannot be read.', 'تعذرت قراءة الطلب أو أمر الشراء.');
    }
};

// ---------- reading ----------
export const isServiceOnly = (order) => {
    try {
        const lines = list(order?.items);
        return lines.length > 0 && lines.every(l => l.productionType === 'OUTSOURCING');
    } catch { return false; }
};

const headerNumber = (order) => textOf(order?.invoiceNumber).trim();
// a list without one invoice in it does not hide the invoice the header speaks of
const headerOnly = (order) => !list(order?.invoices).length && headerNumber(order) !== '';

const oldIssueDate = (order, number, dayOf) => {
    const wanted = `Tax Invoice Generated: ${number}`;
    const names = (message) => {
        if (typeof message !== 'string') return false;
        for (let at = message.indexOf(wanted); at >= 0; at = message.indexOf(wanted, at + 1)) {
            if (!/^\d/.test(message.slice(at + wanted.length))) return true;
        }
        return false;
    };
    let newest = null;
    for (const log of list(order.logs)) {
        if (!names(log.message)) continue;
        const day = toDay(log.timestamp, dayOf);
        if (!day) continue;
        const time = new Date(log.timestamp).getTime();
        if (!newest || time > newest.time) newest = { time, day };
    }
    if (newest) return newest.day;
    const m = /-(\d{2})(\d{2})(\d{2})-\d+/.exec(number);
    const inNumber = m ? `20${m[1]}-${m[2]}-${m[3]}` : null;
    if (dayDate(inNumber)) return inNumber;
    return toDay(order.orderDate, dayOf) || toDay(order.dataEntryTimestamp, dayOf) || '';
};

// the payment days of an invoice from before: those stored on its order, 30 when it has none
const oldNetDays = (order) => { const n = num(order.paymentSlaDays); return Number.isInteger(n) && n > 0 && n <= MAX_NET_DAYS ? n : DEFAULT_NET_DAYS; };

// the one invoice of an order from before, which has it only in the header
const oldInvoice = (order, dayOf) => {
    const number = headerNumber(order);
    const figures = orderFigures(paidAtOlder(order, order) ? olderOf(order) : order);
    const storedRate = num(order.invoiceRate);
    const rate = storedRate > 0 ? storedRate : 1;
    // (a sum too large to be cut into cents is not read)
    const sane = (x) => Math.abs(x) <= 1e12;
    const sum = (x) => (sane(num(x)) ? num(x) : NaN);
    const grossStored = sum(order.invoiceGrossLE), netStored = sum(order.invoiceNetLE), vatStored = sum(order.invoiceVatLE);
    const has = Number.isFinite;
    // one of net and gross alone: the other follows in the proportion of the order's own figures, so that the
    // amount and the L.E. figures of the invoice agree
    const ratio = (a, b) => (figures.net > 0 && figures.gross > 0 ? a / b : 1);
    let grossSum = grossStored, netSum = netStored;
    if (!has(grossSum)) grossSum = has(vatStored) ? netStored + vatStored : netStored * ratio(figures.gross, figures.net);
    if (!has(netSum)) netSum = has(vatStored) ? grossStored - vatStored : grossStored * ratio(figures.net, figures.gross);
    // the tax sum alone stands next to the order's own net
    if (!has(grossStored) && !has(netStored) && has(vatStored)) { netSum = round2(figures.net * rate); grossSum = netSum + vatStored; }
    const stored = has(grossSum) && has(netSum);
    // L.E. sums of another currency mean nothing without their rate
    const usable = stored && (storedRate > 0 || currencyOf(order) === 'L.E.') && sane(grossSum / rate) && sane(netSum / rate);
    const amount = usable ? round2(grossSum / rate) : figures.gross;
    const net = usable ? round2(netSum / rate) : figures.net;
    const vat = round2(amount - net);
    let wht = figures.wht;
    let parts = figures.lines.filter(l => l.qty > 0).map(({ lineId, description, unit, qty, pricePerUnit, taxPercent, net: n, vat: v, wht: w }) =>
        ({ lineId, description, unit, qty, pricePerUnit, taxPercent, net: n, vat: v, wht: w }));
    if (!same(amount, figures.gross) || !same(net, figures.net)) {
        wht = Math.round(cents(net) / 100) / 100; // in cents: half a cent goes up
        const nets = parts.map(p => cents(p.net)), taxes = parts.map(p => cents(p.vat));
        const netCut = shareOut(cents(net), nets);
        const vatCut = shareOut(cents(vat), taxes.some(t => t > 0) ? taxes : nets);
        const whtCut = shareOut(cents(wht), nets);
        parts = parts.map((p, k) => ({ ...p, net: netCut[k] / 100, vat: vatCut[k] / 100, wht: whtCut[k] / 100 }));
    }
    const netLE = has(netStored) ? netStored : round2(stored ? netSum : net * rate);
    const grossLE = has(grossStored) ? grossStored : round2(stored ? grossSum : amount * rate);
    const vatLE = has(vatStored) ? vatStored : round2(grossLE - netLE);
    const issueDate = oldIssueDate(order, number, dayOf);
    // header values the fields above cannot carry (another currency, an unreadable sum) are kept as they were
    const carried = { invoiceCurrency: 'L.E.', invoiceRate: rate, invoiceNetLE: netLE, invoiceVatLE: vatLE, invoiceGrossLE: grossLE };
    const lost = Object.entries(carried).filter(([k, v]) => given(order[k]) && (typeof v === 'number' ? num(order[k]) : order[k]) !== v);
    return {
        id: `old-${number}`, number, amount, net, vat, wht, parts, rate, netLE, vatLE, grossLE,
        issueDate, netDays: oldNetDays(order), dueDate: addDays(issueDate, oldNetDays(order)) || '',
        ...(lost.length ? { storedHeader: Object.fromEntries(lost.map(([k]) => [k, copy(order[k])])) } : {}),
    };
};

const readEntry = (entry) => {
    const out = copy(entry);
    if (!given(out.dueDate)) {
        const due = addDays(out.issueDate, DEFAULT_NET_DAYS);
        if (due) Object.assign(out, { dueDate: due, netDays: DEFAULT_NET_DAYS });
    }
    return out;
};

// the invoices that count: what is stored (`raw`, kept whole) and how it reads (`read`), side by side
const entriesOf = (order, dayOf) => {
    if (!isObj(order)) return [];
    if (headerOnly(order)) {
        const old = oldInvoice(order, dayOf);
        return [{ raw: old, read: old }];
    }
    return list(order.invoices).map(raw => ({ raw, read: readEntry(raw) }));
};
const readInvoices = (order, dayOf) => entriesOf(order, dayOf).map(e => e.read);

export const invoicesOf = (order, dayOf) => {
    try { return copy(readInvoices(order, dayOf)); } catch { return []; }
};

// t271: an order paid in full when half a cent was rounded down is invoiced for that amount, so that its invoice, its receivable and its money agree
const olderOf = (order) => ({ ...order, olderCents: true });
const paidAtOlder = (stored, order) => {
    const due = (o) => { const f = orderFigures(o); return round2(f.gross - (stored.appliesWithholdingTax === true ? f.wht : 0)); };
    return moneyStoodAt(stored, due(olderOf(order)), due(order));
};
export const asSettled = (stored, invoices) => {
    const order = withOldLineTax(stored, invoices);
    return !allInvoiced(order, invoices) && paidAtOlder(stored, order) ? olderOf(order) : order;
};

const stateOf = (stored, invoices) => {
    let order = asSettled(stored, invoices), f = orderFigures(order);
    const olderCents = order.olderCents === true;
    // invoiced in full at the older figure: that is what it is worth, no cent is open
    if (!olderCents && allInvoiced(order, invoices) && same(sumOf(invoices, 'amount'), orderFigures(olderOf(order)).gross)) { order = olderOf(order); f = orderFigures(order); }
    const lines = lineState(order, invoices);
    const invoiced = sumOf(invoices, 'amount');
    return {
        value: { currency: f.currency, net: f.net, vat: f.vat, gross: f.gross, wht: f.wht },
        lines, invoices, invoiced,
        open: Math.max(0, round2(f.gross - invoiced)),
        full: allInvoiced(order, invoices), olderCents,
        seen: JSON.stringify(lines.map(l => [l.lineId, l.open, l.pricePerUnit, l.taxPercent])),
    };
};
export const invoiceState = (order, dayOf) => {
    try { return stateOf(order, invoicesOf(order, dayOf)); }
    catch {
        return { value: { currency: 'L.E.', net: 0, vat: 0, gross: 0, wht: 0 }, lines: [], invoices: [], invoiced: 0, open: 0, full: false, seen: '' };
    }
};

export const dueOf = (order, invoice) => {
    try {
        const wht = order?.appliesWithholdingTax === true ? num(invoice?.wht) || 0 : 0;
        return { wht, toPay: round2((num(invoice?.amount) || 0) - wht) };
    } catch { return { wht: 0, toPay: 0 }; }
};

// ---------- parts of the changing calls ----------
const readCall = (order, ask, ctx) => {
    if (!isObj(order) || Array.isArray(order)) stop(400, 'there is no order.', 'لا يوجد أمر شراء.');
    if (ask !== undefined && ask !== null && (!isObj(ask) || Array.isArray(ask))) stop(400, 'the request cannot be read.', 'تعذرت قراءة الطلب.');
    // a stored list that is not a list, or a number that cannot be read, may still hold records: do not write over it
    for (const key of ['invoices', 'voidedInvoices', 'creditNotes']) {
        if (order[key] !== undefined && order[key] !== null && !Array.isArray(order[key])) {
            stop(409, `the stored ${key} of this order cannot be read.`, 'تعذرت قراءة قائمة الفواتير المخزنة لهذا الأمر.');
        }
    }
    if (given(order.invoiceNumber) && !textOf(order.invoiceNumber)) {
        stop(409, 'the stored invoice number of this order cannot be read.', 'تعذرت قراءة رقم الفاتورة المخزن لهذا الأمر.');
    }
    return { ask: ask || {}, ctx: isObj(ctx) ? ctx : {} };
};

const checkDayAndRate = (ctx) => {
    if (!dayDate(ctx.today)) stop(400, "today's date is not known.", 'تاريخ اليوم غير معروف.');
    if (!(typeof ctx.rate === 'number' && Number.isFinite(ctx.rate) && ctx.rate > 0)) stop(400, 'the exchange rate is not a positive number.', 'سعر الصرف ليس رقماً موجباً.');
};

// due date of an invoice issued today; null when neither netDays nor dueDate is asked
const askedDue = (ask, today) => {
    const hasDays = given(ask.netDays), hasDate = given(ask.dueDate);
    if (!hasDays && !hasDate) return null;
    let days = null;
    if (hasDays) {
        days = typeof ask.netDays === 'number' || /^\d+$/.test(textOf(ask.netDays)) ? Number(ask.netDays) : NaN;
        if (!(Number.isInteger(days) && days >= 0 && days <= MAX_NET_DAYS)) {
            stop(400, `the days to pay must be a whole number from 0 to ${MAX_NET_DAYS}.`, `أيام السداد يجب أن تكون عدداً صحيحاً من 0 إلى ${MAX_NET_DAYS}.`);
        }
    }
    if (!hasDate) {
        const dueDate = addDays(today, days);
        if (!dueDate) stop(400, 'the due date is out of range.', 'تاريخ الاستحقاق خارج النطاق.');
        return dueDate;
    }
    if (!dayDate(ask.dueDate)) stop(400, `the due date ${show(ask.dueDate)} is not a real date (YYYY-MM-DD).`, `تاريخ الاستحقاق ${show(ask.dueDate)} ليس تاريخاً صحيحاً.`);
    const span = daysBetween(today, ask.dueDate);
    if (span < 0) stop(400, `the due date ${ask.dueDate} is before the issue date ${today}.`, `تاريخ الاستحقاق ${ask.dueDate} قبل تاريخ الإصدار ${today}.`);
    if (span > MAX_NET_DAYS) stop(400, `the due date ${ask.dueDate} is more than ${MAX_NET_DAYS} days after the issue date.`, `تاريخ الاستحقاق ${ask.dueDate} يتجاوز ${MAX_NET_DAYS} يوماً من تاريخ الإصدار.`);
    if (hasDays && span !== days) stop(400, `the due date ${ask.dueDate} and ${days} days to pay do not fit together.`, `تاريخ الاستحقاق ${ask.dueDate} لا يتفق مع مدة السداد ${days} يوماً.`);
    return ask.dueDate;
};

const nameOf = (lines, lineId) => {
    const line = lines.find(l => l.lineId === lineId);
    const description = textOf(line?.description).trim();
    return description || show(lineId);
};

const quoteOrStop = (order, others, asked) => {
    const q = quote(order, others, asked);
    if (q.ok) return q;
    const name = nameOf(lineState(order, others), q.lineId);
    const texts = {
        'not-a-list': [400, 'the lines asked are not a list.', 'البنود المطلوبة ليست قائمة.'],
        'unknown-line': [400, `the line ${name} is not on this order.`, `البند ${name} غير موجود في أمر الشراء.`],
        'twice': [400, `the line ${name} is asked twice.`, `البند ${name} مطلوب مرتين.`],
        'not-a-quantity': [400, `the quantity of the line ${name} is not a number of units.`, `كمية البند ${name} ليست عدداً صالحاً.`],
        'too-many': [400, `the line ${name}: ${show(q.asked)} units asked, only ${show(q.open)} open.`, `البند ${name}: المطلوب ${show(q.asked)} والمتاح ${show(q.open)} فقط.`],
        'not-whole': [400, `the quantity of the line ${name} must be a whole number.`, `كمية البند ${name} يجب أن تكون عدداً صحيحاً.`],
        'nothing': [400, 'the quantities asked are worth nothing.', 'الكميات المطلوبة قيمتها صفر.'],
    };
    return stop(...(texts[q.code] || [400, 'these quantities cannot be invoiced.', 'لا يمكن إصدار فاتورة بهذه الكميات.']));
};

const checkAmount = (ask, q, currency) => {
    if (ask.amount === undefined || ask.amount === null) return;
    const shown = num(ask.amount);
    if (!same(shown, q.amount)) {
        const was = money(Number.isFinite(shown) ? shown : ask.amount, currency), is = money(q.amount, currency);
        stop(409, sentence(`the screen showed ${was}, these quantities come to ${is}`), sentence(`المبلغ المعروض ${was} بينما قيمة هذه الكميات ${is}`));
    }
};

const usedNumbers = (order, invoices) => {
    const used = new Set();
    const add = (x) => { const t = textOf(x); if (t) used.add(t); };
    invoices.forEach(i => add(i.number));
    headerNumber(order).split(', ').forEach(add);
    list(order.voidedInvoices).forEach(v => { add(v.invoiceNumber); add(v.creditNoteNumber); add(v.invoice?.number); });
    list(order.creditNotes).forEach(c => { add(c.creditNoteNumber); add(c.invoiceNumber); });
    return used;
};

const newNumber = (prefix, ctx, used) => {
    const head = `${prefix}-${ctx.today.slice(2).replace(/-/g, '')}-`;
    const free = (n) => {
        const number = head + String(n).padStart(3, '0');
        return !used.has(number) && !(typeof ctx.isTaken === 'function' && ctx.isTaken(number)) ? number : null;
    };
    for (let tries = 0; tries < 50 && typeof ctx.random === 'function'; tries++) {
        const n = Math.floor(ctx.random() * 1000);
        const number = n >= 0 && n <= 999 ? free(n) : null;
        if (number) return number;
    }
    for (let n = 0; n < 100000; n++) {
        const number = free(n);
        if (number) return number;
    }
    return stop(409, 'no free invoice number was found.', 'لا يوجد رقم فاتورة متاح.');
};

// the new invoice from a quote, next to `others`
const makeInvoice = (order, others, q, number, dueDate, ctx, requestId) => {
    const rate = ctx.rate, le = order.olderCents === true ? round2 : roundCents; // t271: half a cent of the L.E. as in the receivables
    let netLE = le(q.net * rate), grossLE = le(q.amount * rate);
    const invoice = {
        id: `inv_${number}`, number, amount: q.amount, net: q.net, vat: q.vat, wht: q.wht, parts: copy(q.parts), rate,
        netLE, vatLE: 0, grossLE, issueDate: ctx.today, netDays: daysBetween(ctx.today, dueDate), dueDate,
        issuedAt: ctx.now, user: ctx.user, ...(requestId ? { requestId } : {}),
    };
    const all = [...others, invoice];
    const f = orderFigures(order);
    // the invoice that completes the order takes what is left of the order's own L.E. figures
    if (allInvoiced(order, all) && same(sumOf(all, 'amount'), f.gross)
        && others.every(i => num(i.rate) === rate && Number.isFinite(num(i.netLE)) && Number.isFinite(num(i.grossLE)))) {
        // without tax the rest gross can be a piastre below the rest net: vatLE is then negative and the sums still add up
        netLE = round2(le(f.net * rate) - sumOf(others, 'netLE'));
        grossLE = round2(le(f.gross * rate) - sumOf(others, 'grossLE'));
    }
    Object.assign(invoice, { netLE, grossLE, vatLE: round2(grossLE - netLE) });
    return invoice;
};

// the header fields that fit `invoices`, or null for none
const headerFor = (order, invoices, keep) => {
    if (!invoices.length || !(keep || allInvoiced(order, invoices))) return null;
    return {
        invoiceNumber: invoices.map(i => i.number).join(', '), invoiceCurrency: 'L.E.', invoiceRate: invoices[invoices.length - 1].rate,
        invoiceNetLE: sumOf(invoices, 'netLE'), invoiceVatLE: sumOf(invoices, 'vatLE'), invoiceGrossLE: sumOf(invoices, 'grossLE'),
    };
};

// `stored`: the new list, as it is kept in the order; an entry that is not an object is kept too
const write = (order, stored, header) => {
    if (stored.some(e => e !== undefined && e !== null)) order.invoices = stored;
    else delete order.invoices;
    if (header) Object.assign(order, header);
    else HEADER.forEach(k => { delete order[k]; });
};
// the percents an invoice was made with go into the lines that had none; the names of these lines
const keepLineTax = (order, taxed) => {
    if (taxed === order) return [];
    const given = order.items.flatMap((line, i) => (taxed.items[i] === line ? [] : [{ line, place: i + 1, taxPercent: taxed.items[i].taxPercent }]));
    for (const { line, taxPercent } of given) line.taxPercent = taxPercent;
    return given.map(({ line, place }) => textOf(line.description).trim() || `line ${place}`);
};
// the stored list; an order from before gets its old invoice written into it
const storedList = (order, entries) => [...(Array.isArray(order.invoices) ? order.invoices : []), ...(headerOnly(order) ? entries.map(e => e.raw) : [])];
const appended = (stored, entry) => [...(Array.isArray(stored) ? stored : []), entry];

// ---------- issue ----------
export const issueInvoice = (stored, rawAsk, rawCtx) => guarded(() => {
    const { ask, ctx } = readCall(stored, rawAsk, rawCtx);
    let order = stored;
    const entries = entriesOf(order, ctx.dayOf);
    const invoices = entries.map(e => e.read);
    const requestId = textOf(ask.requestId);
    if (requestId) {
        const first = invoices.find(i => textOf(i.requestId) === requestId);
        if (first) return { ok: true, invoice: copy(first), full: allInvoiced(order, invoices), nextStatus: null, repeated: true };
        if (list(order.voidedInvoices).some(v => textOf(v.requestId ?? v.invoice?.requestId) === requestId)) {
            stop(409, 'the invoice of this request was voided in the meantime.', 'فاتورة هذا الطلب أُلغيت في الأثناء.');
        }
    }
    { const none = emptyLines(ask); if (none) return none; }
    if (ctx.status === 'REJECTED') stop(400, 'the order is rejected.', 'أمر الشراء مرفوض.');
    checkDayAndRate(ctx);

    order = asSettled(stored, invoices);
    const state = stateOf(order, invoices);
    const currency = state.value.currency;
    if (!(state.value.gross > 0)) stop(400, 'the order is worth nothing.', 'قيمة أمر الشراء صفر.');
    const numbers = invoices.map(i => show(i.number)).join(', ');
    const nothingOpen = invoices.length > 0 && !state.lines.some(l => l.open > 0 && l.pricePerUnit > 0);
    const stale = ask.seen !== undefined && ask.seen !== null && ask.seen !== state.seen;
    const open = money(nothingOpen ? 0 : state.open, currency);
    if (nothingOpen) {
        stop(stale ? 409 : 400, `the order is already invoiced (${numbers}), nothing is open to invoice (${open}).`, `لا يوجد ما يمكن فوترته (${open})، الأمر مفوتر في ${numbers}.`);
    }
    if (stale) {
        stop(409, `the order has changed since the screen was loaded, ${open} is open now.`, sentence(`تغير أمر الشراء منذ فتح الشاشة، المتاح الآن ${open}`));
    }
    if (ctx.single && invoices.length) {
        stop(400, `this order has only one invoice and has it already (${numbers}).`, `هذا الأمر له فاتورة واحدة فقط وقد صدرت (${numbers}).`);
    }
    const q = quoteOrStop(order, invoices, ask.lines ?? undefined);
    if (ctx.single && state.lines.some(l => l.qty > 0 && !q.parts.some(p => p.lineId === l.lineId && p.qty === l.qty))) {
        stop(400, 'this order has one invoice for everything, not for fewer units.', 'هذا الأمر له فاتورة واحدة بكامل الكميات.');
    }
    checkAmount(ask, q, currency);
    const dueDate = askedDue(ask, ctx.today) || addDays(ctx.today, DEFAULT_NET_DAYS);
    const number = newNumber('INV', ctx, usedNumbers(order, invoices));
    const invoice = makeInvoice(order, invoices, q, number, dueDate, ctx, requestId);

    const all = [...invoices, invoice];
    const full = allInvoiced(order, all);
    let nextStatus = null;
    if (ctx.single) nextStatus = GOODS_LEFT.includes(ctx.status) ? null : 'INVOICED';
    else if (full && READY.includes(ctx.status)) nextStatus = 'INVOICED';
    const header = headerFor(order, all, headerNumber(order) !== '');
    write(stored, appended(storedList(stored, entries), invoice), header);
    return { ok: true, invoice: copy(invoice), full, nextStatus, taxGiven: keepLineTax(stored, order) };
});

// ---------- void and correct ----------
const pick = (order, ask, ctx) => {
    const reason = typeof ask.reason === 'string' ? ask.reason.trim() : '';
    if (!reason || reason.length > 500) stop(400, 'a reason of 1 to 500 characters is needed.', 'يلزم ذكر سبب من 1 إلى 500 حرف.');
    if (ctx.locked) stop(400, 'a government e-invoice is attached to this order, its invoices are locked.', 'مرفق بأمر الشراء فاتورة إلكترونية حكومية، فواتيره مغلقة.');
    const entries = entriesOf(order, ctx.dayOf);
    let at = -1;
    if (given(ask.invoiceId)) {
        const id = textOf(ask.invoiceId);
        if (id) at = entries.findIndex(e => textOf(e.read.id) === id);
        if (id && at < 0) at = entries.findIndex(e => textOf(e.read.number) === id);
        if (at < 0) stop(409, `the invoice ${show(ask.invoiceId)} is not on this order any more.`, `الفاتورة ${show(ask.invoiceId)} لم تعد في أمر الشراء.`);
    } else if (entries.length === 1) at = 0;
    else if (!entries.length) stop(400, 'the order has no invoice.', 'لا توجد فاتورة لهذا الأمر.');
    else stop(400, 'the order has several invoices, say which one.', 'للأمر عدة فواتير، حدد الفاتورة المطلوبة.');
    return { reason, entries, at };
};

const voidedRecord = ({ raw, read }, reason, ctx) => ({
    invoiceNumber: read.number, id: read.id, amount: read.amount, invoiceNetLE: read.netLE, invoiceVatLE: read.vatLE, invoiceGrossLE: read.grossLE,
    issueDate: read.issueDate, dueDate: read.dueDate, ...(given(read.requestId) ? { requestId: read.requestId } : {}),
    voidedAt: ctx.now, user: ctx.user, reason, invoice: copy(raw),
});

export const voidInvoice = (order, rawAsk, rawCtx) => guarded(() => {
    const { ask, ctx } = readCall(order, rawAsk, rawCtx);
    const { reason, entries, at } = pick(order, ask, ctx);
    if (GOODS_LEFT.includes(ctx.status)) {
        stop(400, 'the goods have left, the invoice can only be corrected.', 'خرجت البضاعة، يمكن تصحيح الفاتورة فقط.');
    }
    const target = entries[at];
    const record = voidedRecord(target, reason, ctx);
    const stored = storedList(order, entries).filter(e => e !== target.raw);
    const left = entries.filter((e, k) => k !== at).map(e => e.read);
    const header = headerFor(order, left, false);
    const voided = appended(order.voidedInvoices, record);
    order.voidedInvoices = voided;
    write(order, stored, header);
    return { ok: true, invoice: copy(target.read), nextStatus: ctx.status === 'INVOICED' ? 'ISSUE_INVOICE' : null };
});

// the units of `old` again, as far as the order still has them
const sameUnits = (order, others, old) => {
    const units = new Map();
    for (const p of list(old.parts)) units.set(p.lineId, (units.get(p.lineId) || 0) + (num(p.qty) || 0));
    const asked = lineState(order, others)
        .filter(l => units.has(l.lineId))
        .map(l => ({ lineId: l.lineId, qty: Math.min(units.get(l.lineId), l.open) }))
        .filter(a => a.qty > 0);
    // an empty list would mean everything
    if (!asked.length) stop(400, 'the order has none of the units of this invoice any more.', 'لم تعد كميات هذه الفاتورة موجودة في أمر الشراء.');
    return asked;
};

export const correctInvoice = (stored, rawAsk, rawCtx) => guarded(() => {
    const { ask, ctx } = readCall(stored, rawAsk, rawCtx);
    { const none = emptyLines(ask); if (none) return none; }
    const { reason, entries, at } = pick(stored, ask, ctx);
    if (!GOODS_LEFT.includes(ctx.status)) {
        stop(400, 'the goods have not left, void the invoice instead.', 'لم تخرج البضاعة بعد، ألغِ الفاتورة بدلاً من تصحيحها.');
    }
    checkDayAndRate(ctx);
    const target = entries[at], old = target.read;
    const others = entries.filter((e, k) => k !== at).map(e => e.read);
    const order = asSettled(stored, others);

    let asked;
    if (!ctx.single) {
        if (ask.lines !== undefined && ask.lines !== null) asked = ask.lines;
        else if (others.length) asked = sameUnits(order, others, old);
    }
    const q = quoteOrStop(order, others, asked);
    if (!ctx.single) checkAmount(ask, q, currencyOf(order));

    let dueDate = askedDue(ask, ctx.today);
    if (!dueDate) dueDate = dayDate(old.dueDate) && daysBetween(ctx.today, old.dueDate) >= 0 ? old.dueDate : addDays(ctx.today, DEFAULT_NET_DAYS);

    const used = usedNumbers(order, entries.map(e => e.read));
    const creditNoteNumber = newNumber('CN', ctx, used);
    used.add(creditNoteNumber);
    const invoice = makeInvoice(order, others, q, newNumber('INV', ctx, used), dueDate, ctx, '');

    const record = { ...voidedRecord(target, reason, ctx), creditNoteNumber, correctedBy: invoice.number };
    const note = {
        creditNoteNumber, invoiceNumber: old.number, invoiceCurrency: 'L.E.', invoiceRate: old.rate,
        netLE: old.netLE, vatLE: old.vatLE, grossLE: old.grossLE, parts: copy(old.parts),
        issuedAt: ctx.now, user: ctx.user, reason, correctedInvoiceNumber: invoice.number,
    };
    const nextList = storedList(stored, entries).map(e => (e === target.raw ? invoice : e));
    const all = entries.map((e, k) => (k === at ? invoice : e.read));
    const header = headerFor(order, all, headerNumber(order) !== '');
    const voided = appended(stored.voidedInvoices, record), notes = appended(stored.creditNotes, note);
    stored.voidedInvoices = voided;
    stored.creditNotes = notes;
    write(stored, nextList, header);
    return { ok: true, invoice: copy(invoice), replaced: copy(old), creditNoteNumber, nextStatus: null, taxGiven: keepLineTax(stored, order) };
});

// ---------- changed orders ----------
// lines by id: units, and the prices with their tax rates
const lineMap = (order) => {
    const out = new Map();
    for (const l of orderFigures(order).lines) {
        const line = out.get(l.lineId) || { qty: 0, prices: [], name: textOf(l.description).trim() || show(l.lineId) };
        line.qty += l.qty;
        line.prices.push(`${l.pricePerUnit}|${l.taxPercent}`);
        line.prices.sort();
        out.set(l.lineId, line);
    }
    return out;
};

export const valueRefusal = (before, after, options) => guarded(() => {
    const invoices = readInvoices(before, options?.dayOf);
    if (!invoices.length) return null;
    // one invoice for everything: what is added to the order could not be invoiced any more
    if (isServiceOnly(before)) return raiseRefusal({ single: isServiceOnly(after), status: options?.status, count: invoices.length, was: orderFigures(before).gross, is: orderFigures(after).gross, invoiced: sumOf(invoices, 'amount'), currency: currencyOf(after) });
    const fix = 'Void or correct the invoice first.', fixAr = 'ألغِ الفاتورة أو صححها أولاً.';
    const no = (en, ar) => stop(400, `${en} ${fix}`, `${ar} ${fixAr}`);

    // a service-only order has one invoice, for everything: other invoices stand in the way of that change
    if (isServiceOnly(after) && !(invoices.length === 1 && allInvoiced(before, invoices))) {
        stop(400, 'an outsourcing order has one invoice for everything, this order is invoiced in parts. Finance must void the invoices first.',
            'أمر التشغيل الخارجي له فاتورة واحدة بكامل القيمة وهذا الأمر مفوتر على أجزاء. يجب أن تلغي المالية الفواتير أولاً.');
    }

    if (currencyOf(before) !== currencyOf(after)) {
        no(`the currency cannot change from ${currencyOf(before)} to ${currencyOf(after)}, the order is invoiced.`,
            `لا يمكن تغيير العملة من ${currencyOf(before)} إلى ${currencyOf(after)} لأن الأمر مفوتر.`);
    }
    const units = new Map();
    for (const i of invoices) for (const p of list(i.parts)) units.set(p.lineId, (units.get(p.lineId) || 0) + (num(p.qty) || 0));
    const was = lineMap(before), is = lineMap(after);
    for (const [lineId, invoiced] of units) {
        const a = was.get(lineId), b = is.get(lineId);
        if (!a || !(invoiced > 0)) continue;
        const qty = b ? b.qty : 0;
        if (!b || (qty < invoiced - 1e-9 && qty < a.qty)) {
            no(`the line ${a.name} would have ${qty} units, ${invoiced} are invoiced.`, `البند ${a.name} سيصبح ${qty} والمفوتر منه ${invoiced}.`);
        }
        if (!GOODS_LEFT.includes(options?.status) && b.prices.some(p => !a.prices.includes(p))) {
            no(`the price or tax rate of the line ${a.name} cannot change, it is invoiced.`, `لا يمكن تغيير سعر أو ضريبة البند ${a.name} لأنه مفوتر.`);
        }
    }
    const worthWas = orderFigures(before).gross, worthIs = orderFigures(after).gross, invoiced = sumOf(invoices, 'amount');
    if (worthIs < worthWas - 0.004 && worthIs < invoiced - 0.004) {
        const currency = currencyOf(before);
        no(sentence(`the order would be worth ${money(worthIs, currency)}, its invoices are ${money(invoiced, currency)}`),
            sentence(`قيمة الأمر ستصبح ${money(worthIs, currency)} وفواتيره ${money(invoiced, currency)}`));
    }
    return null;
});

export const keepOldInvoice = (before, after, dayOf) => {
    try {
        if (!isObj(before) || !isObj(after) || !headerOnly(before) || isServiceOnly(before)) return false;
        // only a missing or empty list is written: whatever else is stored there stays
        const there = after.invoices;
        if (there !== undefined && there !== null && !(Array.isArray(there) && !there.length)) return false;
        const lines = (order) => JSON.stringify(orderFigures(order).lines.map(l => JSON.stringify([l.lineId, l.qty, l.pricePerUnit, l.taxPercent])).sort());
        if (lines(before) === lines(after)) return false;
        const old = invoicesOf(before, dayOf);
        if (!old.length) return false;
        after.invoices = old;
        return true;
    } catch { return false; }
};
