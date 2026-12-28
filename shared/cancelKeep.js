// Which components of a cancelled order stay due. Used by server.js (reject-order).
const NOT_DUE = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const isPlain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const listOf = (v) => (Array.isArray(v) ? v : []);
const attempt = (read) => { try { return read(); } catch { return NaN; } };
const isAbove0 = (v) => typeof v === 'number' && v > 0;
// The same part with a unit cost that is not 0, to ask `due` whether only the cost makes the amount 0.
const withCost = (part) => Object.create(Object.getPrototypeOf(part), { ...Object.getOwnPropertyDescriptors(part), unitCost: { value: 1, enumerable: true } });

// The components without a PO number that the cancel must treat like components with one: Map part -> arrived units.
export const noNumberPlan = (order, due, arrived) => {
    const plan = new Map();
    for (const line of listOf(isPlain(order) ? order.items : null)) {
        for (const part of listOf(isPlain(line) ? line.components : null)) {
            if (!isPlain(part) || part.poNumber) continue;
            const sum = attempt(() => due(order, part));
            const owed = isAbove0(sum);
            if (typeof sum === 'number' && sum < 0) continue;
            const units = attempt(() => Number(arrived(part)));
            if (owed) plan.set(part, units > 0 ? units : 0);
            else if (units > 0 && isAbove0(attempt(() => due(order, withCost(part))))) plan.set(part, units);
        }
    }
    return plan;
};

// Leaves on a part of the plan what keptDeliveredPart needs to know it again.
export const markKeptPart = (part, units) => {
    if (units > 0) part.keptNoPo = true;
};

// A part that a cancel (or a return) kept, because units of it had arrived.
export const keptDeliveredPart = (part) => Boolean(part && (part.poNumber || part.keptNoPo === true) && (part.keptOnOrderCancel || part.keptOnPoRevert || part.lastAction === 'KEPT_ON_ORDER_CANCEL') && !NOT_DUE.includes(String(part.status || '').toUpperCase()));

// The purse of a part: money released from a purse may only go back into the same purse. null = none.
// Without a PO number the part is a purse of its own: a JSON list, so it ends with ']' and is never the purse of a usual PO number.
export const supplierPurseKey = (part, payment) => {
    if (!part || (!part.poNumber && (part.id ?? '') === '')) return null;
    const supplier = part.supplierId || (payment && payment.supplierId) || part.supplierName || '';
    return part.poNumber ? `${supplier}|${String(part.poNumber).trim()}` : JSON.stringify([String(supplier), part.id]);
};
