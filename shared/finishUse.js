// t209 (money): units of a bought part its own order used up, and units other orders took from it before they arrived.
// What finishing a record stores about one of its parts.
import { count, hasArrival, r3 } from './unitCount.js';

const isStored = (v) => v !== undefined;

// Ordered only after the finish: nothing of it was used.
export const boughtLate = (part, finishing) => !finishing && !isStored(part.usedOwnQty) &&
    part.source === 'PROCUREMENT' && part.status === 'ORDERED' && !hasArrival(part) && !(count(part.consumedQty) > 0);

export const finishPart = (part, finishing) => {
    const { status, quantity, usedOwnQty } = part;
    if (part.source === 'STOCK') return null;
    if (boughtLate(part, finishing)) return { status, used: 0 };
    if (!finishing) return isStored(usedOwnQty) ? { status, used: r3(count(usedOwnQty)) } : null;
    if (!(count(part.allocatedQty) > 0)) return { status: 'Manufactured', used: undefined };
    if (count(quantity) > 0) return { status: 'Manufactured', used: r3(count(quantity)) };
    return hasArrival(part) ? null : { status, used: 0 };
};
