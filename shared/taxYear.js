// The day and the year an order counts in. See TASK.md and CONTRACT.md.
const FORM = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n, width) => String(n).padStart(width, '0');

// Calendar arithmetic only, so a YYYY-MM-DD text never depends on the time zone.
const isRealDay = (text) => {
    const [, y, m, d] = FORM.exec(text)?.map(Number) ?? [];
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    return m >= 1 && m <= 12 && d >= 1 && d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
};

// The local day of a time; '' when it is none, or its year does not fit in YYYY.
const localDay = (date) => {
    const y = date.getFullYear();
    return y >= 0 && y <= 9999 ? `${pad(y, 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}` : '';
};

const readDay = (value) => {
    if (typeof value === 'string') {
        if (FORM.test(value)) return isRealDay(value) ? value : '';
        return localDay(new Date(value));
    }
    if (typeof value === 'number') return localDay(new Date(value));
    // getTime of Date itself: throws for all but a Date, and ignores overridden methods.
    try { return localDay(new Date(Date.prototype.getTime.call(value))); } catch { return ''; }
};

const latestInvoiceDay = (list) => {
    let latest = '';
    try {
        if (!Array.isArray(list)) return '';
        // Own indexes only: a huge list with holes must not be walked number by number.
        for (const key of Object.getOwnPropertyNames(list)) {
            if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= 4294967295) continue;
            try {
                const entry = list[key];
                const day = typeof entry === 'string' ? entry.trim() : '';
                if (day > latest && isRealDay(day)) latest = day;
            } catch { /* an entry that cannot be read is skipped */ }
        }
    } catch { /* a list that cannot be read counts as empty */ }
    return latest;
};

const result = (day, from) => ({ day, year: Number(day.slice(0, 4)), from });

export const taxDay = (orderDate, enteredAt, issueDates) => {
    const invoiced = latestInvoiceDay(issueDates);
    if (invoiced) return result(invoiced, 'invoice');
    const ordered = readDay(orderDate) || readDay(enteredAt);
    return ordered ? result(ordered, 'order') : { day: '', year: null, from: 'none' };
};
