// t271: did the money of an order come to `amount` once (order currency)? Then the order was settled at that amount, and a later payment, void or invoice
// keeps it there. Read from the payments in their order and the surplus that went to the customer general wallet; nothing is stored for it.
// `today`: the same value as it is rounded now; money that stands exactly there is settled there.
const cents = (v) => Math.round((Number(v) || 0) * 100);
export const moneyStoodAt = (order, amount, today) => {
    const payments = Array.isArray(order?.payments) ? order.payments.filter(Boolean) : [], at = cents(amount);
    if (!payments.length || at <= 0 || at === cents(today)) return false;
    const surplus = cents(order.surplusMovedToWallet), paid = payments.reduce((t, p) => t + cents(p.amount), 0);
    return [surplus, surplus + cents(order.paymentMovedToWallet)].some(moved => {
        if (paid - moved === cents(today)) return false;
        let kept = -moved;
        return payments.some(p => (kept += cents(p.amount)) === at);
    });
};
