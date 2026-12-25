// Refuses a whole-record save that turns off a mark and so makes money owed with no purchase order.
import { NOT_OWED_STATUSES, isSupplierRow } from './markOffKeepBase.js';

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

// the four marks that say "this part needs no supplier purchase order"
const MARKS = [
    (part) => part.noRfpNeeded === true,
    (part) => part.isOutsourcingRequest === true,
    (part) => text(part.contractNumber) !== '',
    (part) => part.status === 'RUNNING_OUTSOURCING_CONTRACT',
];
const carriesMark = (part) => MARKS.some((has) => has(part));
const keepsMarksOf = (sent, stored) => MARKS.every((has) => !has(stored) || has(sent));

// money owed to a supplier with no purchase order
const isOpen = (part) => part.status !== undefined && !NOT_OWED_STATUSES.includes(part.status)
    && text(part.poNumber) === '' && isSupplierRow(part);

// parts of all lines by id; parts with no usable id share the group ''
const partsById = (items) => {
    const groups = new Map();
    for (const item of list(items)) {
        for (const part of list(item?.components)) {
            if (!part || typeof part !== 'object') continue;
            const id = text(part.id) === '' ? '' : String(part.id);
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push(part);
        }
    }
    return groups;
};

// The sent part that became open by losing a mark, or null. One rule serves a normal pair (one stored, one sent part)
// and a group whose ids repeat or are missing, where it cannot be told which sent part was which stored one.
const openedPart = (stored, sent) => {
    const marked = stored.filter((part) => carriesMark(part) && !isOpen(part));
    if (marked.length === 0) return null; // no mark here whose removal could open a part
    const lacking = sent.filter((part) => isOpen(part) && !marked.some((before) => keepsMarksOf(part, before)));
    if (lacking.length <= stored.filter(isOpen).length) return null;
    const names = new Set(marked.map((part) => text(part.description)).filter(Boolean));
    return lacking.find((part) => names.has(text(part.description))) ?? lacking[lacking.length - 1];
};

export const markOffRefusal = (order, nextItems) => {
    const sentById = partsById(nextItems);
    for (const [id, stored] of partsById(order?.items)) {
        const part = openedPart(stored, sentById.get(id) ?? []);
        if (!part) continue;
        const record = text(order.internalOrderNumber) || text(order.customerReferenceNumber) || text(order.id);
        const name = text(part.description) || text(part.id);
        return {
            error: `Order ${record || '(no number)'}: part "${name || '(no name)'}" has no supplier purchase order, `
                + 'so its "no purchase order needed" mark (or outsourcing mark) cannot be removed. Nothing was changed.',
            errorAr: `الطلب ${record || '(بدون رقم)'}: الجزء "${name || '(بدون اسم)'}" ليس له أمر شراء من مورد، `
                + 'لذلك لا يمكن إزالة علامة "لا يحتاج إلى أمر شراء" (أو علامة التعهيد الخارجي) عنه. لم يتم تغيير أي شيء.',
        };
    }
    return null;
};
