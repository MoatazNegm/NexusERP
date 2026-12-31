// A stored value read as a number; a value that cannot be read at all counts as 0.
import { isDeadLink, RECEIPT_MARK } from './deadLink.js';

const read = (value) => {
    try {
        return Number(value) || 0;
    } catch {
        return 0;
    }
};
const isDeliveredStage = (value) => value === 'RECEIVED' || value === 'STOCKED' || value === 'RESERVED';
const isBought = (part, orders, own) => part.source === 'PROCUREMENT' ||
    (part.source === 'CONSUMED' && Boolean(part.poNumber) && (!part.allocatedFromStockOrderId || isDeadLink(part, orders, own)));
const storedCount = (part) => read(part.receivedQty) + read(part.releasedToStockQty);
// The delivered mark is the only proof that the part arrived.
const byMarkOnly = (part, orders, own) => isBought(part, orders, own) && isDeliveredStage(part.status) && storedCount(part) === 0;

// A status as compared here: only text is one.
export const spelled = (stage) => (typeof stage === 'string' ? stage.trim().toUpperCase().replace(/[\s-]+/g, '_') : null);
export const PROOF_STAGES = ['RECEIVED', 'RESERVED', 'STOCKED', 'IN_STOCK', 'IN_MANUFACTURING', 'MANUFACTURED', 'CONSUMED', 'DEPLETED', 'DELIVERED'];
const USED_STAGES = ['CONSUMED', 'DEPLETED', 'DELIVERED'];
const given = (value) => (typeof value === 'string' ? value.trim() !== '' : Number.isFinite(value) && value !== 0);

// t217: without a number and a supplier, the part of a service contract is a cost, not units that arrived.
const isService = (part) => ![part.poNumber, part.sendPoId, part.supplierId, part.supplierName].some(given)
    && (part.noRfpNeeded === true || part.isOutsourcingRequest === true || given(part.contractNumber));
// t217: whether the money rules can read the part's values without failing.
const isReadable = (part) => {
    try {
        [part.quantity, part.unitCost, part.taxPercent].forEach(value => Number(value));
        [part.poNumber, part.supplierId, part.supplierName, part.contractNumber].forEach(value => String(value ?? ''));
        return true;
    } catch {
        return false;
    }
};

// A bought part with no count that is past the delivered marks: its stage proves the arrival, also without a PO number or
// a supplier (it is owed then too), but not for a service part. `status`: the one to judge by.
export const isLaterPart = (part, orders, own, status = part?.status) => {
    if (typeof part !== 'object' || part === null) return false;
    const stage = spelled(status);
    if (isDeliveredStage(status) || !PROOF_STAGES.includes(stage)) return false;
    if (storedCount(part) !== 0 || part.stockAllocMark?.fromStock || !isBought(part, orders, own)) return false;
    if (part.allocatedFromStockOrderId && !isDeadLink(part, orders, own)) return false;
    const proofs = stage === 'MANUFACTURED' ? [part.poNumber, part.sendPoId] : [part.poNumber, part.sendPoId, part.supplierId, part.supplierName];
    return proofs.some(given) || (!isService(part) && isReadable(part));
};
// The units of such a part are gone already.
export const isUsedPart = (part, orders, own) => isLaterPart(part, orders, own) && USED_STAGES.includes(spelled(part.status));

// How many units of a part count as delivered.
export const deliveredUnits = (part, orders, own) => {
    if (typeof part !== 'object' || part === null) return 0;
    if (storedCount(part) !== 0) return storedCount(part);
    return byMarkOnly(part, orders, own) || isLaterPart(part, orders, own) ? Math.max(0, read(part.quantity)) : 0;
};
// Called just before a step gives the part the status `next`, or hands units of it over (no `next`).
export const settleReceipt = (part, next, orders) => {
    if (typeof part !== 'object' || part === null) return;
    const later = isLaterPart(part, orders);
    if (later ? next === undefined || isLaterPart(part, orders, undefined, next) : !byMarkOnly(part, orders)) return;
    if (isDeliveredStage(next)) return;
    const used = later && isUsedPart(part, orders);
    const count = deliveredUnits(part, orders);
    if (!(count > 0 && count < Infinity)) return;
    if (isDeadLink(part, orders)) part[RECEIPT_MARK] = true;
    part.receivedQty = count;
    if (used && !(read(part.consumedQty) > 0)) part.consumedQty = count;
};
