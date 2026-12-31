// How much of an order counts as sold, and what the books show for it. Pure functions: amounts in the currency of the order, costs in L.E.; every amount counts once.
// All sums are exact fractions [numerator, denominator] of BigInt; half a cent rounds up (towards plus infinity).
const GONE = ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED'];
const MONEY = ['net', 'vat', 'wht'];
const ZERO = [0n, 1n];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const object = (v) => (isObject(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v : []);
const objects = (v) => list(v).filter(isObject);

const gcd = (a, b) => {
    while (b) [a, b] = [b, a % b];
    return a < 0n ? -a : a;
};
const ratio = (n, d) => {
    const g = gcd(n, d) || 1n;
    return [n / g, d / g];
};
const add = (a, b) => ratio(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const mul = (a, b) => ratio(a[0] * b[0], a[1] * b[1]);

// A number (or a text holding one) as the exact decimal it is written as; anything unreadable is 0.
const decimal = (value) => {
    const x = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : 0;
    if (!Number.isFinite(x)) return ZERO;
    const [digits, exponent = '0'] = String(x).split('e');
    const [whole, fraction = ''] = digits.split('.');
    const scale = fraction.length - Number(exponent);
    const n = BigInt(whole + fraction);
    return scale > 0 ? ratio(n, 10n ** BigInt(scale)) : [n * 10n ** BigInt(-scale), 1n];
};

const toNumber = ([n, d]) => {
    const spare = BigInt(Math.max(0, d.toString(2).length - 1000));
    return Number(n >> spare) / Number(d >> spare);
};

// Whole cents, as a BigInt.
const roundCents = ([n, d]) => {
    const top = 200n * n + d;
    const bottom = 2n * d;
    const q = top / bottom;
    return top % bottom < 0n ? q - 1n : q;
};
const cents = (value) => roundCents(decimal(value));
const money = (c) => Number(c) / 100;

const sum = (rows) => {
    const total = { net: 0n, vat: 0n, wht: 0n };
    for (const row of rows) for (const key of MONEY) total[key] += cents(row[key]);
    return total;
};
const amounts = ({ net, vat, wht }) => ({ net: money(net), vat: money(vat), gross: money(net + vat), wht: money(wht) });

const idOf = (row) => (typeof row.lineId === 'string' || typeof row.lineId === 'number' ? String(row.lineId) : null);

// For each line, how many of its units are invoiced: `taken` out of `qty`. Every invoiced unit is used once.
const invoicedUnits = (lines, parts) => {
    const left = new Map();
    for (const part of parts) {
        const id = idOf(part);
        if (id !== null) left.set(id, add(left.get(id) ?? ZERO, decimal(part.qty)));
    }
    return lines.map((line) => {
        const qty = decimal(line.qty);
        const id = idOf(line);
        const open = left.get(id) ?? ZERO;
        if (qty[0] <= 0n || open[0] <= 0n) return { share: 0, full: false };
        const full = open[0] * qty[1] >= qty[0] * open[1];
        const taken = full ? qty : open;
        left.set(id, add(open, [-taken[0], taken[1]]));
        return { share: toNumber(mul(taken, [qty[1], qty[0]])), full };
    });
};

export const soldPart = (input) => {
    const order = object(input);
    const lines = objects(order.lines);
    const invoices = objects(order.invoices);
    const parts = invoices.flatMap((invoice) => objects(invoice.parts));
    const units = invoicedUnits(lines, parts);
    const whole = sum(lines);

    const stateOf = () => {
        if (order.status === 'REJECTED') return 'none';
        if (GONE.includes(order.status) || order.closed === true) return 'all';
        if (invoices.length === 0) return order.status === 'INVOICED' || order.hasNumber === true ? 'all' : 'none';
        if (order.single === true) return 'all';
        const charged = units.filter((_, i) => cents(lines[i].net) > 0n);
        return charged.length > 0 && charged.every((u) => u.full) ? 'all' : 'part';
    };
    const state = stateOf();

    const sold = state === 'all' ? whole : sum(state === 'part' ? parts : []);
    const rest = {};
    for (const key of MONEY) rest[key] = whole[key] - sold[key];
    const share = units.map((u) => (state === 'part' ? u.share : state === 'all' ? 1 : 0));
    return { state, ...amounts(sold), share, rest: amounts(rest) };
};

// The simplest fraction that gives this very number, so that a share of 1/3 counts as one third.
const shareRatio = (value) => {
    const x = Math.min(1, Math.max(0, toNumber(decimal(value))));
    let scaled = x;
    let power = 1n;
    while (!Number.isInteger(scaled)) {
        scaled *= 2;
        power *= 2n;
    }
    let [n, d] = [BigInt(scaled), power];
    let [p, lastP, q, lastQ] = [1n, 0n, 0n, 1n];
    do {
        const term = n / d;
        [n, d] = [d, n % d];
        [p, lastP] = [term * p + lastP, p];
        [q, lastQ] = [term * q + lastQ, q];
    } while (d !== 0n && toNumber([p, q]) !== x);
    return [p, q];
};

export const bookedFigures = (input) => {
    const { sold: soldInput, rate: rateInput, lineCosts, paid, receivable } = object(input);
    const sold = object(soldInput);
    const given = decimal(rateInput);
    const rate = given[0] === 0n ? [1n, 1n] : given;
    // Money in cents times the rate, to whole cents of L.E.
    const local = (value) => roundCents(mul([cents(value), 100n], rate));

    const costs = list(lineCosts).map(decimal);
    const shares = list(sold.share);
    const wholeCost = roundCents(costs.reduce(add, ZERO));
    const cost = sold.state === 'all'
        ? wholeCost
        : roundCents(costs.reduce((total, c, i) => add(total, mul(c, shareRatio(shares[i]))), ZERO));

    const revenue = local(sold.net);
    const outputVat = local(sold.vat);
    const withheld = local(sold.wht);
    const openOrder = cents(paid) + cents(receivable) - revenue - outputVat + withheld;
    return {
        revenue: money(revenue),
        outputVat: money(outputVat),
        withheld: money(withheld),
        cost: money(cost),
        profit: money(revenue - cost),
        inProgress: money(wholeCost - cost),
        openOrder: money(openOrder),
    };
};
