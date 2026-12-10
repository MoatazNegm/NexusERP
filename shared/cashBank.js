// Cash / Bank balance (R34 round 2, validator D1, 2026-11-08). ONE formula for the server (Finance > Initial Balances,
// Balances & Stock Value, Dashboard: GET /api/v1/finance/position) and the Finance > Ledger tab ("Cash in Bank").
// Money enters or leaves the bank only through these events (each one is counted once):
//   + customer cash paid on a PO (order payments x order rate; wallet -> PO transfers and the wallet part of a pay-from-wallet are not cash)
//   + customer advances into a general / project wallet (ledger ADDITION adv_cust_*, money received, applied or not)
//   - customer refunds paid out of a wallet (ledger REFUND; a REFUND that voids a cancelled-PO payment is already
//     covered by the removed payment, so it is not taken twice)
//   + other manual additions to the bank (ledger ADDITION without a PO, not an advance, not a supplier refund, not already an order payment)
//   - supplier payments (gross; a supplier refund is a negative payment, an opening supplier advance is not cash)
//   - other manual costs (ledger COST that is not a supplier payment)
// Opening balances booked on Cash / Bank (ledger OPENING, accountKey BANK) are added by the caller.
// A cancelled (rejected) PO keeps its paid cash in the company (it moved to the customer general wallet), so its
// payments still count until they are voided or refunded.

import { isInternalStockMoneyOrder, orderFxRate, paymentLE } from './orderMoney.js';
// R34 round 5 (validator 4, item 7): the internal-stock test is the shared helper (also used by AR, stock value and the server).
// R36 round 3e (CALC6-G1): the money reading (isInternalStockMoneyOrder): money a cancelled STOCK- order (rej_<date>_STOCK-...) holds
// stays customer cash, as every earlier version booked it; the operations log and the customer wallets use the same reading.
const isInternalOrderCB = isInternalStockMoneyOrder;
const fxCB = orderFxRate;
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
// R36 round 2 (G2): a void's ledger rows carry voidOfPayment; rows written before that flag existed are read by the words 'Payment VOIDED'
// at the start of the description. The generic ledger POST / PUT can neither write nor add / remove those words (server.js
// ledgerCreateRefusal / ledgerLockRefusal), so an edit of the description never moves Cash / Bank.
export const isVoidRefund = (e) => Boolean(e.voidOfPayment) || (['REFUND', 'DEDUCTION'].includes(String(e.type || '').toUpperCase()) && String(e.description || '').startsWith('Payment VOIDED'));

