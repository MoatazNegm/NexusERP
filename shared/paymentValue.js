// What a payment in a foreign currency is worth in home money, and how it splits between wallet and cash.
// No imports: this also runs in a browser.

// A number, or a number written as text; every other value counts as 0.
const num = (value) => {
    const n = typeof value === 'string' ? Number(value) : value;
    return Number.isFinite(n) ? n : 0;
};
// The one rounding of the money figures. Never -0 and never an endless number.
const round = (x) => {
    const r = Math.round((x + Number.EPSILON) * 100) / 100;
    return Number.isFinite(r) && r !== 0 ? r : 0;
};
const money = (value) => round(num(value));
const cents = (figure) => Math.round(figure * 100);
const rateOf = (value) => (num(value) > 0 ? num(value) : 1);

export const homeValue = (input) => {
    const { amount, rate, open, openHome } = input ?? {};
    const paid = money(amount);
    const perUnit = rateOf(rate);
    const plain = round(paid * perUnit);
    if (paid <= 0 || cents(paid) !== cents(money(open))) return plain;
    const rest = money(openHome);
    const over = cents(rest) - cents(plain);
    // Half a cent of the order's currency is perUnit / 2 cents of home money.
    return over > 0 && over < perUnit / 2 ? rest : plain;
};

export const splitValue = (input) => {
    const { amount, rate, home, fromWallet, credit } = input ?? {};
    const paid = money(amount);
    if (paid <= 0) return { wallet: 0, cash: 0 };
    const value = money(home);
    const part = Math.min(Math.max(money(fromWallet), 0), paid);
    const available = Math.max(money(credit), 0);
    if (part === 0) return { wallet: 0, cash: value };
    if (cents(part) === cents(paid)) return { wallet: Math.min(value, available), cash: 0 };
    const wallet = Math.min(round(part * rateOf(rate)), available);
    return { wallet, cash: Math.max(cents(value) - cents(wallet), 0) / 100 };
};
