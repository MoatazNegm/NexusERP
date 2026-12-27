import { supplierOwed } from './noPoAmendBase.js';
import { deliveredUnits } from './deliveredUnits.js';
import { receiveComponentRefusal } from './orderPermissions.js';

// Text that is not blank, or a number other than 0, as text; anything else is ''.
const textOf = (v) => {
    if (typeof v === 'string') return v.trim();
    return typeof v === 'number' && v ? String(v) : '';
};

// Money is owed on the part, it has no purchase order, and nothing was delivered on it.
const owedWithoutPo = (order, part) => {
    if (!part || typeof part !== 'object') return false;
    try {
        return supplierOwed(order, part) > 0 &&
            !textOf(part.poNumber) && !textOf(part.sendPoId) &&
            !(deliveredUnits(part) > 0);
    } catch {
        return false; // a part that cannot be read is skipped
    }
};

// The name of the part as used in the refusal texts.
const namesOf = (part) => {
    const name = textOf(part.description) || textOf(part.id);
    return {
        en: name ? `part "${name}"` : 'a part with no name',
        ar: name ? `البند "${name}"` : 'بند بلا اسم',
    };
};

// A stuck part is owed without a purchase order and money was paid on it: neither amend-po-extension nor
// cancel-component-po can change it.
// facts = { paidOn(part), isStockOrder(order) }: the server's own helpers.
const isStuck = (order, part, facts) => {
    if (!owedWithoutPo(order, part)) return false;
    try {
        return facts.paidOn(part) > 0.01;
    } catch {
        return false; // records that cannot be read leave the outcome as it was
    }
};

// The refusal of either action for a stuck part. It must not send the user to the other action.
const stuckRefusal = (action, order, item, part, facts) => {
    const { en, ar } = namesOf(part);
    const receivable = receiveComponentRefusal(order, item, part, facts.isStockOrder(order)) === null;
    const nextEn = receivable
        ? 'Record the delivery with the receive-component action.'
        : 'This action cannot change the part now.';
    const nextAr = receivable
        ? 'سجّل الاستلام باستخدام الإجراء receive-component.'
        : 'لا يمكن لهذا الإجراء تغيير البند الآن.';
    return {
        error: `Refused: ${action} cannot change ${en}: it has no purchase order, and money is owed and has been paid to the supplier on it, ` +
            `so nothing was changed. ${nextEn}`,
        errorAr: `مرفوض: لا يمكن للإجراء ${action} تغيير ${ar}: لا يوجد له أمر شراء، وهناك مبلغ مستحق للمورد وتم دفع مبلغ له عليه، ` +
            `لذلك لم يتم تغيير أي شيء. ${nextAr}`,
    };
};

// cancel-component-po (not an extension): refuse a stuck part with its own text. null = go on. Changes nothing.
export const stuckCancelRefusal = (order, item, part, facts) =>
    isStuck(order, part, facts) ? stuckRefusal('cancel-component-po', order, item, part, facts) : null;

// amend-po-extension: refuse when one of the parts to change is owed to its supplier but has no purchase order to amend,
// because the amendment would wipe out the money owed. null = go on. Changes nothing. See TASK.md.
// items[i] is the order line of parts[i].
export const noPoAmendRefusal = (order, parts, facts, items) => {
    if (!Array.isArray(parts)) return null;
    const part = parts.find((p) => owedWithoutPo(order, p));
    if (!part) return null;
    if (isStuck(order, part, facts)) return stuckRefusal('amend-po-extension', order, items?.[parts.indexOf(part)], part, facts);
    const { en, ar } = namesOf(part);
    return {
        error: `Refused: amend-po-extension cannot change ${en}: it has no purchase order to amend, and money is owed to the supplier on it. ` +
            'If the agreement is really to be cancelled, use the cancel-component-po action ("Cancel PO") on that part.',
        errorAr: `مرفوض: لا يمكن للإجراء amend-po-extension تعديل ${ar}: لا يوجد له أمر شراء لتعديله، وهناك مبلغ مستحق للمورد عليه. ` +
            'إذا كان المطلوب فعلاً إلغاء الاتفاق، فاستخدم الإجراء cancel-component-po ("Cancel PO") على هذا البند.',
    };
};
