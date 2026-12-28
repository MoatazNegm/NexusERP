// What shared/raiseKeep.js reads about "owed" rows: who is owed money for a part of a cancelled order and on which figures,
// the way the payment side reads them (shared/arap.js computePayables). Changes nothing and never throws.
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP, apOwnRowIndexAP } from './arap.js';
import { heldAwayQty } from './allocHeld.js';
import { keptDeliveredPart } from './cancelKeep.js';

const attempt = (fn, otherwise) => { try { return fn(); } catch { return otherwise; } };

// keptDeliveredPart: only a delivered purchase the cancel kept is owed on a cancelled order (it also leaves out a part not bought yet)
const isOwed = (part, orders, order) => keptDeliveredPart(part) && isOwnSupplierPoRowAP(part, orders, order);

// owedReader(orders, order) -> part => null | { supplier, quantities: [quantity, units held besides it], unitCost, taxPercent }
export function owedReader(orders, order) {
    let index; // built once, and only when an owed row is met
    const held = part => {
        index ??= apOwnRowIndexAP(Array.isArray(orders) ? orders : []);
        return heldAwayQty(index, order, part, orders);
    };
    return part => {
        if (!attempt(() => isOwed(part, orders, order), true)) return null;
        return {
            supplier: attempt(() => String(part.supplierId || part.supplierName || ''), '(unreadable)'),
            quantities: [attempt(() => figAP(part.quantity), 0), attempt(() => held(part), 0)],
            unitCost: attempt(() => figAP(part.unitCost), 0),
            taxPercent: attempt(() => compTaxPctAP(part, 14), 0),
        };
    };
}
