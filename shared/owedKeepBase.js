// What shared/owedKeep.js reads from the money rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP, figAP, compTaxPctAP } from './arap.js';
import { keptDeliveredPart } from './cancelKeep.js';
export const supplierRow = isOwnSupplierPoRowAP;
// on a cancelled order the AP counts only a delivered purchase the cancel kept (the same test as isKeptDeliveredPoAP)
export const keptDelivered = keptDeliveredPart;
// whom the AP owes for a part, and the figures its amount is made of
export const moneyTerms = (c) => ({ supplier: c.supplierId || c.supplierName || '', quantity: figAP(c.quantity), unitCost: figAP(c.unitCost), taxPercent: compTaxPctAP(c, 14) });
