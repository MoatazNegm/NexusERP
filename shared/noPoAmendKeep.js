import { supplierOwed } from './noPoAmendBase.js';

// Text that is not blank, or a number other than 0, as text; anything else is ''.
const textOf = (v) => {
    if (typeof v === 'string') return v.trim();
    return typeof v === 'number' && v ? String(v) : '';
};

// A quantity as stored (a number, or a number kept as text); anything else is 0.
const qtyOf = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0);

// Money is owed on the part, it has no purchase order, and nothing was delivered on it.
const owedWithoutPo = (order, part) => {
    if (!part || typeof part !== 'object') return false;
    try {
        return supplierOwed(order, part) > 0 &&
            !textOf(part.poNumber) && !textOf(part.sendPoId) &&
            !(qtyOf(part.receivedQty) + qtyOf(part.releasedToStockQty) > 0);
    } catch {
        return false; // a part that cannot be read is skipped
    }
};

// amend-po-extension: refuse when one of the parts to change is owed to its supplier but has no purchase order to amend,
// because the amendment would wipe out the money owed. null = go on. Changes nothing. See TASK.md.
export const noPoAmendRefusal = (order, parts) => {
    if (!Array.isArray(parts)) return null;
    const part = parts.find((p) => owedWithoutPo(order, p));
    if (!part) return null;
    const name = textOf(part.description) || textOf(part.id);
    const en = name ? `part "${name}"` : 'a part with no name';
    const ar = name ? `البند "${name}"` : 'بند بلا اسم';
    return {
        error: `Refused: amend-po-extension cannot change ${en}: it has no purchase order to amend, and money is owed to the supplier on it. ` +
            'If the agreement is really to be cancelled, use the cancel-component-po action ("Cancel PO") on that part.',
        errorAr: `مرفوض: لا يمكن للإجراء amend-po-extension تعديل ${ar}: لا يوجد له أمر شراء لتعديله، وهناك مبلغ مستحق للمورد عليه. ` +
            'إذا كان المطلوب فعلاً إلغاء الاتفاق، فاستخدم الإجراء cancel-component-po ("Cancel PO") على هذا البند.',
    };
};
