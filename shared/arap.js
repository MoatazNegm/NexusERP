// Accounts Receivable / Accounts Payable (R30, R34). ONE implementation for the server (/api/v1/ar, /api/v1/ap,
// Finance > Initial Balances, Balances & Stock Value, Dashboard) and the Finance > Ledger tab (R34 round 3, validator 2
// item 6: the Ledger tab AR/AP are the same figures as /ar, /ap and Initial Balances).
// AR (in L.E.; a foreign-currency order x its rate, round 4 D3) = every open (non-rejected) order: committed gross (net of the 1% withholding the customer keeps; a blanket order commits
//      nothing by itself, its call-offs do) minus the money received on it, plus the customer-level AR openings.
// AP = every ISSUED supplier PO component (not NEW / PENDING_OFFER / RFP_SENT / AWARDED / CANCELLED), gross (net + tax),
//      minus the supplier payments allocated to it, plus the supplier-level AP openings. A cancelled (REJECTED) order counts only the supplier POs
//      its cancel kept because the supplier delivered on them (v1.0001218).

import { isPoWithoutSupplier } from './issuedPo.js';
import { invoicesOf, dueOf } from './orderInvoices.js';
import { contractClaim } from './invoiceMoney.js';
import { isInternalStockOrder, orderFxRate, orderPaymentsLE, paymentLE, blanketRootOf, isClosedBlanketRoot, callOffsOfBlanket, sameCustomerName } from './orderMoney.js';
import { keptDeliveredPart } from './cancelKeep.js'; // t149
import { shareById } from './shareById.js'; // t178
import { poReleasedQty, isTakenFromStockEntry, ownRowAllocIndex, heldAwayQty, isOwnPoRowEntry, heldOnCancelIds, partStatusAP } from './allocHeld.js'; // v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP); v1.0001341: the PO quantity of a stock part (ERP-INTRANSIT-AP-DOUBLE, ERP-ALLOC-G1)
import { isDeadLink } from './deadLink.js';
import { roundCents } from './halfCent.js';
import { moneyStoodAt } from './stoodAt.js';

