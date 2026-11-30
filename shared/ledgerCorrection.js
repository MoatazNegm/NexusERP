// R36 batch B2 (finance batch 2a, correcting entries; QUEUE-PLAN-R38 rows 4-8, GAP items E1 / E3). ONE rule for the server
// (POST /api/v1/ledger/:id/reverse and /correct) and the Finance > Ledger screen (Source column, Reverse / Correct buttons):
// which ledger rows are hand-made ("manual") entries that a reversal may undo. The rule reads the SHAPE of the row (type, links,
// category, accounts, id), never the screen's old "Manual" source label, which every ledger row used to get.
//
// A row is a reversible manual entry when ALL hold:
//  - type COST or ADDITION;
//  - it is no reversal itself (reversalOf) and was not reversed yet (reversedBy);
//  - it is no display-only wallet row (accountStatusOnly) and no void row (voidOfPayment or the 'Payment VOIDED' words);
//  - its id is not one the app's own money actions give (led_, sp_ledg_, adv_cust_, ob_, sp_open_, sp_, nt_);
//  - it names no customer, order, receipt, supplier or payment (orderId, poNumber, receiptNumber, customerName, customerId,
//    supplierId, supplierPaymentId, payId, isOpening, accountKey);
//  - its category is not one the app's money actions write (customer payment / advance / refund / reversal, account transfer,
//    withholding, supplier payment / refund, tax settlement / payment, opening balance);
//  - neither account is a customer, supplier, tax or payable account (labels "Customer ...", "Supplier ...", "Accounts Payable",
//    "Customer Deposit", any label holding "tax" or the Arabic word for tax in either form, ضريب- or ضرائب).
// Customer payments are corrected with Void payment on the order, supplier payments with the supplier payment correction, tax
// rows on the tax screen; the refusal says which.

export const LEDGER_APP_ID_PREFIXES = ['led_', 'sp_ledg_', 'adv_cust_', 'ob_', 'sp_open_', 'sp_', 'nt_'];
const LINK_FIELDS = ['orderId', 'poNumber', 'receiptNumber', 'customerName', 'customerId', 'supplierId', 'supplierPaymentId', 'payId', 'isOpening', 'accountKey'];
const APP_CATEGORIES = ['customer payment', 'customer advance', 'customer refunds', 'customer refund', 'customer payment reversal', 'account transfer',
    'withholding tax', 'supplier payment', 'supplier refund', 'tax settlement', 'tax payment', 'opening balance'];
const has = (v) => v !== undefined && v !== null && v !== '' && v !== false;
const accountKind = (label) => {
    const l = String(label || '').trim();
    if (!l) return null;
    const low = l.toLowerCase();
    if (low.startsWith('customer ')) return 'customer';
    if (low.startsWith('supplier ') || low === 'accounts payable') return 'supplier';
    // B2b (validation B2-1, G1): the Arabic tax word has a singular stem (ضريب-) and a broken plural (ضرائب) that does not contain it;
    // the app's own tax-authority label 'مصلحة الضرائب' and the VAT formula (tax paid = COST whose to-account holds 'tax' or 'ضرائب')
    // use the plural, so both forms are tax accounts here.
    if (low.includes('tax') || l.includes('ضريب') || l.includes('ضرائب')) return 'tax';
    return null;
};
const typeOf = (e) => String((e && e.type) || '').toUpperCase();

