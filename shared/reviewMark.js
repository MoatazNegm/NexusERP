// R36 round 3k (LIMITS-coder-16 6c, CALC13 G1 G2 G4 G5 G6, VALIDATION-12 G1 G2 G3 G4 G5): ONE "needs review" rule for figures that
// rest on records written by an OLDER version (released c6fcea8 or earlier) that carry no link to their own payment.
//
// THE RULE: a customer gets the mark when at least one of its orders has
//   (1) a void record (order.voidedPayments) with neither payId (written from v1.0001254 on) nor cancelCreditBackLE (written from
//       v1.0001253 on): a void record of an older version; or
//   (2) more 'Payment of <amount> ... VOIDED' order log lines than void records, or a ledger reversal row 'Payment VOIDED ...' that no
//       void record covers (isLegacyVoidReversal): a void of a version that wrote no void record at all; or
//   (3) more 'Rollback to Logged' order log lines than reopen records (order.reopenHistory, written from v1.0001253 on): a reopen of an
//       older version (it moved the order date and kept no earlier date).
// Then EVERY Account Status account of that customer (general wallet, project wallets, every PO account) and its customer statement
// carry the mark (screen, print, Excel; English and Arabic), naming the order(s) and receipt(s) where known. Nothing else is marked.
// Round 3l: "that customer" is every customer the order names: its current customer AND every customer named on a ledger row of the
// order (an order moved to another customer by an accepted edit after the older void); a receipt is "known" when a void record or
// reversal row holds it, or when the shared matching rule ties a void without a void record to its payment's ADDITION for certain.
// The mark changes no figure. Data written only by v1.0001253 / v1.0001254 / this version is never marked (their voids and reopens
// carry the link), so a mark always means: an older record is involved and the figure is shown as read, not proven.
import { isLegacyVoidReversal, legacyVoidGroups } from './cashBank.js';

const VOID_LINE = /^Payment of [\d.,]+ .*VOIDED/;
const REOPEN_LINE = /^Rollback to Logged/;
const has = (v) => v !== undefined && v !== null;

// per order: { reasons: Set('void-record' | 'void-no-record' | 'reopen'), receipts: [] } or null
export const olderRecordsOfOrder = (o, ledgerByOrder, lvg = null) => {
    if (!o || !o.id) return null;
    const reasons = new Set(), receipts = [];
    const vps = (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).filter(Boolean);
    vps.forEach(v => { if (!v.payId && !has(v.cancelCreditBackLE)) { reasons.add('void-record'); if (v.receiptNumber) receipts.push(String(v.receiptNumber)); } });
    // R36 round 3m (LIMITS-coder-19 6A): a void (any version from round 3m on) of a payment whose own ledger rows named no single paying
    // customer while the order's rows name another customer than the current one: the wallet part went to the current customer
    // unproven (payerUnsure). Never set when the payment carries its payment id (every payment of v1.0001254 and later).
    vps.forEach(v => { if (v.payerUnsure === true) { reasons.add('void-payer'); if (v.receiptNumber) receipts.push(String(v.receiptNumber)); } });
    const logs = (Array.isArray(o.logs) ? o.logs : []).filter(Boolean).map(l => String(l.message || ''));
    const voidLines = logs.filter(m => VOID_LINE.test(m)).length;
    const legacyRows = (ledgerByOrder.get(o.id) || []).filter(isLegacyVoidReversal);
    if (voidLines > vps.length || legacyRows.length) {
        reasons.add('void-no-record');
        legacyRows.forEach(e => { if (e.receiptNumber) receipts.push(String(e.receiptNumber)); });
        // R36 round 3l (VALIDATION-13 G2, LIMITS-coder-17 6C): a void of a version that wrote no void record (3681b6d) has no receipt
        // on its reversal row; the receipt of the voided payment is named only when the shared matching rule ties the void to its
        // payment's ledger ADDITION for certain (legacyVoidGroups receiptCertain: one exact candidate receipt). Otherwise '-'.
        ((lvg && lvg.byOrder.get(o.id)) || []).forEach(g => { if (g && g.receiptCertain && g.receiptNumber) receipts.push(String(g.receiptNumber)); });
    }
    const reopenLines = logs.filter(m => REOPEN_LINE.test(m)).length;
    const rh = (Array.isArray(o.reopenHistory) ? o.reopenHistory : []).filter(Boolean).length;
    if (reopenLines > rh) reasons.add('reopen');
    return reasons.size ? { reasons, receipts: Array.from(new Set(receipts)) } : null;
};

