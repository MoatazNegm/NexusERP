// What shared/owedKeep.js reads from the money rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP } from './arap.js';
export const supplierRow = isOwnSupplierPoRowAP;
// on a cancelled order the AP counts only a delivered purchase the cancel kept (the same test as isKeptDeliveredPoAP)
export const keptDelivered = (c) => Boolean(c && c.poNumber && (c.keptOnOrderCancel || c.keptOnPoRevert || c.lastAction === 'KEPT_ON_ORDER_CANCEL') &&
    !['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(String(c.status || '').toUpperCase()));
// whom the AP owes for a part, and the figures its amount is made of
export const moneyTerms = (c) => ({ supplier: c.supplierId || c.supplierName || '', quantity: figAP(c.quantity), unitCost: figAP(c.unitCost), taxPercent: compTaxPctAP(c, 14) });
