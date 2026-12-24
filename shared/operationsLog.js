// Financial operations log (R36 item F, finance user request 2026-11-28). ONE list of every money event, each event ONCE, for the
// Finance > Transaction History tab (client) and GET /api/v1/finance/operations-log (server). Read only: no figure of any other
// feature is computed or changed here; amounts are the event amounts in L.E. as stored (an order payment x its order rate).
// Sources and the rule that keeps each event once:
//  - customer payments: order.payments (cash and pay-from-wallet; the ledger ADDITION / TRANSFER rows that record-payment or a ledger
//    payment wrote for the same receipt are the same event and are skipped). A payment of a cancelled (REJECTED) order is listed too.
//  - payment voids: order.voidedPayments = the payment on its date + the void on the void date (reason, user); the ledger reversal
//    rows of that void (voidRecorded) are skipped. Voids recorded before voidedPayments existed are listed from their ledger rows.
//  - wallet transfers: the ledger TRANSFER of the wallet-transfer action (one row with its from / to accounts); the payment rows it
//    wrote on the orders (transfer: true, same receipt) are skipped. Automatic wallet moves of the app (surplus above the PO gross,
//    cancel / reopen / blanket close moves, the withholding display transfer) are listed as 'automatic wallet move'.
//  - supplier payments and supplier refunds: db.supplierPayments (an opening supplier advance is listed by its OPENING ledger row).
//  - manual ledger entries (COST / ADDITION), customer advances, customer refunds, opening balances, tax settlements: db.ledger.
//  - invoice events (tax invoice, Gov. e-invoice, dispatch receipt, full payment reconciled) from the order log, without an amount.
//  - an order history 'payment' entry without a matching payment (old data) is listed once as a payment (marked legacy).
//  - display-only rows of Account Status (accountStatusOnly) are not money events and are not listed, except the wallet money a payment void
//    took back (R36 round 2, calc G4), listed as an automatic wallet move.
import { orderFxRate, paymentLE, isInternalStockMoneyOrder } from './orderMoney.js';
import { legacyVoidGroups, directPaymentIds, isDirectRecord } from './cashBank.js';
import { olderRecordMarks } from './reviewMark.js';
import { moneyAccountsOf, paymentLinks, ledgerRowMoneyAccount, shownCashSides, moneyAccountLabel, UNASSIGNED_MONEY_ACCOUNT } from './moneyAccounts.js'; // R39

const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

export const OPS_TYPES = ['CUSTOMER_PAYMENT', 'PAYMENT_VOID', 'WALLET_TRANSFER', 'WALLET_MOVE', 'CUSTOMER_ADVANCE', 'CUSTOMER_REFUND',
    'SUPPLIER_PAYMENT', 'SUPPLIER_REFUND', 'MANUAL_ENTRY', 'OPENING', 'TAX_SETTLEMENT', 'INVOICE', 'DIRECT_PAYMENT'];
export const OPS_TYPE_LABELS = {
    CUSTOMER_PAYMENT: ['Customer payment', 'دفعة عميل'],
    PAYMENT_VOID: ['Payment void', 'إلغاء دفعة'],
    WALLET_TRANSFER: ['Wallet transfer', 'تحويل بين المحافظ'],
    WALLET_MOVE: ['Automatic wallet move', 'تحويل تلقائي للمحفظة'],
    CUSTOMER_ADVANCE: ['Customer advance', 'دفعة مقدمة من عميل'],
    CUSTOMER_REFUND: ['Customer refund', 'رد مبلغ لعميل'],
    SUPPLIER_PAYMENT: ['Supplier payment', 'دفعة لمورد'],
    SUPPLIER_REFUND: ['Supplier refund', 'مرتجع من مورد'],
    MANUAL_ENTRY: ['Manual ledger entry', 'قيد يدوي'],
    OPENING: ['Opening balance', 'رصيد افتتاحي'],
    TAX_SETTLEMENT: ['Tax settlement', 'سداد ضرائب'],
    INVOICE: ['Invoice event', 'حدث فاتورة'],
    // R46 fix round (G5-G7): the customer paid the supplier directly; no company cash box or bank moved (direction 'move')
    DIRECT_PAYMENT: ['Paid directly (no company account)', 'مدفوع مباشرة (دون حساب للشركة)'],
};
export const OPS_DIRECTION_LABELS = { in: ['In', 'وارد'], out: ['Out', 'منصرف'], move: ['Move', 'تحويل'], opening: ['Opening', 'افتتاحي'], none: ['-', '-'] };

const INVOICE_LOG = (m) => m.includes('Official Tax Invoice Generated') || m.includes('Gov. E-Invoice requested') || m.includes('Gov. E-Invoice Attached')
    || m.includes('Finance Partial Receipt for Dispatch') || m.includes('Full payment reconciled');
// R36 round 2 (G2): the voidOfPayment flag marks a void's ledger rows; rows written before the flag existed are read by the words
// 'Payment VOIDED' at the start of their description (only on the row types a void wrote). The generic ledger POST / PUT can neither
// write nor add / remove those words (server.js ledgerCreateRefusal / ledgerLockRefusal), so the description is no money switch.
const LEGACY_VOID_TYPES = ['REFUND', 'DEDUCTION', 'TRANSFER'];
const isVoidRow = (e) => Boolean(e.voidOfPayment) || String(e.category || '') === 'Customer Payment Reversal'
    || (LEGACY_VOID_TYPES.includes(String(e.type || '').toUpperCase()) && String(e.description || '').startsWith('Payment VOIDED'));

