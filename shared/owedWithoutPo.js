// Refuses a plain update that would make money owed to a supplier with no purchase order behind it. See TASK.md.
import { isSupplierRow, NOT_OWED_STATUSES } from './owedWithoutPoBase.js';

const SERVICE_START_STATUS = 'RUNNING_OUTSOURCING_CONTRACT';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// String() throws on some objects a request can carry, e.g. { "toString": 1 }; those read like any other object.
const text = (v) => {
    if (v === undefined || v === null) return '';
    try { return String(v); } catch { return '[object Object]'; }
};

const isOwedRow = (part) => {
    try {
        return isSupplierRow(part);
    } catch {
        // a field that cannot be read as text: ask again with the object fields in readable form
        const readable = Object.entries(part).map(([k, v]) => [k, v !== null && typeof v === 'object' ? text(v) : v]);
        return isSupplierRow(Object.fromEntries(readable));
    }
};

// Owed to a supplier with no PO number.
const isOpen = (part) => isObject(part)
    && part.status !== undefined
    && !NOT_OWED_STATUSES.includes(part.status)
    && text(part.poNumber).trim() === ''
    && isOwedRow(part);

const openParts = (parts) => (Array.isArray(parts) ? parts.filter(isOpen) : []);

// A missing, null or '' id gives '': those parts form one group.
const countById = (parts) => {
    const counts = new Map();
    for (const part of parts) counts.set(text(part.id), (counts.get(text(part.id)) || 0) + 1);
    return counts;
};

const isServiceStart = (part) => part.status === SERVICE_START_STATUS && part.noRfpNeeded === true;

// The first value that can serve as a name in a message.
const firstName = (...values) => values.map((v) => (isObject(v) ? '' : text(v))).find((t) => t.trim() !== '');

const refusal = (order, part) => {
    const record = isObject(order) ? order : {};
    const recordName = firstName(record.internalOrderNumber, record.customerReferenceNumber, record.id);
    const partName = firstName(part.description, part.id);
    const status = part.status === null ? 'null' : text(part.status);
    return {
        error: `Order ${recordName ?? '(no number)'}: part "${partName ?? '(no name)'}" has no supplier purchase order, so it cannot be set to `
            + `status "${status}". Issue the supplier PO first (a service contract on an outsourcing line is started with "No RFP Needed"). `
            + 'Nothing was changed.',
        errorAr: `الطلب ${recordName ?? '(بدون رقم)'}: البند "${partName ?? '(بدون اسم)'}" ليس له أمر شراء للمورد، لذلك لا يمكن تحويله إلى الحالة `
            + `"${status}". أصدر أمر شراء المورد أولاً (عقد الخدمة على بند التعهيد الخارجي يبدأ من خلال "No RFP Needed"). `
            + 'لم يتم تغيير أي شيء.',
    };
};

export const owedWithoutPoRefusal = (order, storedParts, nextParts, outsourcingLine) => {
    const next = openParts(nextParts);
    const storedCount = countById(openParts(storedParts));
    const nextCount = countById(next);
    const seen = new Map();
    for (const part of next) {
        const id = text(part.id);
        const allowed = storedCount.get(id) || 0;
        seen.set(id, (seen.get(id) || 0) + 1);
        if (seen.get(id) <= allowed) continue;
        const acceptedStart = outsourcingLine === true && allowed === 0 && nextCount.get(id) === 1 && isServiceStart(part);
        if (!acceptedStart) return refusal(order, part);
    }
    return null;
};