// R36 round 3f (validation 7 V7-G1 / V7-G2, calculation check 8 CALC8-G1): ONE matching rule for the ledger rows of payments and of
// voids recorded before order.voidedPayments existed (before f9df83f, v1.0001231). Cash / Bank, Account Status, the operations log
// and the customer statement all read it, so they agree:
//  1. Each payment still on the order (and each newer void record) owns at most ONE ledger ADDITION of its cash part and ONE ledger
//     TRANSFER of its wallet part (orderId + receipt): the row linked by ledgerEntryId, else the row with its receipt number that is
//     nearest in time. A receipt number alone is not enough: RCV-<order>-<index>-<4 ms digits> can repeat after a void (the index
//     counts the payments now on the order), so a later live payment may carry the receipt of an older voided one.
//     A payment that records its wallet part (walletPartLE / walletPart) owns an ADDITION only for a cash part and a TRANSFER only for
//     a wallet part; a payment without those fields (older data) owns the nearest of each, as before.
//  2. The reversal rows one older void wrote in the same request (a DEDUCTION and / or a REFUND 'Payment VOIDED ...' of the order,
//     at most one row of each type) are ONE void (a void on a reopened order wrote REFUND for the left money of an earlier cancel and
//     DEDUCTION for the rest). R36 round 3g (validation 8 V8-G1, calculation check 9 CALC9-G3): rows of one request are at most 1 second
//     apart AND together they are the cash part of ONE payment, so a REFUND and a DEDUCTION are joined only when both hold: their total
//     is the amount of an ADDITION of the order that no payment owns (dated on or before the void). Two separate voids of one order a few
//     seconds apart (a void, a cancel, a void; or two voids on a reopened order) stay two voids (before: 5 seconds, any amounts).
//     R36 round 3h (validation 9 V9-G1, calculation check 10 CALC10-G2): "one request" is one timestamp (at most 50 ms apart): the
//     old app wrote every row of one void with the same timestamp, so two voids less than a second apart whose total happens to be a
//     free ADDITION (e.g. the ADDITION of an earlier voided payment) stay two voids.
//     The wallet part of an older void (its own TRANSFER, same receipt) is looked for only within 1 second of its ADDITION (CALC9-G2:
//     before, with no time limit, a void took the TRANSFER of a LATER payment that reused the receipt number; round 3h, CALC10-G4:
//     10 s was still too wide, since a receipt repeats exactly at whole 10 s steps).
//  3. The voids are matched in date order, each to ONE ADDITION of the order that no payment owns, dated on or before the void: the
//     closest amount to the void's total first, then the latest. Each ADDITION serves one void only.
const tMsCB = (d) => { const t = Date.parse(d || ''); return Number.isFinite(t) ? t : NaN; };
const typCB = (e) => String((e && e.type) || '').toUpperCase();
export const isLegacyVoidReversal = (e) => Boolean(e) && ['DEDUCTION', 'REFUND'].includes(typCB(e)) && isVoidRefund(e) && !e.voidRecorded && !e.accountStatusOnly
    && Boolean(e.orderId) && Math.abs(Number(e.amount) || 0) > 0.004;
const isPayTransferCB = (e) => Boolean(e) && typCB(e) === 'TRANSFER' && Boolean(e.orderId) && Boolean(e.receiptNumber) && !e.voidOfPayment && !e.accountStatusOnly
    && !String(e.description || '').startsWith('Payment VOIDED');
