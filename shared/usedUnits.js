// t209 (money): units of a bought part its own order used up, and units other orders took from it before they arrived.
// Which units of a part were used, are free, and stay owed.
import { arrivedUnits, count, hasArrival, r3 } from './unitCount.js';

const NOT_ORDERED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const isStored = (v) => v !== undefined;
const upper = (v) => (typeof v === 'string' ? v.toUpperCase() : '');
const atLeast0 = (v) => Math.max(0, count(v));
const isBought = (part) => part.source === 'PROCUREMENT' || part.source === 'CONSUMED';

export const neverOrdered = (part) => {
    const status = upper(part.status);
    return NOT_ORDERED.includes(status === 'DEPLETED' ? upper(part.statusBeforeDepleted) : status);
};

export const usedOwn = (part) => {
    const held = atLeast0(part.quantity);
    if (isStored(part.usedOwnQty)) return r3(Math.min(atLeast0(part.usedOwnQty), held));
    const emptiedBefore = isStored(part.statusBeforeDepleted) && part.statusBeforeDepleted !== 'Manufactured';
    return part.status === 'Manufactured' && !emptiedBefore ? r3(held) : 0;
};

export const freeToTake = (part) => (isBought(part) && part.status === 'Manufactured'
    ? r3(Math.max(0, count(part.quantity) - usedOwn(part) - arrivedUnits(part))) : r3(count(part.quantity)));

export const takenStatus = (part) => (isBought(part) && part.status === 'Manufactured' ? 'ORDERED' : part.status);

export const keepAtClose = (part, away, unordered) => {
    if (!isBought(part) || neverOrdered(part)) return null;
    const own = part.status === 'Manufactured' && !hasArrival(part) ? usedOwn(part) : r3(atLeast0(part.quantity));
    const rest = r3(Math.max(0, count(away) - atLeast0(unordered)));
    return own + rest > 0 ? own : null;
};