// What kind of money a ledger row is, for the Source column: 'Manual' only for a reversible-shaped hand-made entry (and its
// reversal / correction rows), 'Customer', 'Supplier', 'Tax' or 'System' (other rows the app writes itself).
export const ledgerRowSource = (e) => {
    if (!e) return 'System';
    if (has(e.reversalOf) || has(e.correctionOf)) return 'Manual';
    const id = String(e.id || '');
    const cat = String(e.category || '').trim().toLowerCase();
    if (id.startsWith('sp_ledg_') || id.startsWith('sp_open_') || cat === 'supplier payment' || cat === 'supplier refund' || has(e.supplierId) || has(e.supplierPaymentId)) return 'Supplier';
    if (id.startsWith('adv_cust_') || has(e.customerName) || has(e.customerId) || has(e.orderId) || has(e.poNumber) || has(e.receiptNumber) || has(e.payId) || cat.startsWith('customer ') || cat === 'account transfer' || has(e.accountStatusOnly) || has(e.voidOfPayment)) return 'Customer';
    if (cat === 'withholding tax' || cat === 'tax settlement' || cat === 'tax payment') return 'Tax';
    if (LEDGER_APP_ID_PREFIXES.some(p => id.startsWith(p)) || typeOf(e) === 'OPENING' || cat === 'opening balance') return 'System';
    const kf = accountKind(e.fromAccount), kt = accountKind(e.toAccount);
    if (kf === 'customer' || kt === 'customer') return 'Customer';
    if (kf === 'supplier' || kt === 'supplier') return 'Supplier';
    if (kf === 'tax' || kt === 'tax') return 'Tax';
    return 'Manual';
};

export const ledgerCustomerMoneyRefusal = (id) => `Refused: ledger row ${id} is customer money (an order payment, advance, refund or wallet move); correct it with Void payment on the order or the customer's own money actions, not with a ledger reversal.`;
// null = the row may be reversed; otherwise the English refusal (the screen shows correctionTextAr in Arabic).
export const ledgerReverseRefusal = (e) => {
    if (!e) return 'Refused: ledger row not found.';
    const id = String(e.id || '');
    if (has(e.reversalOf)) return `Refused: ledger row ${id} is itself the reversal of row ${e.reversalOf}; it cannot be reversed - enter a new entry instead.`;
    if (has(e.reversedBy)) return `Refused: ledger row ${id} was already reversed (by row ${e.reversedBy}).`;
    const t = typeOf(e);
    if (t !== 'COST' && t !== 'ADDITION') return `Refused: only a manual COST or ADDITION ledger entry can be reversed; row ${id} is ${t || 'of no type'}.`;
    if (has(e.accountStatusOnly)) return `Refused: ledger row ${id} is a display-only wallet row of an order action; it is changed only by that action.`;
    const src = ledgerRowSource(e);
    if (has(e.voidOfPayment) || String(e.description || '').trim().startsWith('Payment VOIDED') || src === 'Customer') return ledgerCustomerMoneyRefusal(id);
    if (src === 'Supplier') return `Refused: ledger row ${id} is supplier money; correct a supplier payment with Correct payment on the supplier statement (a linked supplier refund), not with a ledger reversal.`;
    if (src === 'Tax') return `Refused: ledger row ${id} is a tax entry; it is not reversed from the ledger.`;
    if (src !== 'Manual') return `Refused: ledger row ${id} was written by the app's own money action, not by hand; it cannot be reversed from the ledger.`;
    return null;
};

// The new entry of a Correct (reversal plus a new entry) must itself be a plain manual entry.
export const ledgerCorrectionEntryRefusal = (n) => {
    const b = n || {};
    const t = typeOf(b);
    if (t !== 'COST' && t !== 'ADDITION') return 'Refused: the corrected entry must be a COST or an ADDITION.';
    const okNum = typeof b.amount === 'number' || (typeof b.amount === 'string' && b.amount.trim() !== '');
    const amt = okNum ? Number(b.amount) : NaN;
    if (!Number.isFinite(amt) || !(amt > 0)) return 'Refused: the amount of the corrected entry must be a number above 0.';
    if (!String(b.description || '').trim()) return 'Refused: the corrected entry needs a description.';
    if (!String(b.fromAccount || '').trim() || !String(b.toAccount || '').trim()) return 'Refused: the corrected entry needs a from account and a to account.';
    if (LINK_FIELDS.some(f => has(b[f]))) return 'Refused: the corrected entry cannot name a customer, order, receipt or supplier; it is a manual entry.';
    if (APP_CATEGORIES.includes(String(b.category || '').trim().toLowerCase())) return 'Refused: the corrected entry cannot use a category that only the app\'s money actions write.';
    const kf = accountKind(b.fromAccount), kt = accountKind(b.toAccount);
    if (kf || kt) return `Refused: the corrected entry cannot use a ${kf || kt} account; it is a manual entry.`;
    return null;
};
export const reversalTypeOf = (t) => (String(t || '').toUpperCase() === 'COST' ? 'ADDITION' : 'COST');