export const legacyVoidGroups = (orders = [], ledger = []) => {
    const led = Array.isArray(ledger) ? ledger : [];
    const byRow = new Map(), byOrder = new Map(), voidAdds = new Set(), liveTransfers = new Set(), voidTransfers = new Set();
    const trfOwner = new Map(); // R36 round 3j: wallet TRANSFER -> { live, rec } (the payment or void record that owns it)
    const linked = new Set();
    (orders || []).forEach(o => ((o && o.payments) || []).forEach(p => { if (p && p.ledgerEntryId) linked.add(p.ledgerEntryId); }));
    const addsBy = new Map(), trfBy = new Map(), revsBy = new Map();
    const put = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    led.forEach((e, i) => {
        if (!e || !e.orderId) return;
        if (typCB(e) === 'ADDITION' && !e.accountStatusOnly && !(e.id && linked.has(e.id))) put(addsBy, e.orderId, e);
        else if (isPayTransferCB(e)) put(trfBy, e.orderId, e);
        else if (isLegacyVoidReversal(e)) put(revsBy, e.orderId, { e, i });
    });
    (orders || []).forEach(o => {
        if (!o || !o.id) return;
        const adds = addsBy.get(o.id) || [], trs = trfBy.get(o.id) || [], revs = revsBy.get(o.id) || [];
        const fx = fxCB(o);
        const owned = new Set();
        // R36 round 3j (V11-G1, CALC12 A1 / B1): a payment written from round 3j on carries payId, and so do its ledger rows: such a
        // payment owns exactly the rows with its id, and a row with an id belongs to no other payment (no receipt or time guess)
        const takeNearest = (list, rc, t, amt, maxMs = Infinity, pid = null) => {
            let best = null, bd = Infinity, ba = Infinity;
            list.forEach(x => {
                if (owned.has(x) || String(x.receiptNumber || '') !== rc) return;
                if (pid ? x.payId !== pid : Boolean(x.payId)) return;
                const tx = tMsCB(x.date), d = (Number.isFinite(t) && Number.isFinite(tx)) ? Math.abs(tx - t) : Infinity;
                if (d > maxMs) return;
                const da = Math.abs((Number(x.amount) || 0) - amt);
                if (best === null || d < bd || (d === bd && da < ba)) { best = x; bd = d; ba = da; }
            });
            if (best) owned.add(best);
            return best;
        };
        const owners = [];
        ((o.payments || [])).forEach(p => {
            if (!p || p.transfer || !p.receiptNumber || p.ledgerEntryId) return;
            const known = (p.walletPartLE !== undefined && p.walletPartLE !== null) || (p.walletPart !== undefined && p.walletPart !== null);
            const w = known ? ((p.walletPartLE !== undefined && p.walletPartLE !== null) ? Number(p.walletPartLE) || 0 : (Number(p.walletPart) || 0) * fx) : null;
            const le = paymentLE(p, fx);
            owners.push({ live: true, rec: p, pid: p.payId || null, rc: String(p.receiptNumber), t: tMsCB(p.date), cash: w === null ? null : r2(le - w), wallet: w });
        });
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach(v => {
            if (!v || !v.receiptNumber) return;
            const hasCash = v.cashLE !== undefined && v.cashLE !== null && Number.isFinite(Number(v.cashLE));
            const cash = hasCash ? Number(v.cashLE) : null;
            owners.push({ live: false, rec: v, pid: v.payId || null, rc: String(v.receiptNumber), t: tMsCB(v.date), cash, wallet: hasCash ? r2((Number(v.amountLE) || 0) - cash) : null });
        });
        owners.sort((a, b) => (Number.isFinite(a.t) ? a.t : 0) - (Number.isFinite(b.t) ? b.t : 0));
        // the rows of a payment are written in the same request as the payment: within 10 s first. An ADDITION falls back to the nearest
        // one (older data). A TRANSFER falls back only for a payment that records a wallet part: a payment without the wallet fields
        // (a cash payment, or a payment older than v1.0001205) owns a TRANSFER only from its own moment, so it never takes the wallet
        // TRANSFER of an older voided payment that had the same receipt.
        const NEAR = 10000;
        const OWN_REQ = 1000; // R36 round 3h: an older void's own wallet TRANSFER (same request as its ADDITION)
        [true, false].forEach(near => owners.forEach(w => {
            if ((w.cash === null || w.cash > 0.004) && !w.add) w.add = takeNearest(adds, w.rc, w.t, w.cash === null ? 0 : w.cash, (near && !w.pid) ? NEAR : Infinity, w.pid);
            if ((w.wallet === null || w.wallet > 0.004) && !w.trf && (near || w.wallet !== null)) {
                w.trf = takeNearest(trs, w.rc, w.t, w.wallet === null ? 0 : w.wallet, (near && !w.pid) ? NEAR : Infinity, w.pid);
                if (w.trf && w.live) liveTransfers.add(w.trf);
                if (w.trf) trfOwner.set(w.trf, { live: w.live, rec: w.rec });
            }
        }));
        if (!revs.length) return;
        revs.sort((a, b) => String(a.e.date || '').localeCompare(String(b.e.date || '')) || (a.i - b.i));
        const groups = [];
        // R36 round 3g (V8-G1 / CALC9-G3): one request and the pair's total is one free ADDITION of the order (see rule 2)
        // R36 round 3h (V9-G1 / CALC10-G2): one request = one timestamp. The old app wrote every row of one void with the same
        // timestamp, so rows more than 50 ms apart are separate voids, also when their total matches a free ADDITION (before: 1 s,
        // so a void / cancel / void or two voids on a reopened order within one second were joined into one void).
        const SAME_REQ = 50;
        const pairFits = (tot, at) => adds.some(x => !owned.has(x) && String(x.date || '') <= String(at || '\uffff') && Math.abs((Number(x.amount) || 0) - tot) <= 0.05);
        // R36 round 3i (CALC11-G1): every older void wrote ONE order log line 'Payment of <amount> ... VOIDED' in its request, at the
        // moment of its rows. Each reversal row belongs to the void whose log line is nearest in time; two rows are one void only when
        // that is the same line. Two separate requests less than 50 ms apart (an API client or script: a void, a cancel and a void, or
        // two voids on a reopened order) wrote two lines, so they stay two voids also when their total is a free ADDITION. An order
        // without such lines keeps the 50 ms rule alone.
        const voidLogT = ((o.logs || [])).filter(l => l && /^Payment of [\d.,]+ .*VOIDED/.test(String(l.message || ''))).map(l => tMsCB(l.timestamp)).filter(Number.isFinite);
        const nearLog = (t) => { let bi = -1, bd = Infinity; voidLogT.forEach((x, i) => { const d = Math.abs(x - t); if (d < bd) { bd = d; bi = i; } }); return bi; };
        const oneVoidLog = (t0, t1) => !voidLogT.length || nearLog(t0) === nearLog(t1);
        revs.forEach(({ e }) => {
            const g = groups[groups.length - 1];
            const t = tMsCB(e.date);
            if (g && Number.isFinite(t) && Number.isFinite(g.t) && Math.abs(t - g.t) <= SAME_REQ && !g.rows.some(x => typCB(x) === typCB(e))
                && oneVoidLog(g.t, t)
                && pairFits(r2(g.total + (Number(e.amount) || 0)), e.date)) { g.rows.push(e); g.total = r2(g.total + (Number(e.amount) || 0)); return; }
            groups.push({ orderId: o.id, t, voidedAt: e.date || '', rows: [e], total: r2(Number(e.amount) || 0), addition: null });
        });
        const used = new Set();
        groups.forEach(g => {
            const cands = adds.filter(x => !owned.has(x) && !used.has(x) && String(x.date || '') <= String(g.voidedAt || '￿'))
                .sort((a, b) => (Math.abs((Number(a.amount) || 0) - g.total) - Math.abs((Number(b.amount) || 0) - g.total)) || String(b.date || '').localeCompare(String(a.date || '')));
            const a = cands[0] || null;
            if (a) { used.add(a); voidAdds.add(a); }
            g.addition = a;
            g.date = a ? (a.date || g.voidedAt) : g.voidedAt;
            g.cashLE = a ? r2(Number(a.amount) || 0) : g.total;
            g.receiptNumber = a && a.receiptNumber ? String(a.receiptNumber) : '';
            // R36 round 3l (VALIDATION-13 G2, LIMITS-coder-17 6C): the receipt of an older void is CERTAIN only when its ADDITION has exactly
            // the void's total and every ADDITION of the order that could have been that payment (owned by no payment or void record, dated
            // on or before the void, the same total within 0.05) carries that one receipt. Two candidates with different receipts, or an
            // ADDITION of another amount, leave it uncertain ('-' in the needs-review mark; no guess). Read only by the mark text.
            const exact = adds.filter(x => !owned.has(x) && String(x.date || '') <= String(g.voidedAt || '￿') && Math.abs((Number(x.amount) || 0) - g.total) <= 0.05);
            g.receiptCertain = Boolean(a && g.receiptNumber && exact.includes(a) && exact.every(x => String(x.receiptNumber || '') === g.receiptNumber));
            // the wallet part of that payment: its own TRANSFER (same receipt, nearest to the ADDITION, owned by no live payment),
            // written in the same request as the ADDITION (R36 round 3g, CALC9-G2: within 10 s; never a later payment's TRANSFER)
            // R36 round 3h (CALC10-G4): within 1 s. A receipt repeats only at whole 10 s steps (its last 4 digits are milliseconds),
            // so with 10 s a later payment that reused the receipt exactly 10 s later still gave its TRANSFER to the older void.
            const wt = g.receiptNumber ? takeNearest(trs, g.receiptNumber, tMsCB(a.date), 0, OWN_REQ, a.payId || null) : null;
            g.walletLE = wt ? r2(Number(wt.amount) || 0) : 0;
            if (wt) voidTransfers.add(wt);
            g.rows.forEach(e => byRow.set(e, g));
        });
        byOrder.set(o.id, groups);
    });
    return { byRow, byOrder, voidAdds, liveTransfers, voidTransfers, trfOwner };
};

