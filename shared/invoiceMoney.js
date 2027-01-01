// Calculations only: nothing is stored, changed or deleted.
const get = (o, k) => { try { return o[k]; } catch { return undefined; } };
const isObject = v => { try { return v !== null && typeof v === 'object' && !Array.isArray(v); } catch { return false; } };
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const read = v => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && DECIMAL.test(v.trim()) ? Number(v) : NaN;
    return Number.isFinite(n) ? n || 0 : undefined;
};
const num = v => read(v) ?? 0;
const rateOf = v => num(v) > 0 ? num(v) : 1;
const entries = v => {
    const out = [];
    try {
        if (Array.isArray(v)) for (let i = 0; i < v.length; i++) {
            const entry = get(v, i);
            if (isObject(entry)) out.push(entry);
        }
    } catch { /* an unreadable list counts as far as it was read */ }
    return out;
};

// Exact decimal arithmetic: a figure is [digits, power of ten].
const dec = n => {
    const [mantissa, power = '0'] = String(n).split('e');
    const [int, fraction = ''] = mantissa.split('.');
    return [BigInt(int + fraction), Number(power) - fraction.length];
};
const add = ([a, x], [b, y]) => {
    const low = Math.min(x, y);
    return [a * 10n ** BigInt(x - low) + b * 10n ** BigInt(y - low), low];
};
const times = (a, b) => { const [x, y] = [dec(a), dec(b)]; return [x[0] * y[0], x[1] + y[1]]; };
const sum = figures => figures.reduce((total, n) => add(total, dec(n)), [0n, 0]);
// Two decimals, half away from zero, never -0; a result too large for a number stops at the largest one.
const cents = ([digits, power]) => {
    const shift = BigInt(power + 2);
    const size = digits < 0n ? -digits : digits;
    const whole = shift >= 0n ? size * 10n ** shift : (size + 10n ** -shift / 2n) / 10n ** -shift;
    const result = Math.min(Number(`${whole}e-2`), Number.MAX_VALUE);
    return digits < 0n && result ? -result : result;
};

export const vatOwed = input => {
    const order = isObject(input) ? input : {};
    const state = get(order, 'state');
    if (state !== 'part' && state !== 'all') return 0;
    const invoices = entries(get(order, 'invoices'));
    if (!invoices.length) return state === 'all' ? num(get(order, 'whole')) : 0;
    const rate = get(order, 'rate');
    const invoiced = cents(sum(invoices.map(invoice =>
        read(get(invoice, 'vatLE')) ?? cents(times(num(get(invoice, 'vat')), rateOf(get(invoice, 'rate') ?? rate))))));
    if (state === 'part' || get(order, 'full') === true) return invoiced;
    const billed = sum(invoices.map(invoice => num(get(invoice, 'vat'))));
    const rest = cents(add(dec(num(get(order, 'vat'))), [-billed[0], billed[1]]));
    return cents(add(dec(invoiced), dec(cents(times(rest, rateOf(rate))))));
};

export const contractClaim = input => {
    const contract = isObject(input) ? input : {};
    if (get(contract, 'closed') === true) return { amount: 0, amountLE: 0 };
    const amount = cents(sum(entries(get(contract, 'invoices')).map(invoice => num(get(invoice, 'toPay')))));
    return { amount, amountLE: cents(times(amount, rateOf(get(contract, 'rate')))) };
};
