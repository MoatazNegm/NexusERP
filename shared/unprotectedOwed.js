// t196: parts the amounts report owes on although their stored status reads as not yet bought, or only as running outsourcing (t159).
import { supplierOwed } from './owedRouteBase.js';
import { isRealStockAllocation } from './orderPermissions.js';

const NOT_BOUGHT = ['', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED', 'RUNNING_OUTSOURCING_CONTRACT'];
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// A missing, blank or non-text status reads as empty.
const readStatus = (v) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : '');

export const isUnprotectedOwed = (order, part, orders) => supplierOwed(order, part, orders) > 0 && NOT_BOUGHT.includes(readStatus(part.status)) &&
    !(part.allocatedFromStockOrderId && isRealStockAllocation(order, part, orders));

export const unprotectedOwedPartsOf = (order, orders) => (order.items || []).flatMap(it => (it && it.components) || [])
    .filter(c => isObj(c) && isUnprotectedOwed(order, c, orders));

export const statusLabel = (status) => (typeof status === 'string' && status.trim() ? status : 'no status');
