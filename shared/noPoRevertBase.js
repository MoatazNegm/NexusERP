// What shared/noPoRevertKeep.js reads from the money rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP, apPoQtyAP, apOwnRowIndexAP } from './arap.js';
import { partStatusAP } from './allocHeld.js';
export const supplierOwed = (order, part) => {
    if (!part || typeof part !== 'object' || !isOwnSupplierPoRowAP(part)) return 0;
    const idx = apOwnRowIndexAP([order]);
    if (['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(partStatusAP(idx, order, part))) return 0;
    return apPoQtyAP(idx, order, part) * figAP(part.unitCost) * (1 + compTaxPctAP(part, 14) / 100);
};
