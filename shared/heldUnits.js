import { isObj, releasedUnits } from './heldUnitsBase.js';

const round3 = (x) => Number(x.toFixed(3));
// A value that cannot be turned into a number (it would throw) counts 0.
const orZero = (read) => { try { return read(); } catch { return 0; } };

// Units of the source purchase this part holds: its quantity plus the units production released from it.
export function unitsHeld(part) {
    if (!isObj(part)) return 0;
    const base = orZero(() => Number(part.quantity) || 0);
    const released = orZero(() => releasedUnits(part));
    return released === 0 ? base : round3(base + released);
}

// Units held by every part taken from the source part `partId` of record `sourceId`; rejected records hold nothing.
export function linkedTotal(records, sourceId, partId) {
    let t = 0;
    (Array.isArray(records) ? records : []).forEach(r => {
        if (!r || r.status === 'REJECTED') return;
        (Array.isArray(r.items) ? r.items : []).forEach(l => (l && Array.isArray(l.components) ? l.components : []).forEach(c => {
            if (isObj(c) && c.allocatedFromStockOrderId === sourceId && c.allocatedFromStockCompId === partId) t += unitsHeld(c);
        }));
    });
    return round3(t);
}