// E3: a supplier payment correction (a supplier refund linked to one payment, POST /api/v1/supplierRefunds with correctionOf).
export const supplierCorrectionRefusal = (pay, supplierId, amount, reason) => {
    if (!String(reason || '').trim()) return 'Refused: a reason is required to correct a supplier payment.';
    if (!pay) return 'Refused: the supplier payment to correct was not found.';
    if (pay.supplierId !== supplierId) return `Refused: supplier payment ${pay.id} belongs to another supplier.`;
    if (pay.isRefund || Number(pay.amount) < 0) return `Refused: ${pay.id} is a supplier refund or correction itself; correct the original payment.`;
    const una = Math.round((Number(pay.unallocatedAdvance) || 0) * 100) / 100;
    if (!(Number(amount) > 0)) return 'Refused: the correction amount must be a number above 0.';
    if (Number(amount) > una + 0.004) return `Refused: only ${una.toFixed(2)} L.E. of supplier payment ${pay.id} is unallocated; release its allocations first, then correct at most what is unallocated (asked ${Number(amount).toFixed(2)} L.E.).`;
    return null;
};

// Arabic text of the refusals above and of the other B2 refusals (negative payment, invoice void), for an Arabic screen.
const AR = [
    [/^Refused: ledger row (\S+) is itself the reversal of row (\S+);/, (m) => `مرفوض: القيد ${m[1]} هو نفسه عكس للقيد ${m[2]}؛ لا يمكن عكسه - أدخل قيداً جديداً بدلاً من ذلك.`],
    [/^Refused: ledger row (\S+) was already reversed \(by row (\S+)\)\./, (m) => `مرفوض: القيد ${m[1]} تم عكسه من قبل (بالقيد ${m[2]}).`],
    [/^Refused: only a manual COST or ADDITION ledger entry can be reversed; row (\S+) is (.*)\.$/, (m) => `مرفوض: يمكن عكس قيد يدوي من نوع تكلفة أو إضافة فقط؛ القيد ${m[1]} من نوع ${m[2]}.`],
    [/^Refused: ledger row (\S+) is a display-only wallet row/, (m) => `مرفوض: القيد ${m[1]} سطر عرض فقط لحركة محفظة؛ يتغير فقط بالإجراء الذي كتبه.`],
    [/^Refused: ledger row (\S+) is customer money/, (m) => `مرفوض: القيد ${m[1]} أموال عميل (دفعة أمر أو دفعة مقدمة أو رد أو حركة محفظة)؛ صححه بإلغاء الدفعة على الأمر أو بإجراءات أموال العميل، وليس بعكس القيد.`],
    [/^Refused: ledger row (\S+) is supplier money/, (m) => `مرفوض: القيد ${m[1]} أموال مورد؛ صحح دفعة المورد بزر تصحيح الدفعة في كشف حساب المورد (مرتجع مرتبط بالدفعة)، وليس بعكس القيد.`],
    [/^Refused: ledger row (\S+) is a tax entry/, (m) => `مرفوض: القيد ${m[1]} قيد ضريبي؛ لا يُعكس من دفتر الأستاذ.`],
    [/^Refused: ledger row (\S+) was written by the app's own money action/, (m) => `مرفوض: القيد ${m[1]} كتبه النظام بإجراء مالي خاص به وليس يدوياً؛ لا يمكن عكسه من دفتر الأستاذ.`],
    [/^Refused: ledger row not found\./, () => 'مرفوض: القيد غير موجود.'],
    [/^Refused: a reason is required to reverse or correct a ledger entry\./, () => 'مرفوض: سبب العكس أو التصحيح إلزامي.'],
    [/^Refused: ledger entries are reversed or corrected by finance \/ management \/ admin/, () => 'مرفوض: عكس القيود وتصحيحها للمالية أو الإدارة أو مدير النظام فقط.'],
    [/^Refused: the corrected entry must be a COST or an ADDITION\./, () => 'مرفوض: القيد المصحح يجب أن يكون تكلفة أو إضافة.'],
    [/^Refused: the amount of the corrected entry must be a number above 0\./, () => 'مرفوض: مبلغ القيد المصحح يجب أن يكون رقماً أكبر من صفر.'],
    [/^Refused: the corrected entry needs a description\./, () => 'مرفوض: القيد المصحح يحتاج إلى بيان.'],
    [/^Refused: the corrected entry needs a from account and a to account\./, () => 'مرفوض: القيد المصحح يحتاج إلى حساب "من" وحساب "إلى".'],
    [/^Refused: the corrected entry cannot name a customer/, () => 'مرفوض: القيد المصحح لا يمكن أن يذكر عميلاً أو أمراً أو إيصالاً أو مورداً؛ هو قيد يدوي.'],
    [/^Refused: the corrected entry cannot use a category/, () => 'مرفوض: القيد المصحح لا يمكن أن يستخدم تصنيفاً تكتبه الإجراءات المالية للنظام فقط.'],
    [/^Refused: the corrected entry cannot use a (\S+) account/, () => 'مرفوض: القيد المصحح لا يمكن أن يستخدم حساب عميل أو مورد أو ضرائب؛ هو قيد يدوي.'],
    [/^Refused: a reason is required to correct a supplier payment\./, () => 'مرفوض: سبب تصحيح دفعة المورد إلزامي.'],
    [/^Refused: the supplier payment to correct was not found\./, () => 'مرفوض: دفعة المورد المطلوب تصحيحها غير موجودة.'],
    [/^Refused: supplier payment (\S+) belongs to another supplier\./, (m) => `مرفوض: دفعة المورد ${m[1]} تخص مورداً آخر.`],
    [/^Refused: (\S+) is a supplier refund or correction itself/, (m) => `مرفوض: ${m[1]} مرتجع أو تصحيح بالفعل؛ صحح الدفعة الأصلية.`],
    [/^Refused: the correction amount must be a number above 0\./, () => 'مرفوض: مبلغ التصحيح يجب أن يكون رقماً أكبر من صفر.'],
    [/^Refused: only ([\d.,]+) L\.E\. of supplier payment (\S+) is unallocated;.*\(asked ([\d.,]+) L\.E\.\)\.$/, (m) => `مرفوض: غير المخصص من دفعة المورد ${m[2]} هو ${m[1]} ج.م فقط؛ ألغِ تخصيصاتها أولاً ثم صحح بحد أقصى غير المخصص (المطلوب ${m[3]} ج.م).`],
    [/^Refused: supplier payments are corrected by finance \/ management \/ admin/, () => 'مرفوض: تصحيح دفعات الموردين للمالية أو الإدارة أو مدير النظام فقط.'],
    [/^Refused: the payment amount must be a number above 0/, () => 'مرفوض: مبلغ الدفعة يجب أن يكون رقماً أكبر من صفر؛ لتصحيح دفعة استخدم إلغاء الدفعة ثم سجل الدفعة الصحيحة.'],
    [/^Refused: a reason is required to void the invoice\./, () => 'مرفوض: سبب إلغاء الفاتورة إلزامي.'],
    [/^Refused: invoices are voided by finance \/ management \/ admin/, () => 'مرفوض: إلغاء الفواتير للمالية أو الإدارة أو مدير النظام فقط.'],
    [/^Refused: order (\S+) has no issued invoice to void\./, (m) => `مرفوض: الأمر ${m[1]} ليس له فاتورة صادرة لإلغائها.`],
    [/^Refused: the invoice of order (\S+) can be voided only while the order is INVOICED; it is now (\S+)\./, (m) => `مرفوض: يمكن إلغاء فاتورة الأمر ${m[1]} فقط وهو في مرحلة "تم إصدار الفاتورة"؛ حالته الآن ${m[2]}.`],
    [/^Refused: the invoice of order (\S+) has a Gov\. e-invoice attached/, (m) => `مرفوض: فاتورة الأمر ${m[1]} مرفق بها فاتورة إلكترونية حكومية؛ لا يمكن إلغاؤها من هنا.`],
];
export const correctionTextAr = (msg) => {
    const s = String(msg || '');
    for (const [re, f] of AR) { const m = s.match(re); if (m) return f(m); }
    return null;
};
export const correctionText = (msg, language) => (language === 'ar' ? (correctionTextAr(msg) || msg) : msg);

// Screen check item: Account Status / Cash-Bank movement descriptions are written by the app in English. On an Arabic screen the
// known phrases are shown in Arabic (names, numbers, receipts and typed notes stay as written). A phrase not in this list stays English.
const PHRASES = [
    [/^Customer Advance Deposit: /, 'إيداع دفعة مقدمة من العميل: '],
    [/^Customer payment /, 'دفعة من العميل '],
    [/^Customer Payment: /, 'دفعة من العميل: '],
    [/: (\d+(?:\.\d+)?)% withholding to the tax-authority account \(waiting for the certificate\)/, (m) => `: خصم ${m[1]}% تحت حساب الضريبة إلى حساب مصلحة الضرائب (في انتظار الشهادة)`],
    [/: payment above the PO gross credited to the customer general wallet/, ': المدفوع فوق إجمالي أمر الشراء أضيف إلى المحفظة العامة للعميل'],
    [/: payment above the amount due credited to the customer general wallet/, ': المدفوع فوق المبلغ المستحق أضيف إلى المحفظة العامة للعميل'],
    [/^Payment voided /, 'إلغاء دفعة '],
    [/^Supplier payment /, 'دفعة للمورد '],
    [/^Supplier refund received$/, 'مرتجع مستلم من المورد'],
    [/^Supplier refund /, 'مرتجع من المورد '],
    [/ - Supplier refund received$/, ' - مرتجع مستلم من المورد'],
    [/^Supplier correction /, 'تصحيح دفعة المورد '],
    [/^Wallet applied to PO /, 'تطبيق المحفظة على أمر الشراء '],
    [/^(record-payment|cancel-payment) on PO ([^:]+): ([\d.,]+) L\.E\. taken from (.+?) \(wallet movement of this action, display only - no balance change\)/,
        (m) => `${m[1] === 'record-payment' ? 'تسجيل دفعة' : 'إلغاء دفعة'} على أمر الشراء ${m[2]}: ${m[3]} ج.م مأخوذة من ${m[4]} (حركة محفظة لهذا الإجراء، للعرض فقط - لا تغيير في الرصيد)`],
    [/^(record-payment|cancel-payment) on PO ([^:]+): ([\d.,]+) L\.E\. (?:added|returned) to (.+?) \(wallet movement of this action, display only - no balance change\)/,
        (m) => `${m[1] === 'record-payment' ? 'تسجيل دفعة' : 'إلغاء دفعة'} على أمر الشراء ${m[2]}: ${m[3]} ج.م أضيفت إلى ${m[4]} (حركة محفظة لهذا الإجراء، للعرض فقط - لا تغيير في الرصيد)`],
    [/^Cancelled PO /, 'أمر شراء ملغى '],
    [/^Reopened PO /, 'أمر شراء أعيد فتحه '],
    [/^Blanket close /, 'إغلاق عقد إطاري '],
    [/^Reversal of: /, 'عكس قيد: '],
    [/^Correction of: /, 'تصحيح قيد: '],
    [/^PO (\S+): /, (m) => `أمر الشراء ${m[1]}: `],
    [/ - PO /g, ' - أمر الشراء '],
    [/ L\.E\./g, ' ج.م'],
];
export const movementTextAr = (desc) => {
    let s = String(desc || '');
    for (const [re, rep] of PHRASES) s = typeof rep === 'function' ? s.replace(re, (...a) => rep(a)) : s.replace(re, rep);
    return s;
};
export const movementText = (desc, language) => (language === 'ar' ? movementTextAr(desc) : String(desc || ''));
