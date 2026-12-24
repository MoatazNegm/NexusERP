// A part that is not on a supplier purchase order yet must not become a stock order: that would count its cost as money
// owed to the supplier with no purchase order behind it.
const BEFORE_PO = ['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];

const isPlainObject = (value) => {
    if (value === null || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === null || Object.getPrototypeOf(proto) === null;
};

const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const costOf = (value) => {
    try {
        return Number(value) || 0;
    } catch {
        return 0;
    }
};

// Only texts and numbers are put in a message, so odd stored values cannot make it throw.
const textOf = (value) => (typeof value === 'string' ? value.trim() : Number.isFinite(value) ? `${value}` : '');

export const stockConvertRefusal = (order, part) => {
    if (!isPlainObject(part)) return null;

    const status = typeof part.status === 'string' ? part.status.trim().toUpperCase().replace(/[\s-]/g, '_') : '';
    if (!BEFORE_PO.includes(status)) return null;

    const canCostMoney = !isBlank(part.supplierId) || !isBlank(part.supplierName) || costOf(part.unitCost) !== 0;
    if (!canCostMoney) return null;

    const orderName = textOf(order?.internalOrderNumber) || textOf(order?.customerReferenceNumber) || textOf(order?.id);
    const description = typeof part.description === 'string' ? part.description.trim() : '';
    const partName = textOf(part.id) + (description ? ` (${description})` : '');

    return {
        error: `Refused: order ${orderName}, part ${partName} has no supplier PO yet, so it cannot be converted to a stock order. Issue the PO first. Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${orderName}، المكوّن ${partName} ليس له أمر شراء للمورد بعد، لذلك لا يمكن تحويله إلى طلب مخزون. أصدر أمر الشراء أولاً. لم يتم تغيير أي شيء.`,
    };
};
