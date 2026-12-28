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

// How many units of a part count as delivered.
export const deliveredUnits = (part, orders, own) => {
    if (typeof part !== 'object' || part === null) return 0;
    if (storedCount(part) !== 0) return storedCount(part);
    return byMarkOnly(part, orders, own) ? Math.max(0, read(part.quantity)) : 0;
};
// Called just before a step gives the part the status `next`, or hands units of it over (no `next`).
export const settleReceipt = (part, next, orders) => {
    if (typeof part !== 'object' || part === null) return;
    if (!byMarkOnly(part, orders) || isDeliveredStage(next)) return;
    const count = deliveredUnits(part, orders);
    if (!(count > 0 && count < Infinity)) return;
    if (isDeadLink(part, orders)) part[RECEIPT_MARK] = true;
    part.receivedQty = count;
};
