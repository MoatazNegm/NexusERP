// What shared/owedRouteKeep.js reads from the money rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP, apPoQtyAP } from './arap.js';
import { partStatusAP, ownRowAllocIndex } from './allocHeld.js';
import { isRealStockAllocation } from './orderPermissions.js';
export const supplierOwed = (order, part, orders) => {
    if (!part || typeof part !== 'object' || !isOwnSupplierPoRowAP(part, orders, order)) return 0;
    const idx = ownRowAllocIndex([order], orders ?? null);
    if (['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(partStatusAP(idx, order, part, orders))) return 0;
    return apPoQtyAP(idx, order, part, orders) * figAP(part.unitCost) * (1 + compTaxPctAP(part, 14) / 100);
};
export const fromStock = (order, part, orders) => Boolean(part && part.allocatedFromStockOrderId) && isRealStockAllocation(order, part, orders || []);
