// t210 g1 (money): called by cancel-component-po, cancel-po-batch and amend-po-extension before anything is written.

const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
const isObj = (v) => !!v && typeof v === 'object';

// Same supplier: by supplierId when the reference has one, else by name (trimmed, any letter case, empty equals nothing).
const sameSupplier = (ref, other) => {
    const refId = text(ref.supplierId);
    if (refId) return text(other.supplierId) === refId;
    const name = text(ref.supplierName).toLowerCase();
    return name !== '' && text(other.supplierName).toLowerCase() === name;
};

const label = (part) => text(part.description) || text(part.id);

// Money that names a part id but no PO, when several parts of one order carry that id: which PO it paid cannot be told.
// Returns { error, errorAr } when an action must be refused, or null when it may go on.
export const unnamedMoneyRefusal = (order, targets, action, facts) => {
    if (!isObj(order) || !isObj(facts) || !Array.isArray(targets)) return null;
    const poParts = (facts.poParts(order) || []).filter(isObj);
    const payments = (Array.isArray(facts.payments) ? facts.payments : []).filter(isObj);
    const orderId = text(order.id);

    for (const target of targets) {
        if (!isObj(target) || !poParts.includes(target)) continue;
        if (num(facts.paidOn(target)) > 0.01 || num(facts.deliveredOn(target)) !== 0) continue;
        const id = text(target.id);
        if (!id) continue;
        const po = text(target.poNumber);
        // another part with the same id and supplier on another PO (a blank number is a number of its own)
        const others = poParts.filter((p) => p !== target && text(p.id) === id && sameSupplier(target, p) && (!po || !text(p.poNumber) || text(p.poNumber) !== po));
        if (!others.length) continue;
        // money of that supplier for this id that names no PO and names this order or none
        let money = 0;
        for (const payment of payments) {
            if (!sameSupplier(target, payment)) continue;
            for (const alloc of Array.isArray(payment.allocations) ? payment.allocations : []) {
                if (!isObj(alloc) || text(alloc.componentId) !== id || text(alloc.poNumber)) continue;
                const allocOrder = text(alloc.orderId);
                if (allocOrder && allocOrder !== orderId) continue;
                money += num(alloc.amount);
            }
        }
        if (!(money > 0.01)) continue;

        const amount = money.toFixed(2);
        const orderRef = text(order.internalOrderNumber) || orderId;
        const doubt = [target, ...others];
        const en = doubt.map((p) => `${label(p)} (${text(p.poNumber) ? 'PO ' + text(p.poNumber) : 'no PO number'})`).join(', ');
        const ar = doubt.map((p) => `${label(p)} (${text(p.poNumber) ? 'أمر الشراء ' + text(p.poNumber) : 'بلا رقم أمر شراء'})`).join('، ');
        const error = `${action}: order ${orderRef} has ${amount} paid for part ${id} that names no PO. This money may be for ${label(target)} (${text(po) ? 'PO ' + po : 'no PO number'}), so its PO is not cancelled. Parts in doubt: ${en}. Nothing was changed. ` + (po ?
            `If the money was paid for another part, use revert-po ("Revert PO to award") on ${label(target)}; the money stays where it is. ` +
            `If it was paid for ${label(target)}, use revert-po on the part that holds the money; the money goes to the supplier general wallet and can then be allocated to the PO of ${label(target)}.`
            // revert-po refuses a part without a PO number (shared/noPoRevertKeep.js) and would send the user back here
            : `${label(target)} has no PO number, so revert-po cannot be used on it. If the part that holds the money has a PO number, use revert-po on that part: the money goes to the supplier general wallet and ${label(target)} can then be cancelled. If not, only the delivery can be recorded (receive-component).`);
        const errorAr = `${action}: الطلب ${orderRef} فيه مبلغ ${amount} مدفوع للقطعة ${id} دون تحديد أمر شراء. قد يكون هذا المبلغ مخصصاً للقطعة ${label(target)} (${text(po) ? 'أمر الشراء ' + po : 'بلا رقم أمر شراء'})، لذلك لم يتم إلغاء أمر الشراء الخاص بها. الأجزاء المشكوك فيها: ${ar}. لم يتم تغيير أي شيء. ` + (po ?
            `إذا دُفع المبلغ لقطعة أخرى، استخدم revert-po ("Revert PO to award" / إعادة أمر الشراء إلى الترسية) على القطعة ${label(target)}؛ يبقى المبلغ في مكانه. ` +
            `وإذا دُفع للقطعة ${label(target)}، استخدم revert-po على القطعة التي تحمل المبلغ؛ ينتقل المبلغ إلى المحفظة العامة للمورد ويمكن بعدها تخصيصه لأمر الشراء الخاص بالقطعة ${label(target)}.`
            : `القطعة ${label(target)} ليس لها رقم أمر شراء، لذلك لا يمكن استخدام revert-po عليها. إذا كان للقطعة التي تحمل المبلغ رقم أمر شراء، استخدم revert-po على تلك القطعة: ينتقل المبلغ إلى المحفظة العامة للمورد ويمكن بعدها إلغاء القطعة ${label(target)}. وإلا فلا يمكن إلا تسجيل الاستلام (receive-component).`);
        return { error, errorAr };
    }
    return null;
};
