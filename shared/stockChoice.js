import { isRealStockAllocation } from './orderPermissions.js';

// May the choice "Receive to Stock" be offered for this part? Only when it has a purchase order.
const NO_PO_STATUSES = ['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];

export const canReceiveToStock = (part) => {
  if (!part || typeof part !== 'object') return false;
  const { poNumber, status } = part;
  const hasPo = typeof poNumber === 'string' ? poNumber.trim() !== '' : Number.isFinite(poNumber) && poNumber !== 0;
  const name = typeof status === 'string' ? status.trim().toUpperCase() : '';
  return hasPo && !NO_PO_STATUSES.includes(name);
};

const UNSTOCKABLE_SOURCES = ['STOCK', 'CONSUMED'];
const UNSTOCKABLE_STATUSES = ['RECEIVED', 'STOCKED', 'RESERVED', 'MANUFACTURED', 'IN_STOCK', 'DELIVERED', 'CONSUMED'];
const upper = (value) => String(value ?? '').toUpperCase();

// Offer only when the back end would take the part and the part would not then hold up the rollback.
export const canOfferStock = (part, order, orders) => {
  if (!canReceiveToStock(part) || isRealStockAllocation(order, part, orders)) return false;
  if ([part.receivedQty, part.consumedQty].some(qty => typeof qty === 'number' && qty > 0)) return false;
  if (UNSTOCKABLE_SOURCES.includes(upper(part.source)) || UNSTOCKABLE_STATUSES.includes(upper(part.status))) return false;
  // A converted part keeps its source, so a procurement one still blocks unless the order is rejected.
  return upper(part.source).trim() !== 'PROCUREMENT' || upper(order?.status).trim() === 'REJECTED';
};

const STATUS_KEYS = new Map([
  ['ORDERED', 'poIssued'], ['WAITING_CONTRACT_START', 'awaitingContractStart'], ['RUNNING_CONTRACT', 'runningContract'], ['RUNNING_OUTSOURCING_CONTRACT', 'runningContract'],
  ['AWARDED', 'awardedPendingPO'], ['RESERVED', 'reserved'], ['RECEIVED', 'received'], ['STOCKED', 'stocked'],
]);

export const resolutionStatusKey = (status) => `procurement.resolution.${STATUS_KEYS.get(status) ?? 'awardedPendingPO'}`;
