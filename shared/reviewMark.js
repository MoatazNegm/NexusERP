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
// The mark changes no figure. Data written only by v1.0001253 / v1.0001254 / this version is never marked (their voids and reopens
// carry the link), so a mark always means: an older record is involved and the figure is shown as read, not proven.
import { isLegacyVoidReversal } from './cashBank.js';

const VOID_LINE = /^Payment of [\d.,]+ .*VOIDED/;
const REOPEN_LINE = /^Rollback to Logged/;
const has = (v) => v !== undefined && v !== null;

// per order: { reasons: Set('void-record' | 'void-no-record' | 'reopen'), receipts: [] } or null
export const olderRecordsOfOrder = (o, ledgerByOrder) => {
    if (!o || !o.id) return null;
    const reasons = new Set(), receipts = [];
    const vps = (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).filter(Boolean);
    vps.forEach(v => { if (!v.payId && !has(v.cancelCreditBackLE)) { reasons.add('void-record'); if (v.receiptNumber) receipts.push(String(v.receiptNumber)); } });
    const logs = (Array.isArray(o.logs) ? o.logs : []).filter(Boolean).map(l => String(l.message || ''));
    const voidLines = logs.filter(m => VOID_LINE.test(m)).length;
    const legacyRows = (ledgerByOrder.get(o.id) || []).filter(isLegacyVoidReversal);
    if (voidLines > vps.length || legacyRows.length) {
        reasons.add('void-no-record');
        legacyRows.forEach(e => { if (e.receiptNumber) receipts.push(String(e.receiptNumber)); });
    }
    const reopenLines = logs.filter(m => REOPEN_LINE.test(m)).length;
    const rh = (Array.isArray(o.reopenHistory) ? o.reopenHistory : []).filter(Boolean).length;
    if (reopenLines > rh) reasons.add('reopen');
    return reasons.size ? { reasons, receipts: Array.from(new Set(receipts)) } : null;
};

// customerName -> { order, receipt, en, ar } (the mark object Account Status and the statement show)
export const olderRecordMarks = (orders = [], ledger = []) => {
    const ledgerByOrder = new Map();
    (Array.isArray(ledger) ? ledger : []).forEach(e => { if (e && e.orderId) { if (!ledgerByOrder.has(e.orderId)) ledgerByOrder.set(e.orderId, []); ledgerByOrder.get(e.orderId).push(e); } });
    const byCust = new Map();
    (orders || []).forEach(o => {
        const r = olderRecordsOfOrder(o, ledgerByOrder);
        if (!r) return;
        const cn = String(o.customerName || '').trim();
        if (!byCust.has(cn)) byCust.set(cn, { orders: [], receipts: [], reasons: new Set() });
        const c = byCust.get(cn);
        c.orders.push(o.internalOrderNumber || o.id);
        c.receipts.push(...r.receipts);
        r.reasons.forEach(x => c.reasons.add(x));
    });
    const out = new Map();
    byCust.forEach((c, cn) => {
        const order = Array.from(new Set(c.orders)).join(', ');
        const receipt = Array.from(new Set(c.receipts)).join(', ') || '-';
        const what = [c.reasons.has('void-record') || c.reasons.has('void-no-record') ? 'void' : '', c.reasons.has('reopen') ? 'reopen' : ''].filter(Boolean);
        const whatAr = [what.includes('void') ? 'إلغاء دفعة' : '', what.includes('reopen') ? 'إعادة فتح أمر' : ''].filter(Boolean);
        out.set(cn, {
            order, receipt, rule: 'older-record',
            en: `needs review: customer ${cn} has a ${what.join(' and ')} recorded by an older version on PO ${order}${receipt !== '-' ? ' (receipt ' + receipt + ')' : ''} that is not linked to its own payment; the figures of this customer are shown as read and are not proven`,
            ar: `يحتاج إلى مراجعة: لدى العميل ${cn} ${whatAr.join(' و')} مسجل بإصدار أقدم على الأمر ${order}${receipt !== '-' ? ' (إيصال ' + receipt + ')' : ''} غير مربوط بدفعته؛ أرقام هذا العميل معروضة كما قُرئت وغير مؤكدة`
        });
    });
    return out;
};
