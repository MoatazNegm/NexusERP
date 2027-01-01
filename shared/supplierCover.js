// Which payment covers which supplier invoice. See DEVELOPMENT.md, task t260.
// Money is counted in whole cents (BigInt). Nothing here changes its input, reads a clock or stores anything:
// a freed link stays in its list with its mark and only does not count.

import { decimal, toCents, money, smaller, compareText, compareRows, orderSchedule, customerSchedule } from './paymentSchedule.js';

// A list that is missing or is no list has no rows; a row that is not an object is left out.
const rowsOf = (list) => (Array.isArray(list) ? list.filter((row) => row !== null && typeof row === 'object') : []);
const idOf = (x) => (x === null || x === undefined ? null : String(x));
const cents = (x) => toCents(decimal(x));
const notBelowZero = (x) => (x > 0n ? x : 0n);
const total = (list) => list.reduce((a, b) => a + b, 0n);

// What the links of a purchase really hold: by invoice id, by payment row and in all.
const tiesOf = (purchase) => {
    const unpaid = new Map();
    for (const { id, amount } of rowsOf(purchase?.invoices)) {
        if (idOf(id) !== null && !unpaid.has(idOf(id))) unpaid.set(idOf(id), cents(amount));
    }
    const ofInvoice = new Map();
    const ofPayment = new Map();
    const ofLink = new Map();
    let received = cents(purchase?.received);
    let tied = 0n;
    const payments = rowsOf(purchase?.payments).sort((a, b) => compareText(a.date, b.date));
    for (const payment of payments) {
        let onPurchase = cents(payment.amount);
        for (const link of rowsOf(payment.links)) {
            const id = idOf(link.invoiceId);
            if (link.freedAt || !unpaid.has(id)) continue;
            const held = smaller(smaller(cents(link.amount), onPurchase), smaller(unpaid.get(id), received));
            ofLink.set(link, held);
            onPurchase -= held;
            received -= held;
            tied += held;
            unpaid.set(id, unpaid.get(id) - held);
            ofInvoice.set(id, (ofInvoice.get(id) ?? 0n) + held);
            ofPayment.set(payment, (ofPayment.get(payment) ?? 0n) + held);
        }
    }
    return { ofInvoice, ofPayment, ofLink, tied };
};

// The ties of a payment that hold less than they say because part of its money left the PO: [{ link, holds }], the rows as stored.
// None for a payment that still has on the PO all that its ties there say.
export const shortTies = (purchase, paymentId) => {
    const { ofLink } = tiesOf(purchase);
    return rowsOf(purchase?.payments).filter((p) => idOf(p.id) === idOf(paymentId)).flatMap((payment) => {
        const links = rowsOf(payment.links).filter((link) => ofLink.has(link));
        if (total(links.map((link) => cents(link.amount))) <= cents(payment.amount)) return [];
        return links.filter((link) => ofLink.get(link) < cents(link.amount)).map((link) => ({ link, holds: money(ofLink.get(link)) }));
    });
};

export const scheduleInput = (purchase) => {
    const { key, poNumber, reference, committed, received } = purchase ?? {};
    const { ofInvoice } = tiesOf(purchase);
    const given = new Set();
    const invoices = rowsOf(purchase?.invoices).map(({ id, number, issueDate, dueDate, amount }) => {
        // An id listed twice gets its tied money once.
        const own = given.has(idOf(id)) ? 0n : ofInvoice.get(idOf(id)) ?? 0n;
        given.add(idOf(id));
        return { id, number, issueDate, dueDate, toPay: amount, own: money(own) };
    });
    return { orderId: key, orderNumber: poNumber, reference, rate: 1, committed, received, invoices };
};

export const supplierSchedule = (purchases, advance, today) => {
    const schedule = customerSchedule(rowsOf(purchases).map(scheduleInput), today);
    return { ...schedule, overpaid: money(cents(schedule.overpaid) + cents(advance)) };
};

