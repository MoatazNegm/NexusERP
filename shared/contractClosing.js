// What a contract is worth at closing. Money is added and compared in whole cents.
// No imports: it runs in a browser too.

// A number, also one written as text; every other value that is no finite number is 0.
const num = (value) => {
    const n = typeof value === 'string' ? Number(value) : value;
    return Number.isFinite(n) ? n : 0;
};

// The one rounding of CONTRACT.md before its division: round(x) = cents(x) / 100.
const cents = (x) => Math.round((x + Number.EPSILON) * 100);

const entries = (list) => (Array.isArray(list) ? list.filter((entry) => entry !== null && typeof entry === 'object') : []);

const total = (list, of) => list.reduce((sum, entry) => sum + of(entry), 0);

const centsTotal = (list, key) => total(list, (entry) => cents(num(entry[key])));

// Rounded figures in an entry: 1 when not said, else a whole number, never below 0.
const figuresOf = ({ figures }) => (figures === undefined ? 1 : Math.max(0, Math.trunc(num(figures))));

export const closingValue = (orders) => {
    let amount = 0;
    let home = 0;
    for (const order of entries(orders)) {
        const own = cents(num(order.amount));
        const rate = num(order.rate);
        amount += own;
        home += cents((own / 100) * (rate > 0 ? rate : 1));
    }
    return { amount: amount / 100, home: home / 100 };
};

export const rateRounding = (input) => {
    const owed = entries(input?.owed);
    const paid = entries(input?.paid);
    if (owed.length === 0) return 0;
    if (!(centsTotal(paid, 'amount') >= centsTotal(owed, 'amount'))) return 0;
    const gap = centsTotal(owed, 'home') - centsTotal(paid, 'home');
    const figures = total(owed, figuresOf) + total(paid, figuresOf);
    // Half a cent for each figure: twice the gap against the number of figures.
    return gap > 0 && 2 * gap <= figures ? gap / 100 : 0;
};
