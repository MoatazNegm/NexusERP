// When does which money come in? See TASK.md; CONTRACT.md has the data.
// Money is never calculated in floating point: a number is read as the exact decimal it is written as
// (digits in a BigInt and the count of decimal places), and everything after rounding is whole cents.

const DAY = 86400000;

// { v, s } means v / 10^s. Missing, unreadable and negative numbers count as 0.
export const decimal = (x) => {
    const n = typeof x === 'number' || typeof x === 'string' ? Number(x) : 0;
    if (!Number.isFinite(n) || n <= 0) return { v: 0n, s: 0 };
    const [mantissa, exponent = '0'] = String(n).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const v = BigInt(whole + fraction);
    const s = fraction.length - Number(exponent);
    return s < 0 ? { v: v * 10n ** BigInt(-s), s: 0 } : { v, s };
};

const add = (a, b) => {
    const s = Math.max(a.s, b.s);
    return { v: a.v * 10n ** BigInt(s - a.s) + b.v * 10n ** BigInt(s - b.s), s };
};

// Not negative here, so half a cent goes up.
export const toCents = ({ v, s }) => {
    if (s <= 2) return v * 10n ** BigInt(2 - s);
    const unit = 10n ** BigInt(s - 2);
    return (v + unit / 2n) / unit;
};

export const money = (cents) => Number(cents) / 100;
export const smaller = (a, b) => (a < b ? a : b);
const sum = (list, key) => list.reduce((total, item) => total + item[key], 0n);
export const compareText = (a, b) => {
    const x = String(a ?? ''), y = String(b ?? '');
    return x < y ? -1 : x > y ? 1 : 0;
};
export const compareRows = (a, b) => compareText(a.dueDate, b.dueDate) || compareText(a.issueDate, b.issueDate) || compareText(a.number, b.number);

const head = ({ orderId, orderNumber, reference }) => ({ orderId, orderNumber, reference });

// A list that is missing or is no list has no rows; a row that is missing or null is left out.
const present = (list) => (Array.isArray(list) ? list.filter((item) => item !== null && item !== undefined) : []);

// One order, all amounts in cents (BigInt).
const workOut = (given, today) => {
    const input = given ?? {};
    const rate = decimal(input.rate);
    const { v: rateValue, s: rateScale } = rate.v === 0n ? { v: 1n, s: 0 } : rate;
    const committed = toCents(decimal(input.committed));

    // Amounts follow the order of issue: each row is the rounded running total less the rows before it.
    let toPay = { v: 0n, s: 0 };
    let invoiced = 0n;
    // Money tied to a row (`own`, a number) stays with it.
    const ties = new Map();
    const rows = present(input.invoices).map(({ id, number, toPay: value, issueDate, dueDate, own }) => {
        toPay = add(toPay, decimal(value));
        const upToHere = smaller(toCents({ v: toPay.v * rateValue, s: toPay.s + rateScale }), committed);
        const amount = upToHere - invoiced;
        invoiced = upToHere;
        const row = { ...head(input), id, number, amount, issueDate, dueDate };
        ties.set(row, typeof own === 'number' ? toCents(decimal(own)) : 0n);
        return row;
    });

    // Tied money is set aside first; the rest follows the due dates.
    rows.sort(compareRows);
    let left = toCents(decimal(input.received));
    const pay = (amount) => {
        const received = smaller(left, amount);
        left -= received;
        return { received, outstanding: amount - received };
    };
    for (const row of rows) {
        const tied = smaller(smaller(ties.get(row), row.amount), left);
        ties.set(row, tied);
        left -= tied;
    }
    for (const row of rows) {
        const tied = ties.get(row);
        const { received, outstanding } = pay(row.amount - tied);
        Object.assign(row, { received: tied + received, outstanding });
        // Date.parse reads a bare date as UTC, so there is no summer time in the difference.
        const diff = (Date.parse(row.dueDate) - Date.parse(today)) / DAY;
        row.state = row.outstanding === 0n ? 'paid' : diff < 0 ? 'overdue' : 'due';
        row.partly = row.received > 0n && row.outstanding > 0n;
        row.days = Math.abs(diff);
    }

    const open = committed - invoiced;
    const notInvoiced = open > 0n ? [{ ...head(input), amount: open, ...pay(open) }] : [];
    return { rows, notInvoiced, overpaid: left };
};

// Totals of the given rows and entries, and the change from cents to L.E.
const answer = (rows, notInvoiced, overpaid) => {
    const overdue = sum(rows.filter((r) => r.state === 'overdue'), 'outstanding');
    const notYetDue = sum(rows.filter((r) => r.state === 'due'), 'outstanding');
    const open = sum(notInvoiced, 'outstanding');
    const inMoney = (item) => ({ ...item, amount: money(item.amount), received: money(item.received), outstanding: money(item.outstanding) });
    return {
        rows: rows.map(inMoney),
        notInvoiced: notInvoiced.map(inMoney),
        totals: {
            invoiced: money(sum(rows, 'amount')),
            received: money(sum(rows, 'received') + sum(notInvoiced, 'received')),
            overdue: money(overdue),
            notYetDue: money(notYetDue),
            notInvoiced: money(open),
            outstanding: money(overdue + notYetDue + open),
        },
        overpaid: money(overpaid),
    };
};

export const orderSchedule = (input, today) => {
    const { rows, notInvoiced, overpaid } = workOut(input, today);
    return answer(rows, notInvoiced, overpaid);
};

export const customerSchedule = (inputs, today) => {
    const orders = present(inputs).map((input) => workOut(input, today));
    const rows = orders.flatMap((o) => o.rows).sort((a, b) => compareRows(a, b) || compareText(a.orderNumber, b.orderNumber));
    const notInvoiced = orders.flatMap((o) => o.notInvoiced).sort((a, b) => compareText(a.orderNumber, b.orderNumber));
    return answer(rows, notInvoiced, sum(orders, 'overpaid'));
};
