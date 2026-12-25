// Which supplier fields of a stored part an update must remove. See TASK.md.
// Only putting a part back to pending may drop the old supplier; when in doubt nothing is removed.
const PENDING = ['NEW', 'PENDING_OFFER'];
const WITH_SUPPLIER = ['AWARDED', 'RFP_SENT'];
const FROM_STOCK = ['STOCK', 'CONSUMED'];

const isPlain = (v) => {
    if (v === null || typeof v !== 'object') return false;
    const proto = Object.getPrototypeOf(v);
    return proto === null || proto === Object.prototype;
};
const code = (v) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : '');
const isPresent = (v) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');
const isAboveZero = (v) => (typeof v === 'number' || typeof v === 'string') && Number(v) > 0;
const idText = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const nameText = (v) => (typeof v === 'string' ? v.trim() : '');

// True when the update carries its own, non-blank value that differs from the stored one.
const namesNew = (stored, updates, field, text) => {
    if (!Object.hasOwn(updates, field)) return false;
    const next = text(updates[field]);
    return next !== '' && next !== text(stored[field]);
};

export const offerSupplierDrop = (stored, updates) => {
    try {
        if (!isPlain(stored) || !isPlain(updates)) return [];
        if (!Object.hasOwn(updates, 'status') || !PENDING.includes(code(updates.status))) return [];
        if (!WITH_SUPPLIER.includes(code(stored.status))) return [];
        // The "No RFP needed" box must never lower what is owed to a supplier.
        if (Object.hasOwn(updates, 'noRfpNeeded')) return [];
        if (isPresent(stored.poNumber) || isPresent(stored.allocatedFromStockOrderId)) return [];
        if (isAboveZero(stored.receivedQty) || isAboveZero(stored.allocatedQty)) return [];
        if (FROM_STOCK.includes(code(stored.source))) return [];
        if (namesNew(stored, updates, 'supplierId', idText)) return [];
        if (namesNew(stored, updates, 'supplierName', nameText)) return [];
        return ['supplierId', 'supplierName', 'awardId'];
    } catch {
        // Unreadable input (a throwing getter, a revoked proxy): keep the supplier.
        return [];
    }
};
