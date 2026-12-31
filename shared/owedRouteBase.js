// What shared/owedRouteKeep.js reads from the money rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP, apPoQtyAP } from './arap.js';
import { partStatusAP, ownRowAllocIndex } from './allocHeld.js';
import { isRealStockAllocation, issuedPoPartsOf, consumedPoPartsOf } from './orderPermissions.js';
export const supplierOwed = (order, part, orders) => {
    if (!part || typeof part !== 'object' || !isOwnSupplierPoRowAP(part, orders, order)) return 0;
    const idx = ownRowAllocIndex([order], orders ?? null);
    if (['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(partStatusAP(idx, order, part, orders))) return 0;
    return apPoQtyAP(idx, order, part, orders) * figAP(part.unitCost) * (1 + compTaxPctAP(part, 14) / 100);
};
export const fromStock = (order, part, orders) => Boolean(part && part.allocatedFromStockOrderId) && isRealStockAllocation(order, part, orders || []);
// A share of a stock record whose stock part names a supplier or a PO number: the amount belongs to that purchase, whatever the share names.
const namesPayee = (part) => ['supplierId', 'supplierName', 'poNumber'].some(f => String(part[f] ?? '').trim() !== '');
export const stockPayee = (order, part, orders) => fromStock(order, part, orders) && (orders || [])
    .filter(o => o && o.id === part.allocatedFromStockOrderId && Array.isArray(o.items))
    .flatMap(o => o.items).flatMap(l => (Array.isArray(l?.components) ? l.components : []))
    .some(s => s && typeof s === 'object' && namesPayee(s) && [s.id, undefined, null, ''].includes(part.allocatedFromStockCompId));
// The parts of the line held by a supplier PO, issued or consumed by production: the same gate as set-production-type in server.js.
export const heldByPo = (order, line, orders) => {
    const only = { ...order, items: [line] };
    return [...issuedPoPartsOf(only, orders || []), ...consumedPoPartsOf(only, orders || [])];
};
