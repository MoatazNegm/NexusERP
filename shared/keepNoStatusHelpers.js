// Server side of the helpers of shared/keepNoStatus.js.
import { isOwnSupplierPoRowAP, figAP } from './arap.js';

// True when this part, as stored, carries an amount owed to a supplier.
export const owesMoney = (c, orders, own) => isOwnSupplierPoRowAP(c, orders, own) && figAP(c.unitCost) > 0 &&
    (figAP(c.quantity) > 0 || (typeof c.poNumber === 'string' ? c.poNumber.trim() !== '' : typeof c.poNumber === 'number'));

// A part with one of these statuses (compared in upper case) owes nothing.
export const NOT_OWED_STATUSES = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