const refuse = (status, why, whyAr) => ({ ok: false, status, error: `Refused: ${why}. Nothing was changed.`, errorAr: `مرفوض: ${whyAr}. لم يتغير شيء.` });
const figure = (c) => money(c).toFixed(2);

// An amount the user gives: above 0 with at most two decimals, as a number or as text. Cents, otherwise null.
const amountOf = (x) => {
    let value = null;
    if (typeof x === 'string') {
        const text = x.trim();
        if (/^(\d+(\.\d*)?|\.\d+)$/.test(text) && !/\.\d\d\d*[1-9]/.test(text)) value = text;
    } else if (typeof x === 'number' && Number.isFinite(x) && x > 0) {
        // Only the noise of binary arithmetic is forgiven (0.1 + 0.2 is 0.3), not a third decimal.
        const rounded = Math.round(x * 100) / 100;
        if (Math.abs(x - rounded) <= x * 4 * Number.EPSILON) value = rounded;
    }
    const result = value === null ? 0n : cents(value);
    return result > 0n ? result : null;
};

// The chosen invoices with their purchases, by due date, issue date, number; or the refusal.
const choose = (purchases, ask) => {
    const known = new Map();
    for (const purchase of rowsOf(purchases)) {
        for (const invoice of rowsOf(purchase.invoices)) {
            const id = idOf(invoice.id);
            if (id !== null && !known.has(id)) known.set(id, { id, invoice, purchase });
        }
    }
    const list = rowsOf(ask?.invoices);
    if (!list.length) return { refusal: refuse(400, 'no invoice is chosen', 'لم يتم اختيار أي فاتورة') };
    const seen = new Set();
    const chosen = [];
    for (const { id, amount } of list) {
        const found = known.get(idOf(id));
        if (!found) return { refusal: refuse(409, `invoice ${idOf(id) ?? '(no id)'} is unknown`, `الفاتورة ${idOf(id) ?? '(بدون رقم)'} غير معروفة`) };
        const number = found.invoice.number ?? found.id;
        if (seen.has(found.id)) return { refusal: refuse(400, `invoice ${number} is chosen twice`, `الفاتورة ${number} مختارة مرتين`) };
        seen.add(found.id);
        const without = amount === undefined || amount === null;
        const asked = without ? null : amountOf(amount);
        if (!without && asked === null) {
            return { refusal: refuse(400, `the amount for invoice ${number} must be a number above 0 with at most two decimals`, `مبلغ الفاتورة ${number} يجب أن يكون رقما أكبر من صفر بخانتين عشريتين على الأكثر`) };
        }
        chosen.push({ ...found, number, asked });
    }
    chosen.sort((a, b) => compareRows(a.invoice, b.invoice) || compareText(a.purchase.poNumber, b.purchase.poNumber));
    return { chosen };
};

const linkOf = ({ purchase, invoice }, amount) => ({ key: purchase.key, poNumber: purchase.poNumber, invoiceId: invoice.id, amount: money(amount) });

export const planNewPayment = (purchases, ask) => {
    const { chosen, refusal } = choose(purchases, ask);
    if (refusal) return refusal;
    const payment = amountOf(ask.amount);
    if (payment === null) return refuse(400, 'the payment must be above 0 with at most two decimals', 'يجب أن يكون مبلغ الدفعة أكبر من صفر بخانتين عشريتين على الأكثر');

    // Open is what the schedule of the purchase still shows; the day does not change any amount.
    const schedules = new Map();
    for (const item of chosen) {
        if (!schedules.has(item.purchase)) schedules.set(item.purchase, orderSchedule(scheduleInput(item.purchase), ''));
        item.open = cents(schedules.get(item.purchase).rows.find((row) => idOf(row.id) === item.id)?.outstanding);
        if (item.asked !== null && item.asked > item.open) {
            return refuse(409, `invoice ${item.number}: ${figure(item.asked)} is asked but only ${figure(item.open)} is open`,
                `الفاتورة ${item.number}: المطلوب ${figure(item.asked)} والمفتوح ${figure(item.open)} فقط`);
        }
    }
    const askedTotal = total(chosen.map((item) => item.asked ?? 0n));
    if (askedTotal > payment) {
        return refuse(400, `the asked amounts ${figure(askedTotal)} are above the payment ${figure(payment)}`,
            `مجموع المبالغ المطلوبة ${figure(askedTotal)} أكبر من الدفعة ${figure(payment)}`);
    }
    if (chosen.every((item) => item.open === 0n)) return refuse(409, 'every chosen invoice is paid already', 'كل الفواتير المختارة مدفوعة بالفعل');

    let rest = payment - askedTotal;
    for (const item of chosen) {
        item.give = item.asked ?? smaller(item.open, rest);
        if (item.asked === null) rest -= item.give;
    }
    return { ok: true, links: chosen.filter((item) => item.give > 0n).map((item) => linkOf(item, item.give)), rest: money(rest) };
};