// customerName -> { order, receipt, en, ar } (the mark object Account Status and the statement show)
// R36 round 3l (CALC14 B, LIMITS-coder-17 6B): the mark goes to EVERY customer such an order's money rows name, not only the order's
// current customer: an accepted order edit can move the order to another customer after the older void, while the void's wallet rows
// (and so the wrong figures) stay with the first customer. The customers named are the order's current customer and the customerName
// of every ledger row of the order (orderId). The figures are not rebuilt.
export const olderRecordMarks = (orders = [], ledger = []) => {
    const ledgerByOrder = new Map();
    (Array.isArray(ledger) ? ledger : []).forEach(e => { if (e && e.orderId) { if (!ledgerByOrder.has(e.orderId)) ledgerByOrder.set(e.orderId, []); ledgerByOrder.get(e.orderId).push(e); } });
    let lvg = null;
    const byCust = new Map();
    (orders || []).forEach(o => {
        if (!o || !o.id) return;
        if (!lvg && (ledgerByOrder.get(o.id) || []).some(isLegacyVoidReversal)) lvg = legacyVoidGroups(orders, ledger);
        const r = olderRecordsOfOrder(o, ledgerByOrder, lvg);
        if (!r) return;
        const cur = String(o.customerName || '').trim();
        const names = new Set([cur]);
        (ledgerByOrder.get(o.id) || []).forEach(e => { const n = String(e.customerName || '').trim(); if (n) names.add(n); });
        names.forEach(cn => {
            if (!byCust.has(cn)) byCust.set(cn, { orders: [], moved: [], receipts: [], reasons: new Set() });
            const c = byCust.get(cn);
            c.orders.push(o.internalOrderNumber || o.id);
            if (cn !== cur) c.moved.push({ order: o.internalOrderNumber || o.id, now: cur });
            c.receipts.push(...r.receipts);
            r.reasons.forEach(x => c.reasons.add(x));
        });
    });
    const out = new Map();
    byCust.forEach((c, cn) => {
        const order = Array.from(new Set(c.orders)).join(', ');
        const receipt = Array.from(new Set(c.receipts)).join(', ') || '-';
        const what = [c.reasons.has('void-record') || c.reasons.has('void-no-record') || c.reasons.has('void-payer') ? 'void' : '', c.reasons.has('reopen') ? 'reopen' : ''].filter(Boolean);
        const whatAr = [what.includes('void') ? 'إلغاء دفعة' : '', what.includes('reopen') ? 'إعادة فتح أمر' : ''].filter(Boolean);
        // R36 round 3m (6A): the payer of a voided pay-from-wallet could not be named from its payment rows
        const payerEn = c.reasons.has('void-payer') ? '; the wallet part of a voided payment went back to the customer of the order at the void because the payment rows name no single paying customer' : '';
        const payerAr = c.reasons.has('void-payer') ? '؛ جزء المحفظة من دفعة ملغاة أُعيد إلى عميل الأمر وقت الإلغاء لأن قيود الدفعة لا تحدد عميلاً دافعاً واحداً' : '';
        const mv = Array.from(new Map(c.moved.map(m => [m.order, m])).values());
        const movedEn = mv.length ? '; ' + mv.map(m => `PO ${m.order} now belongs to customer ${m.now || '-'}`).join(', ') : '';
        const movedAr = mv.length ? '؛ ' + mv.map(m => `الأمر ${m.order} أصبح الآن للعميل ${m.now || '-'}`).join('، ') : '';
        const onlyPayer = c.reasons.size === 1 && c.reasons.has('void-payer');
        out.set(cn, {
            order, receipt, rule: 'older-record', ...(mv.length ? { movedOrders: mv.map(m => m.order) } : {}),
            en: onlyPayer
                ? `needs review: customer ${cn} has a void on PO ${order}${receipt !== '-' ? ' (receipt ' + receipt + ')' : ''} of a payment recorded by an older version${payerEn}${movedEn}; the figures of this customer are shown as read and are not proven`
                : `needs review: customer ${cn} has a ${what.join(' and ')} recorded by an older version on PO ${order}${receipt !== '-' ? ' (receipt ' + receipt + ')' : ''} that is not linked to its own payment${payerEn}${movedEn}; the figures of this customer are shown as read and are not proven`,
            ar: onlyPayer
                ? `يحتاج إلى مراجعة: لدى العميل ${cn} إلغاء دفعة على الأمر ${order}${receipt !== '-' ? ' (إيصال ' + receipt + ')' : ''} لدفعة مسجلة بإصدار أقدم${payerAr}${movedAr}؛ أرقام هذا العميل معروضة كما قُرئت وغير مؤكدة`
                : `يحتاج إلى مراجعة: لدى العميل ${cn} ${whatAr.join(' و')} مسجل بإصدار أقدم على الأمر ${order}${receipt !== '-' ? ' (إيصال ' + receipt + ')' : ''} غير مربوط بدفعته${payerAr}${movedAr}؛ أرقام هذا العميل معروضة كما قُرئت وغير مؤكدة`
        });
    });
    return out;
};