// opts.asoLeftOut (R36 round 3l, VALIDATION-13 G1, LIMITS-coder-17 6A): the ledger ids (Set or array) of the held display rows that
// Finance > Account Status leaves out (server.js computeAccountMovements: an older version's display row of a reused receipt, left out
// when the customer's accounts add up to their stored balances without it). Such a row is no wallet move, so it is not listed here
// either: ONE decision for both. The server route passes it; the screen gets it from GET /api/v1/finance/operations-log (asoLeftOut).
export const computeOperationsLog = (db, opts = {}) => {
    const asoLeftOut = new Set(Array.from((opts && opts.asoLeftOut) || []).map(String));
    const orders = (db && db.orders) || [], ledger = (db && db.ledger) || [], sps = (db && db.supplierPayments) || [];
    const dpIdsOL = directPaymentIds(sps); // R46 round 3 (N2): a ledger flag naming no direct payment is an ordinary row
    const rows = [];
    const byId = new Map();
    orders.forEach(o => { if (o && o.id) byId.set(o.id, o); });
    // receipts of the payments (live and voided) per order, and all payment receipts, for the de-duplication
    const orderReceipts = new Map();
    const allReceipts = new Set();
    const paymentLedgerIds = new Set();
    orders.forEach(o => {
        if (!o) return;
        const set = new Set();
        (Array.isArray(o.payments) ? o.payments : []).forEach(p => { if (p && p.receiptNumber) { set.add(String(p.receiptNumber)); allReceipts.add(String(p.receiptNumber)); } if (p && p.ledgerEntryId) paymentLedgerIds.add(p.ledgerEntryId); });
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach(v => { if (v && v.receiptNumber) { set.add(String(v.receiptNumber)); allReceipts.add(String(v.receiptNumber)); } });
        orderReceipts.set(o.id, set);
    });
    // wallet-transfer ledger rows (the action writes ONE row with the receipt it also put on the order payment rows)
    const transferReceipts = new Set(ledger.filter(e => e && e.type === 'TRANSFER' && e.walletTransfer && !e.accountStatusOnly && !isVoidRow(e) && e.receiptNumber).map(e => String(e.receiptNumber)));
    // the wallet part of a pay-from-wallet payment (ledger TRANSFER with orderId + receipt), shown as a note on the payment
    // R36 round 3f (V7-G1 / V7-G2): the shared matching rule of Cash / Bank (shared/cashBank.js legacyVoidGroups): which payment owns
    // which ledger ADDITION / TRANSFER (not the receipt number alone, it can repeat after a void) and which ADDITION an older void undid.
    const lvg = legacyVoidGroups(orders, ledger);
    const walletPart = new Map();
    // R36 round 3k (CALC13-G3): a TRANSFER owned by a live payment (legacyVoidGroups trfOwner) is that payment's wallet part only; a later
    // payment that reuses the receipt number (after a void) no longer shows it (before: K2 'in' 300 too low and an invented wallet move)
    const walletByPay = new Map();
    ledger.forEach(e => {
        if (!(e && e.type === 'TRANSFER' && e.orderId && e.receiptNumber && !isVoidRow(e) && (!byId.has(e.orderId) || lvg.liveTransfers.has(e)))) return;
        const own = byId.has(e.orderId) ? lvg.trfOwner.get(e) : null;
        if (own && own.live && own.rec) { walletByPay.set(own.rec, r2((walletByPay.get(own.rec) || 0) + (Number(e.amount) || 0))); return; }
        const k = `${e.orderId}|${e.receiptNumber}`; walletPart.set(k, r2((walletPart.get(k) || 0) + (Number(e.amount) || 0)));
    });
    const push = (r) => rows.push({ amount: null, fromAccount: '', toAccount: '', user: '', reference: '', reason: '', description: '', orderId: '', orderNumber: '', customerReference: '', customerName: '', supplierName: '', orderStatus: '', legacy: false, ...r });
    const oBase = (o) => ({ orderId: o.id, orderNumber: o.internalOrderNumber || '', customerReference: (typeof o.customerReferenceNumber === 'string' || Number.isFinite(o.customerReferenceNumber)) && o.customerReferenceNumber ? String(o.customerReferenceNumber) : '', customerName: o.customerName || '', orderStatus: o.status || '' });
    const poLabel = (o) => `Customer ${o.customerName || ''} / PO ${o.internalOrderNumber || o.id}`;

    // R36 round 3 fix (validation 3, V3-G1): money on an internal stock order (shared isInternalStockOrder, the test Cash / Bank uses)
    // is no customer cash: Cash / Bank leaves it out, so its rows are listed with direction 'none' (shown, not in Total in / out).
    // New payments on such an order are refused (ledger booking, record-payment); this keeps rows stored earlier in agreement.
    const INTERNAL_NOTE = ' (internal stock order: not customer cash, not in Cash / Bank)';
    // R36 round 3e (CALC6-G1): the money reading of Cash / Bank (isInternalStockMoneyOrder): money a cancelled STOCK- order holds is customer cash
    const internalIds = new Set(orders.filter(o => o && o.id && isInternalStockMoneyOrder(o)).map(o => o.id));
    const pushO = (o, r) => push(internalIds.has(o.id) && (r.direction === 'in' || r.direction === 'out') ? { ...r, direction: 'none', description: `${r.description || ''}${INTERNAL_NOTE}` } : r);
    // R36 round 3m (LIMITS-coder-19 6A / 6B, CALC15 G-A / G-B): the wallet-part return row a void really wrote (ledger TRANSFER with
    // voidOfPayment + walletTransfer): by the payment id, else (older records) by its receipt in the description within 1 s of the void.
    // It names the wallet the money went back to (the customer whose wallet paid, also after an order move).
    const retByPay = new Map(), retOld = [], payTrf = new Map(), payTrfOld = [];
    ledger.forEach(e => {
        if (!e || e.type !== 'TRANSFER' || e.accountStatusOnly) return;
        if (e.voidOfPayment && e.walletTransfer) { if (e.payId) retByPay.set(String(e.payId), e); else retOld.push(e); }
        else if (e.payId && e.orderId && !e.walletTransfer && !isVoidRow(e)) payTrf.set(String(e.payId), e);
        else if (!e.payId && e.orderId && e.receiptNumber && !e.walletTransfer && !isVoidRow(e)) payTrfOld.push(e);
    });
    // a payment without payId (older version): its TRANSFER of the same order and receipt, written within 1 s of the payment; one customer only
    const payTrfOf = (o, v) => {
        if (v.payId) return payTrf.get(String(v.payId)) || null;
        const tp = Date.parse(v.date || '');
        const c = payTrfOld.filter(e => e.orderId === o.id && String(e.receiptNumber) === String(v.receiptNumber || '') && Math.abs(Date.parse(e.date || '') - tp) <= 1000);
        return c.length && c.every(e => String(e.customerName || '').trim() === String(c[0].customerName || '').trim()) ? c[0] : null;
    };
    const RET_RE = /wallet part of (\S+) returned from PO /;
    const voidReturnRow = (v) => {
        if (v.payId) return retByPay.get(String(v.payId)) || null;
        const tv = Date.parse(v.voidedAt || '');
        return retOld.find(e => (String(e.description || '').match(RET_RE) || [])[1] === String(v.receiptNumber || '') && Math.abs(Date.parse(e.date || '') - tv) <= 1000) || null;
    };
    // the void's own order log line ('Payment of ... VOIDED', written in the same request) holds the order status at the void
    const VOID_LOG = /^Payment of [\d.,]+ .*VOIDED/;
    const voidOnCancelled = (o, v) => {
        const tv = Date.parse(v.voidedAt || '');
        const ls = (Array.isArray(o.logs) ? o.logs : []).filter(l => l && VOID_LOG.test(String(l.message || '')) && Math.abs(Date.parse(l.timestamp || '') - tv) <= 1000);
        return ls.length > 0 && ls.every(l => String(l.status || '') === 'REJECTED');
    };
    const otherName = (e, o) => { const n = e ? String(e.customerName || '').trim() : ''; return n && n !== String(o.customerName || '').trim() ? n : ''; };
    // R36 round 3n (LIMITS-coder-20 7D, VALIDATION-15 G1, VALIDATION-CALC-16 L1 / L2): the customer whose money a payment moved is the one
    // its own ledger rows name (the ADDITION of its cash part, the TRANSFER of its wallet part: same payment id, else the same order and
    // receipt written within 1 s of the payment), not the order's current customer (an accepted order edit can move the order later).
    // Rows that name no single customer keep the order's customer.
    const payRowsById = new Map(), payRowsOld = [];
    ledger.forEach(e => {
        if (!e || e.accountStatusOnly || e.walletTransfer || isVoidRow(e) || !e.orderId) return;
        const t = String(e.type || '').toUpperCase();
        if (t !== 'ADDITION' && t !== 'TRANSFER') return;
        if (e.payId) { const k = String(e.payId); if (!payRowsById.has(k)) payRowsById.set(k, []); payRowsById.get(k).push(e); }
        else if (e.receiptNumber) payRowsOld.push(e);
    });
    const payerName = (o, p) => {
        let rs = p.payId ? (payRowsById.get(String(p.payId)) || []).filter(e => e.orderId === o.id) : [];
        if (!rs.length && !p.payId) {
            const tp = Date.parse(p.date || '');
            rs = payRowsOld.filter(e => e.orderId === o.id && String(e.receiptNumber) === String(p.receiptNumber || '') && Math.abs(Date.parse(e.date || '') - tp) <= 1000);
        }
        const ns = new Set(rs.map(e => String(e.customerName || '').trim()).filter(Boolean));
        const n = ns.size === 1 ? Array.from(ns)[0] : '';
        return n && n !== String(o.customerName || '').trim() ? n : '';
    };
    // R36 round 3n (LIMITS-coder-20 7E, VALIDATION-15 G2, VALIDATION-CALC-16 L4): the REFUND rows a void wrote from a customer general wallet
    // (the paid money of a cancelled order, or of an earlier cancel that a reopen could not take back): same order, within 1 s of the
    // void, no other void of the order within 1 s. That part of the void left the general wallet, not the PO.
    const SELF_RE = /^Customer (.+) \/ Self$/;
    const voidRefunds = (o, v) => {
        const tv = Date.parse(v.voidedAt || '');
        if (!Number.isFinite(tv)) return [];
        if ((Array.isArray(o.voidedPayments) ? o.voidedPayments : []).some(u => u && u !== v && Math.abs(Date.parse(u.voidedAt || '') - tv) <= 1000)) return [];
        return ledger.filter(e => e && !e.accountStatusOnly && String(e.type || '').toUpperCase() === 'REFUND' && e.voidOfPayment && e.orderId === o.id
            && SELF_RE.test(String(e.fromAccount || '').trim()) && Math.abs(Date.parse(e.date || '') - tv) <= 1000);
    };
    orders.forEach(o => {
        if (!o) return;
        const fx = orderFxRate(o);
        (Array.isArray(o.payments) ? o.payments : []).forEach((p, idx) => { // gap fix: payments not a list -> none (index kept)
            if (!p || typeof p !== 'object' || Array.isArray(p)) return; // second gap fix H3: a list entry is skipped as the screens skip it (isObj)
            const le = r2(paymentLE(p, fx));
            if (isDirectRecord(p, dpIdsOL)) { // R46 fix round: one row per side change of a direct payment on a PO; its supplier record is not listed again
                push({ id: `pay_${o.id}_${idx}`, date: p.date || '', type: 'DIRECT_PAYMENT', direction: 'move', amount: Math.abs(le), ...oBase(o),
                    fromAccount: le >= 0 ? poLabel(o) : `Supplier ${p.supplierName || ''}`, toAccount: le >= 0 ? `Supplier ${p.supplierName || ''}` : poLabel(o),
                    user: p.user || '', reference: p.directPayment, description: p.memo || 'Direct payment', paymentIndex: idx });
                return;
            }
            const cur = (o.currency && o.currency !== 'L.E.' && fx !== 1) ? ` (${Number(p.amount) || 0} ${o.currency} at rate ${fx})` : '';
            if (p.transfer) {
                if (p.receiptNumber && transferReceipts.has(String(p.receiptNumber))) return; // listed once by its ledger TRANSFER
                push({ id: `pay_${o.id}_${idx}`, date: p.date || '', type: 'WALLET_TRANSFER', direction: 'move', amount: Math.abs(le), ...oBase(o),
                    fromAccount: le >= 0 ? `Customer ${o.customerName || ''} / wallet` : poLabel(o), toAccount: le >= 0 ? poLabel(o) : `Customer ${o.customerName || ''} / wallet`,
                    user: p.user || '', reference: p.receiptNumber || '', description: (p.memo || 'Wallet transfer') + cur, paymentIndex: idx });
                return;
            }
            // R36 round 2 (calc G3): a payment partly or fully paid from the customer wallet brings in only its cash part; the wallet
            // part is no new money (it came in earlier, as the advance). The cash part is the 'in' row, the wallet part a 'move' row,
            // so Total in = the money that really reached Cash / Bank.
            const wp = r2(Math.min(Math.max(0, walletByPay.has(p) ? walletByPay.get(p) : (p.receiptNumber ? (walletPart.get(`${o.id}|${p.receiptNumber}`) || 0) : 0)), Math.max(0, le)));
            const cash = r2(le - wp);
            const payerL = payerName(o, p); // R36 round 3n (7D)
            if (wp > 0.004) push({ id: cash > 0.004 ? `payw_${o.id}_${idx}` : `pay_${o.id}_${idx}`, date: p.date || '', type: 'WALLET_TRANSFER', direction: 'move', amount: wp, ...oBase(o), ...(payerL ? { customerName: payerL } : {}),
                fromAccount: `Customer ${payerL || o.customerName || ''} / wallet`, toAccount: poLabel(o), user: p.user || '', reference: p.receiptNumber || '',
                description: `${p.memo || 'Payment'}${cur} - ${wp.toFixed(2)} L.E. paid from the customer wallet (no new money)`, paymentIndex: idx });
            // R48 (additive): a Receive Payment row names its cash ADDITION row (the single one of the same payment id), so CnP finds
            // the ledger row of the event (Edit CnP, drill-down 'open in Ledger'); nothing else of the row changes
            const addOfPay = !p.ledgerEntryId && p.payId ? (payRowsById.get(String(p.payId)) || []).filter(e => e.orderId === o.id && String(e.type || '').toUpperCase() === 'ADDITION') : [];
            if (cash > 0.004 || wp <= 0.004) pushO(o, { id: `pay_${o.id}_${idx}`, ...(p.ledgerEntryId ? { ledgerId: String(p.ledgerEntryId) } : (addOfPay.length === 1 && addOfPay[0].id ? { ledgerId: String(addOfPay[0].id) } : {})), date: p.date || '', type: 'CUSTOMER_PAYMENT', direction: 'in', amount: cash, ...oBase(o), ...(payerL ? { customerName: payerL } : {}),
                fromAccount: `Customer ${payerL || o.customerName || ''}`, toAccount: poLabel(o), user: p.user || '', reference: p.receiptNumber || '',
                description: (p.memo || 'Payment') + cur + (wp > 0.004 ? ` - payment ${le.toFixed(2)} L.E., of which ${wp.toFixed(2)} L.E. from the customer wallet (listed as a move); cash ${cash.toFixed(2)} L.E.` : ''), paymentIndex: idx });
        });
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach((v, i) => {
            if (!v || typeof v !== 'object' || Array.isArray(v)) return; // second gap fix H3: only object entries are voided payments
            const amt = r2(Number(v.amountLE) || 0);
            // R36 round 2 (calc G3): a voided payment's cash part came in and went out; its wallet part (pay-from-wallet) moved from the
            // customer wallet to the PO and back (moves, not counted in Total in / out). Older records without cashLE: the whole amount.
            const hasCash = v.cashLE !== undefined && v.cashLE !== null && Number.isFinite(Number(v.cashLE));
            const cash = hasCash ? r2(Math.max(0, Number(v.cashLE))) : amt, wp = hasCash ? r2(Math.max(0, amt - cash)) : 0;
            const vd = String(v.voidedAt || '').slice(0, 10);
            if (cash > 0.004 || wp <= 0.004) {
                const payerV = payerName(o, v); // R36 round 3n (7D): the customer whose payment this was
                pushO(o, { id: `vpay_${o.id}_${i}`, date: v.date || '', type: 'CUSTOMER_PAYMENT', direction: 'in', amount: cash, ...oBase(o), ...(payerV ? { customerName: payerV } : {}), fromAccount: `Customer ${payerV || o.customerName || ''}`, toAccount: poLabel(o),
                    user: '', reference: v.receiptNumber || '', description: `${v.memo || 'Payment'} - voided on ${vd}${wp > 0.004 ? ` (cash part; ${wp.toFixed(2)} L.E. was paid from the customer wallet)` : ''}`, voided: true });
                // R36 round 3n (7E): the part of the cash a void refunded from a customer general wallet is listed from that wallet (one row
                // per REFUND row, naming its customer); only the rest left the PO
                const rfs = cash > 0.004 ? voidRefunds(o, v) : [];
                const rfT = r2(rfs.reduce((t, e) => t + (Number(e.amount) || 0), 0));
                const useRf = rfs.length > 0 && rfT <= cash + 0.004;
                const poPart = useRf ? r2(cash - rfT) : cash;
                if (!useRf || poPart > 0.004) pushO(o, { id: `void_${o.id}_${i}`, date: v.voidedAt || '', type: 'PAYMENT_VOID', direction: 'out', amount: poPart, ...oBase(o), ...(payerV ? { customerName: payerV } : {}), fromAccount: poLabel(o), toAccount: `Customer ${payerV || o.customerName || ''}`,
                    user: v.user || '', reference: v.receiptNumber || '', reason: v.reason || '', description: `Payment ${v.receiptNumber || ''} voided`.replace('  ', ' ') });
                // R36 round 3o (LIMITS-coder-21 7C): the money leaves the holder's general wallet (from-account and customer: the holder),
                // but it is the voided payment's cash, so it goes back to the customer who paid it (to-account: the payer, as on the PO row)
                if (useRf) rfs.forEach((e, k) => {
                    const nm = String(e.fromAccount || '').trim().match(SELF_RE)[1].trim();
                    pushO(o, { id: `voidg_${o.id}_${i}_${k}`, date: v.voidedAt || '', type: 'PAYMENT_VOID', direction: 'out', amount: r2(Number(e.amount) || 0), ...oBase(o), customerName: nm, fromAccount: `Customer ${nm} / Self`, toAccount: `Customer ${payerV || o.customerName || nm}`,
                        user: v.user || '', reference: v.receiptNumber || '', reason: v.reason || '', description: `Payment ${v.receiptNumber || ''} voided: ${r2(Number(e.amount) || 0).toFixed(2)} L.E. refunded from the customer general wallet`.replace('  ', ' '), ledgerId: e.id });
                });
            }
            if (wp > 0.004) {
                // R36 round 3m (6A): the wallet that paid (the payment's own TRANSFER, by payment id) and the wallet the void gave the money
                // back to (its return row) are named as those rows name them; an order moved to another customer keeps its PO label.
                const ret = voidReturnRow(v);
                const payerP = otherName(payTrfOf(o, v), o), payerR = otherName(ret, o);
                push({ id: `vpayw_${o.id}_${i}`, date: v.date || '', type: 'WALLET_TRANSFER', direction: 'move', amount: wp, ...oBase(o), ...(payerP ? { customerName: payerP } : {}), fromAccount: `Customer ${payerP || o.customerName || ''} / wallet`, toAccount: poLabel(o),
                    user: '', reference: v.receiptNumber || '', description: `${v.memo || 'Payment'} - ${wp.toFixed(2)} L.E. paid from the customer wallet - voided on ${vd}`, voided: true });
                // R36 round 3m (6B, CALC15 G-B): a void on a cancelled order moved no wallet money (the cancel had already moved the paid
                // money to the general wallet; the void only refunds the cash part from there): no 'returned to the customer wallet' row
                // when the void wrote no wallet-part return and its own log line shows the order cancelled.
                // R36 round 3q (LIMITS-coder-23 7B): a return row out of a customer general wallet (the void of a wallet-paid payment on a
                // cancelled moved order takes it from the wallet the cancel credited) names that wallet as the from-account, not the PO
                const retFromW = ret && SELF_RE.test(String(ret.fromAccount || '').trim()) ? String(ret.fromAccount).trim() : '';
                // ERP-R36-SURPLUSVOID (v1.0001281): such a return row can be only a part of the wallet part (the rest was the payer's own
                // surplus, already in the payer's general wallet, so it did not move): the row lists what the return row moved
                const wpR = retFromW && Number(ret.amount) > 0.004 ? r2(Math.min(wp, Number(ret.amount) || 0)) : wp;
                if (ret || !voidOnCancelled(o, v)) push({ id: `voidw_${o.id}_${i}`, date: v.voidedAt || '', type: 'PAYMENT_VOID', direction: 'move', amount: wpR, ...oBase(o), ...(payerR ? { customerName: payerR } : {}), fromAccount: retFromW || poLabel(o), toAccount: `Customer ${payerR || o.customerName || ''} / wallet`,
                    user: v.user || '', reference: v.receiptNumber || '', reason: v.reason || '', description: `Payment ${v.receiptNumber || ''} voided: ${wpR.toFixed(2)} L.E. returned to the customer wallet`.replace('  ', ' ') });
            }
        });
        // an order history 'payment' entry with no payment of its receipt (old data): listed once, as a payment
        const rc = orderReceipts.get(o.id) || new Set();
        const hasPayments = (o.payments || []).length > 0 || (Array.isArray(o.voidedPayments) && o.voidedPayments.length > 0);
        // R36 round 3e (calculation validation 6, CALC6-G2): a payment voided before order.voidedPayments existed (f9df83f) keeps its own
        // ledger rows (the ADDITION of its cash part, the TRANSFER of its wallet part, both with its receipt); they are listed below as the
        // payment (legacy), so its history entry with the same receipt is the same event and is not listed again (it was counted twice).
        const ledgerReceipts = new Set(ledger.filter(e => e && e.orderId === o.id && e.receiptNumber && !e.accountStatusOnly && !isVoidRow(e)
            && (String(e.type || '').toUpperCase() === 'ADDITION' || String(e.type || '').toUpperCase() === 'TRANSFER')).map(e => String(e.receiptNumber)));
        (Array.isArray(o.history) ? o.history : []).forEach((h, i) => {
            if (!h || h.type !== 'payment') return;
            if (h.receiptNumber ? (rc.has(String(h.receiptNumber)) || ledgerReceipts.has(String(h.receiptNumber))) : hasPayments) return;
            const a = Number(h.amount);
            pushO(o, { id: `hist_${o.id}_${i}`, date: h.timestamp || '', type: 'CUSTOMER_PAYMENT', direction: 'in', amount: Number.isFinite(a) ? r2(a * fx) : null, ...oBase(o),
                orderStatus: h.status || o.status || '', fromAccount: `Customer ${o.customerName || ''}`, toAccount: poLabel(o), user: h.user || '', reference: h.receiptNumber || '', description: h.message || 'Payment', legacy: true });
        });
        (Array.isArray(o.logs) ? o.logs : []).forEach((l, i) => { // gap fix G3: order logs not a list -> none (index kept)
            if (!l || typeof l !== 'object' || Array.isArray(l)) return; // second gap fix H3: same entry test as the screens (isObj)
            const m = String((l && l.message) || '');
            if (!INVOICE_LOG(m) || m.includes('[SYSTEM]') || m.includes('[AUTO]')) return;
            push({ id: `log_${o.id}_${i}`, date: l.timestamp || '', type: 'INVOICE', direction: 'none', ...oBase(o), orderStatus: l.status || o.status || '', user: l.user || '', description: m });
        });
    });

    // R36 round 3n (LIMITS-coder-20 7E, VALIDATION-CALC-16 L3): a void's display row of general-wallet money it took back as surplus
    // ('cancel-payment on PO <n>: ... taken from Customer X / Self') went back onto that PO: the to-account is the PO (before: empty for
    // a customer other than the order's current one, 'Bank Account' for the current one). Only when the PO is found by its number and
    // one void of it at that time took surplus back on a live (not cancelled) order; otherwise the row keeps its own accounts.
    const JR_RE = /^cancel-payment on PO (\S+): /;
    const stripRej = (x) => String(x || '').trim().replace(/^(rej_\d{4}-\d{2}-\d{2}_)+/, '');
    const journalTakeBackTo = (e) => {
        if (!SELF_RE.test(String(e.fromAccount || '').trim()) || !(Number(e.amount) > 0)) return '';
        const to = String(e.toAccount || '').trim();
        if (to && to !== 'Bank Account') return '';
        const m = String(e.description || '').match(JR_RE);
        if (!m) return '';
        const te = Date.parse(e.date || '');
        const hits = [];
        orders.forEach(o => {
            if (!o || stripRej(o.internalOrderNumber) !== stripRej(m[1])) return;
            (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach(v => {
                if (v && Number(v.surplusBackLE) > 0.004 && Math.abs(Date.parse(v.voidedAt || '') - te) <= 1000 && !voidOnCancelled(o, v)) hits.push(o);
            });
        });
        return hits.length === 1 ? poLabel(hits[0]) : '';
    };
    ledger.forEach(e => {
        if (!e) return;
        // R36 round 2 (calc G4): a payment void that took money back from the customer general wallet (the surplus above the PO gross,
        // a blanket close overpayment) records that wallet change only as a display-only wallet row of Account Status; it is listed as an
        // automatic wallet move (no amount in Total in / out). The other display-only rows stay out (their money is listed elsewhere).
        if (e.accountStatusOnly) {
            if (e.id && asoLeftOut.has(String(e.id))) return; // left out by Account Status (round 3l)
            if (e.journalAction === 'cancel-payment' || (!e.journalAction && String(e.description || '').startsWith('cancel-payment on PO '))) {
                const oj = e.orderId ? byId.get(e.orderId) : null;
                const toJ = journalTakeBackTo(e); // R36 round 3n (7E)
                push({ id: `led_${e.id}`, date: e.date || '', type: 'WALLET_MOVE', direction: 'move', amount: Math.abs(r2(Number(e.amount) || 0)), fromAccount: e.fromAccount || '', toAccount: toJ || e.toAccount || '',
                    user: e.user || '', reference: e.id || '', description: e.description || 'Payment void: wallet money taken back', customerName: e.customerName || (oj ? oj.customerName : '') || '',
                    ...(oj ? oBase(oj) : {}), ledgerId: e.id });
            }
            return;
        }
        const cat = String(e.category || ''), typ = String(e.type || '').toUpperCase(), id = String(e.id || '');
        const amt = r2(Number(e.amount) || 0);
        const o = e.orderId ? byId.get(e.orderId) : null;
        const base = { id: `led_${id}`, ledgerId: id, date: e.date || '', amount: Math.abs(amt), fromAccount: e.fromAccount || '', toAccount: e.toAccount || '', user: e.user || '', reference: e.receiptNumber || id,
            description: e.description || cat || typ, reason: e.reason || '', customerName: e.customerName || (o ? o.customerName : '') || '', ...(o ? { orderId: o.id, orderNumber: o.internalOrderNumber || '', customerReference: (typeof o.customerReferenceNumber === 'string' || Number.isFinite(o.customerReferenceNumber)) && o.customerReferenceNumber ? String(o.customerReferenceNumber) : '', orderStatus: o.status || '' } : { orderNumber: e.poNumber || '' }), ledgerId: id };
        if (isDirectRecord(e, dpIdsOL)) { // R46 fix round: a direct payment (or its reversal) on a customer wallet: ONE row, no company account (round 3: only a real one)
            const w = e.reversalOf ? (e.fromAccount || '') : (e.account || ''), sp = e.reversalOf ? (e.toAccount || '') : (e.toAccount || '');
            push({ ...base, type: 'DIRECT_PAYMENT', direction: 'move', fromAccount: e.reversalOf ? sp : w, toAccount: e.reversalOf ? w : sp, reference: e.directPayment });
            return;
        }
        if (id.startsWith('sp_ledg_') || cat === 'Supplier Payment' || cat === 'Supplier Refund') return; // listed from supplierPayments
        if (typ === 'OPENING') { push({ ...base, type: 'OPENING', direction: 'opening', amount: amt, toAccount: e.account || e.toAccount || '' }); return; }
        if (isVoidRow(e)) {
            if (e.voidRecorded) return; // the void is listed from order.voidedPayments
            (o ? (r) => pushO(o, r) : push)({ ...base, type: 'PAYMENT_VOID', direction: typ === 'TRANSFER' ? 'move' : 'out', legacy: true });
            return;
        }
        if (cat === 'Customer Advance' || id.startsWith('adv_cust_')) { push({ ...base, type: 'CUSTOMER_ADVANCE', direction: 'in', toAccount: e.account || e.toAccount || '' }); return; }
        if (typ === 'REFUND') { push({ ...base, type: 'CUSTOMER_REFUND', direction: 'out' }); return; }
        if (typ === 'TRANSFER') {
            if (e.orderId && e.receiptNumber) {
                if ((orderReceipts.get(e.orderId) || new Set()).has(String(e.receiptNumber))) return; // part of that order payment
                push({ ...base, type: 'WALLET_TRANSFER', direction: 'move', legacy: true });
                return;
            }
            if (e.walletTransfer) { push({ ...base, type: 'WALLET_TRANSFER', direction: 'move' }); return; }
            push({ ...base, type: 'WALLET_MOVE', direction: 'move' });
            return;
        }
        if (typ === 'COST' && cat === 'Tax Settlement') { push({ ...base, type: 'TAX_SETTLEMENT', direction: 'out' }); return; }
        if (typ === 'ADDITION') {
            // R36 round 3f (V7-G2): the ADDITION of a payment an older void undid is that payment's 'in' row, also when a later live
            // payment repeats its receipt number (before, the receipt alone made it 'part of the live payment' and the 'in' was lost)
            if (lvg.voidAdds.has(e) && o) { pushO(o, { ...base, type: 'CUSTOMER_PAYMENT', direction: 'in', legacy: true }); return; }
            const isPay = (e.orderId && byId.has(e.orderId) && (!e.receiptNumber || (orderReceipts.get(e.orderId) || new Set()).has(String(e.receiptNumber)) || paymentLedgerIds.has(id)))
                || paymentLedgerIds.has(id) || (e.receiptNumber && allReceipts.has(String(e.receiptNumber)) && e.orderId);
            if (isPay) return; // the order payment row is the event
            if (e.orderId && byId.has(e.orderId)) { pushO(o, { ...base, type: 'CUSTOMER_PAYMENT', direction: 'in', legacy: true }); return; } // payment removed before voids were kept
            push({ ...base, type: 'MANUAL_ENTRY', direction: 'in' });
            return;
        }
        if (typ === 'COST') { push({ ...base, type: 'MANUAL_ENTRY', direction: 'out' }); return; }
        push({ ...base, type: 'MANUAL_ENTRY', direction: 'none' });
    });

    // R47 (CnP): rows carry ledgerId (additive) so CnP analytics finds the ledger row of an event (shared/cnp.js)
    sps.forEach(sp => {
        if (!sp || sp.isOpening || sp.directPayment) return; // a direct payment is listed once, from its customer side
        const amt = r2(Number(sp.amount) || 0);
        const allocs = Array.from(new Set((sp.allocations || []).map(a => a && (a.orderNumber || a.poNumber)).filter(Boolean))).join(', ');
        const common = { id: `sp_${sp.id}`, ...(sp.cnpLedgerId ? { ledgerId: String(sp.cnpLedgerId) } : {}), date: sp.date || '', amount: Math.abs(amt), supplierName: sp.supplierName || '', user: sp.user || '', reference: sp.id, orderNumber: sp.poNumber || allocs || '', description: sp.memo || '' };
        if (sp.isRefund || amt < 0) push({ ...common, type: 'SUPPLIER_REFUND', direction: 'in', fromAccount: `Supplier ${sp.supplierName || ''}`, toAccount: 'Cash / Bank', description: sp.memo || 'Supplier refund' });
        else push({ ...common, type: 'SUPPLIER_PAYMENT', direction: 'out', fromAccount: 'Cash / Bank', toAccount: `Supplier ${sp.supplierName || ''}${sp.poNumber ? ' / PO ' + sp.poNumber : ''}`, description: sp.memo || 'Supplier payment' });
    });
    // R36 round 3k (LIMITS-coder-16 6c): the rows of a customer with an older void / reopen record not linked to its own payment
    // (shared/reviewMark.js, the one needs-review rule) carry the mark: on such data a wallet move can be missing or extra
    const oMarks = olderRecordMarks(orders, ledger);
    if (oMarks.size) rows.forEach(r => { const mk = r.customerName ? oMarks.get(String(r.customerName).trim()) : null; if (mk) r.needsReview = mk; });
    labelMoneyAccounts(db, rows);
    return rows;
};

// R39 (user request 2026-12-03): every row whose money went through Cash / Bank names its cash box / bank: fields moneyAccount (id,
// 'UNASSIGNED' for records written without one), moneyAccountName, moneyAccountNameAr; a generic "Bank Account" / "Cash/Bank" /
// "Cash / Bank" in From or To is shown as that name ("<text> (Unassigned)" for older records). Only the listed texts change; the
// rows, amounts, directions and totals are as before. Wallet moves (no cash) get no account.
const OPS_CASH_TYPES = new Set(['CUSTOMER_PAYMENT', 'PAYMENT_VOID', 'CUSTOMER_ADVANCE', 'CUSTOMER_REFUND', 'SUPPLIER_PAYMENT', 'SUPPLIER_REFUND', 'MANUAL_ENTRY']);
const labelMoneyAccounts = (db, rows) => {
    const list = moneyAccountsOf(db);
    const links = paymentLinks(db.orders || []);
    const rec = new Map();
    (db.orders || []).forEach(o => {
        if (!o) return;
        (Array.isArray(o.payments) ? o.payments : []).forEach((p, i) => { if (p) rec.set(`pay_${o.id}_${i}`, p); });
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach((v, i) => { if (v) { rec.set(`vpay_${o.id}_${i}`, v); rec.set(`void_${o.id}_${i}`, v); } });
    });
    (db.ledger || []).forEach(e => { if (e && e.id) rec.set(`led_${e.id}`, { ledger: e }); });
    (db.supplierPayments || []).forEach(sp => { if (sp && sp.id) rec.set(`sp_${sp.id}`, sp); });
    rows.forEach(r => {
        if (!r || r.direction === 'move') return;
        const x = rec.get(String(r.id || ''));
        const generic = shownCashSides(list, r, UNASSIGNED_MONEY_ACCOUNT, false);
        const hasGeneric = generic.fromAccount !== r.fromAccount || generic.toAccount !== r.toAccount;
        if (!x && !hasGeneric) return;
        if (!OPS_CASH_TYPES.has(r.type) && !hasGeneric && !(x && x.ledger && x.ledger.accountKey === 'BANK')) return;
        const id = x ? (x.ledger ? ledgerRowMoneyAccount(list, x.ledger, links) : ledgerRowMoneyAccount(list, x, null)) : UNASSIGNED_MONEY_ACCOUNT;
        const sides = shownCashSides(list, r, id, false);
        r.fromAccount = sides.fromAccount; r.toAccount = sides.toAccount;
        r.moneyAccount = id; r.moneyAccountName = moneyAccountLabel(list, id, false); r.moneyAccountNameAr = moneyAccountLabel(list, id, true);
    });
};

// The local day of a row (a plain YYYY-MM-DD date stays as it is; tzMin = the browser's getTimezoneOffset()), '' when not a date.
export const opsDay = (d, tzMin = null) => {
    const s = String(d || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const t = Date.parse(s);
    if (!Number.isFinite(t)) return '';
    const off = tzMin === null || tzMin === undefined ? new Date(t).getTimezoneOffset() : Number(tzMin) || 0;
    return new Date(t - off * 60000).toISOString().slice(0, 10);
};
export const filterOperations = (rows, { from = '', to = '', types = null, tzMin = null } = {}) => rows.filter(r => {
    if (types && types.length && !types.includes(r.type)) return false;
    if (from || to) {
        const d = opsDay(r.date, tzMin);
        if (!d) return false;
        if (from && d < from) return false;
        if (to && d > to) return false;
    }
    return true;
});
