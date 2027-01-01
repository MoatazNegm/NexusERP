// t209 (money): units of a bought part its own order used up, and units other orders took from it before they arrived.
// When units of a taken piece leave their source.
import { count, hasArrival, r3 } from './unitCount.js';

const units3 = (v) => r3(Math.max(0, v));

export const pieceUsed = (piece, finished) => {
    if (!finished || piece.status !== 'Manufactured') return false;
    return piece.usedOwnQty === undefined || count(piece.usedOwnQty) > 0 || hasArrival(piece);
};

export const pieceGone = (piece, closed) => Boolean(closed) && !piece.keptOnOrderCancel;

export const leavesWithSource = (piece, units, own, arrived) => {
    const isVoid = typeof piece.status === 'string' && piece.status.toUpperCase() === 'CANCELLED';
    return own || piece.offStockPo || count(arrived) > 0 || isVoid ? 0 : units3(count(units));
};

export const unitsWithdrawn = (units, piece) => {
    if (piece.offStockPo) return 0;
    const held = piece.keptOnOrderCancel ? Math.max(0, count(piece.quantity)) : 0;
    return units3(count(units) - held);
};
