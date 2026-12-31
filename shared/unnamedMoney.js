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
const nameEn = (part) => `${label(part)} (${text(part.poNumber) ? 'PO ' + text(part.poNumber) : 'no PO number'})`;
const nameAr = (part) => `${label(part)} (${text(part.poNumber) ? 'أمر الشراء ' + text(part.poNumber) : 'بلا رقم أمر شراء'})`;

// The allocations of payments of the part's supplier, for its id, naming this order or no order.
const allocationsFor = (part, orderId, payments) => payments
    .filter((payment) => sameSupplier(part, payment))
    .flatMap((payment) => (Array.isArray(payment.allocations) ? payment.allocations : []))
    .filter((a) => isObj(a) && text(a.componentId) === text(part.id) && (!text(a.orderId) || text(a.orderId) === orderId));
const total = (allocations) => allocations.reduce((sum, a) => sum + num(a.amount), 0);

// Money shown on the part that does not name its PO. Rounded so that float error does not lift 0.01 above itself.
const holdsUnnamed = (part, orderId, payments, facts) => {
    const po = text(part.poNumber);
    const named = po ? total(allocationsFor(part, orderId, payments).filter((a) => text(a.poNumber) === po)) : 0;
    return Math.round((num(facts.paidOn(part)) - named) * 1e6) / 1e6 > 0.01;
};

const REVERTIBLE = ['ORDERED', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RECEIVED', 'STOCKED', 'RESERVED'];

// Whether the program accepts revert-po on the part (the list in CONTRACT.md).
const revertAccepted = (order, part, facts) => {
    if (!text(part.poNumber) || !REVERTIBLE.includes(part.status) || part.source === 'CONSUMED') return false;
    const line = (Array.isArray(order.items) ? order.items : []).find((l) => isObj(l) && [l.components].flat().includes(part)) || {};
    if (num(facts.deliveredOn(part)) > 0 && (line.productionType === 'OUTSOURCING' || num(part.allocatedQty) > 0)) return false;
    if (line.productionType !== 'TRADING' || part.source === 'STOCK') return true;
    if (num(part.consumedQty) > 0) return false;
    // t189: a part bought for stock was never counted at the hub, so the server takes nothing off it
    if (part.forStock || String(part.status).toUpperCase() === 'STOCKED') return true;
    const received = num(part.receivedQty);
    const gone = Math.max(num(line.dispatchedQty), num(line.deliveredQty));
    return !(part.viaWarehouse && received > 0 && gone > Math.max(0, num(line.hubReceivedQty) - received));
};

// The text after "Nothing was changed.", in both languages.
const wayOut = (order, target, others, payments, facts) => {
    const orderId = text(order.id);
    const t = nameEn(target);
    const tAr = nameAr(target);
    const targetOk = revertAccepted(order, target, facts);
    const holders = others.filter((p) => holdsUnnamed(p, orderId, payments, facts));
    const blocked = holders.filter((p) => !revertAccepted(order, p, facts));

    const en = [targetOk
        ? `If the money was paid for another part, use revert-po on ${t} ("Revert PO to award"); the money stays where it is.`
        : `revert-po cannot be used on ${t}.`];
    const ar = [targetOk
        ? `إذا دُفع المبلغ لقطعة أخرى، استخدم revert-po على القطعة ${tAr} ("Revert PO to award" / إعادة أمر الشراء إلى الترسية)؛ يبقى المبلغ في مكانه.`
        : `لا يمكن استخدام revert-po على القطعة ${tAr}.`];

    if (holders.length && !blocked.length) {
        const kept = holders.filter((p) => num(facts.deliveredOn(p)) > 0);
        const offers = holders.map((p) => `use revert-po on ${nameEn(p)}`).join(' and ');
        const offersAr = holders.map((p) => `استخدم revert-po على القطعة ${nameAr(p)}`).join(' و');
        en.push((targetOk ? `If the money was paid for ${t}, ${offers}` : `To free the money, ${offers}`) +
            '; the money goes to the supplier general wallet' +
            kept.map((p) => `; money for units already delivered on ${nameEn(p)} stays on it`).join('') +
            (targetOk ? `. It can then be allocated to the PO of ${t}.` : `. ${t} can then be cancelled.`));
        ar.push((targetOk ? `وإذا دُفع المبلغ للقطعة ${tAr}، ${offersAr}` : `لتحرير المبلغ، ${offersAr}`) +
            '؛ ينتقل المبلغ إلى المحفظة العامة للمورد' +
            kept.map((p) => `؛ يبقى مبلغ الوحدات المسلّمة على القطعة ${nameAr(p)}`).join('') +
            (targetOk ? `. ويمكن بعدها تخصيصه لأمر الشراء الخاص بالقطعة ${tAr}.` : `. ويمكن بعدها إلغاء القطعة ${tAr}.`));
    } else {
        en.push(holders.length
            ? blocked.map((p) => `revert-po cannot be used on ${nameEn(p)}`).join('; ') + '.'
            : 'The money is shown on none of the other parts.');
        ar.push(holders.length
            ? blocked.map((p) => `لا يمكن استخدام revert-po على القطعة ${nameAr(p)}`).join('؛ ') + '.'
            : 'المبلغ لا يظهر على أي من الأجزاء الأخرى.');
        en.push(targetOk
            ? `If the money was paid for ${t}, its delivery can be recorded (receive-component).`
            : `The only step left is to record the delivery of ${t} (receive-component).`);
        ar.push(targetOk
            ? `وإذا دُفع المبلغ للقطعة ${tAr}، يمكن تسجيل استلامها (receive-component).`
            : `الخطوة الوحيدة المتبقية هي تسجيل استلام القطعة ${tAr} (receive-component).`);
    }
    return { en: en.join(' '), ar: ar.join(' ') };
};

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
        const money = total(allocationsFor(target, orderId, payments).filter((a) => !text(a.poNumber)));
        if (!(money > 0.01)) continue;

        const amount = money.toFixed(2);
        const orderRef = text(order.internalOrderNumber) || orderId;
        const doubt = [target, ...others];
        const en = doubt.map(nameEn).join(', ');
        const ar = doubt.map(nameAr).join('، ');
        const out = wayOut(order, target, others, payments, facts);
        const error = `${action}: order ${orderRef} has ${amount} paid for part ${id} that names no PO. This money may be for ${nameEn(target)}, so its PO is not cancelled. Parts in doubt: ${en}. Nothing was changed. ${out.en}`;
        const errorAr = `${action}: الطلب ${orderRef} فيه مبلغ ${amount} مدفوع للقطعة ${id} دون تحديد أمر شراء. قد يكون هذا المبلغ مخصصاً للقطعة ${nameAr(target)}، لذلك لم يتم إلغاء أمر الشراء الخاص بها. الأجزاء المشكوك فيها: ${ar}. لم يتم تغيير أي شيء. ${out.ar}`;
        return { error, errorAr };
    }
    return null;
};
