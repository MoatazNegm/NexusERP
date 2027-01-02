// The two pies of the Finance Dashboard. Calculations only: nothing is stored or changed.
// What is owed and paid comes from the receivables and payables, what is late from the due dates of the invoices (shared/paymentSchedule.js,
// shared/supplierCover.js), so the dashboard says the same as the payment schedules. One order or PO is in one slice, the first that fits:
// paid in full, overdue (an invoice is past its due date and not paid in full), partly paid (orders only), not due.
import { orderSchedule } from './paymentSchedule.js';
import { scheduleInput } from './supplierCover.js';
import { statusForChecks } from './orderHoldRules.js';
import { computeReceivables, computePayables } from './arap.js';

const DAY = 86400000;
const GOODS_BILLED = ['INVOICED', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED', 'PARTIAL_PAYMENT'];
const cents = (x) => Math.round((Number(x) || 0) * 100);

// An order invoiced or delivered before there were invoices on it: late when the payment days of the order are over, counted as the payment alert does.
// An order on hold counts as in the status before the hold: a hold does not move what is due.
export const lateWithoutInvoice = (order, { now, slaDays }) => {
    if (!GOODS_BILLED.includes(statusForChecks(order))) return false;
    const log = (Array.isArray(order.logs) ? order.logs : []).filter(l => l && (l.status === 'INVOICED' || l.status === 'DELIVERED')).pop();
    return Boolean(log) && (now - Date.parse(log.timestamp)) / DAY > (order.paymentSlaDays || slaDays);
};

const allReturned = ({ items }) => Array.isArray(items) && items.length > 0 && items.every(it => it && it.alteredQty === 0);

const collect = (keys, list) => {
    const slices = Object.fromEntries(keys.map(k => [k, { count: 0, amount: 0, late: 0, [list]: [], openings: [] }]));
    const put = (key, id, amount, late) => { const s = slices[key]; s.count += 1; s.amount += cents(amount); s.late += cents(late); s[list].push(id); };
    const done = () => { Object.values(slices).forEach(s => { s.amount /= 100; s.late /= 100; }); return slices; };
    return { put, done };
};

// inputs: scheduleInputs() of server.js, one per order that is not cancelled and no stock order
export const ordersByPaymentState = (inputs, orders, ctx) => {
    const byId = new Map(orders.map(o => [o.id, o]));
    const { put, done } = collect(['fully_paid', 'overdue', 'partially_paid', 'not_due'], 'orderIds');
    inputs.forEach(input => {
        const order = byId.get(input.orderId);
        if (order.blanketOrder && !(input.committed > 0)) return; // a contract owes nothing itself, its call-offs do
        if (allReturned(order)) return; // it owes nothing, as a PO without a value
        const { outstanding, overdue, received } = orderSchedule(input, ctx.today).totals;
        const late = input.invoices.length ? overdue : lateWithoutInvoice(order, ctx) ? outstanding : 0;
        if (input.committed > 0 && !(outstanding > 0)) put('fully_paid', order.id, input.committed, 0);
        else if (late > 0) put('overdue', order.id, outstanding, late);
        else if (received > 0) put('partially_paid', order.id, outstanding, 0);
        else put('not_due', order.id, outstanding, 0);
    });
    return done();
};

// purchases: allPurchasesWithMoney() of shared/supplierPos.js
export const purchasesByPaymentState = (purchases, today) => {
    const { put, done } = collect(['paid', 'overdue', 'not_due'], 'poKeys');
    purchases.forEach(po => {
        if (!(po.committed > 0)) return; // a PO without a value has nothing to pay
        const { outstanding, overdue } = orderSchedule(scheduleInput(po), today).totals;
        if (!(outstanding > 0)) put('paid', po.key, po.committed, 0);
        else if (overdue > 0) put('overdue', po.key, outstanding, overdue);
        else put('not_due', po.key, outstanding, 0);
    });
    return done();
};

// t271: what is still open of the opening balances, one entry per customer and per supplier account: the sum of its opening entries as Accounts receivable and
// Accounts payable add it (the same code reads it). Payments are never set against an opening balance: it is lowered by another opening entry only, which may
// also be a correction, so it is not shown as partly paid, and a balance of 0 is not shown as paid. An opening on a wallet or on a PO wallet is no debt and
// stays out: the money counts on the order that is paid with it.
export const openingsOf = ({ ledger, customers, suppliers }) => {
    const people = (list) => (Array.isArray(list) ? list : []).filter(Boolean), open = (x) => Math.abs(x.amount) > 0.004;
    return {
        customers: computeReceivables([], people(ledger), people(customers)).byCustomer.map(r => ({ id: r.customerId, name: r.customerName, amount: r.openingBalance })).filter(open),
        suppliers: computePayables({ ledger: people(ledger), suppliers: people(suppliers) }).bySupplier.map(r => ({ id: r.supplierId, name: r.supplierName, amount: r.openingBalance })).filter(open),
    };
};

// An opening balance has no due date, so it is never late: it is in `not_due`. One with the opposite sign (we owe the customer, the supplier owes us) cannot be
// a part of a pie and belongs to no order: it is in `credit`, below zero, so the open slices and the credit add up to the accounts.
export const withOpenings = (slices, openings) => {
    const out = { ...slices, credit: { count: 0, amount: 0, late: 0, [slices.not_due.poKeys ? 'poKeys' : 'orderIds']: [], openings: [] } };
    openings.forEach(o => {
        const key = o.amount > 0 ? 'not_due' : 'credit', s = out[key];
        out[key] = { ...s, count: s.count + 1, amount: (cents(s.amount) + cents(o.amount)) / 100, openings: [...s.openings, o] };
    });
    return out;
};
