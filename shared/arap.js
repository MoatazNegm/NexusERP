// Accounts Receivable / Accounts Payable (R30, R34). ONE implementation for the server (/api/v1/ar, /api/v1/ap,
// Finance > Initial Balances, Balances & Stock Value, Dashboard) and the Finance > Ledger tab (R34 round 3, validator 2
// item 6: the Ledger tab AR/AP are the same figures as /ar, /ap and Initial Balances).
// AR (in L.E.; a foreign-currency order x its rate, round 4 D3) = every open (non-rejected) order: committed gross (net of the 1% withholding the customer keeps; a blanket order commits
//      nothing by itself, its call-offs do) minus the money received on it, plus the customer-level AR openings.
// AP = every ISSUED supplier PO component (not NEW / PENDING_OFFER / RFP_SENT / AWARDED / CANCELLED), gross (net + tax),
//      minus the supplier payments allocated to it, plus the supplier-level AP openings. A cancelled (REJECTED) order counts only the supplier POs
//      its cancel kept because the supplier delivered on them (v1.0001218).

import { isInternalStockOrder, orderFxRate, orderPaymentsLE, blanketRootOf, isClosedBlanketRoot, callOffsOfBlanket, sameCustomerName } from './orderMoney.js';
import { poReleasedQty, isTakenFromStockEntry, ownRowAllocIndex, heldAwayQty, isOwnPoRowEntry } from './allocHeld.js'; // v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP); v1.0001341: the PO quantity of a stock part (ERP-INTRANSIT-AP-DOUBLE, ERP-ALLOC-G1)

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
export const orderWhtAmountAP = (order) => {
    let net = 0;
    (order.items || []).forEach(it => { net += Math.round(((effQtyAP(it) || 0) * (it.pricePerUnit || 0) + Number.EPSILON) * 100) / 100; });
    return Math.round(net) / 100;
};
export const orderCommitmentGrossAP = (order) => {
    if (order.blanketOrder && order.contractClosed && order.closedDeliveredGross !== undefined) return r2w(order.closedDeliveredGross);
    let gross = 0, cost = 0;
    (order.items || []).forEach(it => {
        gross += (effQtyAP(it) || 0) * (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100));
        // ERP-NULL-PART (O1-money): a null part (odd stored data) counts 0, as a plain-value part already does
        partsOfAP(it).forEach(c => { if (!c) return; cost += (c.quantity || 0) * (c.unitCost || 0); });
    });
    return r2w(gross > 0 ? gross : cost);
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
export const orderPaidInLE = (order) => {
    if (!order) return 0;
    const fx = orderFxRate(order);
    const paidLE = orderPaymentsLE(order);
    const movedLE = (le, oc) => (le !== undefined && le !== null && Number.isFinite(Number(le))) ? Number(le) : (Number(oc) || 0) * fx;
    // v1.0001220 (N1): both moves are taken off whatever the status (a reopened cancelled order keeps paymentMovedToWallet only for
    // the part its reopen could not take back from the general wallet, so the customer money is counted once).
    const outLE = r2w(movedLE(order.surplusMovedToWalletLE, order.surplusMovedToWallet) + movedLE(order.paymentMovedToWalletLE, order.paymentMovedToWallet));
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
const orderCommittedLE = (o) => o.blanketOrder ? 0 : r2w(r2w(orderCommitmentGrossAP(o) - (o.appliesWithholdingTax ? orderWhtAmountAP(o) : 0)) * orderFxAP(o));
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
        let pool = r2w(orderPaidInLE(root));
        const own = new Map();
        calls.forEach(c => {
            const committed = orderCommittedLE(c), paid = r2w(orderPaidInLE(c));
            const over = r2w(paid - committed);
            if (over > 0.004) { own.set(c.id, committed); pool = r2w(pool + over); covered.set(c.id, r2w((covered.get(c.id) || 0) - over)); }
            else own.set(c.id, paid);
        });
        calls.forEach(c => {
            if (pool <= 0.004) return;
            const open = r2w(orderCommittedLE(c) - own.get(c.id));
            if (open <= 0.004) return;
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
    return r2w(Math.max(0, orderCommittedLE(order) - (orderPaidInLE(order) + (covered.get(order.id) || 0) - (applied.get(order.id) || 0))));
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
        const committedOC = o.blanketOrder ? 0 : r2w(orderCommitmentGrossAP(o) - (o.appliesWithholdingTax ? orderWhtAmountAP(o) : 0));
        const covLE = cov.covered.get(o.id) || 0, appLE = cov.applied.get(o.id) || 0; // R34 round 12: closed-contract coverage
        const paidOC = r2w(orderPaidInAP(o) + (covLE - appLE) / fx);
        const committed = r2w(committedOC * fx), paid = r2w(orderPaidInLE(o) + covLE - appLE);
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
export const isOwnSupplierPoRowAP = (comp) => isSupplierPoPartAP(comp) && !isTakenFromStockEntry(comp);
// v1.0001341 (ERP-INTRANSIT-AP-DOUBLE, money): the units a supplier PO part commits = its quantity + the units it holds of its PO besides
// (heldAwayQty: units allocated away less those an in-transit entry already counts as its own PO row, plus units released after
// production). Up to v1.0001340 the AP, the supplier ledger and statement added the whole allocatedQty, so units allocated while still in
// transit were owed twice (on the stock part and on the target order's entry: a PO of 570 showed 912 payable). The supplier payment PO
// list and the Finance PO view already read heldAwayQty. `idx` = ownRowAllocIndex(orders) (built once per reading). For a part never
// allocated this is quantity + released units, exactly as before.
export const apPoQtyAP = (idx, order, comp) => figAP(comp.quantity) + heldAwayQty(idx, order, comp);
export const apOwnRowIndexAP = (orders) => ownRowAllocIndex(orders || []);
// v1.0001341 (ERP-INTRANSIT-AP-DOUBLE, money): supplier money allocated to a stock part beyond what that part now commits (its PO units
// left after an in-transit allocation moved some to another order's own PO row) covers those moved units: the excess goes to the
// in-transit entries made from that stock part (orders in list order, parts in order), each up to its own gross value. Before, a stock PO
// paid in full and then allocated in transit showed the moved units owed again (the AP payable and the supplier payment PO list asked
// for them a second time and took a second payment: a PO of 228 paid 228 + 136.80). Read-only: stored allocations are not changed.
// alloc: { componentId: amount } (supplier payment allocations summed); returns a new object. A part never allocated from is unchanged.
export const carryStockPoPaidAP = (orders, alloc, idx) => {
    const out = { ...(alloc || {}) };
    const list = Array.isArray(orders) ? orders : [];
    const ix = idx || apOwnRowIndexAP(list);
    const gross = (o, c) => apPoQtyAP(ix, o, c) * figAP(c.unitCost) * (1 + (compTaxPctAP(c, 14) / 100));
    const stockParts = new Map();
    list.forEach(o => { if (o && o.status !== REJECTED) (o.items || []).forEach(it => partsOfAP(it).forEach(c => { if (c && c.id !== undefined && figAP(c.allocatedQty) > 0) stockParts.set(`${o.id}::${c.id}`, { o, c }); })); });
    if (!stockParts.size) return out;
    list.forEach(o => {
        if (!o || o.status === REJECTED) return;
        (o.items || []).forEach(it => partsOfAP(it).forEach(e => {
            if (!isOwnPoRowEntry(e) || e.id === undefined) return;
            const sp = stockParts.get(`${e.allocatedFromStockOrderId}::${e.allocatedFromStockCompId}`);
            if (!sp || sp.c.supplierId !== e.supplierId) return;
            const over = r2w((out[sp.c.id] || 0) - gross(sp.o, sp.c));
            if (over <= 0.004) return;
            const need = r2w(gross(o, e) - (out[e.id] || 0));
            if (need <= 0.004) return;
            const t = Math.min(over, need);
            out[sp.c.id] = r2w((out[sp.c.id] || 0) - t); out[e.id] = r2w((out[e.id] || 0) + t);
        }));
    });
    return out;
};
// v1.0001218: a supplier PO kept by an order cancel because the supplier delivered on it (same test as isKeptDeliveredPo in server.js).
// v1.0001340 (ERP-1340-F1): also the delivered part of a PO that revert-po kept (keptOnPoRevert, in order.keptSupplierPos).
const isKeptDeliveredPoAP = (comp) => Boolean(comp && comp.poNumber && (comp.keptOnOrderCancel || comp.keptOnPoRevert || comp.lastAction === 'KEPT_ON_ORDER_CANCEL') && !['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(String(comp.status || '').toUpperCase()));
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
        let v = 0;
        comps.forEach(comp => {
            if (!isOwnSupplierPoRowAP(comp) || ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(comp.status)) return; // v1.0001341: own PO rows only
            const mul = 1 + (compTaxPctAP(comp, 14) / 100); // odd-tax fix: an unreadable percent or figure counts 0 (was NaN / joined text)
            v += apPoQtyAP(idx, o, comp) * figAP(comp.unitCost) * mul; // v1.0001334: + units released after production; v1.0001341: units allocated away counted once (heldAwayQty)
        });
        if (v > 0.004) out.set(o.id, r2w(v));
    });
    return out;
};
// AP: what the company still owes suppliers (gross), per supplier / PO / project. db = { orders, supplierPayments, suppliers, ledger }.
export const computePayables = (db) => {
    const orders = db.orders || [], sps = db.supplierPayments || [];
    const allocPerComp = {}, allocPerOrder = {};
    sps.forEach(sp => {
        (sp.allocations || []).forEach(a => { allocPerComp[a.componentId] = (allocPerComp[a.componentId] || 0) + (Number(a.amount) || 0); });
    });
    const supName = id => (db.suppliers || []).find(s => s.id === id)?.name || 'Unknown';
    const rows = [];
    const idx = apOwnRowIndexAP(orders); // v1.0001341 (ERP-INTRANSIT-AP-DOUBLE)
    { const carried = carryStockPoPaidAP(orders, allocPerComp, idx); Object.keys(allocPerComp).forEach(k => delete allocPerComp[k]); Object.assign(allocPerComp, carried); } // v1.0001341: paid stock PO covers its in-transit entries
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
            if (!comp || !isOwnSupplierPoRowAP(comp) || ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(comp.status)) return;
            const mul = 1 + (compTaxPctAP(comp, 14) / 100); // odd-tax fix: an unreadable percent or figure counts 0, so one odd row no longer makes the AP total NaN (dashboard 0.00)
            const committed = apPoQtyAP(idx, o, comp) * figAP(comp.unitCost) * mul; // v1.0001341 (ERP-INTRANSIT-AP-DOUBLE): units allocated away once (heldAwayQty, not allocatedQty); // v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP): + units released to stock after production, still owed
            const k = comp.supplierId || comp.supplierName || '';
            if (!byOrderSupplier.has(k)) byOrderSupplier.set(k, { supplierId: comp.supplierId, supplierName: comp.supplierId ? supName(comp.supplierId) : (comp.supplierName || 'Unknown'), committed: 0, paid: 0 });
            const e = byOrderSupplier.get(k); e.committed += committed; e.paid += Math.min(committed, allocPerComp[comp.id] || 0);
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
        byProject: group(r => r.projectName, r => ({ projectName: r.projectName }))
    };
};