export const planTie = (purchases, payment, ask) => {
    const { chosen, refusal } = choose(purchases, ask);
    if (refusal) return refusal;
    const paymentId = idOf(payment?.id);
    let free = cents(payment?.free);

    // Per purchase: this payment's money there that is not tied yet, and what the purchase still has to pay.
    const pools = new Map();
    for (const item of chosen) {
        const { purchase } = item;
        if (!pools.has(purchase)) {
            const { ofInvoice, ofPayment, tied } = tiesOf(purchase); // once per purchase, however many of its invoices are chosen
            const mine = rowsOf(purchase.payments).filter((p) => paymentId !== null && idOf(p.id) === paymentId);
            const untied = total(mine.map((p) => notBelowZero(cents(p.amount) - (ofPayment.get(p) ?? 0n))));
            pools.set(purchase, {
                ofInvoice,
                own: smaller(untied, notBelowZero(cents(purchase.received) - tied)),
                room: notBelowZero(cents(purchase.committed) - cents(purchase.received)),
            });
        }
        item.space = notBelowZero(cents(item.invoice.amount) - (pools.get(purchase).ofInvoice.get(item.id) ?? 0n));
    }
    const possible = (item) => {
        const pool = pools.get(item.purchase);
        return smaller(item.space, pool.own + smaller(free, pool.room));
    };
    const above = (item) => refuse(409, `invoice ${item.number}: ${figure(item.asked)} is asked but only ${figure(possible(item))} is possible`,
        `الفاتورة ${item.number}: المطلوب ${figure(item.asked)} والممكن ${figure(possible(item))} فقط`);

    // First each asked amount on its own, then all of them against the money this payment has to give.
    const asked = chosen.filter((item) => item.asked !== null);
    for (const item of asked) if (item.asked > possible(item)) return above(item);
    const askedTotal = total(asked.map((item) => item.asked));
    const held = free + total([...new Set(asked.map((item) => item.purchase))].map((p) => pools.get(p).own));
    if (askedTotal > held) {
        return refuse(400, `the asked amounts ${figure(askedTotal)} are above the ${figure(held)} the payment has to give`,
            `مجموع المبالغ المطلوبة ${figure(askedTotal)} أكبر من المتاح من الدفعة ${figure(held)}`);
    }

    for (const item of [...asked, ...chosen.filter((c) => c.asked === null)]) {
        // The invoices before this one may have used up the money or the room of the purchase.
        if (item.asked !== null && item.asked > possible(item)) return above(item);
        const give = item.asked ?? possible(item);
        const pool = pools.get(item.purchase);
        item.give = give;
        item.fromPo = smaller(give, pool.own);
        item.fromFree = give - item.fromPo;
        pool.own -= item.fromPo;
        pool.room -= item.fromFree;
        free -= item.fromFree;
    }
    const links = chosen.filter((item) => item.give > 0n)
        .map((item) => ({ ...linkOf(item, item.give), fromPo: money(item.fromPo), fromFree: money(item.fromFree) }));
    if (!links.length) return refuse(409, 'this payment has nothing it can give to the chosen invoices', 'لا يوجد في هذه الدفعة ما يمكن ربطه بالفواتير المختارة');
    return { ok: true, links };
};