// R46 fix round (G5-G7): a customer's direct payment to a supplier (records with directPayment, shared/accountMovesRoutes.js) moved no
// company money: its ledger row, its supplier payment and its PO payment are left out of Cash / Bank, every money account and the
// movement rows (they are listed as "paid directly", no company account).
// R46 round 3 (N2): the flag is trusted only when the direct payment really exists: its supplier side is a supplier payment carrying
// the same id (only POST /api/v1/finance/direct-payments writes one; the supplier payment and refund routes never store a client's
// flag). A ledger row or order payment whose flag names no such record (for example a flag a client sent to the plain ledger route
// before round 3, which live stored) is ordinary money and counts as it did on live.
export const directPaymentIds = (supplierPayments) => new Set((Array.isArray(supplierPayments) ? supplierPayments : [])
    .filter(p => p && typeof p === 'object' && p.directPayment && !p.isOpening).map(p => String(p.directPayment)));
export const isDirectRecord = (x, ids) => Boolean(x && typeof x === 'object' && x.directPayment && ids && ids.has(String(x.directPayment)));
const notDirectOf = (ids) => (x) => !isDirectRecord(x, ids);
export const computeCashBank = (orders = [], ledger = [], supplierPayments = []) => {
    const dpIds = directPaymentIds(supplierPayments);
    const notDirect = notDirectOf(dpIds);
    const led = (Array.isArray(ledger) ? ledger : []).filter(notDirect);
    supplierPayments = (Array.isArray(supplierPayments) ? supplierPayments : []).filter(notDirect);
    const byId = new Map();
    (orders || []).forEach(o => { if (o && o.id) byId.set(o.id, o); });
    // the wallet part of a pay-from-wallet payment: ledger TRANSFER wallet -> PO with the receipt of that payment (L.E.)
    // R34 round 7 (validator 6, defect 7): only while the payment with that receipt still exists on the order; a VOIDED pay-from-wallet
    // payment gave its wallet part back to the customer wallet (the advance money stays in Cash / Bank), so its TRANSFER no longer
    // takes anything off the order cash.
    // R36 round 3f (V7-G2): "the payment" is the one that owns the TRANSFER (legacyVoidGroups rule 1), not any payment with that receipt.
    const lvgCB = legacyVoidGroups(orders, led);
    const walletPartByOrder = new Map();
    led.forEach(e => {
        if (!e || e.type !== 'TRANSFER' || !e.orderId || !e.receiptNumber) return;
        const o = byId.get(e.orderId);
        if (o && !lvgCB.liveTransfers.has(e)) return;
        walletPartByOrder.set(e.orderId, (walletPartByOrder.get(e.orderId) || 0) + (Number(e.amount) || 0));
    });
    // R34 round 3 (validator 2, item 1): order payments are typed in the ORDER currency, so they are converted at the order rate;
    // the wallet part (ledger TRANSFER) is already in L.E. Example: USD PO at rate 50, 100 USD paid in cash -> +5,000.00 L.E.
    // Item 2: the ledger ADDITION entries that were turned into an order payment (payment.ledgerEntryId) are counted once, as
    // that order payment, never again as a manual addition.
    let customerCashIn = 0;
    const paymentLedgerIds = new Set();
    (orders || []).forEach(o => {
        if (!o) return;
        (o.payments || []).forEach(p => { if (p && p.ledgerEntryId) paymentLedgerIds.add(p.ledgerEntryId); });
        if (isInternalOrderCB(o)) return;
        // R34 round 5 (validator 4, item 4): a payment entered in L.E. keeps its exact L.E. amount (amountLE), see shared/orderMoney.js
        const fx = fxCB(o);
        const cashLE = (o.payments || []).reduce((s, p) => s + (p && !p.transfer && !isDirectRecord(p, dpIds) ? paymentLE(p, fx) : 0), 0);
        const walletPartLE = walletPartByOrder.get(o.id) || 0;
        customerCashIn += cashLE - walletPartLE;
    });
    const advancesIn = led.filter(e => e && e.type === 'ADDITION' && String(e.id || '').startsWith('adv_cust_')).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const refundsOut = led.filter(e => e && e.type === 'REFUND' && !isVoidRefund(e)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // R34 round 4 (validator 3, D2): an ADDITION is an order payment (counted above) only when its orderId names an EXISTING order
    // or the entry is linked to an order payment (payment.ledgerEntryId); an orderId that matches no order is still bank money.
    const isOrderPaymentEntry = (e) => (e.orderId && byId.has(e.orderId)) || (e.id && paymentLedgerIds.has(e.id));
    const manualAdditions = led.filter(e => e && e.type === 'ADDITION' && !String(e.id || '').startsWith('adv_cust_') && !isOrderPaymentEntry(e) && e.category !== 'Supplier Refund').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const manualCosts = led.filter(e => e && e.type === 'COST' && !String(e.id || '').startsWith('sp_ledg_') && e.category !== 'Supplier Payment').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const supplierCashOut = (supplierPayments || []).reduce((s, p) => s + (p && !p.isOpening ? (Number(p.amount) || 0) : 0), 0);
    const balance = customerCashIn + advancesIn - refundsOut + manualAdditions - supplierCashOut - manualCosts;
    return {
        customerCashIn: r2(customerCashIn),
        advancesIn: r2(advancesIn),
        refundsOut: r2(refundsOut),
        manualAdditions: r2(manualAdditions),
        manualCosts: r2(manualCosts),
        supplierCashOut: r2(supplierCashOut),
        balance: r2(balance)
    };
};

// R35 (user order 2026-11-15): the SAME events as computeCashBank, one dated row each, for Finance > Account Status
// (money in / out of Cash / Bank in a date range). Every rule above is applied unchanged; the rows add up to
// computeCashBank(...).balance (proved by the R35 sheets). Rows: { date, amount (+ in, - out), source, description, ref }.
// The wallet part of a pay-from-wallet payment is taken off the payment that carries its receipt (same day), so a payment
// that was partly paid from the wallet shows only its cash part.
// R35 round 2 (G1): the date of the ledger ADDITION of the payment a legacy void reversal undid: the latest ADDITION of the same order that
// is no longer linked to a payment, dated on or before the reversal (amount closest first). Exported for the PO wallet rows as well.
export const legacyVoidOrigin = (led, e, byId, paymentLedgerIds) => {
    if (!e || !e.orderId) return null;
    const o = byId && byId.get ? byId.get(e.orderId) : null;
    const linked = new Set(paymentLedgerIds || []);
    if (o) (o.payments || []).forEach(p => { if (p && p.ledgerEntryId) linked.add(p.ledgerEntryId); });
    const live = new Set(((o && o.payments) || []).map(p => p && p.receiptNumber).filter(Boolean).map(String));
    const amt = Number(e.amount) || 0;
    const cands = (led || []).filter(x => x && x.type === 'ADDITION' && x.orderId === e.orderId && !linked.has(x.id) && !(x.receiptNumber && live.has(String(x.receiptNumber))) && String(x.date || '') <= String(e.date || '\uffff'));
    if (!cands.length) return null;
    cands.sort((a, b) => (Math.abs((Number(a.amount) || 0) - amt) - Math.abs((Number(b.amount) || 0) - amt)) || String(b.date || '').localeCompare(String(a.date || '')));
    return cands[0].date || null;
};
// R36 B3: tagOf (optional) names the money account of each row's record (shared/moneyAccounts.js); without it the rows are unchanged.
export const cashBankMovements = (orders = [], ledger = [], supplierPayments = [], tagOf = null) => {
    const dpIds = directPaymentIds(supplierPayments);
    const notDirect = notDirectOf(dpIds);
    const led = (Array.isArray(ledger) ? ledger : []).filter(notDirect);
    supplierPayments = (Array.isArray(supplierPayments) ? supplierPayments : []).filter(notDirect);
    const rows = [];
    const tg = typeof tagOf === 'function' ? (k, x) => ({ moneyAccount: tagOf(k, x) }) : () => ({});
    const byId = new Map();
    (orders || []).forEach(o => { if (o && o.id) byId.set(o.id, o); });
    const walletPart = new Map(); // orderId|receipt -> L.E. (wallet TRANSFERs no live payment of the order owns)
    const lvgM = legacyVoidGroups(orders, led); // R36 round 3f: the shared matching rule (see legacyVoidGroups)
    // R36 round 3k (CALC13-G3): the wallet part is taken off the payment that OWNS the TRANSFER (legacyVoidGroups trfOwner: payId, else
    // the same request), never off the first payment that carries the same receipt number. A receipt repeats after a void while the
    // first wallet payment is still live (RC1: wallet payment W1 and later cash payment K2 with the same receipt): before, W1 took
    // both wallet parts and K2 none (Cash / Bank day-ends 100 too low, then 100 too high).
    const walletByPay = new Map(); // live payment record -> L.E.
    led.forEach(e => {
        if (!e || e.type !== 'TRANSFER' || !e.orderId || !e.receiptNumber) return;
        const o = byId.get(e.orderId);
        if (o && !lvgM.liveTransfers.has(e)) return;
        const own = o ? lvgM.trfOwner.get(e) : null;
        if (own && own.live && own.rec) { walletByPay.set(own.rec, (walletByPay.get(own.rec) || 0) + (Number(e.amount) || 0)); return; }
        const k = `${e.orderId}|${e.receiptNumber}`;
        walletPart.set(k, (walletPart.get(k) || 0) + (Number(e.amount) || 0));
    });
    const paymentLedgerIds = new Set();
    (orders || []).forEach(o => {
        if (!o) return;
        (o.payments || []).forEach(p => { if (p && p.ledgerEntryId) paymentLedgerIds.add(p.ledgerEntryId); });
        if (isInternalOrderCB(o)) return;
        const fx = fxCB(o);
        const taken = new Set();
        (o.payments || []).forEach(p => {
            if (!p || p.transfer || isDirectRecord(p, dpIds)) return;
            let amt = paymentLE(p, fx);
            const k = p.receiptNumber ? `${o.id}|${p.receiptNumber}` : null;
            if (walletByPay.has(p)) amt -= walletByPay.get(p);
            else if (k && walletPart.has(k) && !taken.has(k)) { amt -= walletPart.get(k); taken.add(k); }
            if (Math.abs(amt) > 0.004) rows.push({ date: p.date || o.orderDate || '', amount: r2(amt), source: 'ORDER_PAYMENT', description: `Customer payment ${o.customerName || ''} - PO ${o.internalOrderNumber || o.id}${p.receiptNumber ? ' (' + p.receiptNumber + ')' : ''}`, ref: o.id, ...tg('payment', p) });
        });
        // R35 round 2 (validator 1 G1): a VOIDED payment keeps its history: its cash part came in on the payment date and went out on
        // the void date (order.voidedPayments, written by cancel-payment). The pair nets to 0, so the balance is unchanged.
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach(v => {
            const c = r2(Number(v && v.cashLE) || 0);
            if (!v || Math.abs(c) <= 0.004) return;
            const rc = v.receiptNumber ? ' (' + v.receiptNumber + ')' : '';
            rows.push({ date: v.date || o.orderDate || '', amount: c, source: 'ORDER_PAYMENT', description: `Customer payment ${o.customerName || ''} - PO ${o.internalOrderNumber || o.id}${rc}`, ref: o.id, ...tg('void', v) });
            rows.push({ date: v.voidedAt || '', amount: -c, source: 'PAYMENT_VOID', description: `Payment voided${rc}: ${o.customerName || ''} - PO ${o.internalOrderNumber || o.id}${v.reason ? ' - ' + v.reason : ''}`, ref: o.id, ...tg('void', v) });
        });
        // a wallet part whose receipt is on no cash payment of the order (only a transfer payment carries it) still comes off the order cash
        walletPart.forEach((v, k) => {
            if (taken.has(k) || !k.startsWith(`${o.id}|`)) return;
            const e = led.find(x => x && x.type === 'TRANSFER' && x.orderId === o.id && `${x.orderId}|${x.receiptNumber}` === k);
            if (Math.abs(v) > 0.004) rows.push({ date: (e && e.date) || '', amount: r2(-v), source: 'ORDER_PAYMENT', description: `Wallet part of a payment - PO ${o.internalOrderNumber || o.id}`, ref: o.id, ...tg('ledger', e) });
        });
    });
    const isOrderPaymentEntry = (e) => (e.orderId && byId.has(e.orderId)) || (e.id && paymentLedgerIds.has(e.id));
    led.forEach(e => {
        if (!e) return;
        const amt = Number(e.amount) || 0;
        const base = { date: e.date || '', description: e.description || e.category || e.type, ref: e.id, ...tg(isVoidRefund(e) && !e.voidRecorded ? 'legacyVoid' : 'ledger', e) };
        if (e.type === 'ADDITION' && String(e.id || '').startsWith('adv_cust_')) rows.push({ ...base, amount: r2(amt), source: 'CUSTOMER_ADVANCE' });
        else if (e.type === 'REFUND' && !isVoidRefund(e)) rows.push({ ...base, amount: r2(-amt), source: 'CUSTOMER_REFUND' });
        else if (e.type === 'ADDITION' && !String(e.id || '').startsWith('adv_cust_') && !isOrderPaymentEntry(e) && e.category !== 'Supplier Refund') rows.push({ ...base, amount: r2(amt), source: 'LEDGER_ADDITION' });
        else if (e.type === 'COST' && !String(e.id || '').startsWith('sp_ledg_') && e.category !== 'Supplier Payment') rows.push({ ...base, amount: r2(-amt), source: 'LEDGER_COST' });
        // R35 round 2 (G1), voids recorded before order.voidedPayments existed: the reversal row (DEDUCTION / REFUND of the void) gives the
        // cash part; it came in on the date of the payment's own ledger ADDITION (same order, no longer linked to a payment) and went out
        // on the reversal date. Without such an ADDITION both rows sit on the reversal date.
        // R36 round 3f (V7-G1 / V7-G2): the ADDITION is the one legacyVoidGroups gave to this row's void (one ADDITION per void, the
        // rows of one void share it); a row outside that rule (no order) keeps the earlier reading.
        if ((e.type === 'DEDUCTION' || e.type === 'REFUND') && isVoidRefund(e) && !e.voidRecorded && Math.abs(amt) > 0.004) {
            const gM = lvgM.byRow.get(e);
            const orig = gM ? gM.date : legacyVoidOrigin(led, e, byId, paymentLedgerIds);
            rows.push({ ...base, date: orig || e.date || '', amount: r2(amt), source: 'ORDER_PAYMENT', description: `Customer payment (voided later) - ${e.poNumber ? 'PO ' + e.poNumber : (e.description || '')}` });
            rows.push({ ...base, amount: r2(-amt), source: 'PAYMENT_VOID' });
        }
    });
    (supplierPayments || []).forEach(p => {
        if (!p || p.isOpening) return;
        const amt = Number(p.amount) || 0;
        if (Math.abs(amt) > 0.004) rows.push({ date: p.date || '', amount: r2(-amt), source: amt < 0 ? 'SUPPLIER_REFUND' : 'SUPPLIER_PAYMENT', description: `${amt < 0 ? 'Supplier refund' : 'Supplier payment'} ${p.supplierName || ''}${p.poNumber ? ' - PO ' + p.poNumber : ''}${p.memo ? ' - ' + p.memo : ''}`, ref: p.id, ...tg('supplier', p) });
    });
    return rows.filter(r => Math.abs(r.amount) > 0.004);
};
