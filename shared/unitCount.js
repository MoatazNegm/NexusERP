// t209 (money): units of a bought part its own order used up, and units other orders took from it before they arrived.
// A stored count can be any JSON value: numbers and numeric text count, everything else counts as 0.
export const count = (v) => {
    const n = typeof v === 'number' ? v : (typeof v === 'string' ? Number(v) : 0);
    return Number.isFinite(n) ? n : 0;
};
export const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
export const arrivedUnits = (part) => count(part.receivedQty) + count(part.releasedToStockQty);
export const hasArrival = (part) => arrivedUnits(part) > 0;
