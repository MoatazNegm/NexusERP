// What shared/owedWithoutPo.js reads from the payables rules (shared/arap.js computePayables).
import { isOwnSupplierPoRowAP } from './arap.js';
export const isSupplierRow = isOwnSupplierPoRowAP;
export const NOT_OWED_STATUSES = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
