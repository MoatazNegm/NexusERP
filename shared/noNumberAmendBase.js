// What shared/noNumberAmendKeep.js reads from the money rules (shared/arap.js computePayables) and the amendment itself.
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP, apPoQtyAP, apOwnRowIndexAP } from './arap.js';
import { partStatusAP } from './allocHeld.js';
import { deliveredUnits } from './deliveredUnits.js';
export const supplierOwed = (order, part) => {
    if (!part || typeof part !== 'object' || !isOwnSupplierPoRowAP(part)) return 0;
    const idx = apOwnRowIndexAP([order]);
    if (['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(partStatusAP(idx, order, part))) return 0;
    return apPoQtyAP(idx, order, part) * figAP(part.unitCost) * (1 + compTaxPctAP(part, 14) / 100);
};
// The same figures server.js executeComponentPoCancelOrExtension uses; paidOf = its getComponentAllocatedPaidAmount.
export const amendFacts = (paidOf) => {
    const delivered = (c) => deliveredUnits(c);
    const deliveredOrPaid = (c) => delivered(c) > 0 || paidOf(c) > 0.01;
    const unitsKept = (c) => {
        if (!deliveredOrPaid(c)) return 0;
        const gross = (c.unitCost || 0) * (1 + ((c.taxPercent !== undefined ? c.taxPercent : 14) / 100));
        return Math.min(c.quantity || 0, Math.max(delivered(c), Math.floor((gross > 0 ? paidOf(c) / gross : 0) + 1e-9)));
    };
    return { deliveredOrPaid, unitsKept };
};
