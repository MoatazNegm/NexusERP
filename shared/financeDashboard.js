// The two pies of the Finance Dashboard. Calculations only: nothing is stored or changed.
// What is owed and paid comes from the receivables and payables, what is late from the due dates of the invoices (shared/paymentSchedule.js,
// shared/supplierCover.js), so the dashboard says the same as the payment schedules. One order or PO is in one slice, the first that fits:
// paid in full, overdue (an invoice is past its due date and not paid in full), partly paid (orders only), not due.
import { orderSchedule } from './paymentSchedule.js';
import { scheduleInput } from './supplierCover.js';
import { statusForChecks } from './orderHoldRules.js';

const DAY = 86400000;
const GOODS_BILLED = ['INVOICED', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED', 'PARTIAL_PAYMENT'];
const cents = (x) => Math.round((Number(x) || 0) * 100);

// An order invoiced or delivered before there were invoices on it: late when the payment days of the order are over, counted as the payment alert does.
// An order on hold counts as in the status before the hold: a hold does not move what is due.
const lateWithoutInvoice = (order, { now, slaDays }) => {
    if (!GOODS_BILLED.includes(statusForChecks(order))) return false;
    const log = (Array.isArray(order.logs) ? order.logs : []).filter(l => l && (l.status === 'INVOICED' || l.status === 'DELIVERED')).pop();
    return Boolean(log) && (now - Date.parse(log.timestamp)) / DAY > (order.paymentSlaDays || slaDays);
};

const allReturned = ({ items }) => Array.isArray(items) && items.length > 0 && items.every(it => it && it.alteredQty === 0);

const collect = (keys, list) => {
    const slices = Object.fromEntries(keys.map(k => [k, { count: 0, amount: 0, late: 0, [list]: [] }]));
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
