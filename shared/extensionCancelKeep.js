// ERP (t142): a cancel with the extension flag (cancel-component-po, cancel-po-batch) must not lower the money owed on a part that has
// no purchase number. server.js calls it before anything is written, only when isExtension is set, with amendFacts(paid).
import { supplierOwed } from './noNumberAmendBase.js';

const text = (v) => (typeof v === 'string' && v.trim() !== '') || (Number.isFinite(v) && v !== 0);

const blocks = (order, part, facts) => {
    try {
        return !!part && typeof part === 'object'
            && supplierOwed(order, part) > 0
            && !text(part.poNumber)
            && facts.deliveredOrPaid(part) === true
            && facts.unitsKept(part) < Number(part.quantity);
    } catch {
        // a part whose values cannot be read is skipped
        return false;
    }
};

// The description, else the id; '' when the part has neither.
const nameOf = (part) => {
    for (const key of ['description', 'id']) {
        try {
            const v = part[key];
            if ((typeof v === 'string' && v.trim() !== '') || Number.isFinite(v)) return String(v);
        } catch {
            // unreadable: try the next one
        }
    }
    return '';
};

export const extensionCancelRefusal = (order, parts, action, facts) => {
    const part = Array.isArray(parts) ? parts.find((p) => blocks(order, p, facts)) : undefined;
    if (part === undefined) return null;
    const name = nameOf(part);
    return {
        error: `Refused: ${action} cannot go on. ${name ? `The part "${name}"` : 'A part'} has no purchase number, `
            + 'and this would lower the money owed to the supplier on it. '
            + 'Record the rest of the delivery first with the receive-component action.',
        errorAr: `مرفوض: لا يمكن تنفيذ ${action}. ${name ? `الصنف "${name}"` : 'أحد الأصناف'} ليس له رقم أمر شراء، `
            + 'وهذا الإجراء سيخفض المبلغ المستحق للمورد عليه. '
            + 'سجّل أولاً استلام باقي الكمية باستخدام الإجراء receive-component.'
    };
};
