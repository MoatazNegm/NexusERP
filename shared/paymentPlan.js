// t279, t280: the time plan behind the tiles "Accounts receivable" and "Accounts payable" of the Finance Dashboard. Calculations only: nothing is stored or changed.
// The total of a tile is the total of Accounts receivable (GET /api/v1/ar) or Accounts payable (GET /api/v1/ap), shared/arap.js. The lines are the open rows of the
// payment schedules the app shows per order, customer, PO and supplier (customerSchedule, supplierSchedule), all of them together. What the accounts hold besides
// has a line of its own, so the parts always add up to the tile: opening balances, money that is set off, and the cent a PO on several orders is rounded by.
import { customerSchedule } from './paymentSchedule.js';
import { supplierSchedule } from './supplierCover.js';
import { openingsOf, lateWithoutInvoice } from './financeDashboard.js';

const DAY = 86400000;
// in the order the plan shows them; the first five are the periods of a due date
export const PLAN_PARTS = ['overdue', 'week', 'month', 'next', 'later', 'undated', 'openings', 'credit', 'rounding'];
const cents = (x) => Math.round((Number(x) || 0) * 100);
const txt = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

// The last day of each period. A week is Saturday to Friday; days of this week that are in the next month count as this week.
export const planPeriods = (today) => {
    const now = Date.parse(today), [y, m] = today.split('-').map(Number);
    const week = dayOf(now + ((5 - new Date(now).getUTCDay() + 7) % 7) * DAY);
    return { week, month: dayOf(Date.UTC(y, m, 0)), next: dayOf(Date.UTC(y, m + 1, 0)) };
};
const periodOf = (row, ends) => (row.state === 'overdue' ? 'overdue' : !row.dueDate ? 'undated' : row.dueDate <= ends.week ? 'week' : row.dueDate <= ends.month ? 'month' : row.dueDate <= ends.next ? 'next' : 'later');

const schedulesToLines = ({ rows, notInvoiced }, ends, more) => [
    ...rows.filter(r => r.outstanding > 0).map(r => ({ part: periodOf(r, ends), ...more(r), invoice: r.number, dueDate: r.dueDate, amount: r.outstanding, ...(r.state === 'overdue' ? { days: r.days } : {}) })),
    ...notInvoiced.filter(r => r.outstanding > 0).map(r => ({ part: 'undated', ...more(r), amount: r.outstanding })),
];
const openingLines = (openings) => openings.map(o => ({ part: o.amount > 0 ? 'openings' : 'credit', why: 'opening', name: o.name, amount: o.amount }));

const answer = (lines, total, ends) => {
    const rest = cents(total) - lines.reduce((t, l) => t + cents(l.amount), 0);
    if (rest) lines.push({ part: 'rounding', name: '', amount: rest / 100 });
    const parts = Object.fromEntries(PLAN_PARTS.map(k => [k, { count: 0, amount: 0 }]));
    lines.forEach(l => { const p = parts[l.part]; p.count += 1; p.amount += cents(l.amount); });
    Object.values(parts).forEach(p => { p.amount /= 100; });
    const at = (l) => l.dueDate || '9999', place = (l) => PLAN_PARTS.indexOf(l.part);
    lines.sort((a, b) => place(a) - place(b) || (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) || b.amount - a.amount);
    return { total: cents(total) / 100, ends, parts, lines };
};

// inputs: scheduleInputs() of server.js; receivables: computeReceivables() of the same data
export const receivablePlan = ({ inputs, receivables, db, today, slaDays, now }) => {
    const ends = planPeriods(today), rowOf = new Map(receivables.byOrder.map(r => [r.orderId, r])), orderOf = new Map(db.orders.map(o => [o.id, o]));
    // A contract owes what its own invoices say, without the invoice from before there was a list: its call-offs are receivables already (shared/arap.js).
    const counted = inputs.map(i => { const r = rowOf.get(i.orderId); return r.blanketOrder ? { ...i, committed: r.committed, received: Math.max(0, r.paid), invoices: i.invoices.filter(x => !String(x.id).startsWith('old-')) } : i; });
    const withInvoice = new Set(counted.filter(i => i.invoices.length).map(i => i.orderId));
    const lines = schedulesToLines(customerSchedule(counted, today), ends, r => {
        const late = !withInvoice.has(r.orderId) && lateWithoutInvoice(orderOf.get(r.orderId), { now, slaDays });
        return { name: rowOf.get(r.orderId).customerName, number: r.orderNumber, reference: r.reference, orderIds: [r.orderId], ...(late ? { late } : {}) };
    });
    const shown = new Map(), owed = new Map(), over = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    lines.forEach(l => add(shown, l.orderIds[0], cents(l.amount)));
    receivables.byOrder.forEach(r => {
        add(owed, r.customerName, cents(r.receivable));
        if (r.overpaid > 0) over.set(r.customerName, [...(over.get(r.customerName) || []), r.orderId]);
        // more money was taken off the order again than it had: it owes that besides its value, and no invoice names it
        const more = cents(r.receivable) - (shown.get(r.orderId) || 0);
        if (more > 0) lines.push({ part: 'undated', name: r.customerName, number: r.internalOrderNumber || r.orderId, orderIds: [r.orderId], amount: more / 100 });
    });
    // What a customer paid above the value of one order is set off against the customer's other orders in Accounts receivable: said on a line of its own.
    receivables.byCustomer.forEach(c => { const setOff = cents(c.receivable) - cents(c.openingBalance) - (owed.get(c.customerName) || 0); if (setOff < 0) lines.push({ part: 'credit', why: 'overpaid', name: c.customerName, orderIds: over.get(c.customerName) || [], amount: setOff / 100 }); });
    return answer([...lines, ...openingLines(openingsOf(db).customers)], receivables.total, ends);
};

// purchases: allPurchasesWithMoney() of shared/supplierPos.js; payables: computePayables() of the same data
export const payablePlan = ({ purchases, payables, db, today }) => {
    const ends = planPeriods(today), poOf = new Map(purchases.map(p => [p.key, p])), known = new Map((Array.isArray(db.suppliers) ? db.suppliers : []).filter(Boolean).map(s => [txt(s.id), s.name]));
    const lines = schedulesToLines(supplierSchedule(purchases, 0, today), ends, r => { const po = poOf.get(r.orderId); return { name: known.get(po.supplierId) || po.supplierName || 'Unknown', number: po.poNumber, reference: po.reference, poKeys: [po.key] }; });
    // a part on a PO without a supplier record is owed in the accounts, but no PO list can show it: the order says where it is
    payables.byOrderSupplier.filter(r => !txt(r.supplierId) && r.payable > 0).forEach(r => lines.push({ part: 'undated', name: r.supplierName, number: '', reference: r.internalOrderNumber || r.orderId, amount: r.payable }));
    return answer([...lines, ...openingLines(openingsOf(db).suppliers)], payables.total, ends);
};
