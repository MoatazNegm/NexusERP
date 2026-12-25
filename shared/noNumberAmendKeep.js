import { supplierOwed } from './noNumberAmendBase.js';

// A value that reads as text: a non-blank string or a finite number.
const readable = (v) => (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v));
// A purchase number is text; the number 0 does not count, and a send id is not a purchase number.
const hasPurchaseNumber = (part) => readable(part.poNumber) && part.poNumber !== 0;

const blocks = (order, part, facts) =>
    supplierOwed(order, part) > 0
    && !hasPurchaseNumber(part)
    && facts.unitsKept(part) < Number(part.quantity);

const refusal = (part, deliveredOrPaid) => {
    const name = [part.description, part.id].find(readable) ?? '?';
    const way = deliveredOrPaid
        ? {
            en: 'Record the rest of the delivery first with the receive-component action.',
            ar: 'سجّل أولاً باقي التوريد بإجراء receive-component.'
        }
        : {
            en: 'If the agreement is really to be cancelled, use the cancel-component-po action ("Cancel PO") on this part.',
            ar: 'إذا كان المطلوب فعلاً إلغاء الاتفاق، استخدم إجراء cancel-component-po («Cancel PO») على هذا البند.'
        };
    return {
        error: `Refused: amend-po-extension cannot change the part "${name}": it has no purchase number, so the money owed to the supplier on it would be lowered. ${way.en}`,
        errorAr: `مرفوض: لا يمكن للإجراء amend-po-extension تعديل البند "${name}": البند ليس له رقم أمر شراء، وبذلك يقل المبلغ المستحق للمورد عنه. ${way.ar}`
    };
};

export const noNumberAmendRefusal = (order, parts, facts) => {
    if (!Array.isArray(parts)) return null;
    for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        try {
            if (blocks(order, part, facts)) return refusal(part, Boolean(facts.deliveredOrPaid(part)));
        } catch {
            // A part whose values cannot be read at all is skipped: this rule never throws.
        }
    }
    return null;
};