const REJECTED = 'REJECTED';
const r2w = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
// Odd stored tax percent fix (branch coder-oddtax): one reading of a stored component figure and of a component's input tax percent,
// used by the AP figures here, by the server (finance position taxes, supplier ledger, supplier statement) and by Finance screens.
// figAP: a number stays the same number, numeric text reads as its number, anything else (missing, null, other text, object) reads 0
// (the odd-data rule of DEVELOPMENT.md, utils.ts numOf). compTaxPctAP: no stored percent (field missing) = 14, the percent the app stores
// on every component it makes and the one the server applies when it records supplier money (payment allocation, PO cancel / extension,
// kept PO cap); a stored null keeps each place's own reading (`nullAs`, unchanged: the server itself reads null as 14 in some places and
// as 0 in others, so no single rule exists for it); any other stored value reads through figAP (an unreadable one counts 0, never NaN).
// For every value the app writes (a number) both give exactly the stored value, so normal data reads exactly as before.
export const figAP = (v) => Number(v) || 0;
// ERP-NULL-PART (O1 follow-up, odd parts): a line's parts as a list; a stored `components` that is not a list (object, text,
// number) counts as no parts (the stored value is not changed). A list, null or missing value reads as `(it.components || [])`.
export const partsOfAP = (it) => Array.isArray(it.components) ? it.components : [];
export const compTaxPctAP = (comp, nullAs) => {
    const v = comp ? comp.taxPercent : undefined;
    if (v === undefined) return 14;
    if (v === null) return nullAs;
    return figAP(v);
};
// odd-tax fix (point b), shared since v1.0001330: the percent named in a "Tax (14%)" label is the percent the figures under it use.
// No rows, or every row at 14: "14%" (as before); one other percent: that percent ("0%", "5%"); several: the distinct percents,
// lowest first ("0% / 14%"), at most three, else "mixed %" / "نسب مختلفة".
export const taxPctLabel = (rates, ar) => {
    const set = Array.from(new Set(Array.from(rates || []).map(r => Math.round(r * 100) / 100))).sort((a, b) => a - b);
    if (set.length === 0 || (set.length === 1 && set[0] === 14)) return '14%';
    if (set.length <= 3) return set.map(r => `${r.toLocaleString('en-US')}%`).join(' / ');
    return ar ? 'نسب مختلفة' : 'mixed %';
};
// ERP-PODOC-VAT0 (v1.0001330): the totals of a supplier PO document (Procurement > Download PO). Each part's percent through
// compTaxPctAP: a stored number is used as stored (0 stays 0, 5 stays 5); no stored percent (old data) = 14, the percent the server
// applies when it records supplier money; a stored null keeps the document's old reading 14. Up to v1.0001329 the document took
// (taxPercent || 14), so a 0 percent supplier was printed with 14 percent tax, under a fixed label "TAX (14%)".
export const poDocTotals = (comps) => {
    let subtotal = 0, tax = 0; const rates = [];
    (comps || []).forEach(c => {
        if (!c) return;
        const base = figAP(c.quantity) * figAP(c.unitCost);
        const pct = compTaxPctAP(c, 14);
        subtotal += base; tax += base * (pct / 100); rates.push(pct);
    });
    return { subtotal, tax, total: subtotal + tax, rates, label: taxPctLabel(rates, false) };
};
// ERP-PODOC-VAT0 (v1.0001330): the percent a new part or a prefilled award takes from a stored percent: a stored number (0 too) as
// stored, a missing / null / empty value = 14 (the app's default percent); replaces `x.taxPercent || 14`, which turned a stored 0 into 14.
export const taxPctOrDefault = (v, dflt = 14) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v))) ? dflt : Number(v);
const effQtyAP = (item) => {
    const qty = (item && item.alteredQty !== undefined && item.alteredQty !== null) ? item.alteredQty : (item && item.quantity);
    if (item && item.alteredQty === 0) return 0; // v1.0001341 (ERP-IT18-ZEROQTY): a line altered to 0 units counts 0 (was 1); missing / older quantity data as before
    return qty || 1;
};
// t271: half a cent goes up, as by hand (shared/halfCent.js). `round` = r2w gives the figure the app had before (orderValue below).
export const orderWhtAmountAP = (order, round = roundCents) => {
    let net = 0;
    (order.items || []).forEach(it => { net += round((effQtyAP(it) || 0) * (it.pricePerUnit || 0)); });
    return round === roundCents ? roundCents(net / 100) : Math.round(net) / 100;
};
export const orderCommitmentGrossAP = (order, round = roundCents) => {
    if (order.blanketOrder && order.contractClosed && order.closedDeliveredGross !== undefined) return r2w(order.closedDeliveredGross);
    let gross = 0, cost = 0;
    (order.items || []).forEach(it => {
        gross += (effQtyAP(it) || 0) * (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100));
        if (it.alteredQty === 0) return; // t271: a line whose units were all returned owes nothing, its parts neither
        // ERP-NULL-PART (O1-money): a null part (odd stored data) counts 0, as a plain-value part already does
        partsOfAP(it).forEach(c => { if (!c) return; cost += (c.quantity || 0) * (c.unitCost || 0); });
    });
    return round(gross > 0 ? gross : cost);
};
// money received from the customer on this PO (account transfers in/out of the PO included)
export const orderPaidInAP = (order) => {
    const paid = r2w((order.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
    // v1.0001220 (N1): the surplus moved to the customer general wallet and the paid money of a cancel still sitting there
    // (paymentMovedToWallet; a reopen takes it back and clears it) are counted in the wallet only, whatever the status.
    const moved = r2w((Number(order.surplusMovedToWallet) || 0) + (Number(order.paymentMovedToWallet) || 0));
    if (order.status === REJECTED) return Math.max(0, r2w(paid - moved));
    return r2w(paid - moved);
};
// R34 round 4 (validator 3, D3): an order is typed in its own currency; AR (like Cash / Bank and the wallets) is in L.E., so a
// foreign-currency order's commitment and the money received on it are converted at the order rate.
export const orderFxAP = orderFxRate;
// R34 round 5 (validator 4, item 4): the money received on a PO in L.E. Payments entered in L.E. keep their exact L.E. amount
// (amountLE); the money moved from the PO to the customer general wallet (cancelled PO, surplus above the PO gross) is taken off
// at the L.E. value that was credited to the wallet (paymentMovedToWalletLE / surplusMovedToWalletLE, else x the rate).
// t271: all payments of a PO in L.E., half a cent up; once money was moved off the PO, rounded as orderPaymentsLE, from which that money was worked out
export const orderReceivedLE = (order) => order.surplusMovedToWallet || order.surplusMovedToWalletLE || order.paymentMovedToWallet || order.paymentMovedToWalletLE
    ? orderPaymentsLE(order) : roundCents((order.payments || []).reduce((s, p) => s + paymentLE(p, orderFxRate(order)), 0));
// t271: the same money as rows, one per payment, each in L.E. as paymentLE gives it; the cent of a half cent that went up is on the last payment
export const receivedRowsLE = (order) => {
    const rows = (order.payments || []).filter(Boolean).map(p => ({ p, le: paymentLE(p, orderFxRate(order)) })), cent = r2w(orderReceivedLE(order) - orderPaymentsLE(order));
    if (cent && rows.length) rows[rows.length - 1].le = r2w(rows[rows.length - 1].le) + cent;
    return rows;
};
export const orderPaidInLE = (order) => {
    if (!order) return 0;
    const fx = orderFxRate(order);
    const movedLE = (le, oc) => (le !== undefined && le !== null && Number.isFinite(Number(le))) ? Number(le) : (Number(oc) || 0) * fx;
    // v1.0001220 (N1): both moves are taken off whatever the status (a reopened cancelled order keeps paymentMovedToWallet only for
    // the part its reopen could not take back from the general wallet, so the customer money is counted once).
    const outLE = r2w(movedLE(order.surplusMovedToWalletLE, order.surplusMovedToWallet) + movedLE(order.paymentMovedToWalletLE, order.paymentMovedToWallet));
    const paidLE = orderReceivedLE(order);
    if (order.status === REJECTED) return Math.max(0, r2w(paidLE - outLE));
    return r2w(paidLE - outLE);
};
const orderProjectNameAP = (order, orders = []) => {
    // Odd older-style records: a project name that is not text counts as no project name.
    let proj = typeof order.projectName === 'string' ? order.projectName.trim() : '';
    if (!proj && order.blanketContractId) {
        const parent = blanketRootOf(order, orders); // R34 round 13: the shared link rule (same customer, id > number > reference)
        if (parent && typeof parent.projectName === 'string') proj = parent.projectName.trim();
    }
    return proj;
};

// The receivable committed by one order in L.E. (a blanket contract commits nothing by itself; the 1% withholding is no receivable).
// t224: an invoice issued on the contract itself is owed like any other (open contract only; a closed one is settled by its call-offs). The one invoice of a
// contract from before there was a list (id 'old-...') stays out, as it always did: its call-offs are receivables already.
const contractClaimOf = (o) => contractClaim({ closed: isClosedBlanketRoot(o), rate: orderFxAP(o), invoices: invoicesOf(o).filter(i => !String(i.id).startsWith('old-')).map(i => dueOf(o, i)) });
// t271: before, half a cent was often rounded down. An order that was invoiced or paid at that older figure stays at it: no cent (at a rate: no half
// pound) becomes due again. `paidLE` = the money that pays the order. Returns { amount (order currency), amountLE }, as contractClaim does.
const valueAt = (o, round) => { const amount = r2w(orderCommitmentGrossAP(o, round) - (o.appliesWithholdingTax ? orderWhtAmountAP(o, round) : 0)); return { amount, amountLE: round(amount * orderFxAP(o)) }; };
// The older figure stays when the invoices say it, when the money kept on the order came to it once (shared/stoodAt.js), or when `paidLE` is that money.
const standsBefore = (o, now, before) => now.amount !== before.amount
    && (roundCents(invoicesOf(o).reduce((t, i) => t + dueOf(o, i).toPay, 0)) === before.amount || moneyStoodAt(o, before.amount, now.amount));
const orderValue = (o, paidLE) => {
    if (o.blanketOrder) return contractClaimOf(o);
    const now = valueAt(o, roundCents), before = valueAt(o, r2w);
    if (Math.abs(now.amountLE - before.amountLE) < 0.004) return now;
    if (standsBefore(o, now, before)) return before;
    return paidLE > before.amountLE - 0.004 && paidLE < Math.max(now.amountLE, before.amountLE + 0.01) - 0.004 ? before : now;
};
// t271: what the customer has to pay for an order, in its own currency, at the figure it stands at: money above it is an overpayment. `gross`: with the
// 1% withholding in it, as the close of a blanket contract counts it.
export const orderKeepsAP = (o) => {
    const now = valueAt(o, roundCents), before = valueAt(o, r2w);
    return (standsBefore(o, now, before) ? before : now).amount;
};
export const orderKeepsGrossAP = (o) => {
    const now = orderCommitmentGrossAP(o), before = orderCommitmentGrossAP(o, r2w);
    if (now === before) return now;
    return standsBefore(o, valueAt(o, roundCents), valueAt(o, r2w)) || moneyStoodAt(o, before, now) ? before : now;
};
export const orderKeepsGrossLE = (o) => o.appliesWithholdingTax || o.blanketOrder ? roundCents(orderKeepsGrossAP(o) * orderFxAP(o)) : orderCommittedLE(o);
// t271: the value of a blanket contract in L.E.; a contract whose money (`paidLE`, its call-offs' too) filled it at the older figure stays full.
export const contractValueLE = (root, fx, paidLE) => {
    const now = r2w(orderCommitmentGrossAP(root) * fx), before = r2w(orderCommitmentGrossAP(root, r2w) * fx);
    return paidLE > before - 0.004 && paidLE < now ? before : now;
};
export const orderCommittedLE = (o, paidLE = orderPaidInLE(o)) => orderValue(o, paidLE).amountLE;
// R34 round 12 (validator 11, defect 5): the money a CLOSED blanket contract keeps after its close (paid - the surplus moved to the
// customer general wallet) is the payment for its call-offs.
// R34 round 13 (validator 12, defect 3): the close settles the contract and its call-offs as ONE account (paid on all of them minus the
// called-off gross; the surplus went to the customer general wallet). So after the close a call-off keeps its own payments only up to
// what it owes; what it paid above that (an overpaid call-off) joins the money the contract kept, and that pool pays the call-offs that
// still owe (same customer, in order). The contract row shows what is left of the pool (0 after a balanced close, never the negative
// kept money of a close whose surplus came from an overpaid call-off). The adjustments add up to 0, so the rows add up to the total.
// Returns { covered: Map callOffId -> L.E. (+ paid by the pool, - its own overpayment taken into the pool), applied: Map rootId -> L.E.
// (the net the contract row hands to its call-offs) }.
export const closedContractCoverage = (orders = []) => {
    const covered = new Map(), applied = new Map();
    (orders || []).forEach(root => {
        if (!root || root.status === REJECTED || !isClosedBlanketRoot(root) || isInternalStockOrder(root)) return;
        const calls = callOffsOfBlanket(root, orders).filter(c => !isInternalStockOrder(c) && sameCustomerName(c.customerName, root.customerName));
        if (!calls.length) return;
        // t271: a contract closed with the older figures has no money for the cents of today. While the account (contract and call-offs together)
        // is short, one call-off after the other goes back to its older figure, those paid above their value first; a settled account stays settled.
        const rows = calls.map(c => ({ c, value: orderCommittedLE(c), paid: r2w(orderPaidInLE(c)) }));
        let pool = r2w(orderPaidInLE(root)), short = r2w(rows.reduce((t, r) => t + r.value - r.paid, 0) - pool);
        for (const r of short > 0.004 ? [...rows.filter(r => r.paid > r.value), ...rows.filter(r => r.paid <= r.value)] : []) {
            if (short <= 0.004) break;
            const less = r.c.blanketOrder ? 0 : r2w(r.value - valueAt(r.c, r2w).amountLE);
            if (less > 0.004) { r.value = r2w(r.value - less); short = r2w(short - less); }
        }
        rows.forEach(({ c, value, paid }) => {
            const over = r2w(paid - value);
            if (over > 0.004) { pool = r2w(pool + over); covered.set(c.id, r2w((covered.get(c.id) || 0) - over)); }
        });
        rows.forEach(({ c, value, paid }) => {
            const open = r2w(value - paid);
            if (pool <= 0.004 || open <= 0.004) return;
            const take = r2w(Math.min(open, pool));
            covered.set(c.id, r2w((covered.get(c.id) || 0) + take));
            pool = r2w(pool - take);
        });
        const net = r2w(calls.reduce((t, c) => t + (covered.get(c.id) || 0), 0));
        if (Math.abs(net) > 0.004) applied.set(root.id, net);
        calls.forEach(c => { if (Math.abs(covered.get(c.id) || 0) <= 0.004) covered.delete(c.id); });
    });
    return { covered, applied };
};
// What an order still owes in L.E. after the closed-contract coverage (the byOrder receivable).
export const orderReceivableLE = (order, orders = []) => {
    if (!order || order.status === REJECTED || isInternalStockOrder(order)) return 0;
    const { covered, applied } = closedContractCoverage(orders);
    const paid = r2w(orderPaidInLE(order) + (covered.get(order.id) || 0) - (applied.get(order.id) || 0));
    return r2w(Math.max(0, orderCommittedLE(order, paid) - paid));
};

export const computeReceivables = (orders = [], ledger = null, customers = null) => {
    const rows = [];
    const cov = closedContractCoverage(orders);
    orders.forEach(o => {
        if (o.status === REJECTED) return;
        // R34 round 3 (item 6): the 'Internal Stock' customer is the company itself (stock orders), never a debtor; its orders are
        // no receivable (Initial Balances never listed that customer, so /ar, Initial Balances and the Ledger tab now agree).
        // R34 round 5 (validator 4, item 7): a customer PO reference 'STOCK-...' is an internal stock order as well (shared helper,
        // the same test as Cash / Bank, stock value and the server).
        if (isInternalStockOrder(o)) return;
        // A blanket order commits nothing by itself: the customer owes what is CALLED OFF (each call-off carries its own amount).
        // The 1% withholding the customer keeps (base NET) is cleared in the Tax tab: it is not a receivable (ruling 2026-10-21 22:08).
        const fx = orderFxAP(o);
        const covLE = cov.covered.get(o.id) || 0, appLE = cov.applied.get(o.id) || 0; // R34 round 12: closed-contract coverage
        const paidOC = r2w(orderPaidInAP(o) + (covLE - appLE) / fx);
        const paid = r2w(orderPaidInLE(o) + covLE - appLE), { amount: committedOC, amountLE: committed } = orderValue(o, paid);
        const row = { orderId: o.id, internalOrderNumber: o.internalOrderNumber, customerName: o.customerName, projectName: orderProjectNameAP(o, orders) || '(No Project)', status: o.status, blanketOrder: Boolean(o.blanketOrder), committed, paid, receivable: r2w(Math.max(0, committed - paid)), overpaid: r2w(Math.max(0, paid - committed)) };
        if (covLE > 0.004) row.coveredByContract = r2w(covLE);
        if (appLE > 0.004) row.appliedToCallOffs = r2w(appLE);
        // R34 round 13 (defect 3): an overpayment of a call-off that the close already moved (with the contract) to the general wallet
        if (covLE < -0.004) row.overpaymentSettledByClose = r2w(-covLE);
        if (appLE < -0.004) row.callOffOverpaymentsSettled = r2w(-appLE);
        if (fx !== 1) Object.assign(row, { currency: o.currency, conversionRate: fx, committedOrderCurrency: committedOC, paidOrderCurrency: paidOC, receivableOrderCurrency: r2w(Math.max(0, committedOC - paidOC)) });
        rows.push(row);
    });
    const group = (keyFn, extra) => { const m = new Map(); rows.forEach(r => { const k = keyFn(r); if (!m.has(k)) m.set(k, { ...extra(r), committed: 0, paid: 0, receivable: 0 }); const e = m.get(k); e.committed = r2w(e.committed + r.committed); e.paid = r2w(e.paid + r.paid); e.receivable = r2w(Math.max(0, e.committed - e.paid)); }); return Array.from(m.values()); };
    const byCustomer = group(r => r.customerName, r => ({ customerName: r.customerName }));
    // R34: opening AR balances (per customer) are added on top of the order-based receivable. M3: the opening is keyed by the
    // customer ID (accountKey AR:<id>); the current customer name is looked up, so a renamed customer keeps its opening.
    // Openings are customer-level (no project, no PO): they are in byCustomer and the total, not in byOrder / byProject.
    if (ledger) {
        const ob = new Map();
        ledger.forEach(l => {
            if (!(l && l.type === 'OPENING' && String(l.accountKey || '').startsWith('AR:'))) return;
            const cid = String(l.accountKey).slice(3);
            const cust = Array.isArray(customers) ? customers.find(c => c && c.id === cid) : null;
            const name = (cust && cust.name) || l.customerName;
            if (!name) return;
            const e0 = ob.get(cid) || { name, customerId: cid, amount: 0 };
            e0.name = name; e0.amount = r2w(e0.amount + (Number(l.amount) || 0));
            ob.set(cid, e0);
        });
        ob.forEach(({ name, customerId, amount }) => {
            let e = byCustomer.find(c => c.customerName === name);
            if (!e) { e = { customerName: name, committed: 0, paid: 0, receivable: 0 }; byCustomer.push(e); }
            e.customerId = customerId;
            e.openingBalance = r2w((e.openingBalance || 0) + amount);
            e.receivable = r2w(e.receivable + amount);
        });
    }
    // every customer row carries its customer ID when the customer record is known (the name is only the display label)
    if (Array.isArray(customers)) byCustomer.forEach(e => { if (!e.customerId) { const c = customers.find(x => x && x.name === e.customerName); if (c && c.id) e.customerId = c.id; } });
    return {
        total: r2w(byCustomer.reduce((s, r) => s + r.receivable, 0)),
        byOrder: rows,
        byCustomer,
        byProject: group(r => r.customerName + '|' + r.projectName, r => ({ customerName: r.customerName, projectName: r.projectName }))
    };
};

// ERP-AP-CONSUMED-UNKNOWN (v1.0001333, round 1333 critical batch): a part is owed to a supplier only when it was bought on a supplier PO:
// source PROCUREMENT, or CONSUMED (production used it up) that still carries its PO number. A part taken from the company's own stock
// (source STOCK, no PO) becomes CONSUMED when production uses it; it was never owed to any supplier, so it is no AP row (up to
// v1.0001332 it was counted as payable to a supplier named 'Unknown': /api/v1/ap total and the Finance card above the summary payables,
// the supplier master table and the supplier ledger). The same test as the supplier payment PO list, the CnP supplier list and the
// allocation index (shared/allocHeld.js). Its cost stays a cost (Ledger 'Costs without a supplier payable', WIP, Profitability).
export const isSupplierPoPartAP = (comp) => Boolean(comp) && (comp.source === 'PROCUREMENT' || (comp.source === 'CONSUMED' && Boolean(comp.poNumber)));
// v1.0001341 (ERP-ALLOC-G1, money): a supplier PO row of its own. An entry an allocation took from RECEIVED stock (shared/allocHeld.js
// isTakenFromStockEntry, also after production used it up and its source turned CONSUMED with the stock part's PO number) is not: its
// units stay in the stock part's PO (heldAwayQty below). isSupplierPoPartAP itself is unchanged (the order-change rules read it).
export const isOwnSupplierPoRowAP = (comp, orders, own) => isSupplierPoPartAP(comp) && !isTakenFromStockEntry(comp, orders, own) && !isOutsourcingNoSupplierPartAP(comp)
    && !isPoWithoutSupplier(comp); // t157 (money): a PO issued on an outsourcing part names no supplier and is owed to none
// v1.0001342 (ERP-AP-CARD-UNKNOWN, money display; user ruling 2026-12-14 'outsourcing parts have no supplier'): an outsourcing part is
// paid against its contract cost sheet (the people procurement hires directly), never to a supplier. Such a part = a non-stock part with NO
// supplier (no supplier id, no supplier name) and NO supplier PO number that carries an outsourcing mark: No RFP needed, status
// RUNNING_OUTSOURCING_CONTRACT, the outsourcing request mark of a line switched to OUTSOURCING, a contract number (only outsourcing lines get
// one). One test on the part alone, so every view reads it the same way. Up to v1.0001341 it was counted as payable to a supplier named
// 'Unknown' by /api/v1/ap, the Finance payables card and the supplier ledger 'All suppliers', while the finance position, the supplier
// statement and the per-supplier ledger never counted it. Its cost stays a cost ('Costs without a supplier payable', WIP, Profitability).
// Not covered (still counted, shown as before): a part with a supplier or a supplier PO number (an older debt on an outsourcing line stays; since
// t157 no new one arises, see shared/outsourceOwed.js and shared/issuedPo.js), a part whose supplier record was deleted (supplier id kept: a real debt, shown under its stored
// supplier name), and a part on an issued PO with no supplier and no outsourcing mark (a data fault, still shown as 'Unknown' to be seen).
const txtAP = (v) => (typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
export const isOutsourcingNoSupplierPartAP = (comp) => Boolean(comp) && typeof comp === 'object' && comp.source !== 'STOCK' &&
    !txtAP(comp.supplierId) && !txtAP(comp.supplierName) && !txtAP(comp.poNumber) &&
    (comp.noRfpNeeded === true || comp.status === 'RUNNING_OUTSOURCING_CONTRACT' || comp.isOutsourcingRequest === true || Boolean(txtAP(comp.contractNumber)));
// v1.0001341 (ERP-INTRANSIT-AP-DOUBLE, money): the units a supplier PO part commits = its quantity + the units it holds of its PO besides
// (heldAwayQty: units allocated away less those an in-transit entry already counts as its own PO row, plus units released after
// production). Up to v1.0001340 the AP, the supplier ledger and statement added the whole allocatedQty, so units allocated while still in
// transit were owed twice (on the stock part and on the target order's entry: a PO of 570 showed 912 payable). The supplier payment PO
// list and the Finance PO view already read heldAwayQty. `idx` = ownRowAllocIndex(orders) (built once per reading). For a part never
// allocated this is quantity + released units, exactly as before.
export const apPoQtyAP = (idx, order, comp, orders) => figAP(comp.quantity) + heldAwayQty(idx, order, comp, orders);
export const apOwnRowIndexAP = (orders) => ownRowAllocIndex(orders || []);
// v1.0001341 (ERP-INTRANSIT-AP-DOUBLE, money) and round 2 (ERP-1341-F1, money): how the stored supplier payment allocations count on
// the supplier POs once an allocation from stock is read the v1.0001341 way. Read-only: stored allocations are never changed; every
// reader (AP, supplier ledger and statement, supplier payment PO list, Account Status, financial position, Finance equation) uses this.
//  1. money stored on an entry taken from received stock (isTakenFromStockEntry: no PO row of its own, also once used) counts on the
//     stock part it came from (same supplier). Up to v1.0001340 such an entry, once used by production, was a PO row of its own, so the
//     supplier payment PO list split a payment of the stock PO between them (PO-S1-1 228: 45.60 to the stock part, 182.40 to the entry);
//     the round 1 reading then counted the 182.40 nowhere and asked for it again.
//  2. money on a stock part beyond what that part now commits covers the in-transit entries made from it (orders in list order, parts in
//     order, each up to its gross value), also an entry a cancel kept and holds (heldOnCancelIds). A stock PO paid in full and then
//     allocated in transit no longer asks for the moved units again.
//  3. what is then left beyond the gross value of a stock part or of an entry made from one is supplier money beyond what is owed (an
//     older version asked for in-transit units twice and took a second payment, PO-SJ-1 228 paid 228 + 136.80): it goes to the supplier
//     general wallet (user ruling: excess paid to a supplier is a supplier general wallet item, no refund, nothing lost), dated with the
//     payment it came from. Money is taken from the latest payments on a part first.
// Parts outside allocations from stock (never allocated from, no entry, no used units kept off) are not touched: their figures are
// exactly as before. Returns { perComp: { componentId: amount }, byPayment: Map(paymentId -> [{ componentId, amount }]),
// excess: [{ paymentId, supplierId, date, amount }], excessBySupplier: { supplierId: amount }, excessTotal, paidOf, paidByPaymentOf }.
// t178 (money): several parts can carry the same id (on one order, on two orders, bought from two suppliers). Payments are stored per part
// id, so a reader that took perComp[id] for each of them counted the same money once per part (two parts of 228 and one payment of 114
// read 228 paid). perComp stays the money per id; what ONE part reads is paidOf(part): the money of its id given out once
// (shared/shareById.js), first to the part on the order and of the supplier the payment names, then in list order up to each part's value.
// Steps 2 and 3 compare the money of an id with the value of ALL parts that carry it. An id carried by one part reads exactly as before.
//  paidOf(part): the money this part reads.  paidByPaymentOf(part): null when no other part carries its id (read the payments' allocations
//  by id, as before), else Map(paymentId -> amount this part reads of that payment); the amounts add up to paidOf(part).
const NOT_COMMITTED_AP = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
// t178: the parts that are supplier PO rows, in list order (the rows computePayables counts)
const poRowsAP = (list, ix) => {
    const rows = [];
    list.forEach(o => {
        const rejected = o.status === REJECTED;
        const add = (c) => { if (c && typeof c === 'object' && c.id !== undefined && c.id !== null && isOwnSupplierPoRowAP(c, list, o) && !NOT_COMMITTED_AP.includes(partStatusAP(ix, o, c, list))) rows.push({ o, c }); };
        (o.items || []).forEach(it => it && partsOfAP(it).forEach(c => { if (!rejected || isKeptDeliveredPoAP(c)) add(c); }));
        (o.keptSupplierPos || []).forEach(c => { if (isKeptDeliveredPoAP(c)) add(c); });
    });
    return rows;
};
// t181: the same rows for a route that releases money (server.js releaseSupplierAllocationsOfOrder): [{ o: order, c: part }]
export const supplierPoRowsAP = (orders) => {
    const list = (Array.isArray(orders) ? orders : []).filter(o => o && typeof o === 'object');
    return poRowsAP(list, apOwnRowIndexAP(list));
};
const labelAP = (v) => (v === undefined || v === null) ? '' : String(v); // t178: order and supplier ids are compared as text on both sides
export const supplierAllocViewAP = (orders, sps, idx) => {
    const list = (Array.isArray(orders) ? orders : []).filter(o => o && typeof o === 'object');
    const ix = idx || apOwnRowIndexAP(list);
    const poRows = poRowsAP(list, ix);
    // t178: an id carried by parts of several suppliers is kept per supplier (money paid to one supplier never covers another one's part)
    const suppliersOfId = new Map();
    const noteSupplier = (c) => { const k = String(c.id); if (!suppliersOfId.has(k)) suppliersOfId.set(k, new Set()); suppliersOfId.get(k).add(labelAP(c.supplierId)); };
    poRows.forEach(({ c }) => noteSupplier(c));
    list.forEach(o => (o.items || []).forEach(it => it && partsOfAP(it).forEach(c => { if (c && c.id !== undefined && c.id !== null && isTakenFromStockEntry(c, list, o)) noteSupplier(c); })));
    const keyOf = (id, supplierId) => { const k = String(id), of = suppliersOfId.get(k); return of && of.size > 1 ? `${k}\u0000${labelAP(supplierId)}` : k; };
    const keyOfPart = (c) => keyOf(c.id, c.supplierId);
    const rowsOfKey = new Map(); // key -> its supplier PO rows
    poRows.forEach(r => { const k = keyOfPart(r.c); if (!rowsOfKey.has(k)) rowsOfKey.set(k, []); rowsOfKey.get(k).push(r); });
    const pieces = new Map(); // key -> [{ pid, sid, cid, oid, date, amount, seq }] (cid: part id, oid: the order the money is meant for)
    let seq = 0;
    (Array.isArray(sps) ? sps : []).forEach(sp => {
        if (!sp || typeof sp !== 'object' || !Array.isArray(sp.allocations)) return;
        sp.allocations.forEach(a => {
            if (!a || a.componentId === undefined || a.componentId === null) return;
            const amt = figAP(a.amount);
            if (!amt) return;
            const k = keyOf(a.componentId, sp.supplierId);
            if (!pieces.has(k)) pieces.set(k, []);
            pieces.get(k).push({ pid: sp.id, sid: sp.supplierId, cid: String(a.componentId), oid: labelAP(a.orderId), po: labelAP(a.poNumber), date: sp.date, amount: amt, seq: seq++ });
        });
    });
    const total = (k) => r2w((pieces.get(k) || []).reduce((t, p) => t + p.amount, 0));
    const later = (a, b) => { const ta = Date.parse(a.date), tb = Date.parse(b.date); const da = Number.isFinite(ta) ? ta : 0, db2 = Number.isFinite(tb) ? tb : 0; return da !== db2 ? db2 - da : b.seq - a.seq; };
    // takes up to amt from the latest pieces of component `from` (t178: only those `pick` accepts, when given); returns the pieces taken
    const take = (from, amt, pick) => {
        const src = (pieces.get(from) || []).filter(p => !pick || pick(p)).sort(later);
        const out = [];
        let left = r2w(amt);
        src.forEach(p => {
            if (left <= 0.004) return;
            const t = r2w(Math.min(p.amount, left));
            if (t <= 0.004) return;
            p.amount = r2w(p.amount - t); left = r2w(left - t);
            out.push({ ...p, amount: t });
        });
        pieces.set(from, (pieces.get(from) || []).filter(p => p.amount > 0.004));
        return out;
    };
    const give = (o, c, got) => { if (!got.length) return; const to = keyOfPart(c); if (!pieces.has(to)) pieces.set(to, []); pieces.get(to).push(...got.map(p => ({ ...p, cid: String(c.id), oid: labelAP(o.id), po: '' }))); };
    // v1.0001341 round 3 (ERP-1341-R3): an older used-up stock part (shared/allocHeld.js partStatusAP) is a delivered PO, its money counts on it
    const gross = (o, c) => NOT_COMMITTED_AP.includes(String(partStatusAP(ix, o, c, list) || '').toUpperCase()) ? 0 : apPoQtyAP(ix, o, c, list) * figAP(c.unitCost) * (1 + (compTaxPctAP(c, 14) / 100));
    // t178: a part and the other supplier PO rows with its id, each with what it can take
    const twinsOf = (o, c) => [{ o, c }, ...(rowsOfKey.get(keyOfPart(c)) || []).filter(r => r.c !== c)].map(r => ({ ...r, cap: gross(r.o, r.c) }));
    // t178: the money of a part's id beyond the value of ALL parts that carry it (one part: total - its value, as before)
    const overValue = (o, c) => {
        const k = keyOfPart(c), rows = twinsOf(o, c);
        if (rows.length === 1) return r2w(total(k) - rows[0].cap);
        const caps = rows.map(r => r2w(Math.max(0, r.cap)));
        return r2w(shareById(rows.map((r, i) => ({ id: k, cap: caps[i] })), { [k]: total(k) }).reduce((t, v, i) => t + Math.max(0, v - caps[i]), 0));
    };
    // every part of the lines by "<order id>::<part id>" (stock parts are looked up here)
    const partAt = new Map();
    list.forEach(o => (o.items || []).forEach(it => it && partsOfAP(it).forEach(c => { if (c && typeof c === 'object' && c.id !== undefined && c.id !== null) partAt.set(`${o.id}::${c.id}`, { o, c }); })));
    const stockParts = new Map(); // key -> { o, c } in scope
    const taken = [], own = [];
    list.forEach(o => {
        const rej = o.status === REJECTED;
        const held = heldOnCancelIds(o);
        const comps = [];
        (o.items || []).forEach(it => it && partsOfAP(it).forEach(c => comps.push(c)));
        (o.keptSupplierPos || []).forEach(c => comps.push(c));
        comps.forEach(e => {
            if (!e || typeof e !== 'object' || !e.allocatedFromStockOrderId || e.id === undefined || e.id === null) return;
            if (isDeadLink(e, list, o)) return;
            const sk = `${e.allocatedFromStockOrderId}::${e.allocatedFromStockCompId}`;
            const sp = partAt.get(sk);
            if (!sp || sp.c === e) return;
            if (isTakenFromStockEntry(e, list, o)) { taken.push({ o, e, sp }); stockParts.set(sk, sp); return; }
            const heldKept = held.has(String(e.id)) && isOwnSupplierPoRowAP(e, list, o) && !NOT_COMMITTED_AP.includes(String(e.status || '').toUpperCase());
            if ((!rej && isOwnPoRowEntry(e, list, o)) || heldKept) { own.push({ o, e, sp }); stockParts.set(sk, sp); }
        });
        (o.items || []).forEach(it => it && partsOfAP(it).forEach(c => { if (c && c.id !== undefined && c.id !== null && (figAP(c.allocatedQty) > 0 || ix.get(`kept::${o.id}::${c.id}`) > 0)) stockParts.set(`${o.id}::${c.id}`, { o, c }); }));
    });
    const sameSup = (a, b) => String(a.supplierId || '') === String(b.supplierId || '');
    // 1. money on an entry taken from received stock counts on its stock part
    // t178: when other parts carry the entry's id, only the money that names the entry's order, beyond what those parts can take there
    const takenByKey = new Map();
    taken.forEach(({ e }) => { const k = keyOfPart(e); takenByKey.set(k, (takenByKey.get(k) || 0) + 1); });
    const takenMoney = (o, e) => {
        const k = keyOfPart(e), mates = rowsOfKey.get(k) || [];
        if (!mates.length && takenByKey.get(k) === 1) return take(k, total(k));
        const named = (p) => p.oid === labelAP(o.id);
        const here = mates.filter(r => labelAP(r.o.id) === labelAP(o.id)).reduce((t, r) => t + gross(r.o, r.c), 0);
        return take(k, r2w((pieces.get(k) || []).filter(named).reduce((t, p) => t + p.amount, 0) - here), named);
    };
    taken.forEach(({ o, e, sp }) => { if (sameSup(e, sp.c)) give(sp.o, sp.c, takenMoney(o, e)); });
    // t178: money of an id that only such entries carry and that names none of their orders: to the first one's stock part
    taken.forEach(({ e, sp }) => { const k = keyOfPart(e); if (takenByKey.get(k) > 1 && !rowsOfKey.has(k) && sameSup(e, sp.c)) give(sp.o, sp.c, take(k, total(k))); });
    // 2. a stock part's money beyond what it commits covers its in-transit entries
    own.forEach(({ o, e, sp }) => {
        if (!sameSup(e, sp.c)) return;
        // t178: when other parts carry the stock part's id: the money that names its order beyond what its id can take there goes first,
        // so its twin on another order neither loses its own money nor takes what was paid for the moved units
        const from = keyOfPart(sp.c), all = overValue(sp.o, sp.c), named = (p) => p.oid === labelAP(sp.o.id), at = twinsOf(sp.o, sp.c);
        const ofOrder = at.length === 1 ? 0 : r2w((pieces.get(from) || []).filter(named).reduce((t, p) => t + p.amount, 0) - at.filter(r => labelAP(r.o.id) === labelAP(sp.o.id)).reduce((t, r) => t + r.cap, 0));
        const over = Math.max(all, ofOrder);
        if (over <= 0.004) return;
        const twins = twinsOf(o, e);
        const need = twins.length === 1 ? r2w(gross(o, e) - total(keyOfPart(e))) : Math.min(r2w(gross(o, e)), r2w(twins.reduce((t, r) => t + r.cap, 0) - total(keyOfPart(e)))); // t178
        if (need <= 0.004) return;
        const want = Math.min(over, need), first = ofOrder > 0.004 ? take(from, Math.min(want, ofOrder), named) : [];
        give(o, e, first.concat(take(from, r2w(want - first.reduce((t, p) => t + p.amount, 0)))));
    });
    // 3. what is left beyond the gross value goes to the supplier general wallet
    const excess = [];
    const overOf = (o, c) => { const v = overValue(o, c); if (v > 0.004) take(keyOfPart(c), v).forEach(p => excess.push({ paymentId: p.pid, supplierId: p.sid, date: p.date, amount: p.amount })); };
    stockParts.forEach(({ o, c }) => overOf(o, c));
    own.forEach(({ o, e }) => overOf(o, e));
    const perComp = {};
    const byPayment = new Map();
    pieces.forEach((ps) => ps.forEach(p => {
        const k = p.cid; // t178: the part id
        perComp[k] = r2w((perComp[k] || 0) + p.amount);
        if (!byPayment.has(p.pid)) byPayment.set(p.pid, []);
        const row = byPayment.get(p.pid).find(x => String(x.componentId) === k);
        if (row) row.amount = r2w(row.amount + p.amount); else byPayment.get(p.pid).push({ componentId: k, amount: p.amount });
    }));
    const excessBySupplier = {};
    excess.forEach(x => { excessBySupplier[x.supplierId] = r2w((excessBySupplier[x.supplierId] || 0) + x.amount); });
    // t178: what each supplier PO row reads of its id's money. The named amounts are the pieces above: numbers (figAP), ids as text.
    const shared = new Set(); rowsOfKey.forEach((rs, k) => { if (rs.length > 1) shared.add(k); });
    const totals = {}, named = [];
    pieces.forEach((ps, k) => {
        totals[k] = ps.reduce((t, p) => r2w(t + p.amount), 0);
        if (shared.has(k)) ps.forEach(p => named.push({ id: k, group: p.oid, owner: labelAP(p.sid), po: p.po, amount: p.amount }));
    });
    const shareRow = (k, { o, c }) => ({ id: k, group: labelAP(o.id), owner: labelAP(c.supplierId), po: labelAP(c.poNumber), cap: gross(o, c) });
    const paid = shareById(poRows.map((r) => shareRow(keyOfPart(r.c), r)), totals, named);
    const paidOfPart = new Map(); // part -> money it reads
    const rowIds = new Set(poRows.map(({ c }) => String(c.id)));
    poRows.forEach(({ c }, i) => paidOfPart.set(c, r2w((paidOfPart.get(c) || 0) + paid[i])));
    // Parts left out of the rows only because their order is rejected: when two or more carry an id that no row part
    // carries, the id's money is given out once over them (each supplier's own money when suppliers differ).
    const rejectedOfId = new Map();
    list.forEach(o => {
        if (o.status !== REJECTED) return;
        const add = (c) => {
            if (!c || typeof c !== 'object' || c.id === undefined || c.id === null || rowIds.has(String(c.id))) return;
            if (!isOwnSupplierPoRowAP(c) || NOT_COMMITTED_AP.includes(partStatusAP(ix, o, c)) || isKeptDeliveredPoAP(c)) return;
            if (!rejectedOfId.has(String(c.id))) rejectedOfId.set(String(c.id), new Map());
            rejectedOfId.get(String(c.id)).set(c, { o, c });
        };
        (o.items || []).forEach(it => it && partsOfAP(it).forEach(add));
        (o.keptSupplierPos || []).forEach(add);
    });
    const rejectedGroups = [];
    rejectedOfId.forEach((parts, id) => {
        if (parts.size < 2) return;
        const rows = [...parts.values()];
        const money = [...pieces.values()].flat().filter(p => p.cid === id).sort((a, b) => a.seq - b.seq);
        const suppliers = new Set(rows.map(r => labelAP(r.c.supplierId)));
        suppliers.forEach(s => {
            const mates = suppliers.size > 1 ? rows.filter(r => labelAP(r.c.supplierId) === s) : rows;
            const ps = suppliers.size > 1 ? money.filter(p => labelAP(p.sid) === s) : money;
            const got = shareById(mates.map(r => shareRow(id, r)), { [id]: ps.reduce((t, p) => r2w(t + p.amount), 0) },
                ps.map(p => ({ id, group: p.oid, owner: labelAP(p.sid), po: p.po, amount: p.amount })));
            mates.forEach((r, i) => paidOfPart.set(r.c, got[i]));
            rejectedGroups.push({ rows: mates, ps });
        });
    });
    // a part that is no supplier PO row reads the money of its id as before, but nothing when a supplier PO row carries that id
    const paidOf = (c) => {
        if (!c || typeof c !== 'object' || c.id === undefined || c.id === null) return 0;
        if (paidOfPart.has(c)) return paidOfPart.get(c);
        return rowIds.has(String(c.id)) ? 0 : (perComp[c.id] || 0);
    };
    let paymentParts = null; // part -> Map(paymentId -> amount), parts that share their id only; built when first asked
    const splitPayments = () => {
        const out = new Map();
        const groups = [...shared].map(k => ({ rows: rowsOfKey.get(k), ps: pieces.get(k) || [] }));
        groups.concat(rejectedGroups).forEach((group) => {
            const rows = group.rows, left = rows.map(r => paidOf(r.c)), ps = group.ps.map(p => ({ ...p }));
            rows.forEach(r => out.set(r.c, new Map()));
            const hand = (p, i, most = Infinity) => {
                const t = r2w(Math.min(p.amount, left[i], most));
                if (!(t > 0)) return;
                p.amount = r2w(p.amount - t); left[i] = r2w(left[i] - t);
                const m = out.get(rows[i].c); m.set(p.pid, r2w((m.get(p.pid) || 0) + t));
            };
            // Money paid on a PO is shown on the part of that PO first, up to the part's value.
            const room = rows.map(r => r2w(Math.max(0, gross(r.o, r.c))));
            ps.forEach(p => rows.forEach((r, i) => {
                if (!p.po || p.oid !== labelAP(r.o.id) || labelAP(p.sid) !== labelAP(r.c.supplierId) || p.po !== labelAP(r.c.poNumber)) return;
                const before = left[i];
                hand(p, i, room[i]);
                room[i] = r2w(room[i] - (before - left[i]));
            }));
            ps.forEach(p => rows.forEach((r, i) => { if (p.oid === labelAP(r.o.id)) hand(p, i); }));
            ps.forEach(p => rows.forEach((r, i) => hand(p, i)));
        });
        return out;
    };
    const paidByPaymentOf = (c) => {
        if (!c || typeof c !== 'object' || c.id === undefined || c.id === null) return null;
        if (!paymentParts) paymentParts = splitPayments();
        return paymentParts.get(c) || (!paidOfPart.has(c) && rowIds.has(String(c.id)) ? new Map() : null);
    };
    return { perComp, byPayment, excess, excessBySupplier, excessTotal: r2w(excess.reduce((t, x) => t + x.amount, 0)), paidOf, paidByPaymentOf };
};
// the allocations of one stored supplier payment as they count (supplierAllocViewAP); a payment the view does not touch keeps its own
export const viewAllocationsOfAP = (view, sp) => (view && sp && view.byPayment.has(sp.id)) ? view.byPayment.get(sp.id) : ((sp && Array.isArray(sp.allocations)) ? sp.allocations : []).filter(a => a && figAP(a.amount));
// v1.0001218: a supplier PO kept by an order cancel because the supplier delivered on it (same test as isKeptDeliveredPo in server.js).
// v1.0001340 (ERP-1340-F1): also the delivered part of a PO that revert-po kept (keptOnPoRevert, in order.keptSupplierPos).
const isKeptDeliveredPoAP = keptDeliveredPart; // t149: also a kept part without a PO number
// v1.0001219 (validator pass 4, gap 2): the gross value (net + input VAT) of the supplier POs an order cancel kept because the supplier
// delivered on them, per order: kept components on the lines of a cancelled (REJECTED) order, plus order.keptSupplierPos of a reopened one.
// Same formula and filters as the AP rows below, so the Finance > Ledger balance check can show the kept cost on its own line.
export const keptDeliveredPoCostByOrder = (orders = []) => {
    const out = new Map();
    const idx = apOwnRowIndexAP(orders); // v1.0001341
    (orders || []).forEach(o => {
        const comps = [];
        if (o.status === REJECTED) (o.items || []).forEach(it => partsOfAP(it).forEach(comp => { if (isKeptDeliveredPoAP(comp)) comps.push(comp); }));
        (o.keptSupplierPos || []).forEach(comp => { if (isKeptDeliveredPoAP(comp)) comps.push(comp); });
        let v = 0; // v1.0001341: own PO rows only
        comps.forEach(comp => {
            if (!isOwnSupplierPoRowAP(comp, orders, o) || ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(comp.status)) return; // v1.0001334: + units released after production; v1.0001341: units allocated away counted once (heldAwayQty)
            const mul = 1 + (compTaxPctAP(comp, 14) / 100); // odd-tax fix: an unreadable percent or figure counts 0 (was NaN / joined text)
            v += apPoQtyAP(idx, o, comp, orders) * figAP(comp.unitCost) * mul;
        });
        if (v > 0.004) out.set(o.id, r2w(v));
    });
    return out;
};
// AP: what the company still owes suppliers (gross), per supplier / PO / project. db = { orders, supplierPayments, suppliers, ledger }.
export const computePayables = (db) => {
    const orders = db.orders || [], sps = db.supplierPayments || [];
    const allocPerOrder = {};
    const idx = apOwnRowIndexAP(orders); // v1.0001341 (ERP-INTRANSIT-AP-DOUBLE)
    const allocView = supplierAllocViewAP(orders, sps, idx); // v1.0001341 round 2 (ERP-1341-F1): stored allocations as they count
    const supName = id => (db.suppliers || []).find(s => s.id === id)?.name || 'Unknown';
    const supNameOr = (id, stored) => (db.suppliers || []).find(s => s.id === id)?.name || txtAP(stored) || 'Unknown'; // v1.0001342
    const rows = [];
    orders.forEach(o => {
        // v1.0001218 (validator G3): a cancelled (REJECTED) order owes nothing for itself, but a supplier PO its cancel kept because the supplier
        // delivered on it (keptOnOrderCancel, amended to the delivered quantity) is still owed to the supplier, as the supplier ledger shows.
        // A reopened cancelled order carries those POs in keptSupplierPos (off the order lines), whatever its status.
        const rejected = o.status === REJECTED;
        const comps = [];
        (o.items || []).forEach(it => partsOfAP(it).forEach(comp => { if (!rejected || isKeptDeliveredPoAP(comp)) comps.push(comp); }));
        (o.keptSupplierPos || []).forEach(comp => { if (isKeptDeliveredPoAP(comp)) comps.push(comp); });
        if (rejected && !comps.length) return;
        const byOrderSupplier = new Map();
        comps.forEach(comp => {
            // ERP-NULL-PART (O1-money): a null part is no supplier PO (skipped, as a plain-value part already is)
            // ERP-AP-CONSUMED-UNKNOWN (v1.0001333): a consumed part counts only when it was bought on a supplier PO (isSupplierPoPartAP)
            // v1.0001341 (ERP-ALLOC-G1): an entry taken from received stock is no PO row of its own, also once production used it up
            // v1.0001341 round 3 (ERP-1341-R3): an older used-up stock part (NEW / PENDING_OFFER with quantity 0, used units recorded) reads DEPLETED
            // v1.0001342 (ERP-AP-CARD-UNKNOWN): an outsourcing part with no supplier is no supplier payable (isOwnSupplierPoRowAP leaves it out)
            if (!comp || !isOwnSupplierPoRowAP(comp, orders, o) || ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(partStatusAP(idx, o, comp, orders))) return; // v1.0001341 (ERP-INTRANSIT-AP-DOUBLE): units allocated away once (heldAwayQty, not allocatedQty); // v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP): + units released to stock after production, still owed
            const mul = 1 + (compTaxPctAP(comp, 14) / 100); // odd-tax fix: an unreadable percent or figure counts 0, so one odd row no longer makes the AP total NaN (dashboard 0.00)
            const committed = apPoQtyAP(idx, o, comp, orders) * figAP(comp.unitCost) * mul;
            const k = comp.supplierId || comp.supplierName || '';
            // v1.0001342 (ERP-AP-CARD-UNKNOWN): a part whose supplier record was deleted is still owed (counted as before); its row now shows the
            // supplier name stored on the part instead of 'Unknown' (only when no supplier record carries the id)
            if (!byOrderSupplier.has(k)) byOrderSupplier.set(k, { supplierId: comp.supplierId, supplierName: comp.supplierId ? supNameOr(comp.supplierId, comp.supplierName) : (comp.supplierName || 'Unknown'), committed: 0, paid: 0 });
            const e = byOrderSupplier.get(k); e.committed += committed; e.paid += Math.min(committed, allocView.paidOf(comp)); // t178: this part's own share of the money stored on its id
        });
        let loose = allocPerOrder[o.id] || 0;
        byOrderSupplier.forEach(e => { const take = Math.min(loose, Math.max(0, e.committed - e.paid)); e.paid += take; loose -= take; });
        byOrderSupplier.forEach(e => rows.push({ orderId: o.id, internalOrderNumber: o.internalOrderNumber, projectName: orderProjectNameAP(o, orders) || '(No Project)', customerName: o.customerName, supplierId: e.supplierId, supplierName: e.supplierName, committed: r2w(e.committed), paid: r2w(e.paid), payable: r2w(Math.max(0, e.committed - e.paid)) }));
    });
    const group = (keyFn, extra) => { const m = new Map(); rows.forEach(r => { const k = keyFn(r); if (!m.has(k)) m.set(k, { ...extra(r), committed: 0, paid: 0, payable: 0 }); const e = m.get(k); e.committed = r2w(e.committed + r.committed); e.paid = r2w(e.paid + r.paid); e.payable = r2w(e.payable + r.payable); }); return Array.from(m.values()); };
    // R34: opening AP balances (per supplier) are added on top of the PO-based payable.
    const bySupplier = group(r => r.supplierId || r.supplierName, r => ({ supplierId: r.supplierId, supplierName: r.supplierName }));
    let openingTotal = 0;
    (db.ledger || []).forEach(l => {
        if (!(l && l.type === 'OPENING' && String(l.accountKey || '').startsWith('AP:'))) return;
        const sid = String(l.accountKey).slice(3), amt = Number(l.amount) || 0;
        let e = bySupplier.find(x => x.supplierId === sid);
        if (!e) { e = { supplierId: sid, supplierName: supName(sid), committed: 0, paid: 0, payable: 0 }; bySupplier.push(e); }
        e.openingBalance = r2w((e.openingBalance || 0) + amt);
        e.payable = r2w(e.payable + amt);
        openingTotal += amt;
    });
    return {
        total: r2w(rows.reduce((s, r) => s + r.payable, 0) + openingTotal),
        byOrderSupplier: rows,
        byOrder: group(r => r.orderId, r => ({ orderId: r.orderId, internalOrderNumber: r.internalOrderNumber, projectName: r.projectName })),
        bySupplier,
        byProject: group(r => r.projectName, r => ({ projectName: r.projectName })),
        // v1.0001341 round 2 (ERP-1341-F1): supplier money beyond what its PO owes (supplierAllocViewAP step 3), a supplier general wallet item
        stockPoExcess: { total: allocView.excessTotal, bySupplier: allocView.excessBySupplier, rows: allocView.excess }
    };
};
