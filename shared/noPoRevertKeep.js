import { supplierOwed } from './noPoRevertBase.js';
import { deliveredUnits } from './deliveredUnits.js';

// Non-blank text, or a finite number other than 0 as text; anything else is ''.
const textOf = (v) => {
    if (typeof v === 'string') return v.trim() === '' ? '' : v;
    return typeof v === 'number' && Number.isFinite(v) && v !== 0 ? String(v) : '';
};
// A stored amount; missing or not a number counts as 0.
const amountOf = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0);

// Reverting a purchase order needs a purchase order number. Without one the part would go back to award and the money
// owed to the supplier would silently disappear, so the action is refused. null = the action may go on.
export const noPoRevertRefusal = (order, part, paid) => {
    try {
        if (!(supplierOwed(order, part) > 0) || textOf(part.poNumber)) return null;

        const name = textOf(part.description) || textOf(part.id);
        const started = amountOf(paid) > 0.01 || deliveredUnits(part) > 0;
        const advice = started
            ? 'Money was already paid or units already delivered on it, and nothing was changed.'
            : 'If the agreement is really to be cancelled, use the cancel-component-po action ("Cancel PO") on this part.';
        const adviceAr = started
            ? 'سبق دفع مبلغ أو تسليم وحدات على هذا الجزء، ولم يتم تغيير أي شيء.'
            : 'إذا كان المطلوب فعلاً إلغاء الاتفاق، فاستخدم الإجراء cancel-component-po ("Cancel PO") على هذا الجزء.';

        return {
            error: `Refused: revert-po cannot be done on part "${name || 'without a name'}": it has no purchase order number to revert. The money owed to the supplier on it stays. ${advice}`,
            errorAr: `مرفوض: لا يمكن تنفيذ revert-po على الجزء "${name || 'بدون اسم'}": لا يوجد له رقم أمر شراء للتراجع عنه. ويبقى المبلغ المستحق للمورد عليه كما هو. ${adviceAr}`,
        };
    } catch {
        return null; // unreadable input: nothing can be judged
    }
};
